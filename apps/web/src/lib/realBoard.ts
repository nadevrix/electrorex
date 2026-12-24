import { GATEWAY_URL } from "./api";
import { translate } from "./i18n";
import type { Step } from "./machine";

interface Action {
  event_id: string;
  status: string;
  tx_hash: string | null;
  explorer_url: string | null;
  error?: string | null;
}

const hex = (bytes: ArrayBuffer) => [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, "0")).join("");
const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));

/** This page in the place of the board: the same requests, signed with the same secret (docs/02-hardware-protocol.md). */
export class RealBoard {
  private key: Promise<CryptoKey> | null = null;
  /** Seconds between the clock of this computer and the one of the server. */
  private ahead: Promise<number> | null = null;
  constructor(
    private readonly route: string,
    private readonly secret: string
  ) {}

  private async request<T>(method: "GET" | "POST", path: string, payload?: unknown): Promise<T> {
    this.key ??= crypto.subtle.importKey("raw", new TextEncoder().encode(this.secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
    this.ahead ??= fetch(`${GATEWAY_URL}/v1/hw/time`)
      .then((r) => r.json())
      .then(({ now }: { now: number }) => now - Math.floor(Date.now() / 1000));
    const body = payload === undefined ? "" : JSON.stringify(payload), time = Math.floor(Date.now() / 1000) + (await this.ahead);
    const signature = await crypto.subtle.sign("HMAC", await this.key, new TextEncoder().encode(`${time}.${method}.${path}.${this.route}.${body}`));
    const res = await fetch(`${GATEWAY_URL}${path}`, {
      method,
      headers: { "X-Electrorex-Route": this.route, "X-Electrorex-Timestamp": String(time), "X-Electrorex-Signature": hex(signature), ...(body && { "Content-Type": "application/json" }) },
      ...(body && { body }),
    });
    const reply = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error((reply as { error?: string }).error ?? translate("The server answered {status}", { status: res.status }));
    return reply as T;
  }

  /** What the wallet holds, in ETH or in a token. */
  async balance(token?: string): Promise<number> {
    const { balance } = await this.request<{ balance: string }>("GET", token ? `/v1/hw/wallet/tokens/${encodeURIComponent(token)}` : "/v1/hw/wallet");
    return Number(balance);
  }

  /** True once someone has sent it `amount`. */
  async waitForPayment(amount: string, token: string | undefined, stop: () => boolean): Promise<boolean> {
    let since: string | undefined;
    while (!stop()) {
      const reply = await this.request<{ paid: boolean; since: string }>("POST", "/v1/hw/wallet/incoming", { amount, token, since });
      if (reply.paid) return true;
      since = reply.since;
      await sleep(2500);
    }
    return false;
  }

  /** Does a step on Arbitrum and waits until it is confirmed. */
  async act(step: Step, reading?: { value: string; unit: string }): Promise<{ url: string | null }> {
    const event_id = `sim_${crypto.randomUUID().replaceAll("-", "").slice(0, 24)}`;
    const send = (path: string, body: object) => this.request<Action>("POST", path, { event_id, ...body });
    const missing = (who: string) => new Error(translate("The address for {who} is missing: enter it below", { who }));
    let action: Action;
    if (step.do === "pay") {
      if (!step.to) throw missing(step.who);
      action = await send("/v1/hw/wallet/send", { to: step.to, amount: step.amount, token: step.token });
    } else if (step.do === "call_contract") {
      if (!step.contract) throw missing(step.who);
      action = await send("/v1/hw/wallet/call", { contract: step.contract, function: step.function, args: step.args, value: step.value });
    } else if (step.do === "give_nft") {
      if (!step.collection || !step.to) throw missing(step.collection ? translate("the recipient") : step.who);
      action = await send("/v1/hw/wallet/send-nft", { contract: step.collection, token_id: step.token_id, to: step.to });
    } else if (step.do === "record") {
      action = await send("/v1/hw/events", { kind: "DEVICE_RECORD", subject: step.what, value: reading?.value ?? "1", unit: reading?.unit || "UNIT", data_json: "{}" });
    } else throw new Error(translate("Nothing to send"));
    for (let i = 0; action.status !== "TX_CONFIRMED"; i++) {
      if (action.status === "FAILED") throw new Error(action.error ?? translate("Arbitrum rejected it"));
      if (action.status === "OFFCHAIN_SIGNED") throw new Error(translate("This server is not connected to Arbitrum: it was signed, but not sent"));
      if (i > 60) throw new Error(translate("It is taking a long time. Check Activity in a moment"));
      await sleep(700);
      action = await this.request<Action>("GET", `/v1/hw/wallet/actions/${event_id}`);
    }
    return { url: action.explorer_url };
  }
}
