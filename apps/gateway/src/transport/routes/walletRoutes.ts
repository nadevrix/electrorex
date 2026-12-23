import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { ChainAdapter } from "../../chain/types.js";
import type { DbClient } from "../../infra/db.js";
import { touchDevice } from "../../modules/hardwareAuth.js";
import type { TxWorker } from "../../modules/txWorker.js";
import { actionStatus, incomingPayment, performWalletAction, readContract, signText, tokenBalance, walletView, type WalletAction } from "../../modules/wallet.js";
import { HttpError } from "../authMiddleware.js";
import { authenticate, hardwareBody, hwRateLimit, ingestResponse } from "./hardwareRoutes.js";

/** The wallet as seen by its device (docs/02-hardware-protocol.md §3.6). */
export async function registerWalletRoutes(app: FastifyInstance, deps: { db: DbClient; chain: ChainAdapter; worker: Pick<TxWorker, "kick"> }): Promise<void> {
  const { db, chain } = deps;
  const limited = { config: hwRateLimit };
  const bodyOf = (req: FastifyRequest) => (req.body ?? {}) as Record<string, unknown>;

  const connected = async (req: FastifyRequest) => {
    const device = await authenticate(req, db);
    await touchDevice(db, device.id);
    return device;
  };

  app.get("/v1/hw/wallet", limited, async (req) => walletView(db, chain, await connected(req)));

  app.get("/v1/hw/wallet/tokens/:token", limited, async (req) =>
    tokenBalance(chain, await connected(req), (req.params as { token: string }).token)
  );

  const act = (action: WalletAction) => async (req: FastifyRequest, reply: FastifyReply) => {
    const device = await authenticate(req, db);
    const result = await performWalletAction({ db, chain, device, action, body: hardwareBody(req), onQueued: () => deps.worker.kick() });
    return reply.code(result.cached ? 200 : 202).send(ingestResponse(result));
  };
  app.post("/v1/hw/wallet/send", limited, act("send"));
  app.post("/v1/hw/wallet/send-nft", limited, act("send-nft"));
  app.post("/v1/hw/wallet/call", limited, act("call"));

  app.post("/v1/hw/wallet/read", limited, async (req) => readContract(chain, await connected(req), bodyOf(req)));
  app.post("/v1/hw/wallet/incoming", limited, async (req) => incomingPayment(chain, await connected(req), bodyOf(req)));
  app.post("/v1/hw/wallet/sign", limited, async (req) => signText(chain, await connected(req), bodyOf(req)));

  app.get("/v1/hw/wallet/actions/:eventId", limited, async (req) => {
    const status = await actionStatus(db, await connected(req), (req.params as { eventId: string }).eventId);
    if (!status) throw new HttpError(404, "Unknown event_id for this device");
    return status;
  });
}
