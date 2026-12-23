import "./env.js";
import crypto from "node:crypto";
import { createPgliteDb } from "../src/infra/pglite.js";
import type { FastifyInstance } from "fastify";
import { buildGatewayApp, type GatewayApp } from "../src/app.js";
import type { Ai } from "../src/assistant/model.js";
import { EdgeHttpApp } from "../src/edge/httpApp.js";
import { registerRoutes } from "../src/transport/routes/index.js";
import type { ChainAdapter } from "../src/chain/types.js";
import { migrateDatabase, type DbClient } from "../src/infra/db.js";

/** Real Postgres (PGlite, in-process) behind the gateway's DbClient interface. */
export async function createTestDb(): Promise<DbClient & { close(): Promise<void> }> {
  const db = await createPgliteDb("pglite://memory");
  await migrateDatabase(db);
  return db;
}

export async function createTestApp(chain?: ChainAdapter, ai?: Ai): Promise<GatewayApp & { db: DbClient & { close(): Promise<void> } }> {
  const db = await createTestDb();
  const gw = await buildGatewayApp({ db, chain, workerIntervalMs: 60_000, ...(ai && { ai }) });
  await gw.app.ready();
  if (process.env.EDGE) await serveWithEdgeApp(gw, db, ai ?? null);
  return { ...gw, db };
}

/** With EDGE=1 the same tests go through what answers in Cloudflare (src/edge) instead of Fastify. */
async function serveWithEdgeApp(gw: GatewayApp, db: DbClient, ai: Ai | null): Promise<void> {
  const edge = new EdgeHttpApp();
  await registerRoutes(edge.asFastify(), { db, chain: gw.chain, worker: gw.worker, ws: gw.ws, ai });
  const inject = async (req: { method: string; url: string; headers?: Record<string, string>; payload?: string }) => {
    const request = new Request(`http://edge.test${req.url}`, { method: req.method, headers: req.headers, body: req.payload });
    const res = await edge.handle(request, "127.0.0.1");
    return { statusCode: res.status, body: await res.text(), headers: Object.fromEntries(res.headers) };
  };
  Object.assign(gw.app, { inject });
}

export async function api<T = any>(
  app: FastifyInstance,
  method: "GET" | "POST" | "DELETE",
  url: string,
  opts: { token?: string; body?: unknown; headers?: Record<string, string> } = {}
): Promise<{ status: number; body: T; headers: Record<string, unknown> }> {
  const res = await app.inject({
    method,
    url,
    headers: {
      ...(opts.token ? { authorization: `Bearer ${opts.token}` } : {}),
      ...(opts.body !== undefined ? { "content-type": "application/json" } : {}),
      ...opts.headers,
    },
    payload: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
  return { status: res.statusCode, body: res.body ? JSON.parse(res.body) : null, headers: res.headers };
}

/** Sends a signed hardware request exactly like the SDKs do (docs/02 §3.1). */
export async function hw<T = any>(
  app: FastifyInstance,
  method: "GET" | "POST",
  path: string,
  route: string,
  secret: string,
  body?: unknown,
  opts: { timestamp?: number } = {}
): Promise<{ status: number; body: T }> {
  const raw = body === undefined ? "" : JSON.stringify(body);
  const ts = opts.timestamp ?? Math.floor(Date.now() / 1000);
  const sig = crypto.createHmac("sha256", secret).update(`${ts}.${method}.${path}.${route}.${raw}`).digest("hex");
  const res = await app.inject({
    method,
    url: path,
    headers: {
      "x-electrorex-route": route,
      "x-electrorex-timestamp": String(ts),
      "x-electrorex-signature": sig,
      ...(raw ? { "content-type": "application/json" } : {}),
    },
    payload: raw || undefined,
  });
  return { status: res.statusCode, body: res.body ? JSON.parse(res.body) : null };
}

export async function registerUser(app: FastifyInstance, username: string) {
  const res = await api(app, "POST", "/v1/auth/register", { body: { username, password: "correct-horse-battery" } });
  if (res.status !== 201) throw new Error(`register failed: ${JSON.stringify(res.body)}`);
  return res.body.token as string;
}

export async function createServerWithDevice(app: FastifyInstance, token: string, opts: { server?: string; device?: string; body?: object } = {}) {
  const srv = await api(app, "POST", "/v1/servers", { token, body: { name: opts.server ?? "Vending North" } });
  const dev = await api(app, "POST", `/v1/servers/${srv.body.server.slug}/devices`, {
    token,
    body: { name: opts.device ?? "sp1", chipType: "ESP32", ...opts.body },
  });
  if (dev.status !== 201) throw new Error(`device failed: ${JSON.stringify(dev.body)}`);
  return { server: srv.body.server, serverKey: srv.body.serverKey as string, device: dev.body.device, deviceSecret: dev.body.deviceSecret as string };
}
