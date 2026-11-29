import readline from "node:readline";
import WebSocket from "ws";
import { SerialPort } from "serialport";
import { ReadlineParser } from "@serialport/parser-readline";

/**
 * Electrorex Linux / Raspberry Pi Bridge (Puente Serial -> Electrorex Cloud)
 * Usage:
 *   pnpm --filter @electrorex/s1-bridge start -- --ws ws://localhost:4000/v1/connect --route usuario/servidor --secret srv_live_... --ports /dev/ttyUSB0=usuario/servidor/sp1
 */

function argVal(flag: string, fallback = ""): string {
  const idx = process.argv.indexOf(flag);
  if (idx >= 0 && process.argv[idx + 1]) return process.argv[idx + 1];
  return fallback;
}

const wsUrl = argVal("--ws", "ws://localhost:4000/v1/connect");
const route = argVal("--route", "usuario/servidor");
const secret = argVal("--secret", "");
const portsArg = argVal("--ports", "");
const simMode = process.argv.includes("--sim") || !portsArg;

if (!secret) {
  console.error("Missing --secret (Server Key srv_live_... or Device Secret sec_live_...)");
  process.exit(1);
}

const mode = route.split("/").length === 2 ? "server" : "device";
const serialConnections = new Map<string, SerialPort>();

function connectWs() {
  const ws = new WebSocket(wsUrl);

  ws.on("open", () => {
    console.log(`[Linux-Bridge] Connected to ${wsUrl} (${mode}: ${route})`);
    ws.send(JSON.stringify({ t: "AUTH_HELLO", route, mode, chip_id: "LINUX_BRIDGE" }));
  });

  ws.on("message", (buf) => {
    const raw = buf.toString("utf8");
    let msg: Record<string, unknown>;
    try {
      msg = JSON.parse(raw);
    } catch {
      return;
    }

    if (msg.t === "AUTH_CHALLENGE") {
      ws.send(JSON.stringify({ t: "AUTH_VERIFY", route, secret }));
      return;
    }

    if (msg.t === "AUTH_OK") {
      console.log("[Linux-Bridge] Authenticated:", msg);
      if (simMode) startInteractiveCli(ws);
      return;
    }

    if (msg.t === "CMD") {
      const targetRoute = String(msg.route ?? route);
      const item = (msg.item ?? {}) as Record<string, unknown>;
      const chain = (msg.chain ?? {}) as Record<string, unknown>;
      const line = JSON.stringify({
        t: "CMD",
        id: msg.id,
        action: msg.action,
        sku: String(msg.sku ?? item.sku ?? "item"),
        slot: Number(msg.slot ?? item.slot ?? 1),
        tx: String(msg.tx ?? chain.tx ?? ""),
      });

      const targetPort = serialConnections.get(targetRoute);
      if (targetPort && targetPort.isOpen) {
        targetPort.write(`${line}\n`);
      }
      return;
    }

    console.log("[Linux-Bridge] Gateway response:", msg);
  });

  ws.on("close", () => {
    console.log("[Linux-Bridge] Disconnected. Reconnecting in 2s...");
    setTimeout(connectWs, 2000);
  });

  ws.on("error", (err) => {
    console.error("[Linux-Bridge] WS error:", err.message);
  });

  if (portsArg) {
    for (const pair of portsArg.split(",")) {
      const [portPath, devRoute] = pair.split("=");
      if (!portPath) continue;
      const assignedRoute = devRoute || `${route}/sp1`;
      const sp = new SerialPort({ path: portPath.trim(), baudRate: 115200 });
      const parser = sp.pipe(new ReadlineParser({ delimiter: "\n" }));
      serialConnections.set(assignedRoute, sp);
      console.log(`[Linux-Bridge] Listening USB ${portPath} -> ${assignedRoute}`);

      parser.on("data", (line: string) => {
        const clean = line.trim();
        if (!clean.startsWith("{")) return;
        try {
          const parsed = JSON.parse(clean);
          if (!parsed.route) parsed.route = assignedRoute;
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify(parsed));
          }
        } catch {
          // Ignore serial debug output
        }
      });
    }
  }
}

function startInteractiveCli(ws: WebSocket) {
  console.log("Bridge ready. Type 'send' to emit a sample event (CocaCola 2 Bs) or press Ctrl+C.");
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  rl.on("line", (input) => {
    if (input.trim().toLowerCase() !== "send") return;
    const targetRoute = mode === "server" ? `${route}/sp1` : route;
    ws.send(
      JSON.stringify({
        t: "SIGN_EVENT",
        id: `cli_${Date.now()}`,
        route: targetRoute,
        kind: "CASH_SALE",
        subject: "slot-1",
        value: "5.00",
        unit: "BOB",
        data: { origen: "linux_bridge" },
      })
    );
  });
}

connectWs();
