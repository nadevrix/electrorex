import { keccak256, toHex } from "viem";
import type {
  ChainAdapter,
  DeviceChainContext,
  EventAction,
  SigningMode,
} from "../chain/types.js";
import { config, parseChainKey, type SupportedChainKey } from "../config/env.js";
import type { DbClient } from "../infra/db.js";
import type { TxWorker } from "./txWorker.js";

export interface AuthorizedDeviceRow extends DeviceChainContext {
  user_id: string;
  server_id: string;
  name: string;
  chip_type: string;
  is_active: boolean;
  is_online: boolean;
  last_nonce: string | number;
  daily_limit_enabled: boolean;
  max_daily_tx: number;
  server_slug: string;
  server_name: string;
  server_is_active: boolean;
  server_key_hash: string;
  device_secret_hash: string;
}

export interface EnqueueEventInput {
  device: AuthorizedDeviceRow;
  eventId: string;
  action: EventAction;
  kind: "CASH_SALE" | "DEVICE_RECORD" | "CONTRACT_CALL";
  subject: string;
  amountText: string;
  unit: string;
  dataObj: Record<string, unknown>;
  contractTarget?: string;
  functionName?: string;
  functionArgs?: unknown[];
  edgeSignature?: string;
  edgeNonce?: number;
  edgeDeadline?: number;
  sync?: boolean;
}

export interface EnqueueEventOutput {
  status: "QUEUED" | "TX_CONFIRMED" | "OFFCHAIN_SIGNED" | "FAILED";
  eventId: string;
  route: string;
  chain: SupportedChainKey;
  deviceWallet: string;
  txHash: string | null;
  explorerUrl: string | null;
  cached: boolean;
}

export function parseNumericScaled(amountText: string): bigint {
  const num = Number(amountText);
  if (!Number.isFinite(num) || num < 0) return 0n;
  return BigInt(Math.round(num * 100));
}

export async function enqueueDeviceEvent(params: {
  db: DbClient;
  chain: ChainAdapter;
  worker: TxWorker;
  input: EnqueueEventInput;
}): Promise<EnqueueEventOutput> {
  const { db, chain, worker, input } = params;
  const chainKey = parseChainKey(input.device.chain);

  // Strict idempotency on (route, event_id)
  const existing = await db.query<{
    event_id: string;
    route: string;
    chain: string;
    device_wallet: string;
    tx_hash: string | null;
    explorer_url: string | null;
    status: string;
  }>(
    "SELECT event_id, route, chain, device_wallet, tx_hash, explorer_url, status FROM events WHERE route = $1 AND event_id = $2",
    [input.device.route, input.eventId]
  );

  if (existing.rows[0]) {
    const r = existing.rows[0];
    return {
      status: r.status as EnqueueEventOutput["status"],
      eventId: r.event_id,
      route: r.route,
      chain: parseChainKey(r.chain),
      deviceWallet: r.device_wallet,
      txHash: r.tx_hash,
      explorerUrl: r.explorer_url,
      cached: true,
    };
  }

  if (input.device.daily_limit_enabled) {
    const countRes = await db.query<{ cnt: string }>(
      "SELECT COUNT(*)::text AS cnt FROM events WHERE device_id = $1 AND created_at >= date_trunc('day', now())",
      [input.device.id]
    );
    const todayCount = Number(countRes.rows[0]?.cnt ?? 0);
    if (todayCount >= input.device.max_daily_tx) {
      throw new Error(
        `Límite diario manual alcanzado (${todayCount}/${input.device.max_daily_tx})`
      );
    }
  }

  const numericValue = parseNumericScaled(input.amountText);
  const fullPayload = {
    sp: input.device.slug,
    action: input.action,
    subject: input.subject,
    amount: input.amountText,
    unit: input.unit,
    contractTarget: input.contractTarget ?? null,
    functionName: input.functionName ?? null,
    args: input.functionArgs ?? null,
    data: input.dataObj,
  };
  const payloadHash = keccak256(toHex(JSON.stringify(fullPayload)));
  const kindByte = input.kind === "CASH_SALE" ? 0 : input.kind === "CONTRACT_CALL" ? 2 : 1;

  // Validate contract target if CALL_CONTRACT before assigning nonce
  if (input.action === "CALL_CONTRACT") {
    if (!input.contractTarget || !input.functionName) {
      throw new Error("CALL_CONTRACT requiere contractTarget y functionName.");
    }
    const contractRes = await db.query<{
      allowed_functions: string[];
      is_active: boolean;
    }>(
      "SELECT allowed_functions, is_active FROM server_contracts WHERE server_id = $1 AND LOWER(contract_address) = LOWER($2)",
      [input.device.server_id, input.contractTarget]
    );
    const c = contractRes.rows[0];
    if (!c || !c.is_active) {
      throw new Error("El contrato destino no está registrado o está inactivo en este Servidor.");
    }
    if (c.allowed_functions.length > 0 && !c.allowed_functions.includes(input.functionName)) {
      throw new Error(`La función '${input.functionName}' no está permitida en la whitelist.`);
    }
  }

  const signingMode = (input.device.signing_mode || "CUSTODIAL_HMAC") as SigningMode;
  let nextNonce: number;

  if (signingMode === "EDGE_ECDSA") {
    if (
      !input.edgeSignature ||
      !input.edgeSignature.startsWith("0x") ||
      typeof input.edgeNonce !== "number" ||
      typeof input.edgeDeadline !== "number"
    ) {
      throw new Error("Dispositivo EDGE_ECDSA requiere signature, nonce y deadline EIP-712.");
    }
    const currentLast = Number(input.device.last_nonce ?? 0);
    if (input.edgeNonce <= currentLast) {
      throw new Error(`Nonce inválido para EDGE_ECDSA (${input.edgeNonce} <= ${currentLast}).`);
    }
    if (input.action === "RECORD_DATA") {
      const valid = await chain.verifyEdgeRecordSignature({
        chain: chainKey,
        deviceWallet: input.device.device_wallet as `0x${string}`,
        route: input.device.route,
        kind: kindByte,
        subject: input.subject,
        numericValue,
        unit: input.unit,
        payloadHash,
        nonce: input.edgeNonce,
        deadline: input.edgeDeadline,
        signature: input.edgeSignature as `0x${string}`,
      });
      if (!valid) {
        throw new Error("Firma ECDSA del dispositivo inválida.");
      }
    }
    const nonceRes = await db.query<{ last_nonce: string }>(
      "UPDATE devices SET last_nonce = $2, is_online = true, last_seen_at = now() WHERE id = $1 AND last_nonce < $2 RETURNING last_nonce",
      [input.device.id, input.edgeNonce]
    );
    if (!nonceRes.rows[0]) {
      throw new Error("Nonce concurrente rechazado.");
    }
    nextNonce = Number(nonceRes.rows[0].last_nonce);
  } else {
    const nonceRes = await db.query<{ last_nonce: string }>(
      "UPDATE devices SET last_nonce = last_nonce + 1, is_online = true, last_seen_at = now() WHERE id = $1 RETURNING last_nonce",
      [input.device.id]
    );
    nextNonce = Number(nonceRes.rows[0]?.last_nonce ?? 1);
  }

  const inserted = await db.query<{ id: string }>(
    `INSERT INTO events (
       user_id, server_id, device_id, event_id, route, server_slug, device_slug,
       device_wallet, chain, action, event_type, sku, amount, amount_text, currency,
       contract_target, function_name, eip712_signature, payload_hash, nonce, payload, status
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,'QUEUED')
     ON CONFLICT (route, event_id) DO NOTHING
     RETURNING id`,
    [
      input.device.user_id,
      input.device.server_id,
      input.device.id,
      input.eventId,
      input.device.route,
      input.device.server_slug,
      input.device.slug,
      input.device.device_wallet,
      chainKey,
      input.action,
      input.kind,
      input.subject,
      numericValue.toString(),
      input.amountText,
      input.unit,
      input.contractTarget ?? null,
      input.functionName ?? null,
      input.edgeSignature ?? null,
      payloadHash,
      nextNonce,
      JSON.stringify({
        ...fullPayload,
        edgeDeadline: input.edgeDeadline ?? null,
      }),
    ]
  );

  const createdRowId = inserted.rows[0]?.id;
  if (!createdRowId) {
    const retry = await db.query<{
      event_id: string;
      route: string;
      chain: string;
      device_wallet: string;
      tx_hash: string | null;
      explorer_url: string | null;
      status: string;
    }>(
      "SELECT event_id, route, chain, device_wallet, tx_hash, explorer_url, status FROM events WHERE route = $1 AND event_id = $2",
      [input.device.route, input.eventId]
    );
    const r = retry.rows[0];
    return {
      status: (r?.status ?? "QUEUED") as EnqueueEventOutput["status"],
      eventId: input.eventId,
      route: input.device.route,
      chain: chainKey,
      deviceWallet: input.device.device_wallet,
      txHash: r?.tx_hash ?? null,
      explorerUrl: r?.explorer_url ?? null,
      cached: true,
    };
  }

  const shouldSync = input.sync ?? config.syncConfirmOnRequest;
  if (shouldSync) {
    const processed = await worker.processEventById(createdRowId);
    return {
      status: processed.status,
      eventId: input.eventId,
      route: input.device.route,
      chain: chainKey,
      deviceWallet: input.device.device_wallet,
      txHash: processed.txHash,
      explorerUrl: processed.explorerUrl,
      cached: false,
    };
  }

  worker.kick();
  return {
    status: "QUEUED",
    eventId: input.eventId,
    route: input.device.route,
    chain: chainKey,
    deviceWallet: input.device.device_wallet,
    txHash: null,
    explorerUrl: null,
    cached: false,
  };
}
