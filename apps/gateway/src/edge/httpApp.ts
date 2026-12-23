import type { FastifyInstance } from "fastify";
import { config } from "../config/env.js";
import { errorReply } from "../transport/routes/index.js";

const MAX_BODY_BYTES = 64 * 1024;
const MINUTE_MS = 60_000;

type Handler = (req: EdgeRequest, reply: EdgeReply) => unknown;
interface RouteOptions {
  config?: { rateLimit?: { max: number; keyGenerator?: (req: EdgeRequest) => string } };
  preHandler?: Handler;
}
interface Route {
  method: string;
  path: string;
  pattern: RegExp;
  params: string[];
  options: RouteOptions;
  handler: Handler;
}

interface EdgeRequest {
  method: string;
  /** Path and query, as they were sent. */
  url: string;
  ip: string;
  headers: Record<string, string>;
  params: Record<string, string>;
  query: Record<string, string>;
  body: unknown;
  rawBody: string;
  log: { error(details: unknown, msg: string): void };
}

class EdgeReply {
  statusCode = 200;
  sent = false;
  payload: unknown;
  readonly headers = new Headers();

  code(status: number): this {
    this.statusCode = status;
    return this;
  }
  header(name: string, value: string): this {
    this.headers.set(name, value);
    return this;
  }
  send(payload?: unknown): this {
    this.payload = payload;
    this.sent = true;
    return this;
  }
}

class HttpFailure extends Error {
  constructor(readonly statusCode: number, message: string) {
    super(message);
  }
}

/** Static segments win over parameters, wherever a route was registered. */
const precedence = (path: string) => path.split("/").map((s) => (s.startsWith(":") ? "1" : "0")).join("");

/**
 * Serves the routes of src/transport/routes where Fastify cannot run: it writes code while it starts, which
 * Cloudflare does not allow. It has the part of Fastify that those routes use, and nothing else; the same
 * tests run on both (test/, with EDGE=1).
 */
export class EdgeHttpApp {
  private readonly routes: Route[] = [];
  private readonly seen = new Map<string, { since: number; count: number }>();

  /** To hand to the functions that register routes. */
  asFastify(): FastifyInstance {
    return this as unknown as FastifyInstance;
  }

  get = (path: string, a: RouteOptions | Handler, b?: Handler) => this.add("GET", path, a, b);
  post = (path: string, a: RouteOptions | Handler, b?: Handler) => this.add("POST", path, a, b);
  delete = (path: string, a: RouteOptions | Handler, b?: Handler) => this.add("DELETE", path, a, b);

  private add(method: string, path: string, a: RouteOptions | Handler, b?: Handler): void {
    const params: string[] = [];
    const pattern = new RegExp(
      `^${path.replace(/[.]/g, "\\.").replace(/:(\w+)/g, (_m, name: string) => (params.push(name), "([^/]+)"))}$`
    );
    const route = { method, path, pattern, params, options: b ? (a as RouteOptions) : {}, handler: b ?? (a as Handler) };
    this.routes.push(route);
    this.routes.sort((x, y) => precedence(x.path).localeCompare(precedence(y.path)));
  }

  /** Counts one request; returns the seconds to wait when `key` has made more than `max` in a minute. */
  limit(key: string, max: number): number {
    const now = Date.now();
    let seen = this.seen.get(key);
    if (!seen || now - seen.since >= MINUTE_MS) {
      if (this.seen.size > 20_000) this.seen.clear();
      this.seen.set(key, (seen = { since: now, count: 0 }));
    }
    return ++seen.count > max ? Math.ceil((seen.since + MINUTE_MS - now) / 1000) : 0;
  }

  async handle(request: Request, ip: string): Promise<Response> {
    const reply = new EdgeReply();
    const url = request.url.slice(request.url.indexOf("/", request.url.indexOf("//") + 2));
    const req: EdgeRequest = {
      method: request.method,
      url,
      ip,
      headers: Object.fromEntries(request.headers),
      params: {},
      query: Object.fromEntries(new URL(request.url).searchParams),
      body: undefined,
      rawBody: "",
      log: { error: (details, msg) => console.error(msg, details) },
    };
    try {
      const result = await this.run(request, req, reply);
      if (!reply.sent) reply.send(result);
    } catch (err) {
      const { status, body } = errorReply(err);
      if (status >= 500) console.error("request failed", err);
      reply.code(status).send(body);
    }
    // Every response carries the gateway clock so devices without RTC can sign requests.
    reply.header("X-Electrorex-Time", String(Math.floor(Date.now() / 1000)));
    if (reply.payload === undefined || request.method === "HEAD") return new Response(null, { status: reply.statusCode, headers: reply.headers });
    reply.header("Content-Type", "application/json; charset=utf-8");
    return new Response(JSON.stringify(reply.payload), { status: reply.statusCode, headers: reply.headers });
  }

  private async run(request: Request, req: EdgeRequest, reply: EdgeReply): Promise<unknown> {
    const path = req.url.split("?")[0]!;
    const method = req.method === "HEAD" ? "GET" : req.method;
    let match: RegExpExecArray | null = null;
    const route = this.routes.find((r) => r.method === method && (match = r.pattern.exec(path)));

    const own = route?.options.config?.rateLimit;
    if (path !== "/health") {
      const key = own ? `${route!.path} ${own.keyGenerator?.(req) ?? req.ip}` : req.ip;
      const wait = this.limit(key, own?.max ?? config.apiRateLimitPerMinute);
      if (wait > 0) {
        reply.header("Retry-After", String(wait));
        throw new HttpFailure(429, `Rate limit exceeded, retry in ${wait} seconds`);
      }
    }
    if (!route) throw new HttpFailure(404, "Not found");

    try {
      route.params.forEach((name, i) => (req.params[name] = decodeURIComponent(match![i + 1]!)));
    } catch {
      throw new HttpFailure(400, "The address is not valid");
    }
    if (method !== "GET") await this.readBody(request, req);
    if (route.options.preHandler) {
      await route.options.preHandler(req, reply);
      if (reply.sent) return;
    }
    const result = await route.handler(req, reply);
    return result === reply ? undefined : result;
  }

  private async readBody(request: Request, req: EdgeRequest): Promise<void> {
    if (Number(req.headers["content-length"] ?? 0) > MAX_BODY_BYTES) throw new HttpFailure(413, "Request body is too large");
    const bytes = await request.arrayBuffer();
    if (bytes.byteLength > MAX_BODY_BYTES) throw new HttpFailure(413, "Request body is too large");
    // The exact text: hardware signatures are computed over it.
    req.rawBody = new TextDecoder().decode(bytes);
    if (req.rawBody.trim() === "") return;
    if (!/^application\/json\b/i.test(req.headers["content-type"] ?? "")) throw new HttpFailure(415, "Send the body as application/json");
    try {
      req.body = JSON.parse(req.rawBody);
    } catch {
      throw new HttpFailure(400, "Body is not valid JSON");
    }
  }
}
