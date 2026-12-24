import crypto from "node:crypto";
import type { ChainAdapter } from "../chain/types.js";
import { config } from "../config/env.js";
import { decryptText } from "../infra/crypto.js";
import type { DbClient } from "../infra/db.js";
import { RateCounter } from "../infra/rateCounter.js";
import { acknowledgeCommand, pendingCommands } from "../modules/commands.js";
import { ingestDeviceEvent, type HardwarePayload } from "../modules/eventProcessor.js";
import {
  assertDeviceUsable,
  deviceSecrets,
  HardwareAuthError,
  loadDeviceByRoute,
  provenCredential,
  touchDevice,
  type HardwareDevice,
} from "../modules/hardwareAuth.js";
import type { TxWorker } from "../modules/txWorker.js";
import { ValidationError } from "../modules/values.js";
import { answerQuestion, isWalletAction, performWalletAction } from "../modules/wallet.js";
import type { BoardSocket, LiveBoards } from "./liveBoards.js";
import { identity } from "./routes/hardwareRoutes.js";

export interface SessionDeps {
  db: DbClient;
  chain: ChainAdapter;
  worker: Pick<TxWorker, "kick">;
  ws: LiveBoards;
  log: { error(details: unknown, msg: string): void };
}

export const AUTH_TIMEOUT_MS = 30_000;
const CHALLENGE_TTL_MS = 60_000;
const MAX_FRAME_BYTES = 8 * 1024;
/** Of an answer to a board on a cable, whose line is short. */
const MAX_ERROR_CHARS = 160;
/** With the same event_id, because it may have been accepted before it failed: that way it is never done twice. */
const FAILURE = "The gateway failed. Send it again with the same event_id.";

/** What is remembered of a connection between two messages. Plain data: apps/cloudflare stores it with the socket. */
export interface SessionState {
  openedAt: number;
  mode: "device" | "server";
  helloRoute: string;
  challenge: { value: string; expires: number } | null;
  /** `credential` is the hash of the key that opened it: when that key is replaced, the session is over. */
  session: { mode: "device" | "server"; route: string; credential: string } | null;
}

export const newSession = (): SessionState => ({ openedAt: Date.now(), mode: "device", helloRoute: "", challenge: null, session: null });

// Questions reach the network, so they have the same limit as the HTTP endpoints.
const asked = new RateCounter();

/** What the board is told about an error. The details of a failure of ours stay in the log. */
function explain(err: unknown, log: SessionDeps["log"], otherwise: string): { error: string; retry: boolean } {
  const { statusCode = 500, expose = statusCode < 500, message } = err as Error & { statusCode?: number; expose?: boolean };
  if (!expose) log.error({ err }, "a message of a board failed");
  return { error: expose ? message : otherwise, retry: statusCode >= 500 };
}

/** Answers one message of a board or a bridge (docs/02 §4). */
export async function onBoardMessage(raw: string | Buffer, socket: BoardSocket, state: SessionState, deps: SessionDeps): Promise<void> {
  const { db, log } = deps;
  const send = (frame: object) => {
    if (socket.isOpen()) socket.send(JSON.stringify(frame));
  };

  /** Resolves the device a post-auth frame refers to, enforcing the session scope. */
  async function frameDevice(msg: Record<string, unknown>): Promise<HardwareDevice> {
    const { mode, credential } = state.session!;
    const route = mode === "device" ? state.session!.route : String(msg.route ?? "");
    if (mode === "server" && !route.startsWith(`${state.session!.route}/`)) {
      throw new HardwareAuthError("route is outside this server session", 403);
    }
    const device = await loadDeviceByRoute(db, route);
    if (!device) throw new HardwareAuthError("Unknown route", 404);
    if (credential !== device.server_key_hash && (mode === "server" || credential !== device.device_secret_hash)) {
      socket.close(4003, "Its key is no longer valid");
      throw new HardwareAuthError("The key of this connection is no longer valid");
    }
    assertDeviceUsable(device);
    return device;
  }

  async function authVerify(msg: Record<string, unknown>): Promise<void> {
    const route = String(msg.route ?? state.helloRoute);
    const sig = typeof msg.sig === "string" ? msg.sig : null;
    const plain = typeof msg.secret === "string" ? msg.secret : null;
    const current = state.challenge;
    state.challenge = null; // single use
    if (!route || (!sig && !plain)) throw new HardwareAuthError("AUTH_VERIFY needs route and sig");
    if (sig && (!current || current.expires < Date.now())) throw new HardwareAuthError("Challenge expired; send AUTH_HELLO again");
    const proof = sig ? { sig, challenge: current!.value, route } : { plain: plain! };

    if (state.mode === "server") {
      const [username = "", slug = ""] = route.split("/");
      const { rows } = await db.query<{ encrypted_server_key: string }>(
        `SELECT s.encrypted_server_key FROM servers s JOIN users u ON u.id = s.user_id
         WHERE u.username = $1 AND s.slug = $2 AND s.is_active = true`,
        [username, slug]
      );
      const credential = provenCredential(rows.map((s) => decryptText(s.encrypted_server_key, config.masterKey)), proof);
      if (!credential) throw new HardwareAuthError("Invalid server credentials");
      state.session = { mode: "server", route: `${username}/${slug}`, credential };
      deps.ws.addServer(state.session.route, socket);
      send({ t: "AUTH_OK", mode: "server", route: state.session.route, server_ts: Math.floor(Date.now() / 1000) });
      return;
    }

    const device = await loadDeviceByRoute(db, route);
    const credential = device && provenCredential(deviceSecrets(device), proof);
    if (!credential) throw new HardwareAuthError("Invalid device credentials");
    assertDeviceUsable(device);
    state.session = { mode: "device", route, credential };
    deps.ws.addDevice(route, socket);
    await touchDevice(db, device.id);
    send({ t: "AUTH_OK", mode: "device", ...(await identity(deps, device)), server_ts: Math.floor(Date.now() / 1000) });
    for (const cmd of await pendingCommands(db, route)) send(cmd);
  }

  let msg: Record<string, unknown>;
  try {
    if (raw.length > MAX_FRAME_BYTES) throw new Error("Frame too large");
    msg = JSON.parse(raw.toString("utf8"));
    if (typeof msg !== "object" || msg === null) throw new Error("Frame must be a JSON object");
  } catch (err) {
    send({ t: "ERR", error: (err as Error).message || "Invalid JSON" });
    return;
  }
  const type = typeof msg.t === "string" ? msg.t : "";

  try {
    if (type === "PING") {
      send({ t: "PONG", ts: Date.now() });
      return;
    }
    if (type === "AUTH_HELLO" || type === "AUTH_VERIFY") {
      if (state.session) throw new HardwareAuthError("Already authenticated", 409);
      if (type === "AUTH_HELLO") {
        state.mode = msg.mode === "server" ? "server" : "device";
        state.helloRoute = String(msg.route ?? "");
        state.challenge = { value: crypto.randomBytes(16).toString("hex"), expires: Date.now() + CHALLENGE_TTL_MS };
        send({ t: "AUTH_CHALLENGE", challenge: state.challenge.value, server_ts: Math.floor(Date.now() / 1000) });
      } else {
        await authVerify(msg);
      }
      return;
    }
    if (!state.session) throw new HardwareAuthError("Authenticate first (AUTH_HELLO)");

    if (type === "ASK") {
      const reply = { t: "ANSWER", id: msg.id ?? null, ...(state.session.mode === "server" ? { route: msg.route } : {}) };
      try {
        const device = await frameDevice(msg);
        if (asked.hit(device.route, config.hwRateLimitPerMinute) > 0) {
          send({ ...reply, error: "Too many questions in a minute. Wait a moment.", retry: true });
          return;
        }
        send({ ...reply, ...(await answerQuestion(db, deps.chain, device, msg)) });
      } catch (err) {
        const { error, retry } = explain(err, log, "Arbitrum did not answer.");
        // With retry, asking the same again later can work.
        send({ ...reply, error: error.slice(0, MAX_ERROR_CHARS), ...(retry && { retry }) });
      }
      return;
    }
    if (type === "SIGN_EVENT" || type === "CALL_CONTRACT" || type === "WALLET") {
      try {
        const device = await frameDevice(msg);
        const common = { db, chain: deps.chain, device, onQueued: () => deps.worker.kick() };
        if (type === "WALLET" && !isWalletAction(msg.action)) throw new ValidationError("action must be send, send-nft or call.");
        const result = type === "WALLET" && isWalletAction(msg.action)
          ? await performWalletAction({ ...common, action: msg.action, body: msg })
          : await ingestDeviceEvent({
              ...common,
              action: type === "CALL_CONTRACT" ? "CALL_CONTRACT" : "RECORD_DATA",
              body: msg as HardwarePayload,
            });
        send({ t: "TX_RESULT", id: result.eventId, route: result.route, status: result.status, tx: result.txHash, explorer_url: result.explorerUrl, cached: result.cached });
      } catch (err) {
        const route = state.session.mode === "device" ? state.session.route : msg.route;
        send({ t: "TX_RESULT", id: msg.event_id ?? null, route, status: "REJECTED", error: explain(err, log, FAILURE).error });
      }
      return;
    }
    if (type === "ACK") {
      const device = await frameDevice(msg);
      await acknowledgeCommand(db, device, msg);
      return;
    }
    throw new HardwareAuthError(`Unknown frame type '${type}'`, 400);
  } catch (err) {
    send({ t: "ERR", error: explain(err, log, FAILURE).error });
  }
}

/** The connection ended: its board is offline unless another one serves it. */
export async function onBoardClosed(socket: BoardSocket, deps: Pick<SessionDeps, "db" | "ws">): Promise<void> {
  for (const route of deps.ws.remove(socket)) {
    if (!deps.ws.isConnected(route)) await deps.db.query("UPDATE devices SET is_online = false WHERE route = $1", [route]).catch(() => {});
  }
}
