import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { Address } from "viem";
import type { ChainAdapter, EventAction } from "../../chain/types.js";
import { CHAIN_CONFIGS, config, parseChainKey } from "../../config/env.js";
import type { DbClient } from "../../infra/db.js";
import { acknowledgeCommand, pendingCommands } from "../../modules/commands.js";
import { ingestDeviceEvent, type HardwarePayload, type IngestResult } from "../../modules/eventProcessor.js";
import { authenticateHardwareRequest, touchDevice, type HardwareDevice } from "../../modules/hardwareAuth.js";
import type { TxWorker } from "../../modules/txWorker.js";

interface Deps {
  db: DbClient;
  chain: ChainAdapter;
  worker: Pick<TxWorker, "kick">;
}

function header(req: FastifyRequest, name: string): string | undefined {
  const v = req.headers[name];
  return Array.isArray(v) ? v[0] : v;
}

export async function authenticate(req: FastifyRequest, db: DbClient): Promise<HardwareDevice> {
  const bearer = header(req, "authorization");
  return authenticateHardwareRequest(db, {
    route: header(req, "x-electrorex-route"),
    signature: header(req, "x-electrorex-signature"),
    timestamp: header(req, "x-electrorex-timestamp"),
    plainSecret: header(req, "x-electrorex-secret") ?? (bearer?.startsWith("Bearer ") ? bearer.slice(7).trim() : undefined),
    method: req.method,
    path: req.url.split("?")[0]!,
    rawBody: req.rawBody ?? "",
  });
}

export const hwRateLimit = {
  rateLimit: {
    max: config.hwRateLimitPerMinute,
    timeWindow: "1 minute",
    // By address too: anyone can write the name of another board, and would use up its turns.
    keyGenerator: (req: FastifyRequest) => `hw:${req.ip} ${header(req, "x-electrorex-route") ?? ""}`,
  },
};

/**
 * What a board sent. Without an event_id, a signed request is known by its signature: whoever copies it and
 * sends it again gets the answer of the first one, not another payment.
 */
export function hardwareBody(req: FastifyRequest): Record<string, unknown> {
  const body = { ...(req.body as Record<string, unknown> | undefined) };
  const signature = header(req, "x-electrorex-signature");
  if (signature && (body.event_id === undefined || body.event_id === null || body.event_id === "")) {
    body.event_id = `sig_${signature.toLowerCase().slice(0, 60)}`;
  }
  return body;
}

export function ingestResponse(r: IngestResult) {
  return {
    status: r.status,
    event_id: r.eventId,
    route: r.route,
    chain: r.chain,
    device_id: r.deviceId,
    device_wallet: r.deviceWallet,
    tx_hash: r.txHash,
    explorer_url: r.explorerUrl,
    cached: r.cached,
  };
}

export async function identity(deps: Pick<Deps, "chain">, device: HardwareDevice) {
  const chain = parseChainKey(device.chain);
  const net = CHAIN_CONFIGS[chain];
  let account = { delegated: false, nonce: 0n };
  if (deps.chain.isLive(chain)) {
    account = await deps.chain.getAccountState(chain, device.device_wallet as Address).catch(() => account);
  }
  return {
    route: device.route,
    device_id: device.device_id,
    device_wallet: device.device_wallet,
    owner: device.owner_address,
    signing_mode: device.signing_mode,
    chain,
    chain_id: net.chainId,
    registry: net.registryAddress,
    account_impl: net.accountImplAddress,
    account_delegated: account.delegated,
    account_nonce: Number(account.nonce),
    last_nonce: Number(device.last_nonce),
    server_time: Math.floor(Date.now() / 1000),
  };
}

export async function registerHardwareRoutes(app: FastifyInstance, deps: Deps): Promise<void> {
  const { db } = deps;

  const ingest = (action: EventAction) => async (req: FastifyRequest, reply: FastifyReply) => {
    const device = await authenticate(req, db);
    const result = await ingestDeviceEvent({
      db,
      chain: deps.chain,
      device,
      action,
      body: hardwareBody(req) as HardwarePayload,
      onQueued: () => deps.worker.kick(),
    });
    return reply.code(result.cached ? 200 : 202).send(ingestResponse(result));
  };

  app.get("/v1/hw/time", async () => ({ now: Math.floor(Date.now() / 1000) }));

  app.get("/v1/hw/identity", { config: hwRateLimit }, async (req) => {
    const device = await authenticate(req, db);
    await touchDevice(db, device.id);
    return identity(deps, device);
  });

  app.post("/v1/hw/events", { config: hwRateLimit }, ingest("RECORD_DATA"));
  app.post("/v1/hw/intents", { config: hwRateLimit }, ingest("CALL_CONTRACT"));

  app.get("/v1/hw/commands/poll", { config: hwRateLimit }, async (req) => {
    const device = await authenticate(req, db);
    await touchDevice(db, device.id);
    const [cmd] = await pendingCommands(db, device.route, 1);
    return cmd ?? { t: "NOOP" };
  });

  app.post("/v1/hw/ack", { config: hwRateLimit }, async (req) => {
    const device = await authenticate(req, db);
    const result = await acknowledgeCommand(db, device, (req.body ?? {}) as Record<string, unknown>);
    return { ok: true, ...result };
  });
}
