import "./files.js"; // first: the rest reads those files while it loads
import { DurableObject } from "cloudflare:workers";
import type { Duplex } from "node:stream";
import { EvmAdapter } from "../../../gateway/src/chain/evmAdapter.js";
import { firstOf, httpAi, inLine } from "../../../gateway/src/assistant/model.js";
import { config } from "../../../gateway/src/config/env.js";
import { EdgeHttpApp } from "../../../gateway/src/edge/httpApp.js";
import { createPool } from "../../../gateway/src/infra/db.js";
import { notifyResult } from "../../../gateway/src/modules/notifyResult.js";
import { TxWorker } from "../../../gateway/src/modules/txWorker.js";
import { AUTH_TIMEOUT_MS, newSession, onBoardClosed, onBoardMessage, type SessionState } from "../../../gateway/src/transport/boardSession.js";
import type { BoardSocket } from "../../../gateway/src/transport/liveBoards.js";
import { registerRoutes } from "../../../gateway/src/transport/routes/index.js";
import { WsRegistry } from "../../../gateway/src/transport/wsRegistry.js";
import { toGateway, type GatewayEnv } from "../../toGateway.js";
import { PostgresSocket } from "./postgresSocket.js";
import { workersAi } from "./workersAi.js";

/** Cloudflare allows 50 outgoing requests per turn on the free plan, so each turn sends one transaction and looks at it briefly. */
const EVENTS_PER_TURN = 1;
const RECEIPT_WAIT_MS = 6_000;
const LOCK_SECONDS = 45;
const RETRY_AFTER_FAILURE_MS = 5_000;

const postgresSocket = ((config: { ssl?: unknown }) => new PostgresSocket(Boolean(config.ssl))) as unknown as () => Duplex;

interface Board {
  socket: BoardSocket;
  state: SessionState;
}

/**
 * The gateway as a single object that lives in Cloudflare. It keeps the connections with the boards, answers the
 * HTTP API and sends the transactions. Nothing important lives in its memory: accounts, wallets and payments are
 * in Postgres, so it can leave memory when nobody uses it and come back in an instant, with its connections open.
 */
export class Gateway extends DurableObject {
  // Few connections, closed soon: with one open neither this object nor the database can rest.
  // They outlive a turn: opening one again also counts as a request.
  private readonly db = createPool({ max: 3, idleTimeoutMillis: 15_000, stream: postgresSocket });
  private readonly chain = new EvmAdapter(RECEIPT_WAIT_MS);
  private readonly ws = new WsRegistry();
  private readonly http = new EdgeHttpApp();
  private readonly boards = new Map<WebSocket, Board>();
  private readonly log = { error: (details: unknown, msg: string) => console.error(msg, details) };
  private readonly worker = new TxWorker(
    this.db,
    this.chain,
    0,
    notifyResult(this.db, this.ws),
    (msg, err) => console.warn(msg, err),
    RECEIPT_WAIT_MS,
    LOCK_SECONDS
  );
  /** Payments are sent by an alarm: it is stored, so it goes off even if this object stops in between. */
  private readonly kicker = { kick: () => void this.ctx.storage.setAlarm(Date.now()) };

  constructor(ctx: DurableObjectState, env: { AI: Ai }) {
    super(ctx, env);
    this.db.on("error", (err) => console.warn("idle database connection closed", err.message));
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('{"t":"PING"}', '{"t":"PONG"}'));
    for (const socket of ctx.getWebSockets()) this.board(socket);
    void ctx.blockConcurrencyWhile(async () => {
      await registerRoutes(this.http.asFastify(), { db: this.db, chain: this.chain, worker: this.kicker, ws: this.ws, ai: config.ai ? inLine(firstOf(httpAi(config.ai), workersAi(env.AI))) : workersAi(env.AI) });
      // Something may have been left halfway.
      this.kicker.kick();
    });
  }

  override async fetch(request: Request): Promise<Response> {
    const ip = request.headers.get("cf-connecting-ip") ?? "unknown";
    if (new URL(request.url).pathname !== "/v1/connect") return this.http.handle(request, ip);

    if (request.headers.get("upgrade")?.toLowerCase() !== "websocket") {
      return Response.json({ error: "Open a WebSocket here" }, { status: 426, headers: { Upgrade: "websocket" } });
    }
    if (this.http.limit(ip, config.apiRateLimitPerMinute) > 0) return Response.json({ error: "Rate limit exceeded" }, { status: 429 });
    const { 0: client, 1: server } = new WebSocketPair();
    this.ctx.acceptWebSocket(server);
    const { socket, state } = this.board(server);
    setTimeout(() => {
      if (!state.session) socket.close(4001, "Authentication timeout");
    }, AUTH_TIMEOUT_MS);
    return new Response(null, { status: 101, webSocket: client });
  }

  /** What is known of a connection. After a rest it comes from what was stored with the socket. */
  private board(ws: WebSocket): Board {
    let board = this.boards.get(ws);
    if (board) return board;
    const state = (ws.deserializeAttachment() as SessionState | null) ?? newSession();
    const socket: BoardSocket = {
      isOpen: () => ws.readyState === WebSocket.OPEN,
      send: (text) => ws.send(text),
      close: (code, reason) => ws.close(code, reason),
    };
    board = { socket, state };
    this.boards.set(ws, board);
    if (state.session?.mode === "server") this.ws.addServer(state.session.route, socket);
    else if (state.session) this.ws.addDevice(state.session.route, socket);
    return board;
  }

  override async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    const { socket, state } = this.board(ws);
    if (!state.session && Date.now() - state.openedAt > AUTH_TIMEOUT_MS) return socket.close(4001, "Authentication timeout");
    const raw = typeof message === "string" ? message : Buffer.from(message);
    await onBoardMessage(raw, socket, state, { db: this.db, chain: this.chain, worker: this.kicker, ws: this.ws, log: this.log });
    if (socket.isOpen()) ws.serializeAttachment(state);
  }

  override async webSocketClose(ws: WebSocket): Promise<void> {
    const { socket } = this.board(ws);
    this.boards.delete(ws);
    await onBoardClosed(socket, { db: this.db, ws: this.ws });
  }

  override async webSocketError(ws: WebSocket): Promise<void> {
    await this.webSocketClose(ws);
  }

  /** Sends what is pending and sets the next alarm only if something is left: with no work, nothing wakes up. */
  override async alarm(): Promise<void> {
    let wait: number | null = RETRY_AFTER_FAILURE_MS;
    try {
      await this.worker.drain(EVENTS_PER_TURN);
      wait = await this.worker.nextDueMs();
    } catch (err) {
      console.error("could not look for pending payments", err);
    }
    if (wait === null) return;
    const next = Date.now() + wait;
    const set = await this.ctx.storage.getAlarm();
    if (set === null || set > next) await this.ctx.storage.setAlarm(next);
  }
}

/** Only used on your computer and in the tests: published, nothing reaches it except ../pages, which calls the object. */
export default { fetch: toGateway } satisfies ExportedHandler<GatewayEnv>;
