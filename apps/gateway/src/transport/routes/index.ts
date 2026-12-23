import type { FastifyInstance } from "fastify";
import type { ChainAdapter } from "../../chain/types.js";
import type { DbClient } from "../../infra/db.js";
import type { TxWorker } from "../../modules/txWorker.js";
import type { LiveBoards } from "../liveBoards.js";
import type { Ai } from "../../assistant/model.js";
import { registerAssistantRoutes } from "./assistantRoutes.js";
import { registerAuthRoutes } from "./authRoutes.js";
import { registerHardwareRoutes } from "./hardwareRoutes.js";
import { registerPlatformRoutes } from "./platformRoutes.js";
import { registerWalletRoutes } from "./walletRoutes.js";

export interface RouteDeps {
  db: DbClient;
  chain: ChainAdapter;
  worker: Pick<TxWorker, "kick">;
  ws: LiveBoards;
  /** null: a gateway without assistant. */
  ai: Ai | null;
}

/** The whole HTTP API, except the live connection and the SDK downloads: each host serves those its own way. */
export async function registerRoutes(app: FastifyInstance, deps: RouteDeps): Promise<void> {
  await registerAuthRoutes(app, deps.db);
  await registerHardwareRoutes(app, deps);
  await registerWalletRoutes(app, deps);
  await registerPlatformRoutes(app, deps);
  await registerAssistantRoutes(app, deps);
}

/** What the caller is told about an error. Details of a failure of ours stay in the log. */
export function errorReply(err: unknown): { status: number; body: { error: string } } {
  const { statusCode: status = 500, expose, message } = err as Error & { statusCode?: number; expose?: boolean };
  return { status, body: { error: status < 500 || expose === true ? message : "Internal server error" } };
}
