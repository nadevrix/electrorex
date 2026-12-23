/**
 * `ElectrorexDevice`: the hardware side of the protocol (docs/02-hardware-protocol.md §3)
 * for Node.js devices, Raspberry Pi scripts, simulators and integration tests.
 *
 * Every request uses **signed mode**: the secret never leaves the process. With an
 * `edgePrivateKey` the device also signs each event with EIP-712 (Level 2,
 * `EDGE_ECDSA`) and the gateway only relays it.
 */
import { encodeFunctionData, getAddress, type Abi, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { ElectrorexApiError, parseResponse, safeFetch } from "./errors.js";
import {
  EVENT_ID_PATTERN,
  ROUTE_PATTERN,
  encodeValue,
  generateEventId,
  signEdgeEvent,
  signEdgeAuthorization,
  signEdgeIntent,
  signHardwareRequest,
  type EventKind,
} from "./protocol.js";
import { DeviceWallet } from "./wallet.js";
import type { AckStatus, DeviceIdentity, HardwareCommand, HardwareSubmitResponse, JsonObject } from "./types.js";

export interface ElectrorexDeviceOptions {
  /** Gateway base URL, e.g. `http://localhost:4000`. */
  baseUrl: string;
  /** Full SP route `<username>/<server>/<sp>`. */
  route: string;
  /** Device Secret (`sec_live_…`) or Server Key (`srv_live_…`). */
  secret: string;
  /** secp256k1 key (`0x` + 64 hex) for Level 2 (`EDGE_ECDSA`) devices. Never sent anywhere. */
  edgePrivateKey?: Hex;
  /** Custom fetch implementation (defaults to `globalThis.fetch`). */
  fetch?: typeof fetch;
  /** Per-request timeout in milliseconds. Default 10 000. */
  timeoutMs?: number;
  /** Validity window of edge signatures, in seconds. Default 3600. */
  signatureTtlSec?: number;
}

export interface RecordEventParams {
  /** Idempotency key. Generated when omitted; reuse it when retrying the same physical event. */
  eventId?: string;
  kind?: EventKind;
  subject?: string;
  /** Decimal string such as `"5.00"` or `"-3.25"`. Numbers are accepted but strings avoid float surprises. */
  value?: string | number | bigint;
  unit?: string;
  data?: JsonObject;
  /** Exact JSON text of `data`, when you need byte-level control. Wins over `data`. */
  dataJson?: string;
}

interface CallContractBase {
  eventId?: string;
  /** Address of a contract linked to the server in the dashboard. */
  contractTarget: string;
  data?: JsonObject;
  dataJson?: string;
}

/** Custodial devices: the gateway encodes the call with the ABI stored in the dashboard. */
export interface CallContractByName extends CallContractBase {
  functionName: string;
  args?: unknown[];
  /** When provided, the call is encoded locally (required in edge mode). */
  abi?: Abi;
}

/** Pre-encoded calldata (`0x…`), required in edge mode unless `abi` is given. */
export interface CallContractByCallData extends CallContractBase {
  callData: Hex;
}

export type CallContractParams = CallContractByName | CallContractByCallData;

/** Correct the local clock when the gateway clock differs by more than this. */
const CLOCK_CORRECTION_THRESHOLD_SEC = 5;

export class ElectrorexDevice {
  readonly baseUrl: string;
  readonly route: string;
  private readonly secret: string;
  private readonly edgePrivateKey?: Hex;
  private readonly fetchImpl: typeof fetch;
  private readonly timeoutMs: number;
  private readonly signatureTtlSec: number;

  /** The wallet of this device: balance, payments, tokens, NFTs and any contract. */
  readonly wallet = new DeviceWallet((method, path, payload) => this.send(method, path, payload));

  /** Seconds to add to the local clock to obtain the gateway clock. */
  clockOffsetSec = 0;
  private cachedIdentity?: DeviceIdentity;
  /** Last registry nonce used for records. */
  private localNonce = 0n;
  /** Next account nonce to use for intents (sequential). */
  private nextAccountNonce = 0n;
  /** Set once an intent carrying the EIP-7702 authorization was accepted. */
  private authorizationAccepted = false;

  constructor(options: ElectrorexDeviceOptions) {
    if (!options?.baseUrl) throw new TypeError("ElectrorexDevice: baseUrl is required");
    if (!ROUTE_PATTERN.test(options.route ?? "")) {
      throw new TypeError(`ElectrorexDevice: invalid route "${options.route}" (expected <username>/<server>/<sp>)`);
    }
    if (!options.secret) throw new TypeError("ElectrorexDevice: secret (sec_live_… or srv_live_…) is required");
    this.baseUrl = options.baseUrl.replace(/\/+$/, "");
    this.route = options.route;
    this.secret = options.secret;
    this.fetchImpl = options.fetch ?? globalThis.fetch.bind(globalThis);
    this.timeoutMs = options.timeoutMs ?? 10_000;
    this.signatureTtlSec = options.signatureTtlSec ?? 3600;
    if (options.edgePrivateKey) {
      // Validate eagerly so a malformed key fails at boot, not at the first sale.
      privateKeyToAccount(options.edgePrivateKey);
      this.edgePrivateKey = options.edgePrivateKey;
    }
  }

  /** Current time in unix seconds, corrected with the gateway clock offset. */
  now(): number {
    return Math.floor(Date.now() / 1000) + this.clockOffsetSec;
  }

  /** `true` in Level 2 (`EDGE_ECDSA`) mode. */
  get isEdge(): boolean {
    return this.edgePrivateKey !== undefined;
  }

  // -- Transport -----------------------------------------------------------

  private adoptServerTime(serverTime: number): void {
    if (!Number.isFinite(serverTime) || serverTime <= 0) return;
    const local = Math.floor(Date.now() / 1000);
    if (Math.abs(serverTime - (local + this.clockOffsetSec)) > CLOCK_CORRECTION_THRESHOLD_SEC) {
      this.clockOffsetSec = serverTime - local;
    }
  }

  private async send<T>(method: "GET" | "POST", path: string, payload?: unknown): Promise<T> {
    const body = payload === undefined ? "" : JSON.stringify(payload);
    const attempt = async () => {
      const signed = signHardwareRequest({ secret: this.secret, route: this.route, method, path, body, timestamp: this.now() });
      const headers: Record<string, string> = { Accept: "application/json", ...signed.headers };
      if (method === "POST") headers["Content-Type"] = "application/json";
      return safeFetch(this.fetchImpl, `${this.baseUrl}${path}`, {
        method,
        headers,
        body: method === "POST" ? body : undefined,
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    };

    let res = await attempt();
    if (res.status === 401) {
      // A device without RTC may have a wrong clock: adopt the gateway clock and retry once.
      const serverTime = Number(res.headers.get("X-Electrorex-Time"));
      const before = this.clockOffsetSec;
      this.adoptServerTime(serverTime);
      if (this.clockOffsetSec !== before) {
        await res.body?.cancel().catch(() => undefined);
        res = await attempt();
      }
    }
    return parseResponse<T>(res);
  }

  // -- Endpoints -----------------------------------------------------------

  /** `GET /v1/hw/time` (public). Synchronizes the local clock offset and returns the gateway time. */
  async time(): Promise<number> {
    const res = await safeFetch(this.fetchImpl, `${this.baseUrl}/v1/hw/time`, {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(this.timeoutMs),
    });
    const { now } = await parseResponse<{ now: number }>(res);
    this.adoptServerTime(Number(now));
    return Number(now);
  }

  /** `GET /v1/hw/identity`. Cached after the first call; pass `refresh = true` to reload. */
  async identity(refresh = false): Promise<DeviceIdentity> {
    if (this.cachedIdentity && !refresh) return this.cachedIdentity;
    const identity = await this.send<DeviceIdentity>("GET", "/v1/hw/identity");
    this.adoptServerTime(Number(identity.server_time));
    this.cachedIdentity = identity;
    return identity;
  }

  /** `POST /v1/hw/events` — record data (`RECORD_DATA`). */
  async recordEvent(params: RecordEventParams = {}): Promise<HardwareSubmitResponse> {
    const eventId = params.eventId ?? generateEventId();
    if (!EVENT_ID_PATTERN.test(eventId)) throw new TypeError(`Invalid eventId "${eventId}"`);
    const kind = params.kind ?? "DEVICE_RECORD";
    const subject = params.subject ?? "event";
    const value = String(params.value ?? "0").trim().replace(/^−/, "-");
    encodeValue(value); // validate before anything leaves the device
    const unit = params.unit ?? "UNIT";
    const dataJson = params.dataJson ?? JSON.stringify(params.data ?? {});

    const body: Record<string, unknown> = { event_id: eventId, kind, subject, value, unit, data_json: dataJson };

    if (this.edgePrivateKey) {
      const { identity, nonce, deadline } = await this.nextEdgeContext();
      const { signature } = await signEdgeEvent(this.edgePrivateKey, {
        chainId: identity.chain_id,
        registry: identity.registry!,
        deviceId: identity.device_id,
        kind,
        subject,
        value,
        unit,
        dataJson,
        nonce,
        deadline,
      });
      Object.assign(body, { signature, nonce: Number(nonce), deadline });
    }
    return this.send("POST", "/v1/hw/events", body);
  }

  /** `POST /v1/hw/intents` — call a client contract (`CALL_CONTRACT`). */
  async callContract(params: CallContractParams): Promise<HardwareSubmitResponse> {
    const eventId = params.eventId ?? generateEventId("int");
    if (!EVENT_ID_PATTERN.test(eventId)) throw new TypeError(`Invalid eventId "${eventId}"`);
    const target = getAddress(params.contractTarget);
    const dataJson = params.dataJson ?? JSON.stringify(params.data ?? {});

    let callData: Hex | undefined;
    if ("callData" in params) {
      callData = params.callData;
    } else if (params.abi) {
      callData = encodeFunctionData({ abi: params.abi, functionName: params.functionName, args: params.args ?? [] } as never);
    }

    const body: Record<string, unknown> = { event_id: eventId, contract_target: target, data_json: dataJson };
    if (callData) body.call_data = callData;
    else if ("functionName" in params) Object.assign(body, { function_name: params.functionName, args: params.args ?? [] });

    if (this.edgePrivateKey) {
      if (!callData) {
        throw new TypeError("Edge devices must sign the exact calldata: pass `callData`, or `abi` + `functionName` + `args`.");
      }
      const identity = await this.checkedEdgeIdentity();
      if (!identity.account_impl) {
        throw new ElectrorexApiError(0, "The gateway reports no account_impl; edge intents need the ElectrorexDeviceAccount address.");
      }
      // The account nonce is sequential: use the next unused one, never a gap.
      const accountNonce = BigInt(identity.account_nonce ?? 0);
      const nonce = this.nextAccountNonce > accountNonce ? this.nextAccountNonce : accountNonce;
      const deadline = this.now() + this.signatureTtlSec;
      const { signature } = await signEdgeIntent(this.edgePrivateKey, {
        chainId: identity.chain_id,
        deviceWallet: identity.device_wallet,
        deviceId: identity.device_id,
        target,
        callData,
        dataJson,
        nonce,
        deadline,
      });
      Object.assign(body, { signature, nonce: Number(nonce), deadline });
      const needsAuthorization = !identity.account_delegated && !this.authorizationAccepted;
      if (needsAuthorization) {
        const { authorization } = await signEdgeAuthorization(this.edgePrivateKey, {
          chainId: identity.chain_id,
          accountImpl: identity.account_impl,
          nonce: 0,
        });
        body.authorization = authorization;
      }
      const res = await this.send<HardwareSubmitResponse>("POST", "/v1/hw/intents", body);
      this.nextAccountNonce = nonce + 1n;
      if (needsAuthorization) this.authorizationAccepted = true;
      return res;
    }
    return this.send("POST", "/v1/hw/intents", body);
  }

  /** `GET /v1/hw/commands/poll`. Returns the oldest pending command, or `null` (`NOOP`). */
  async pollCommand(): Promise<HardwareCommand | null> {
    const res = await this.send<HardwareCommand | { t: "NOOP" }>("GET", "/v1/hw/commands/poll");
    return res && res.t === "CMD" ? res : null;
  }

  /** Devices must refuse commands whose `expires_at` is not in the future (spec §6.5). */
  isCommandExpired(command: Pick<HardwareCommand, "expires_at">): boolean {
    return Number(command.expires_at) <= this.now();
  }

  /** `POST /v1/hw/ack` — acknowledge a command. Idempotent on the command id. */
  ack(commandId: string, status: AckStatus = "OK", data: JsonObject = {}): Promise<{ ok: boolean } & JsonObject> {
    return this.send("POST", "/v1/hw/ack", { id: commandId, status, data });
  }

  // -- Edge signing --------------------------------------------------------

  private async checkedEdgeIdentity(): Promise<DeviceIdentity> {
    const identity = await this.identity();
    if (identity.signing_mode !== "EDGE_ECDSA") {
      throw new ElectrorexApiError(0, `Device ${this.route} is ${identity.signing_mode}; remove edgePrivateKey or recreate the SP as EDGE_ECDSA.`);
    }
    const signer = privateKeyToAccount(this.edgePrivateKey!).address;
    if (getAddress(identity.device_wallet) !== signer) {
      throw new ElectrorexApiError(0, `edgePrivateKey controls ${signer}, but the SP is registered with wallet ${identity.device_wallet}.`);
    }
    return identity;
  }

  private async nextEdgeContext(): Promise<{ identity: DeviceIdentity; nonce: bigint; deadline: number }> {
    const identity = await this.checkedEdgeIdentity();
    if (!identity.registry) {
      throw new ElectrorexApiError(0, "The gateway reports no registry address; edge signatures need one (EIP-712 verifyingContract).");
    }
    // Registry nonces must strictly increase; gaps are allowed.
    const lastNonce = BigInt(identity.last_nonce ?? 0);
    const nonce = (this.localNonce > lastNonce ? this.localNonce : lastNonce) + 1n;
    this.localNonce = nonce;
    return { identity, nonce, deadline: this.now() + this.signatureTtlSec };
  }
}
