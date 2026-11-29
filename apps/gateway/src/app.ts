import cors from "@fastify/cors";
import websocket from "@fastify/websocket";
import Fastify, { type FastifyInstance } from "fastify";
import { ArbitrumAdapter } from "./chain/arbitrumAdapter.js";
import type { ChainAdapter } from "./chain/types.js";
import { config } from "./config/env.js";
import type { DbClient } from "./infra/db.js";
import { TxWorker } from "./modules/txWorker.js";
import { registerAuthRoutes } from "./transport/routes/authRoutes.js";
import { registerHardwareRoutes } from "./transport/routes/hardwareRoutes.js";
import { registerPlatformRoutes } from "./transport/routes/platformRoutes.js";

export interface GatewayAppDeps {
  db: DbClient;
  chain?: ChainAdapter;
  workerIntervalMs?: number;
  logger?: boolean;
}

export async function buildGatewayApp(deps: GatewayAppDeps): Promise<{
  app: FastifyInstance;
  chain: ChainAdapter;
  worker: TxWorker;
}> {
  const chain = deps.chain ?? new ArbitrumAdapter();
  const worker = new TxWorker(
    deps.db,
    chain,
    deps.workerIntervalMs ?? config.workerPollIntervalMs
  );

  const app = Fastify({ logger: deps.logger ?? false });
  await app.register(cors, {
    origin: true,
    credentials: true,
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
  });
  await app.register(websocket);

  await registerAuthRoutes(app, deps.db);
  await registerHardwareRoutes(app, { db: deps.db, chain, worker });
  await registerPlatformRoutes(app, { db: deps.db, chain });

  return { app, chain, worker };
}
