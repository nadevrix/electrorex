import crypto from "node:crypto";

export interface ElectrorexClientOptions {
  baseUrl: string;
  apiKey: string;
}

export class ElectrorexClient {
  private baseUrl: string;
  private apiKey: string;

  constructor(options: ElectrorexClientOptions) {
    this.baseUrl = options.baseUrl.replace(/\/$/, "");
    this.apiKey = options.apiKey;
  }

  private async request<T = any>(path: string, init: RequestInit = {}): Promise<T> {
    const res = await fetch(`${this.baseUrl}${path}`, {
      ...init,
      headers: {
        ...(init.body ? { "Content-Type": "application/json" } : {}),
        Authorization: `Bearer ${this.apiKey}`,
        ...(init.headers ?? {}),
      },
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data?.error ?? `Electrorex API error ${res.status}`);
    }
    return data as T;
  }

  listServers() {
    return this.request("/v1/servers");
  }

  createServer(input: { name: string; slug?: string }) {
    return this.request("/v1/servers", {
      method: "POST",
      body: JSON.stringify(input),
    });
  }

  getServer(serverSlug: string) {
    return this.request(`/v1/servers/${encodeURIComponent(serverSlug)}`);
  }

  createDevice(serverSlug: string, input: { name: string; slug?: string; chipType?: string }) {
    return this.request(`/v1/servers/${encodeURIComponent(serverSlug)}/devices`, {
      method: "POST",
      body: JSON.stringify(input),
    });
  }

  listServerApiKeys(serverSlug: string) {
    return this.request(`/v1/servers/${encodeURIComponent(serverSlug)}/api-keys`);
  }

  createServerApiKey(serverSlug: string, name: string) {
    return this.request(`/v1/servers/${encodeURIComponent(serverSlug)}/api-keys`, {
      method: "POST",
      body: JSON.stringify({ name }),
    });
  }

  revokeServerApiKey(serverSlug: string, id: string) {
    return this.request(
      `/v1/servers/${encodeURIComponent(serverSlug)}/api-keys/${encodeURIComponent(id)}`,
      { method: "DELETE" }
    );
  }

  listServerWebhooks(serverSlug: string) {
    return this.request(`/v1/servers/${encodeURIComponent(serverSlug)}/webhooks`);
  }

  createServerWebhook(serverSlug: string, url: string) {
    return this.request(`/v1/servers/${encodeURIComponent(serverSlug)}/webhooks`, {
      method: "POST",
      body: JSON.stringify({ url }),
    });
  }

  deleteServerWebhook(serverSlug: string, id: string) {
    return this.request(
      `/v1/servers/${encodeURIComponent(serverSlug)}/webhooks/${encodeURIComponent(id)}`,
      { method: "DELETE" }
    );
  }

  getServerEvents(serverSlug: string, params?: { device?: string; limit?: number }) {
    const q = new URLSearchParams({ limit: String(params?.limit ?? 50) });
    if (params?.device) q.set("device", params.device);
    return this.request(`/v1/servers/${encodeURIComponent(serverSlug)}/events?${q.toString()}`);
  }

  getEvents(params?: { route?: string; server?: string; limit?: number }) {
    const q = new URLSearchParams({ limit: String(params?.limit ?? 50) });
    if (params?.route) q.set("route", params.route);
    if (params?.server) q.set("server", params.server);
    return this.request(`/v1/events?${q.toString()}`);
  }

  getDevice(deviceId: string) {
    return this.request(`/v1/devices/${encodeURIComponent(deviceId)}`);
  }

  toggleKillSwitch(deviceId: string, isActive: boolean) {
    return this.request(`/v1/devices/${encodeURIComponent(deviceId)}/kill`, {
      method: "POST",
      body: JSON.stringify({ isActive }),
    });
  }

  updateDevicePolicy(
    deviceId: string,
    input: { dailyLimitEnabled: boolean; maxDailyTx?: number }
  ) {
    return this.request(`/v1/devices/${encodeURIComponent(deviceId)}/policy`, {
      method: "POST",
      body: JSON.stringify(input),
    });
  }

  withdrawDevice(deviceId: string, input: { destination: string; amountRaw?: string }) {
    return this.request(`/v1/devices/${encodeURIComponent(deviceId)}/withdraw`, {
      method: "POST",
      body: JSON.stringify(input),
    });
  }

  async recordHardwareEvent(input: {
    route: string;
    secret: string;
    id?: string;
    kind?: "CASH_SALE" | "DEVICE_RECORD";
    itemCode: string;
    amount: string | number;
    currency?: string;
    data?: Record<string, unknown>;
  }) {
    const res = await fetch(`${this.baseUrl}/v1/hw/events`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Electrorex-Route": input.route,
        "X-Electrorex-Secret": input.secret,
      },
      body: JSON.stringify({
        id: input.id,
        kind: input.kind ?? "CASH_SALE",
        item_code: input.itemCode,
        amount: String(input.amount),
        currency: input.currency ?? "Bs",
        data: input.data ?? {},
      }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(json?.error ?? `HTTP ${res.status}`);
    return json;
  }

  static verifyWebhookSignature(secret: string, rawBody: string, headerSig: string): boolean {
    const clean = headerSig.replace(/^sha256=/, "");
    const expected = crypto.createHmac("sha256", secret).update(rawBody, "utf8").digest("hex");
    if (clean.length !== expected.length) return false;
    return crypto.timingSafeEqual(Buffer.from(clean), Buffer.from(expected));
  }
}
