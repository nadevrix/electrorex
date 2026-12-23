/**
 * The device wallet (docs/02-hardware-protocol.md §3.6). The device says what it wants to do; the
 * gateway keeps the key, signs, and pays the gas. What is spent comes out of the wallet's balance.
 */
import { ElectrorexApiError } from "./errors.js";
import { EVENT_ID_PATTERN, generateEventId } from "./protocol.js";
import type { ActionStatus, HardwareSubmitResponse, JsonObject, SignedMessage, TokenBalance, WalletInfo } from "./types.js";

interface ActionOptions {
  /** Idempotency key. Generated when omitted; reuse it when retrying the same action. */
  eventId?: string;
  /** Anything worth keeping with the action, shown in the dashboard. */
  data?: JsonObject;
}

export interface SendParams extends ActionOptions {
  to: string;
  /** Decimal text in whole units: `"0.01"`. */
  amount: string;
  /** Contract address or known symbol (`"USDC"`). Omit it to send the native coin. */
  token?: string;
}

export interface SendNftParams extends ActionOptions {
  contract: string;
  tokenId: string | number | bigint;
  to: string;
  /** Only for collections with several units of the same item (ERC-1155). */
  quantity?: number;
}

export interface ReadContractParams {
  contract: string;
  /** Signature including what it returns: `"priceOf(uint256) returns (uint256)"`. */
  function: string;
  args?: unknown[];
}

export interface WalletCallParams extends ActionOptions {
  contract: string;
  /** Solidity signature: `"buy(uint256)"`. */
  function: string;
  args?: unknown[];
  /** Native coin to pay with the call, as decimal text. */
  value?: string;
}

type Send = <T>(method: "GET" | "POST", path: string, payload?: unknown) => Promise<T>;

/** Arguments as JSON: large integers travel as text, because JSON readers round them. */
export const jsonSafe = (value: unknown): unknown =>
  JSON.parse(JSON.stringify(value, (_k, v) => (typeof v === "bigint" ? v.toString() : v)));

export class DeviceWallet {
  /** What the wallet held when it began to charge, by token. */
  private readonly since = new Map<string, string>();

  constructor(private readonly request: Send) {}

  /** Address, native balance and the limits set by the owner. */
  info(): Promise<WalletInfo> {
    return this.request("GET", "/v1/hw/wallet");
  }

  /** Balance as decimal text: of the native coin, or of a token by address or symbol. */
  async balance(token?: string): Promise<string> {
    return token ? (await this.token(token)).balance : (await this.info()).balance;
  }

  token(token: string): Promise<TokenBalance> {
    return this.request("GET", `/v1/hw/wallet/tokens/${encodeURIComponent(token)}`);
  }

  /** Pays someone, in the native coin or in a token. */
  send(params: SendParams): Promise<HardwareSubmitResponse> {
    const { eventId, ...body } = params;
    return this.act("send", eventId, body);
  }

  sendNft(params: SendNftParams): Promise<HardwareSubmitResponse> {
    const { eventId, tokenId, ...body } = params;
    return this.act("send-nft", eventId, { ...body, token_id: String(tokenId) });
  }

  /** Calls any contract as this wallet: buy, sell, approve, mint, vote… */
  call(params: WalletCallParams): Promise<HardwareSubmitResponse> {
    const { eventId, args, ...body } = params;
    return this.act("call", eventId, { ...body, args: jsonSafe(args ?? []) });
  }

  /** Reads a contract. Costs nothing and sends nothing. Large integers come back as text. */
  async read<T = unknown>(params: ReadContractParams): Promise<T> {
    const res = await this.request<{ result: T }>("POST", "/v1/hw/wallet/read", { ...params, args: jsonSafe(params.args ?? []) });
    return res.result;
  }

  /**
   * Charges someone: true once `amount` has reached this wallet, false if time ran out. Call it again to keep
   * waiting: what arrived between two calls still counts. Do not spend from the wallet meanwhile.
   */
  async waitForPayment(amount: string, options: { token?: string; timeoutMs?: number; intervalMs?: number } = {}): Promise<boolean> {
    const key = (options.token ?? "").toUpperCase();
    const deadline = Date.now() + (options.timeoutMs ?? 60_000);
    for (;;) {
      const reply = await this.request<{ paid: boolean; since: string }>("POST", "/v1/hw/wallet/incoming", {
        amount,
        token: options.token,
        since: this.since.get(key),
      });
      this.since.set(key, reply.since);
      if (reply.paid) return true;
      if (Date.now() >= deadline) return false;
      await new Promise((resolve) => setTimeout(resolve, options.intervalMs ?? 2000));
    }
  }

  /** Signs a text message (EIP-191), for example to log in to a service. */
  sign(message: string): Promise<SignedMessage> {
    return this.request("POST", "/v1/hw/wallet/sign", { message });
  }

  status(eventId: string): Promise<ActionStatus> {
    return this.request("GET", `/v1/hw/wallet/actions/${encodeURIComponent(eventId)}`);
  }

  /** Waits until an action is confirmed, and throws if it failed or did not finish in time. */
  async waitFor(action: string | { event_id: string }, options: { timeoutMs?: number; intervalMs?: number } = {}): Promise<ActionStatus> {
    const eventId = typeof action === "string" ? action : action.event_id;
    const deadline = Date.now() + (options.timeoutMs ?? 60_000);
    for (;;) {
      const status = await this.status(eventId);
      if (status.status === "TX_CONFIRMED") return status;
      if (status.status === "FAILED") throw new ElectrorexApiError(0, status.error ?? "The action failed.");
      if (Date.now() >= deadline) {
        throw new ElectrorexApiError(0, `Action ${eventId} is still ${status.status}. It was not cancelled: check it again with status().`);
      }
      await new Promise((resolve) => setTimeout(resolve, options.intervalMs ?? 1000));
    }
  }

  private act(action: string, eventId: string | undefined, body: object): Promise<HardwareSubmitResponse> {
    const id = eventId ?? generateEventId("act");
    if (!EVENT_ID_PATTERN.test(id)) throw new TypeError(`Invalid eventId "${id}"`);
    return this.request("POST", `/v1/hw/wallet/${action}`, { event_id: id, ...body });
  }
}
