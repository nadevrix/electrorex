/**
 * `ElectrorexClient`: typed wrapper of the platform REST API (docs/04-platform-api.md).
 * Use it from back-ends and dashboards with an API Key (`erx_live_…`) or an owner
 * session token.
 */
import { parseResponse, safeFetch } from "./errors.js";
import type {
  AccountEventFilters,
  ApiKeyRecord,
  AuthResponse,
  Contract,
  CreateDeviceInput,
  CreateDeviceResponse,
  CreateServerResponse,
  DeviceDetailResponse,
  DevicePolicy,
  EventsResponse,
  HardwareSubmitResponse,
  HealthResponse,
  OkResponse,
  OverviewResponse,
  DeviceInServer,
  OwnerWalletInfo,
  SendCommandInput,
  SendCommandResponse,
  Server,
  ServerDetailResponse,
  ServerEventFilters,
  TickerResponse,
  UpsertContractInput,
  User,
  Webhook,
  WebhookLog,
  WithdrawResponse,
} from "./types.js";
import { jsonSafe, type SendNftParams, type SendParams, type WalletCallParams } from "./wallet.js";

export interface ElectrorexClientOptions {
  /** Gateway base URL, e.g. `http://localhost:4000`. */
  baseUrl: string;
  /** Server-scoped API Key (`erx_live_…`). */
  apiKey?: string;
  /** Owner session token from `login()` / `register()`. Ignored when `apiKey` is set. */
  token?: string;
  /** Custom fetch implementation (defaults to `globalThis.fetch`). */
  fetch?: typeof fetch;
}

type Query = Record<string, string | number | Date | undefined>;

const seg = (value: string) => encodeURIComponent(value);

export class ElectrorexClient {
  readonly baseUrl: string;
  private credential?: string;
  private readonly fetchImpl: typeof fetch;

  constructor(options: ElectrorexClientOptions) {
    if (!options?.baseUrl) throw new TypeError("ElectrorexClient: baseUrl is required");
    this.baseUrl = options.baseUrl.replace(/\/+$/, "");
    this.credential = options.apiKey ?? options.token;
    this.fetchImpl = options.fetch ?? globalThis.fetch.bind(globalThis);
  }

  /** Replaces the bearer credential (API Key or session token). */
  setToken(token: string | undefined): void {
    this.credential = token;
  }

  private async request<T>(method: string, path: string, body?: unknown, query?: Query): Promise<T> {
    let url = `${this.baseUrl}${path}`;
    if (query) {
      const params = new URLSearchParams();
      for (const [key, value] of Object.entries(query)) {
        if (value === undefined || value === "") continue;
        params.set(key, value instanceof Date ? value.toISOString() : String(value));
      }
      const qs = params.toString();
      if (qs) url += `?${qs}`;
    }
    const headers: Record<string, string> = { Accept: "application/json" };
    if (body !== undefined) headers["Content-Type"] = "application/json";
    if (this.credential) headers.Authorization = `Bearer ${this.credential}`;
    const res = await safeFetch(this.fetchImpl, url, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return parseResponse<T>(res);
  }

  // -- Platform ------------------------------------------------------------

  /** `GET /health` */
  health(): Promise<HealthResponse> {
    return this.request("GET", "/health");
  }

  /** `GET /v1/overview` — dashboard KPIs. */
  overview(): Promise<OverviewResponse> {
    return this.request("GET", "/v1/overview");
  }

  /** `GET /v1/ticker` — public, anonymized network activity. */
  ticker(): Promise<TickerResponse> {
    return this.request("GET", "/v1/ticker");
  }

  // -- Auth ----------------------------------------------------------------

  /** `POST /v1/auth/register`. Stores the returned session token on this client. */
  async register(username: string, password: string): Promise<AuthResponse> {
    const res = await this.request<AuthResponse>("POST", "/v1/auth/register", { username, password });
    this.credential = res.token;
    return res;
  }

  /** `POST /v1/auth/login`. Stores the returned session token on this client. */
  async login(username: string, password: string): Promise<AuthResponse> {
    const res = await this.request<AuthResponse>("POST", "/v1/auth/login", { username, password });
    this.credential = res.token;
    return res;
  }

  /** `GET /v1/auth/me` */
  me(): Promise<{ user: User }> {
    return this.request("GET", "/v1/auth/me");
  }

  // -- Servers -------------------------------------------------------------

  /** `GET /v1/servers` */
  listServers(): Promise<{ servers: Server[] }> {
    return this.request("GET", "/v1/servers");
  }

  /** `POST /v1/servers` (owner only). The Server Key in the response is shown once. */
  createServer(input: { name: string; slug?: string; chain?: string }): Promise<CreateServerResponse> {
    return this.request("POST", "/v1/servers", input);
  }

  /** `GET /v1/servers/:slug` */
  getServer(serverSlug: string): Promise<ServerDetailResponse> {
    return this.request("GET", `/v1/servers/${seg(serverSlug)}`);
  }

  /** `POST /v1/servers/:slug/rotate-key` (owner only). The old key stops working immediately. */
  rotateServerKey(serverSlug: string): Promise<{ serverKey: string }> {
    return this.request("POST", `/v1/servers/${seg(serverSlug)}/rotate-key`, {});
  }

  // -- Devices -------------------------------------------------------------

  /** `POST /v1/servers/:slug/devices`. Costs 0 gas: on-chain registration happens with the first event. */
  createDevice(serverSlug: string, input: CreateDeviceInput): Promise<CreateDeviceResponse> {
    return this.request("POST", `/v1/servers/${seg(serverSlug)}/devices`, input);
  }

  /** `DELETE /v1/servers/:slug/devices/:id` (owner only). */
  deleteDevice(serverSlug: string, deviceId: string): Promise<OkResponse> {
    return this.request("DELETE", `/v1/servers/${seg(serverSlug)}/devices/${seg(deviceId)}`);
  }

  /** `GET /v1/devices` — every device of the account (or of the API key's server). */
  listDevices(): Promise<{ devices: DeviceInServer[] }> {
    return this.request("GET", "/v1/devices");
  }

  /** `GET /v1/devices/:id` */
  getDevice(deviceId: string): Promise<DeviceDetailResponse> {
    return this.request("GET", `/v1/devices/${seg(deviceId)}`);
  }

  /** `POST /v1/devices/:id/kill`. Omit `isActive` to toggle. Only the owner can turn a paused board back on. */
  setKillSwitch(deviceId: string, isActive?: boolean): Promise<{ ok: boolean; isActive: boolean }> {
    return this.request("POST", `/v1/devices/${seg(deviceId)}/kill`, isActive === undefined ? {} : { isActive });
  }

  /** `POST /v1/devices/:id/policy` */
  updateDevicePolicy(
    deviceId: string,
    input: Partial<DevicePolicy>,
  ): Promise<{ ok: boolean } & DevicePolicy> {
    return this.request("POST", `/v1/devices/${seg(deviceId)}/policy`, input);
  }

  /** `POST /v1/devices/:id/rotate-secret` (owner only). */
  rotateDeviceSecret(deviceId: string): Promise<{ deviceSecret: string }> {
    return this.request("POST", `/v1/devices/${seg(deviceId)}/rotate-secret`, {});
  }

  /** `POST /v1/devices/:id/commands` — queue a remote command (delivered via WS or poll). */
  sendCommand(deviceId: string, input: SendCommandInput): Promise<SendCommandResponse> {
    return this.request("POST", `/v1/devices/${seg(deviceId)}/commands`, input);
  }

  /** `GET /v1/devices/:id/wallet` — address, balances and limits of a device wallet. */
  getDeviceWallet(deviceId: string): Promise<OwnerWalletInfo> {
    return this.request("GET", `/v1/devices/${seg(deviceId)}/wallet`);
  }

  /** `POST /v1/devices/:id/wallet/send` (owner only) — move funds without the limits of the device. */
  sendFromDevice(deviceId: string, { eventId, ...body }: SendParams): Promise<HardwareSubmitResponse> {
    return this.request("POST", `/v1/devices/${seg(deviceId)}/wallet/send`, { event_id: eventId, ...body });
  }

  /** `POST /v1/devices/:id/wallet/send-nft` (owner only). */
  sendNftFromDevice(deviceId: string, { eventId, tokenId, ...body }: SendNftParams): Promise<HardwareSubmitResponse> {
    return this.request("POST", `/v1/devices/${seg(deviceId)}/wallet/send-nft`, { event_id: eventId, token_id: String(tokenId), ...body });
  }

  /** `POST /v1/devices/:id/wallet/call` (owner only). */
  callFromDevice(deviceId: string, { eventId, args, ...body }: WalletCallParams): Promise<HardwareSubmitResponse> {
    return this.request("POST", `/v1/devices/${seg(deviceId)}/wallet/call`, { event_id: eventId, ...body, args: jsonSafe(args ?? []) });
  }

  /** `POST /v1/devices/:id/withdraw` (owner only, custodial devices only). */
  withdraw(deviceId: string, input: { destination: string; amountWei?: string }): Promise<WithdrawResponse> {
    return this.request("POST", `/v1/devices/${seg(deviceId)}/withdraw`, input);
  }

  // -- Events --------------------------------------------------------------

  /** `GET /v1/servers/:slug/events` — newest first. */
  listServerEvents(serverSlug: string, filters: ServerEventFilters = {}): Promise<EventsResponse> {
    return this.request("GET", `/v1/servers/${seg(serverSlug)}/events`, undefined, { ...filters });
  }

  /** `GET /v1/events` — across the account (or the API key's server). */
  listEvents(filters: AccountEventFilters = {}): Promise<EventsResponse> {
    return this.request("GET", "/v1/events", undefined, { ...filters });
  }

  // -- Contracts -----------------------------------------------------------

  /** `GET /v1/servers/:slug/contracts` */
  listContracts(serverSlug: string): Promise<{ contracts: Contract[] }> {
    return this.request("GET", `/v1/servers/${seg(serverSlug)}/contracts`);
  }

  /** `POST /v1/servers/:slug/contracts` (owner only). Upserts by address. */
  upsertContract(serverSlug: string, input: UpsertContractInput): Promise<{ contract: Contract }> {
    return this.request("POST", `/v1/servers/${seg(serverSlug)}/contracts`, input);
  }

  /** `DELETE /v1/servers/:slug/contracts/:id` (owner only). */
  deleteContract(serverSlug: string, contractId: string): Promise<OkResponse> {
    return this.request("DELETE", `/v1/servers/${seg(serverSlug)}/contracts/${seg(contractId)}`);
  }

  // -- API keys ------------------------------------------------------------

  /** `GET /v1/servers/:slug/api-keys` */
  listApiKeys(serverSlug: string): Promise<{ apiKeys: ApiKeyRecord[] }> {
    return this.request("GET", `/v1/servers/${seg(serverSlug)}/api-keys`);
  }

  /** `POST /v1/servers/:slug/api-keys` (owner only). The key is shown once. */
  createApiKey(serverSlug: string, name: string): Promise<{ apiKey: string; record: ApiKeyRecord }> {
    return this.request("POST", `/v1/servers/${seg(serverSlug)}/api-keys`, { name });
  }

  /** `DELETE /v1/servers/:slug/api-keys/:id` (owner only). */
  revokeApiKey(serverSlug: string, keyId: string): Promise<OkResponse> {
    return this.request("DELETE", `/v1/servers/${seg(serverSlug)}/api-keys/${seg(keyId)}`);
  }

  // -- Webhooks ------------------------------------------------------------

  /** `GET /v1/servers/:slug/webhooks` — endpoints and recent delivery logs. */
  listWebhooks(serverSlug: string): Promise<{ webhooks: Webhook[]; logs: WebhookLog[] }> {
    return this.request("GET", `/v1/servers/${seg(serverSlug)}/webhooks`);
  }

  /** `POST /v1/servers/:slug/webhooks`. The signing secret is returned once. */
  createWebhook(serverSlug: string, url: string): Promise<{ webhook: Webhook & { secret: string } }> {
    return this.request("POST", `/v1/servers/${seg(serverSlug)}/webhooks`, { url });
  }

  /** `DELETE /v1/servers/:slug/webhooks/:id` */
  deleteWebhook(serverSlug: string, webhookId: string): Promise<OkResponse> {
    return this.request("DELETE", `/v1/servers/${seg(serverSlug)}/webhooks/${seg(webhookId)}`);
  }
}
