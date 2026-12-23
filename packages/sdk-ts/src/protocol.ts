/**
 * Pure, dependency-light implementations of the Electrorex hardware protocol
 * (docs/02-hardware-protocol.md). Everything in this module is deterministic and
 * runs unchanged in Node.js and in browsers: hashing comes from `viem`, HMAC is
 * built on top of viem's SHA-256 so no `node:crypto` import is needed.
 */
import {
  bytesToHex,
  encodeAbiParameters,
  getAddress,
  hashTypedData,
  isAddress,
  keccak256,
  sha256,
  stringToBytes,
  type Address,
  type Hex,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";

// ---------------------------------------------------------------------------
// HMAC-SHA256 (RFC 2104) and constant-time comparison
// ---------------------------------------------------------------------------

const SHA256_BLOCK_SIZE = 64;

function concatBytes(a: Uint8Array, b: Uint8Array): Uint8Array {
  const out = new Uint8Array(a.length + b.length);
  out.set(a, 0);
  out.set(b, a.length);
  return out;
}

/** HMAC-SHA256 of `message` keyed with `key` (both UTF-8 strings or raw bytes), as lowercase hex without `0x`. */
export function hmacSha256Hex(key: string | Uint8Array, message: string | Uint8Array): string {
  let keyBytes = typeof key === "string" ? stringToBytes(key) : key;
  const msgBytes = typeof message === "string" ? stringToBytes(message) : message;
  if (keyBytes.length > SHA256_BLOCK_SIZE) keyBytes = sha256(keyBytes, "bytes");

  const block = new Uint8Array(SHA256_BLOCK_SIZE);
  block.set(keyBytes);
  const inner = new Uint8Array(SHA256_BLOCK_SIZE);
  const outer = new Uint8Array(SHA256_BLOCK_SIZE);
  for (let i = 0; i < SHA256_BLOCK_SIZE; i++) {
    inner[i] = block[i]! ^ 0x36;
    outer[i] = block[i]! ^ 0x5c;
  }
  const innerHash = sha256(concatBytes(inner, msgBytes), "bytes");
  return bytesToHex(sha256(concatBytes(outer, innerHash), "bytes")).slice(2);
}

/**
 * Compares two strings in time that depends only on their length, so that an
 * attacker cannot learn how many leading characters of a signature were right.
 */
export function timingSafeEqualStrings(a: string, b: string): boolean {
  const left = stringToBytes(a);
  const right = stringToBytes(b);
  let diff = left.length ^ right.length;
  const len = Math.max(left.length, right.length);
  for (let i = 0; i < len; i++) {
    diff |= (left[i] ?? 0) ^ (right[i] ?? 0);
  }
  return diff === 0;
}

// ---------------------------------------------------------------------------
// Signed HTTP requests (spec §3.1) and WebSocket auth (spec §4)
// ---------------------------------------------------------------------------

export interface HardwareRequestToSign {
  /** Device Secret (`sec_live_…`) or Server Key (`srv_live_…`). */
  secret: string;
  /** Full SP route, e.g. `alice/vending-north/sp1`. */
  route: string;
  /** HTTP method; it is upper-cased before signing. */
  method: string;
  /** URL path without query string, e.g. `/v1/hw/events`. */
  path: string;
  /** Exact raw body that will be sent (`""` for GET). */
  body?: string;
  /** Unix seconds. Defaults to the local clock. */
  timestamp?: number;
}

export interface SignedHardwareRequest {
  timestamp: number;
  canonical: string;
  signature: string;
  /** Ready-to-use headers: route, timestamp and signature. */
  headers: Record<string, string>;
}

/** Builds the canonical string `<timestamp>.<METHOD>.<path>.<route>.<raw body>`. */
export function canonicalRequestString(input: Omit<HardwareRequestToSign, "secret"> & { timestamp: number }): string {
  const path = input.path.split("?")[0]!;
  return `${input.timestamp}.${input.method.toUpperCase()}.${path}.${input.route}.${input.body ?? ""}`;
}

/** Signs a hardware request (spec §3.1, "signed mode"). The secret itself never travels. */
export function signHardwareRequest(input: HardwareRequestToSign): SignedHardwareRequest {
  const timestamp = input.timestamp ?? Math.floor(Date.now() / 1000);
  const canonical = canonicalRequestString({ ...input, timestamp });
  const signature = hmacSha256Hex(input.secret, canonical);
  return {
    timestamp,
    canonical,
    signature,
    headers: {
      "X-Electrorex-Route": input.route,
      "X-Electrorex-Timestamp": String(timestamp),
      "X-Electrorex-Signature": signature,
    },
  };
}

/** Answer to a WebSocket `AUTH_CHALLENGE`: `HMAC-SHA256(secret, challenge + "." + route)`. */
export function signWsChallenge(secret: string, challenge: string, route: string): string {
  return hmacSha256Hex(secret, `${challenge}.${route}`);
}

// ---------------------------------------------------------------------------
// Field encoding (spec §3.3)
// ---------------------------------------------------------------------------

/** Exact value grammar from the spec. */
export const VALUE_PATTERN = /^-?\d{1,60}(\.\d{1,18})?$/;
/** Allowed `event_id` characters. */
export const EVENT_ID_PATTERN = /^[A-Za-z0-9_.:-]{1,64}$/;
/** Allowed route grammar: `<username>/<server>/<sp>`. */
export const ROUTE_PATTERN = /^[a-z0-9_-]{1,24}\/[a-z0-9_-]{1,24}\/[a-z0-9_-]{1,24}$/;

export type EventKind = "DEVICE_RECORD" | "CASH_SALE";

/** On-chain numeric code of each event kind. */
export const EVENT_KIND_CODE: Record<EventKind, number> = { CASH_SALE: 0, DEVICE_RECORD: 1 };

export interface EncodedValue {
  value: bigint;
  decimals: number;
}

/**
 * Losslessly encodes a decimal string as `(int256 value, uint8 decimals)`.
 * `"-3.25"` → `{ value: -325n, decimals: 2 }`, `"12"` → `{ value: 12n, decimals: 0 }`.
 * A Unicode minus sign (U+2212) is accepted and normalized to `-`.
 */
export function encodeValue(input: string | number | bigint): EncodedValue {
  const text = String(input).trim().replace(/^−/, "-");
  if (!VALUE_PATTERN.test(text)) {
    throw new RangeError(`Invalid value "${String(input)}": expected a decimal string matching ${VALUE_PATTERN}`);
  }
  const negative = text.startsWith("-");
  const [whole, fraction = ""] = (negative ? text.slice(1) : text).split(".") as [string, string?];
  const magnitude = BigInt(whole + fraction);
  return { value: negative ? -magnitude : magnitude, decimals: fraction.length };
}

/** `keccak256(utf8(text))`. */
export function hashUtf8(text: string): Hex {
  return keccak256(stringToBytes(text));
}

/** On-chain device id: `keccak256(abi.encode(owner, keccak256(utf8(route))))`. */
export function computeDeviceId(owner: string, route: string): Hex {
  if (!isAddress(owner, { strict: false })) throw new TypeError(`Invalid owner address "${owner}"`);
  return keccak256(encodeAbiParameters([{ type: "address" }, { type: "bytes32" }], [getAddress(owner), hashUtf8(route)]));
}

// ---------------------------------------------------------------------------
// EIP-712 (spec §5)
// ---------------------------------------------------------------------------

/** EIP-712 domain of `RecordEvent` (verifyingContract = the ElectrorexRegistry). */
export const EIP712_DOMAIN_NAME = "ElectrorexRegistry";
export const EIP712_DOMAIN_VERSION = "2";
/** EIP-712 domain of `Execute` (verifyingContract = the device wallet, delegated with EIP-7702). */
export const ACCOUNT_DOMAIN_NAME = "ElectrorexDeviceAccount";
export const ACCOUNT_DOMAIN_VERSION = "1";

export const EIP712_TYPES = {
  RecordEvent: [
    { name: "deviceId", type: "bytes32" },
    { name: "kind", type: "uint8" },
    { name: "subjectHash", type: "bytes32" },
    { name: "value", type: "int256" },
    { name: "decimals", type: "uint8" },
    { name: "unit", type: "string" },
    { name: "payloadHash", type: "bytes32" },
    { name: "nonce", type: "uint64" },
    { name: "deadline", type: "uint256" },
  ],
  Execute: [
    { name: "deviceId", type: "bytes32" },
    { name: "calls", type: "Call[]" },
    { name: "payloadHash", type: "bytes32" },
    { name: "nonce", type: "uint256" },
    { name: "deadline", type: "uint256" },
  ],
  Call: [
    { name: "target", type: "address" },
    { name: "value", type: "uint256" },
    { name: "data", type: "bytes" },
  ],
} as const;

export interface RegistryDomain {
  chainId: number;
  /** Address of the ElectrorexRegistry contract. */
  registry: string;
}

export interface RecordEventInput extends RegistryDomain {
  deviceId: Hex;
  kind?: EventKind;
  subject?: string;
  value?: string | number | bigint;
  unit?: string;
  /** Exact JSON text whose keccak256 is the payload hash. Defaults to `"{}"`. */
  dataJson?: string;
  nonce: number | bigint;
  deadline: number | bigint;
}

/** One call executed by the device account (`msg.sender` at `target` = device wallet). */
export interface ExecuteCall {
  target: string;
  /** Native value in wei. Always 0 for gateway-relayed intents. */
  value?: bigint | number;
  data: Hex;
}

interface ExecuteInputBase {
  chainId: number;
  /** The device wallet: it is the EIP-712 `verifyingContract` once delegated with EIP-7702. */
  deviceWallet: string;
  deviceId: Hex;
  /** Exact JSON text whose keccak256 is the payload hash. Defaults to `"{}"`. */
  dataJson?: string;
  /** Account nonce (sequential; `account_nonce` in `/v1/hw/identity`). */
  nonce: number | bigint;
  deadline: number | bigint;
}

/**
 * Input of an `Execute` message: either a single call (`target` + `callData`, as sent
 * to `POST /v1/hw/intents`) or an explicit `calls` batch.
 */
export type ExecuteInput = ExecuteInputBase &
  ({ target: string; callData: Hex; value?: bigint | number; calls?: never } | { calls: ExecuteCall[]; target?: never; callData?: never });

/** Builds the full EIP-712 typed data for a `RecordEvent`, ready for any EIP-712 signer. */
export function buildRecordEventTypedData(input: RecordEventInput) {
  const { value, decimals } = encodeValue(input.value ?? "0");
  return {
    domain: {
      name: EIP712_DOMAIN_NAME,
      version: EIP712_DOMAIN_VERSION,
      chainId: input.chainId,
      verifyingContract: getAddress(input.registry),
    },
    types: { RecordEvent: EIP712_TYPES.RecordEvent },
    primaryType: "RecordEvent" as const,
    message: {
      deviceId: input.deviceId,
      kind: EVENT_KIND_CODE[input.kind ?? "DEVICE_RECORD"],
      subjectHash: hashUtf8(input.subject ?? "event"),
      value,
      decimals,
      unit: input.unit ?? "UNIT",
      payloadHash: hashUtf8(input.dataJson ?? "{}"),
      nonce: BigInt(input.nonce),
      deadline: BigInt(input.deadline),
    },
  };
}

/** Builds the full EIP-712 typed data for an `ElectrorexDeviceAccount` `Execute` (contract intents). */
export function buildExecuteTypedData(input: ExecuteInput) {
  const calls = input.calls ?? [{ target: input.target!, value: input.value ?? 0n, data: input.callData! }];
  if (calls.length === 0) throw new TypeError("Execute needs at least one call");
  return {
    domain: {
      name: ACCOUNT_DOMAIN_NAME,
      version: ACCOUNT_DOMAIN_VERSION,
      chainId: input.chainId,
      verifyingContract: getAddress(input.deviceWallet),
    },
    types: { Execute: EIP712_TYPES.Execute, Call: EIP712_TYPES.Call },
    primaryType: "Execute" as const,
    message: {
      deviceId: input.deviceId,
      calls: calls.map((call) => ({ target: getAddress(call.target), value: BigInt(call.value ?? 0), data: call.data })),
      payloadHash: hashUtf8(input.dataJson ?? "{}"),
      nonce: BigInt(input.nonce),
      deadline: BigInt(input.deadline),
    },
  };
}

export interface EdgeSignature {
  /** `0x` + 130 hex (`r ‖ s ‖ v`). */
  signature: Hex;
  /** EIP-712 digest that was signed. */
  digest: Hex;
  /** Address of the signing key (must equal the registered device wallet). */
  signer: Address;
}

/** Signs a `RecordEvent` with the device's secp256k1 key (Level 2, `EDGE_ECDSA`). */
export async function signEdgeEvent(privateKey: Hex, input: RecordEventInput): Promise<EdgeSignature> {
  const account = privateKeyToAccount(privateKey);
  const typedData = buildRecordEventTypedData(input);
  return {
    signature: await account.signTypedData(typedData),
    digest: hashTypedData(typedData),
    signer: account.address,
  };
}

/** Signs an `Execute` (contract intent) with the device's secp256k1 key (Level 2, `EDGE_ECDSA`). */
export async function signEdgeIntent(privateKey: Hex, input: ExecuteInput): Promise<EdgeSignature> {
  const account = privateKeyToAccount(privateKey);
  const typedData = buildExecuteTypedData(input);
  return {
    signature: await account.signTypedData(typedData),
    digest: hashTypedData(typedData),
    signer: account.address,
  };
}

// ---------------------------------------------------------------------------
// EIP-7702 authorization (spec §3.4)
// ---------------------------------------------------------------------------

/** Wire format of the `authorization` field of `POST /v1/hw/intents`. */
export interface EdgeAuthorization {
  chain_id: number;
  /** `account_impl`: the ElectrorexDeviceAccount implementation the wallet delegates to. */
  address: Address;
  /** EOA nonce of the device wallet; always 0 because the device never sends transactions. */
  nonce: number;
  r: Hex;
  s: Hex;
  y_parity: 0 | 1;
}

export interface EdgeAuthorizationInput {
  chainId: number;
  /** `account_impl` from `/v1/hw/identity`. */
  accountImpl: string;
  /** EOA nonce. Default 0. */
  nonce?: number;
}

/**
 * Signs the EIP-7702 authorization `keccak256(0x05 ‖ rlp([chain_id, address, nonce]))` that
 * delegates the device wallet to `ElectrorexDeviceAccount`. Sent once, with the first intent.
 */
export async function signEdgeAuthorization(
  privateKey: Hex,
  input: EdgeAuthorizationInput,
): Promise<{ authorization: EdgeAuthorization; signer: Address }> {
  const account = privateKeyToAccount(privateKey);
  const address = getAddress(input.accountImpl);
  const nonce = input.nonce ?? 0;
  const signed = await account.signAuthorization({ address, chainId: input.chainId, nonce });
  const yParity = signed.yParity ?? (signed.v !== undefined ? Number(signed.v) - 27 : 0);
  return {
    authorization: {
      chain_id: input.chainId,
      address,
      nonce,
      r: signed.r,
      s: signed.s,
      y_parity: yParity === 1 ? 1 : 0,
    },
    signer: account.address,
  };
}

// ---------------------------------------------------------------------------
// Event ids
// ---------------------------------------------------------------------------

/** Generates a collision-resistant `event_id` such as `evt_lq3k9x_8f2a1c0d9e7b`. */
export function generateEventId(prefix = "evt"): string {
  const random = new Uint8Array(6);
  globalThis.crypto.getRandomValues(random);
  return `${prefix}_${Date.now().toString(36)}_${bytesToHex(random).slice(2)}`;
}
