import crypto from "node:crypto";
import {
  decodeFunctionData,
  encodeFunctionData,
  isAddress,
  isAddressEqual,
  keccak256,
  toHex,
  type Abi,
  type AbiFunction,
  type Address,
  type Hex,
  type SignedAuthorization,
} from "viem";
import type { ChainAdapter, EventAction } from "../chain/types.js";
import { KIND_CODES, type ActivityKind, type EventKind } from "../chain/typedData.js";
import { CHAIN_CONFIGS, parseChainKey, type SupportedChainKey } from "../config/env.js";
import type { DbClient } from "../infra/db.js";
import { toJsonSafe } from "./abi.js";
import { touchDevice, type HardwareDevice } from "./hardwareAuth.js";
import { encodeValue, parseData, parseEventId, parseSubject, parseUnit, ValidationError } from "./values.js";

export type EventStatus = "QUEUED" | "SUBMITTED" | "TX_CONFIRMED" | "OFFCHAIN_SIGNED" | "FAILED";

/** Raw hardware payload (HTTP body or WebSocket frame), see docs/02 §3.3–3.4. */
export interface HardwarePayload {
  event_id?: unknown;
  kind?: unknown;
  subject?: unknown;
  value?: unknown;
  unit?: unknown;
  data?: unknown;
  data_json?: unknown;
  contract_target?: unknown;
  function_name?: unknown;
  args?: unknown;
  call_data?: unknown;
  signature?: unknown;
  nonce?: unknown;
  deadline?: unknown;
  authorization?: unknown;
}

export interface IngestResult {
  status: EventStatus;
  eventId: string;
  route: string;
  chain: SupportedChainKey;
  deviceId: string;
  deviceWallet: string;
  txHash: string | null;
  explorerUrl: string | null;
  cached: boolean;
}

export class LimitExceededError extends Error {
  readonly statusCode = 429;
}

const EDGE_MAX_DEADLINE_SECONDS = 7 * 24 * 3600;

export function generateEventId(): string {
  return `evt_${Date.now().toString(36)}_${crypto.randomBytes(5).toString("hex")}`;
}

function parseKind(raw: unknown, action: EventAction): EventKind {
  if (action === "CALL_CONTRACT") return "CONTRACT_CALL";
  if (raw === undefined || raw === null || raw === "" || raw === "DEVICE_RECORD") return "DEVICE_RECORD";
  if (raw === "CASH_SALE") return "CASH_SALE";
  throw new ValidationError("kind must be DEVICE_RECORD or CASH_SALE.");
}

/** Parses the EIP-7702 authorization an edge device sends with its first intent. */
function parseAuthorization(raw: unknown, chainId: number, accountImpl: Address | null): SignedAuthorization | null {
  if (raw === undefined || raw === null) return null;
  const a = raw as Record<string, unknown>;
  const hex32 = (v: unknown) => typeof v === "string" && /^0x[0-9a-fA-F]{64}$/.test(v);
  if (
    typeof a !== "object" ||
    a.chain_id !== chainId ||
    typeof a.address !== "string" ||
    !isAddress(a.address) ||
    !accountImpl ||
    !isAddressEqual(a.address, accountImpl) ||
    !Number.isSafeInteger(a.nonce) ||
    !hex32(a.r) ||
    !hex32(a.s) ||
    (a.y_parity !== 0 && a.y_parity !== 1)
  ) {
    throw new ValidationError("authorization must delegate this device to account_impl on this chain (see /v1/hw/identity).");
  }
  return {
    address: a.address as Address,
    chainId,
    nonce: a.nonce as number,
    r: a.r as Hex,
    s: a.s as Hex,
    yParity: a.y_parity as number,
  };
}

export function isWriteFunction(item: Abi[number]): item is AbiFunction {
  return item.type === "function" && item.stateMutability !== "view" && item.stateMutability !== "pure";
}

/** Resolves and validates the calldata of a CALL_CONTRACT payload against the server's contract registry. */
async function resolveContractCall(
  db: DbClient,
  device: HardwareDevice,
  body: HardwarePayload
): Promise<{ target: Address; functionName: string; args: unknown[] | null; callData: Hex }> {
  if (typeof body.contract_target !== "string" || !isAddress(body.contract_target)) {
    throw new ValidationError("contract_target must be a contract address linked to this server.");
  }
  const { rows } = await db.query<{ abi_json: Abi; allowed_functions: string[]; is_active: boolean; contract_address: string }>(
    `SELECT abi_json, allowed_functions, is_active, contract_address FROM server_contracts
     WHERE server_id = $1 AND lower(contract_address) = lower($2)`,
    [device.server_id, body.contract_target]
  );
  const contract = rows[0];
  if (!contract || !contract.is_active) {
    throw new ValidationError("contract_target is not linked to this server (or is disabled).");
  }
  const abi = contract.abi_json;
  const isAllowed = (name: string) =>
    contract.allowed_functions.length > 0
      ? contract.allowed_functions.includes(name)
      : abi.some((item) => isWriteFunction(item) && item.name === name);

  let functionName: string;
  let args: unknown[] | null = null;
  let callData: Hex;

  if (device.signing_mode === "EDGE_ECDSA") {
    if (typeof body.call_data !== "string" || !/^0x([0-9a-fA-F]{2})+$/.test(body.call_data)) {
      throw new ValidationError("Edge devices must send call_data: the exact ABI-encoded call they signed.");
    }
    callData = body.call_data as Hex;
    try {
      const decoded = decodeFunctionData({ abi, data: callData });
      functionName = decoded.functionName;
      args = decoded.args ? [...decoded.args] : [];
    } catch {
      throw new ValidationError("call_data does not match any function of the linked contract ABI.");
    }
  } else {
    if (typeof body.function_name !== "string" || !body.function_name) {
      throw new ValidationError("function_name is required.");
    }
    functionName = body.function_name;
    args = Array.isArray(body.args) ? body.args : [];
    if (!isAllowed(functionName)) throw new ValidationError(`Function '${functionName}' is not allowed for this contract.`);
    try {
      callData = encodeFunctionData({ abi, functionName, args });
    } catch (err) {
      throw new ValidationError(`Could not encode ${functionName}(…): ${(err as Error).message.split("\n")[0]}`);
    }
  }
  if (!isAllowed(functionName)) throw new ValidationError(`Function '${functionName}' is not allowed for this contract.`);
  return { target: contract.contract_address as Address, functionName, args, callData };
}

export async function findExisting(db: DbClient, route: string, eventId: string, device: HardwareDevice): Promise<IngestResult | null> {
  const { rows } = await db.query<{ status: EventStatus; tx_hash: string | null; explorer_url: string | null; chain: string }>(
    "SELECT status, tx_hash, explorer_url, chain FROM events WHERE route = $1 AND event_id = $2",
    [route, eventId]
  );
  const row = rows[0];
  if (!row) return null;
  return {
    status: row.status,
    eventId,
    route,
    chain: parseChainKey(row.chain),
    deviceId: device.device_id,
    deviceWallet: device.device_wallet,
    txHash: row.tx_hash,
    explorerUrl: row.explorer_url,
    cached: true,
  };
}

/** Rejects the request once the device reached its transactions for the last 24 hours. */
export async function assertDailyTxLimit(db: DbClient, device: HardwareDevice): Promise<void> {
  if (!device.daily_limit_enabled) return;
  const { rows } = await db.query<{ n: string }>(
    "SELECT count(*)::text AS n FROM events WHERE device_ref = $1 AND NOT by_owner AND created_at >= now() - interval '24 hours'",
    [device.id]
  );
  if (Number(rows[0]?.n ?? 0) >= device.max_daily_tx) {
    throw new LimitExceededError(`Daily limit reached (${device.max_daily_tx} transactions per 24 h).`);
  }
}

export interface QueuedAction {
  eventId: string;
  action: EventAction;
  kind: ActivityKind;
  subject: string;
  value: ReturnType<typeof encodeValue>;
  unit: string;
  data: ReturnType<typeof parseData>;
  nonce: bigint;
  call: { target: Address; functionName: string | null; args: unknown[] | null; callData: Hex; value: bigint } | null;
  edge?: { signature: Hex; deadline: number; authorization: SignedAuthorization | null };
  byOwner?: boolean;
}

/** Stores an action in the transaction queue. A concurrent retry of the same event_id gets the first one. */
export async function enqueue(db: DbClient, device: HardwareDevice, a: QueuedAction): Promise<IngestResult> {
  const chain = parseChainKey(device.chain);
  const row: Record<string, unknown> = {
    user_id: device.user_id,
    server_id: device.server_id,
    device_ref: device.id,
    event_id: a.eventId,
    route: device.route,
    server_slug: device.server_slug,
    device_slug: device.slug,
    device_wallet: device.device_wallet,
    device_id: device.device_id,
    chain,
    action: a.action,
    kind: a.kind,
    subject: a.subject,
    value: a.value.text,
    value_scaled: a.value.scaled.toString(),
    decimals: a.value.decimals,
    unit: a.unit,
    data: JSON.stringify(a.data.obj),
    data_json: a.data.json,
    payload_hash: keccak256(toHex(a.data.json)),
    contract_target: a.call?.target ?? null,
    function_name: a.call?.functionName ?? null,
    args: a.call?.args ? JSON.stringify(toJsonSafe(a.call.args)) : null,
    call_data: a.call?.callData ?? null,
    call_value: (a.call?.value ?? 0n).toString(),
    edge_signature: a.edge?.signature ?? null,
    edge_deadline: a.edge?.deadline ?? null,
    edge_authorization: a.edge?.authorization ? JSON.stringify(a.edge.authorization) : null,
    nonce: a.nonce.toString(),
    by_owner: a.byOwner ?? false,
  };
  const columns = Object.keys(row);
  const inserted = await db.query<{ id: string }>(
    `INSERT INTO events (${columns.join(", ")}) VALUES (${columns.map((_c, i) => `$${i + 1}`).join(", ")})
     ON CONFLICT (route, event_id) DO NOTHING RETURNING id`,
    Object.values(row)
  );
  if (!inserted.rows[0]) return (await findExisting(db, device.route, a.eventId, device))!;
  return {
    status: "QUEUED",
    eventId: a.eventId,
    route: device.route,
    chain,
    deviceId: device.device_id,
    deviceWallet: device.device_wallet,
    txHash: null,
    explorerUrl: null,
    cached: false,
  };
}

/**
 * Validates a hardware payload, enforces idempotency, limits and nonces, and queues it.
 * Responds in milliseconds; the TxWorker submits it to Arbitrum asynchronously.
 */
export async function ingestDeviceEvent(params: {
  db: DbClient;
  chain: ChainAdapter;
  device: HardwareDevice;
  action: EventAction;
  body: HardwarePayload;
  /** False when the platform sends the event on the device's behalf: it must not look online. */
  fromDevice?: boolean;
  onQueued?: () => void;
}): Promise<IngestResult> {
  const { db, chain, device, action, body } = params;
  const chainKey = parseChainKey(device.chain);

  const eventId = parseEventId(body.event_id, generateEventId);
  const cached = await findExisting(db, device.route, eventId, device);
  if (cached) return cached;

  const kind = parseKind(body.kind, action);
  const subject = parseSubject(body.subject);
  const unit = parseUnit(body.unit);
  const value = encodeValue(body.value);
  const data = parseData(body.data, body.data_json);
  const payloadHash = keccak256(toHex(data.json));
  const call = action === "CALL_CONTRACT" ? await resolveContractCall(db, device, body) : null;

  await assertDailyTxLimit(db, device);

  let nonce: bigint;
  let edgeSignature: Hex | null = null;
  let edgeDeadline: number | null = null;
  let edgeAuthorization: SignedAuthorization | null = null;
  const net = CHAIN_CONFIGS[chainKey];

  if (device.signing_mode === "EDGE_ECDSA") {
    if (typeof body.signature !== "string" || !body.signature.startsWith("0x")) {
      throw new ValidationError("EDGE_ECDSA devices must send signature, nonce and deadline.");
    }
    // Records use the registry nonce (> last); intents use the sequential account nonce (may be 0).
    const minNonce = action === "CALL_CONTRACT" ? 0 : 1;
    if (!Number.isSafeInteger(body.nonce) || (body.nonce as number) < minNonce) {
      throw new ValidationError("nonce must be a non-negative integer.");
    }
    const now = Math.floor(Date.now() / 1000);
    if (!Number.isSafeInteger(body.deadline) || (body.deadline as number) <= now + 30) {
      throw new ValidationError("deadline must be a unix timestamp in the future.");
    }
    if ((body.deadline as number) > now + EDGE_MAX_DEADLINE_SECONDS) {
      throw new ValidationError("deadline is too far in the future (max 7 days).");
    }
    nonce = BigInt(body.nonce as number);
    edgeDeadline = body.deadline as number;
    edgeSignature = await chain.normalizeEdgeSignature(
      {
        chain: chainKey,
        route: device.route,
        deviceId: device.device_id as Hex,
        deviceWallet: device.device_wallet as Address,
        ownerAddress: device.owner_address as Address,
        signingMode: "EDGE_ECDSA",
        encryptedPrivateKey: null,
        action,
        kind: KIND_CODES[kind],
        subject,
        value: value.scaled,
        decimals: value.decimals,
        unit,
        payloadHash,
        nonce,
        nonceIsFinal: false,
        deadline: BigInt(edgeDeadline),
        edgeSignature: null,
        target: call?.target ?? null,
        callData: call?.callData ?? null,
        callValue: 0n,
        openWallet: device.wallet_access === "OPEN",
        edgeAuthorization: null,
      },
      body.signature as Hex
    );
    if (!edgeSignature) throw new ValidationError("Invalid device signature for this event.");
    if (action === "CALL_CONTRACT") {
      edgeAuthorization = parseAuthorization(body.authorization, net.chainId, net.accountImplAddress);
      if (edgeAuthorization) {
        // Kept on the device so any later intent can delegate the account if this one never lands.
        await db.query("UPDATE devices SET edge_authorization = $2 WHERE id = $1", [device.id, JSON.stringify(edgeAuthorization)]);
      }
      await touchDevice(db, device.id);
    } else {
      const updated = await db.query(
        "UPDATE devices SET last_nonce = $2, is_online = true, last_seen_at = now() WHERE id = $1 AND last_nonce < $2",
        [device.id, nonce.toString()]
      );
      if (!updated.rowCount) {
        throw new ValidationError(`nonce must be greater than the last used nonce (${device.last_nonce}).`);
      }
    }
  } else if (action === "CALL_CONTRACT") {
    // Custodial intents take the live account nonce when the worker submits them.
    nonce = 0n;
    await touchDevice(db, device.id);
  } else {
    const seen = params.fromDevice === false ? "" : ", is_online = true, last_seen_at = now()";
    const { rows } = await db.query<{ last_nonce: string }>(
      `UPDATE devices SET last_nonce = last_nonce + 1${seen} WHERE id = $1 RETURNING last_nonce`,
      [device.id]
    );
    nonce = BigInt(rows[0]!.last_nonce);
  }

  const result = await enqueue(db, device, {
    eventId,
    action,
    kind,
    subject,
    value,
    unit,
    data,
    nonce,
    call: call && { ...call, value: 0n },
    edge: edgeSignature ? { signature: edgeSignature, deadline: edgeDeadline!, authorization: edgeAuthorization } : undefined,
  });
  if (!result.cached) params.onQueued?.();
  return result;
}
