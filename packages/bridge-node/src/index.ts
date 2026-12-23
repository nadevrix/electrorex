#!/usr/bin/env node
/**
 * Electrorex USB-serial <-> WebSocket bridge (docs/02-hardware-protocol.md §4 and §7).
 *
 * Boards without network print one JSON object per line over USB-serial. The bridge
 * owns the Server Key, authenticates once in *server mode* and multiplexes every
 * mapped SP over a single WebSocket:
 *
 *   board -> bridge -> gateway : WALLET, ASK, SIGN_EVENT, CALL_CONTRACT, ACK  (+ "route")
 *   gateway -> bridge -> board : CMD, TX_RESULT, ANSWER               (routed by "route")
 *
 * Serial ports are opened once and reopened only if a board is unplugged; the
 * WebSocket reconnects independently with exponential backoff and jitter. Frames
 * produced while offline are kept in a bounded, ordered queue, and events stay
 * "in flight" until the gateway confirms them with TX_RESULT, so a connection that
 * drops mid-send never loses a sale (the gateway deduplicates on event_id).
 */
import { createHmac, randomBytes } from "node:crypto";
import readline from "node:readline";
import { ReadlineParser } from "@serialport/parser-readline";
import { SerialPort } from "serialport";
import WebSocket from "ws";
import { ConfigError, SP_PATTERN, USAGE, parseConfig, type BridgeConfig, type PortMapping } from "./config.js";

type Frame = Record<string, unknown> & { t?: unknown };

const PING_INTERVAL_MS = 25_000;
const AUTH_TIMEOUT_MS = 15_000;
const RECONNECT_BASE_MS = 1_000;
const RECONNECT_MAX_MS = 30_000;
const SERIAL_REOPEN_MS = 3_000;
const SERIAL_WAKE_MS = 10;
const MAX_LINE_BYTES = 512;
const INFLIGHT_TTL_MS = 15 * 60_000;
const MAX_ERROR_CHARS = 160;
const FORWARDED_TYPES = new Set(["WALLET", "ASK", "SIGN_EVENT", "CALL_CONTRACT", "ACK"]);
/** Frames that carry their own "id" instead of an "event_id". */
const HAS_ID = new Set(["ACK", "ASK"]);
const OFFLINE = "no connection to Electrorex, nothing was sent";

// ---------------------------------------------------------------------------
// Logging
// ---------------------------------------------------------------------------

let verbose = false;
const stamp = () => new Date().toISOString().slice(11, 19);
const log = {
  info: (msg: string) => console.log(`${stamp()} INFO  ${msg}`),
  warn: (msg: string) => console.warn(`${stamp()} WARN  ${msg}`),
  error: (msg: string) => console.error(`${stamp()} ERROR ${msg}`),
  debug: (msg: string) => {
    if (verbose) console.log(`${stamp()} DEBUG ${msg}`);
  },
};

const sign = (key: string, message: string) => createHmac("sha256", key).update(message, "utf8").digest("hex");
const newEventId = () => `brg_${Date.now().toString(36)}_${randomBytes(6).toString("hex")}`;

// ---------------------------------------------------------------------------
// Serial side
// ---------------------------------------------------------------------------

/** One serial port. Opened once; reopened in the background only when the board disappears. */
class SerialLink {
  private port?: SerialPort;
  private reopenTimer?: NodeJS.Timeout;
  private closing = false;

  constructor(
    readonly mapping: PortMapping,
    private readonly baudRate: number,
    private readonly onLine: (link: SerialLink, line: string) => void,
  ) {}

  get isOpen(): boolean {
    return this.port?.isOpen ?? false;
  }

  open(): void {
    if (this.closing) return;
    const port = new SerialPort({ path: this.mapping.path, baudRate: this.baudRate, autoOpen: false });
    const parser = port.pipe(new ReadlineParser({ delimiter: "\n", encoding: "utf8" }));
    parser.on("data", (line: string) => this.onLine(this, line));
    port.on("close", () => {
      log.warn(`${this.mapping.path}: closed (board unplugged?)`);
      this.scheduleReopen();
    });
    port.on("error", (err) => log.warn(`${this.mapping.path}: ${err.message}`));
    port.open((err) => {
      if (err) {
        log.warn(`${this.mapping.path}: cannot open (${err.message}); retrying in ${SERIAL_REOPEN_MS / 1000}s`);
        this.scheduleReopen();
        return;
      }
      log.info(`${this.mapping.path}: open @ ${this.baudRate} baud -> ${this.mapping.route}`);
    });
    this.port = port;
  }

  private scheduleReopen(): void {
    if (this.closing || this.reopenTimer) return;
    this.port?.removeAllListeners();
    this.port = undefined;
    this.reopenTimer = setTimeout(() => {
      this.reopenTimer = undefined;
      this.open();
    }, SERIAL_REOPEN_MS);
  }

  /** Writes a frame without what a small board has no use for: its line has 512 bytes at most. */
  write(frame: Frame): boolean {
    if (!this.port?.isOpen) return false;
    const { route: _route, explorer_url: _url, cached: _cached, ...line } = frame;
    if (typeof line.error === "string") line.error = line.error.slice(0, MAX_ERROR_CHARS);
    this.port.write(`${JSON.stringify(line)}\n`);
    return true;
  }

  close(): void {
    this.closing = true;
    clearTimeout(this.reopenTimer);
    if (this.port?.isOpen) this.port.close();
  }
}

// ---------------------------------------------------------------------------
// Bridge
// ---------------------------------------------------------------------------

interface InflightFrame {
  frame: Frame;
  sentAt: number;
}

class Bridge {
  private ws?: WebSocket;
  private authenticated = false;
  private reconnectAttempt = 0;
  private reconnectTimer?: NodeJS.Timeout;
  private pingTimer?: NodeJS.Timeout;
  private authTimer?: NodeJS.Timeout;
  private wakeTimer?: NodeJS.Timeout;
  private stopped = false;

  private readonly links: SerialLink[];
  /** route -> serial link (includes routes learned from per-frame "sp" overrides). */
  private readonly routeLinks = new Map<string, SerialLink>();
  /** Frames waiting for an authenticated connection, in order. */
  private readonly queue: Frame[] = [];
  /** Events/intents sent but not yet confirmed by TX_RESULT, keyed by `route|event_id`. */
  private readonly inflight = new Map<string, InflightFrame>();
  /** Called with every frame for routes without a serial port (simulation). */
  onUnroutedFrame?: (frame: Frame) => void;

  constructor(private readonly config: BridgeConfig) {
    this.links = config.ports.map((mapping) => new SerialLink(mapping, config.baudRate, (link, line) => this.handleSerialLine(link, line)));
    for (const link of this.links) this.routeLinks.set(link.mapping.route, link);
  }

  start(): void {
    log.info(`Electrorex bridge for ${this.config.serverRoute} -> ${this.config.gatewayUrl}`);
    for (const link of this.links) link.open();
    // serialport 13 tells that there is data without waking Node up (seen on Node 26, Linux): what a board
    // says would wait for the next timer, which can be many seconds away. So there is always one close.
    if (this.links.length) this.wakeTimer = setInterval(() => {}, SERIAL_WAKE_MS);
    this.connect();
  }

  stop(): void {
    this.stopped = true;
    clearTimeout(this.reconnectTimer);
    clearInterval(this.wakeTimer);
    this.clearConnectionTimers();
    this.ws?.close(1000, "bridge shutting down");
    for (const link of this.links) link.close();
    const pending = this.queue.length + this.inflight.size;
    if (pending) log.warn(`stopping with ${pending} unconfirmed frame(s) in memory`);
  }

  // -- board -> gateway ----------------------------------------------------

  private handleSerialLine(link: SerialLink, raw: string): void {
    const line = raw.trim();
    if (!line) return;
    if (Buffer.byteLength(line, "utf8") > MAX_LINE_BYTES) {
      log.warn(`${link.mapping.path}: dropped line longer than ${MAX_LINE_BYTES} bytes`);
      return;
    }
    if (!line.startsWith("{")) {
      log.debug(`${link.mapping.path} board: ${line}`); // firmware debug output
      return;
    }
    let frame: Frame;
    try {
      const parsed: unknown = JSON.parse(line);
      if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) throw new Error("not an object");
      frame = parsed as Frame;
    } catch {
      log.warn(`${link.mapping.path}: dropped invalid JSON line`);
      return;
    }

    const type = String(frame.t ?? "");
    if (type.startsWith("AUTH_")) {
      log.warn(`${link.mapping.path}: dropped ${type} (boards never authenticate; the bridge does)`);
      return;
    }
    if (!FORWARDED_TYPES.has(type)) {
      log.warn(`${link.mapping.path}: dropped unsupported frame type "${type}"`);
      return;
    }

    let route = link.mapping.route;
    if (frame.sp !== undefined) {
      if (typeof frame.sp !== "string" || !SP_PATTERN.test(frame.sp)) {
        log.warn(`${link.mapping.path}: dropped frame with invalid "sp" override`);
        return;
      }
      route = `${this.config.serverRoute}/${frame.sp}`;
      this.routeLinks.set(route, link);
    }
    this.submit(route, frame);
  }

  /** Adds the route (a board can never pick a route outside its server) and sends or queues the frame. */
  submit(route: string, input: Frame): void {
    const { sp: _sp, route: _ignored, ...rest } = input;
    const frame: Frame = { ...rest, route };
    const hasId = HAS_ID.has(String(frame.t));
    if (!hasId && !frame.event_id) frame.event_id = newEventId();
    if (hasId && !frame.id) {
      log.warn(`${route}: dropped ${String(frame.t)} without "id"`);
      return;
    }
    if (this.authenticated && this.ws?.readyState === WebSocket.OPEN) {
      this.transmit(frame);
      return;
    }
    if (frame.t === "WALLET") {
      // Records can wait for the connection; a payment made hours later is not what anyone wants.
      this.routeToBoard({ t: "TX_RESULT", id: frame.event_id, route, status: "FAILED", error: OFFLINE });
      return;
    }
    if (frame.t === "ASK") {
      this.routeToBoard({ t: "ANSWER", id: frame.id, route, error: OFFLINE, retry: true });
      return;
    }
    if (this.queue.length >= this.config.queueSize) {
      const dropped = this.queue.shift()!;
      log.error(`offline queue full (${this.config.queueSize}): dropped oldest ${String(dropped.t)} ${String(dropped.event_id ?? dropped.id)}`);
    }
    this.queue.push(frame);
    log.info(`${route}: gateway offline, queued ${String(frame.t)} ${String(frame.event_id ?? frame.id)} (${this.queue.length} waiting)`);
  }

  private transmit(frame: Frame): void {
    this.ws!.send(JSON.stringify(frame));
    log.debug(`-> ${JSON.stringify(frame)}`);
    if (frame.t === "ASK") return; // the board asks again by itself
    if (frame.t !== "ACK") {
      this.inflight.set(`${String(frame.route)}|${String(frame.event_id)}`, { frame, sentAt: Date.now() });
    }
    log.info(`${String(frame.route)}: ${String(frame.t)} ${String(frame.event_id ?? frame.id)} sent`);
  }

  private flush(): void {
    // Re-send unconfirmed frames first (idempotent on event_id), then the offline queue, preserving order.
    const now = Date.now();
    const retry = [...this.inflight.values()].filter((item) => now - item.sentAt < INFLIGHT_TTL_MS).map((item) => item.frame);
    this.inflight.clear();
    const backlog = [...retry, ...this.queue.splice(0)];
    if (backlog.length) log.info(`flushing ${backlog.length} buffered frame(s)`);
    for (const frame of backlog) this.transmit(frame);
  }

  // -- gateway -> board ----------------------------------------------------

  private handleGatewayFrame(frame: Frame): void {
    log.debug(`<- ${JSON.stringify(frame)}`);
    switch (frame.t) {
      case "AUTH_CHALLENGE": {
        const challenge = String(frame.challenge ?? "");
        const sig = sign(this.config.serverKey, `${challenge}.${this.config.serverRoute}`);
        this.ws?.send(JSON.stringify({ t: "AUTH_VERIFY", sig }));
        return;
      }
      case "AUTH_OK":
        clearTimeout(this.authTimer);
        this.authenticated = true;
        this.reconnectAttempt = 0;
        log.info(`authenticated as ${this.config.serverRoute} (${String(frame.chain ?? "unknown chain")})`);
        this.flush();
        return;
      case "CMD":
      case "TX_RESULT":
      case "ANSWER":
        this.routeToBoard(frame);
        return;
      case "PONG":
        return;
      case "ERR":
        log.error(`gateway: ${String(frame.error ?? "unknown error")}`);
        if (!this.authenticated) this.ws?.close(4001, "authentication failed");
        return;
      default:
        log.debug(`ignored gateway frame "${String(frame.t)}"`);
    }
  }

  private routeToBoard(frame: Frame): void {
    const route = String(frame.route ?? "");
    if (frame.t === "TX_RESULT") {
      this.inflight.delete(`${route}|${String(frame.id)}`);
      log.info(`${route}: TX_RESULT ${String(frame.id)} ${String(frame.status)}${frame.tx ? ` ${String(frame.tx)}` : ""}${frame.error ? `: ${String(frame.error)}` : ""}`);
    } else if (frame.t === "CMD") {
      log.info(`${route}: CMD ${String(frame.id)} ${String(frame.action)}`);
    }
    const link = this.routeLinks.get(route);
    if (link?.write(frame)) return;
    if (this.onUnroutedFrame) this.onUnroutedFrame(frame);
    else log.warn(`${route}: no open serial port, ${String(frame.t)} ${String(frame.id)} not delivered`);
  }

  // -- WebSocket lifecycle ---------------------------------------------------

  private connect(): void {
    if (this.stopped) return;
    const ws = new WebSocket(this.config.gatewayUrl, { handshakeTimeout: 10_000 });
    this.ws = ws;
    this.authenticated = false;

    ws.on("open", () => {
      log.info("connected, authenticating");
      ws.send(JSON.stringify({ t: "AUTH_HELLO", route: this.config.serverRoute, mode: "server" }));
      this.authTimer = setTimeout(() => {
        log.warn("authentication timed out");
        ws.terminate();
      }, AUTH_TIMEOUT_MS);
      this.pingTimer = setInterval(() => {
        if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ t: "PING" }));
      }, PING_INTERVAL_MS);
    });
    ws.on("message", (data) => {
      let frame: unknown;
      try {
        frame = JSON.parse(data.toString());
      } catch {
        log.warn("gateway sent a non-JSON frame");
        return;
      }
      if (frame && typeof frame === "object") this.handleGatewayFrame(frame as Frame);
    });
    ws.on("error", (err) => log.warn(`websocket: ${err.message}`));
    ws.on("close", (code, reason) => {
      this.clearConnectionTimers();
      this.authenticated = false;
      if (this.stopped) return;
      const delay = this.nextDelay();
      log.warn(`disconnected (${code}${reason.length ? ` ${reason.toString()}` : ""}); reconnecting in ${(delay / 1000).toFixed(1)}s`);
      this.reconnectTimer = setTimeout(() => this.connect(), delay);
    });
  }

  private clearConnectionTimers(): void {
    clearInterval(this.pingTimer);
    clearTimeout(this.authTimer);
  }

  /** Exponential backoff with "equal jitter": half fixed, half random. */
  private nextDelay(): number {
    const ceiling = Math.min(RECONNECT_MAX_MS, RECONNECT_BASE_MS * 2 ** this.reconnectAttempt);
    this.reconnectAttempt = Math.min(this.reconnectAttempt + 1, 10);
    return ceiling / 2 + Math.random() * (ceiling / 2);
  }
}

// ---------------------------------------------------------------------------
// Simulation prompt (created once, independent of reconnects)
// ---------------------------------------------------------------------------

const SIMULATE_HELP = `Commands:
  send <to> <amount> [token]      pay someone, e.g. "send 0xabc... 0.001" or "send 0xabc... 5 USDC"
  buy <store> <item> <eth>        call buy(uint256) on a store, e.g. "buy 0xabc... 0 0.002"
  sale <value> [unit] [subject]   CASH_SALE event, e.g. "sale 5.00 USD slot-1"
  record <value> [unit] [subject] DEVICE_RECORD event, e.g. "record 21.5 C temperature"
  balance [token]                 what its wallet has
  ack <cmd_id> [OK|FAILED]        acknowledge a command
  help | quit`;

function startSimulator(bridge: Bridge, route: string): readline.Interface {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout, prompt: `${route}> ` });
  bridge.onUnroutedFrame = (frame) => {
    console.log(`\n<- ${JSON.stringify(frame)}`);
    rl.prompt(true);
  };
  console.log(`Simulating SP ${route}. ${SIMULATE_HELP}`);
  rl.prompt();
  rl.on("line", (input) => {
    const [command = "", ...args] = input.trim().split(/\s+/);
    switch (command.toLowerCase()) {
      case "":
        break;
      case "send":
        if (args.length < 2) console.log("usage: send <to> <amount> [token]");
        else bridge.submit(route, { t: "WALLET", action: "send", to: args[0], amount: args[1], ...(args[2] ? { token: args[2] } : {}) });
        break;
      case "buy":
        if (args.length < 3) console.log("usage: buy <store> <item> <eth>");
        else bridge.submit(route, { t: "WALLET", action: "call", contract: args[0], function: "buy(uint256)", args: [args[1]], value: args[2] });
        break;
      case "sale":
      case "record": {
        const [value = "1", unit = "UNIT", subject = command === "sale" ? "slot-1" : "reading"] = args;
        bridge.submit(route, {
          t: "SIGN_EVENT",
          kind: command === "sale" ? "CASH_SALE" : "DEVICE_RECORD",
          subject,
          value,
          unit,
          data: { source: "bridge-node-simulator" },
        });
        break;
      }
      case "balance":
        bridge.submit(route, { t: "ASK", id: String(Date.now()), ask: "balance", ...(args[0] ? { token: args[0] } : {}) });
        break;
      case "ack":
        if (!args[0]) console.log("usage: ack <cmd_id> [OK|FAILED]");
        else bridge.submit(route, { t: "ACK", id: args[0], status: (args[1] ?? "OK").toUpperCase(), data: {} });
        break;
      case "help":
        console.log(SIMULATE_HELP);
        break;
      case "quit":
      case "exit":
        rl.close();
        return;
      default:
        console.log(`unknown command "${command}" (type help)`);
    }
    rl.prompt();
  });
  return rl;
}

// ---------------------------------------------------------------------------
// Entry point
// ---------------------------------------------------------------------------

function main(): void {
  let config: BridgeConfig | "help";
  try {
    config = parseConfig(process.argv.slice(2), process.env);
  } catch (err) {
    if (err instanceof ConfigError) {
      console.error(`error: ${err.message}\n\n${USAGE}`);
      process.exit(2);
    }
    throw err;
  }
  if (config === "help") {
    console.log(USAGE);
    return;
  }
  verbose = config.verbose;

  const bridge = new Bridge(config);
  const shutdown = () => {
    bridge.stop();
    setTimeout(() => process.exit(0), 200).unref();
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
  bridge.start();

  if (config.simulate) startSimulator(bridge, config.simulateRoute).on("close", shutdown);
}

main();
