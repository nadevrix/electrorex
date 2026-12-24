import cors from "@fastify/cors";
import rateLimit from "@fastify/rate-limit";
import websocket from "@fastify/websocket";
import Fastify, { type FastifyError, type FastifyInstance } from "fastify";
import type { WebSocket } from "ws";
import { chosenModel } from "./assistant/chosen.js";
import type { Ai } from "./assistant/model.js";
import { EvmAdapter } from "./chain/evmAdapter.js";
import type { ChainAdapter } from "./chain/types.js";
import { config } from "./config/env.js";
import type { DbClient } from "./infra/db.js";
import { RateCounter } from "./infra/rateCounter.js";
import { notifyResult } from "./modules/notifyResult.js";
import { TxWorker } from "./modules/txWorker.js";
import { AUTH_TIMEOUT_MS, newSession, onBoardClosed, onBoardMessage } from "./transport/boardSession.js";
import type { BoardSocket } from "./transport/liveBoards.js";
import { errorReply, registerRoutes } from "./transport/routes/index.js";
import { registerSdkRoutes } from "./transport/routes/sdkRoutes.js";
import { WsRegistry } from "./transport/wsRegistry.js";

export interface GatewayAppDeps {
  db: DbClient;
  chain?: ChainAdapter;
  workerIntervalMs?: number;
  logger?: boolean;
  /** Model of the assistant; by default the one in the settings, if any. */
  ai?: Ai;
}

export interface GatewayApp {
  app: FastifyInstance;
  chain: ChainAdapter;
  worker: TxWorker;
  ws: WsRegistry;
}

const MAX_BODY_BYTES = 64 * 1024;

export async function buildGatewayApp(deps: GatewayAppDeps): Promise<GatewayApp> {
  const app = Fastify({
    logger: deps.logger ? { level: config.isProduction ? "info" : "debug" } : false,
    bodyLimit: MAX_BODY_BYTES,
    trustProxy: config.trustProxy > 0 && ((_address, hop) => hop < config.trustProxy),
  });
  const chain = deps.chain ?? new EvmAdapter();
  const ws = new WsRegistry();

  const worker = new TxWorker(
    deps.db,
    chain,
    deps.workerIntervalMs ?? config.workerPollIntervalMs,
    notifyResult(deps.db, ws),
    (msg, err) => app.log.warn({ err }, msg)
  );

  // Keep the exact request bytes: hardware HMAC signatures are computed over the raw body.
  app.addContentTypeParser("application/json", { parseAs: "string" }, (req, body, done) => {
    const text = typeof body === "string" ? body : body.toString("utf8");
    req.rawBody = text;
    if (text.trim() === "") return done(null, undefined);
    try {
      done(null, JSON.parse(text));
    } catch {
      const err = new Error("Body is not valid JSON") as FastifyError;
      err.statusCode = 400;
      done(err, undefined);
    }
  });

  await app.register(cors, {
    origin: config.corsOrigins.length > 0 ? config.corsOrigins : !config.isProduction,
    methods: ["GET", "POST", "DELETE", "OPTIONS"],
    exposedHeaders: ["X-Electrorex-Time", "Retry-After"],
  });
  const requests = new RateCounter();
  app.addHook("onRequest", async (req, reply) => {
    const wait = req.url === "/health" ? 0 : requests.hit(req.ip, config.ipRateLimitPerMinute);
    if (wait > 0) return reply.code(429).header("Retry-After", String(wait)).send({ error: `Rate limit exceeded, retry in ${wait} seconds` });
  });
  await app.register(rateLimit, {
    global: true,
    max: config.apiRateLimitPerMinute,
    timeWindow: "1 minute",
    allowList: (req) => req.url === "/health",
    keyGenerator: (req) => req.ip ?? req.socket?.remoteAddress ?? "unknown",
  });
  await app.register(websocket, { options: { maxPayload: 16 * 1024 } });

  // Every response carries the gateway clock so devices without RTC can sign requests.
  app.addHook("onSend", async (_req, reply) => {
    reply.header("X-Electrorex-Time", String(Math.floor(Date.now() / 1000)));
  });

  app.setErrorHandler((err: FastifyError, req, reply) => {
    const { status, body } = errorReply(err);
    if (status >= 500) req.log.error({ err }, "request failed");
    reply.code(status).send(body);
  });
  app.setNotFoundHandler((_req, reply) => reply.code(404).send({ error: "Not found" }));

  const ai = deps.ai ?? chosenModel();
  await registerRoutes(app, { db: deps.db, chain, worker, ws, ai });
  await registerSdkRoutes(app);
  app.get("/v1/connect", { websocket: true }, (socket: WebSocket) => {
    const board: BoardSocket = {
      isOpen: () => socket.readyState === socket.OPEN,
      send: (text) => socket.send(text),
      close: (code, reason) => socket.close(code, reason),
    };
    const state = newSession();
    const session = { db: deps.db, chain, worker, ws, log: app.log };
    const authTimer = setTimeout(() => {
      if (!state.session) board.close(4001, "Authentication timeout");
    }, AUTH_TIMEOUT_MS);
    socket.on("message", (raw: Buffer) => {
      // Whatever a frame holds, it must never stop the server.
      onBoardMessage(raw, board, state, session).catch((err) => app.log.error({ err }, "board frame failed"));
    });
    socket.on("close", () => {
      clearTimeout(authTimer);
      onBoardClosed(board, session).catch((err) => app.log.error({ err }, "board close failed"));
    });
  });

  app.addHook("onClose", async () => {
    await worker.stop();
    ws.closeAll();
  });

  return { app, chain, worker, ws };
}
