import "./env.js";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import crypto from "node:crypto";
import { after, before, beforeEach, describe, it } from "node:test";
import type { FastifyRequest } from "fastify";
import { config } from "../src/config/env.js";
import { EdgeHttpApp } from "../src/edge/httpApp.js";
import { RateCounter } from "../src/infra/rateCounter.js";
import { isPrivateIp } from "../src/modules/webhookDispatcher.js";
import { newSession, onBoardMessage } from "../src/transport/boardSession.js";
import type { BoardSocket } from "../src/transport/liveBoards.js";
import { hwRateLimit } from "../src/transport/routes/hardwareRoutes.js";
import { api, createServerWithDevice, createTestApp, hw, registerUser } from "./helpers.js";

describe("limits", () => {
  it("counts per minute, and when it is full forgets the finished ones instead of everything", () => {
    const counter = new RateCounter();
    counter.hit("old", 1, 0);
    for (let i = 0; i < 19_998; i++) counter.hit(`x${i}`, 1, 30_000);
    assert.equal(counter.hit("me", 1, 30_000), 0);
    counter.hit("one more", 1, 61_000);
    assert.equal(counter.hit("me", 1, 61_000), 29);
    assert.equal(counter.hit("me", 1, 90_000), 0);
  });

  it("does not let anyone use up the turns of a board by writing its name", () => {
    const key = (ip: string) => hwRateLimit.rateLimit.keyGenerator({ ip, headers: { "x-electrorex-route": "ana/shop/sp1" } } as unknown as FastifyRequest);
    assert.notEqual(key("203.0.113.7"), key("198.51.100.9"));
  });

  it("limits an address also when it writes a different name each time", async () => {
    const app = new EdgeHttpApp();
    app.get("/v1/hw/time", { config: { rateLimit: { max: 5, keyGenerator: () => crypto.randomUUID() } } }, () => ({ ok: true }));
    const ask = async (ip: string) => (await app.handle(new Request("http://edge.test/v1/hw/time"), ip)).status;
    for (let i = 0; i < config.ipRateLimitPerMinute; i++) assert.equal(await ask("203.0.113.7"), 200);
    assert.deepEqual([await ask("203.0.113.7"), await ask("198.51.100.9")], [429, 200]);
  });

  it("stops reading a body that is too large, although it does not say its size", async () => {
    const app = new EdgeHttpApp();
    app.post("/v1/echo", () => ({ ok: true }));
    let read = 0;
    const body = new ReadableStream({ pull: (c) => (read++, c.enqueue(new Uint8Array(16 * 1024))) }, { highWaterMark: 0 });
    const res = await app.handle(new Request("http://edge.test/v1/echo", { method: "POST", body, duplex: "half" } as RequestInit), "203.0.113.7");
    assert.equal(res.status, 413);
    assert.ok(read <= 6, `${read} parts read`);
  });
});

describe("settings", () => {
  it("does not start with the keys of development unless it is told that this is development", () => {
    const start = (env: Record<string, string>) =>
      spawnSync(process.execPath, ["--import", "tsx", "-e", 'await import("./src/config/env.ts")'], {
        env: { PATH: process.env.PATH, MASTER_KEY: "", SESSION_SECRET: "", ...env },
        encoding: "utf8",
      });
    assert.match(start({}).stderr, /MASTER_KEY is required in production/);
    assert.equal(start({ NODE_ENV: "development" }).status, 0);
  });

  it("opens another network only when it is named and its contracts are deployed", () => {
    const start = (env: Record<string, string>) =>
      spawnSync(process.execPath, ["--import", "tsx", "-e", 'const { enabledChains } = await import("./src/config/env.ts"); console.log(enabledChains().join(","))'], {
        env: { PATH: process.env.PATH, NODE_ENV: "development", ...env },
        encoding: "utf8",
      });
    const contracts = { REGISTRY_ADDRESS_ARBITRUM_ONE: `0x${"11".repeat(20)}`, DEVICE_ACCOUNT_ADDRESS_ARBITRUM_ONE: `0x${"22".repeat(20)}` };
    assert.equal(start({}).stdout.trim(), "arbitrum-sepolia");
    // Having the contracts is not enough: the network has to be named.
    assert.equal(start(contracts).stdout.trim(), "arbitrum-sepolia");
    assert.equal(start({ ...contracts, ENABLED_CHAINS: "arbitrum-one" }).stdout.trim(), "arbitrum-sepolia,arbitrum-one");
    assert.match(start({ ENABLED_CHAINS: "arbitrum-one" }).stderr, /Arbitrum One has no contracts yet/);
    assert.match(start({ ...contracts, REGISTRY_ADDRESS_ARBITRUM_ONE: "", ENABLED_CHAINS: "arbitrum-one" }).stderr, /has no contracts yet/);
    assert.match(start({ ENABLED_CHAINS: "arbitrum-two" }).stderr, /not a known network/);
    assert.match(start({ DEFAULT_CHAIN: "arbitrum" }).stderr, /not a known network/);
  });
});

describe("webhook addresses", () => {
  it("knows the private ones, also written in other ways", () => {
    const hidden = ["127.0.0.1", "10.1.2.3", "169.254.169.254", "198.18.0.1", "::1", "::", "::ffff:7f00:1", "::ffff:127.0.0.1", "64:ff9b::a9fe:a9fe", "2002:7f00:1::", "2001:0:4136:e378::", "fe90::1", "febf::1", "fc00::1", "ff02::1"];
    for (const ip of hidden) assert.equal(isPrivateIp(ip), true, ip);
    for (const ip of ["8.8.8.8", "192.1.2.3", "2606:4700:4700::1111", "2001:4860:4860::8888"]) assert.equal(isPrivateIp(ip), false, ip);
  });
});

describe("keys", () => {
  let ctx: Awaited<ReturnType<typeof createTestApp>>;
  let token: string;
  let board: Awaited<ReturnType<typeof createServerWithDevice>>;
  let n = 0;

  before(async () => {
    ctx = await createTestApp();
    token = await registerUser(ctx.app, "alice");
  });
  after(async () => {
    await ctx.app.close();
    await ctx.db.close();
  });
  beforeEach(async () => {
    board = await createServerWithDevice(ctx.app, token, { server: `Shop ${++n}` });
  });

  /** A connection opened with `key`, without a network in between. */
  async function connect(route: string, key: string, mode: "device" | "server" = "device") {
    const frames: any[] = [];
    const state = newSession();
    let closed: number | null = null;
    const socket: BoardSocket = { isOpen: () => closed === null, send: (text) => void frames.push(JSON.parse(text)), close: (code) => void (closed ??= code) };
    const errors: unknown[] = [];
    const deps = { db: ctx.db, chain: ctx.chain, worker: ctx.worker, ws: ctx.ws, log: { error: (details: unknown) => void errors.push(details) } };
    const say = async (frame: object) => {
      frames.length = 0;
      await onBoardMessage(JSON.stringify(frame), socket, state, deps);
      return frames[0];
    };
    const { challenge } = await say({ t: "AUTH_HELLO", route, mode });
    const answer = await say({ t: "AUTH_VERIFY", sig: crypto.createHmac("sha256", key).update(`${challenge}.${route}`).digest("hex") });
    return { say, deps, errors, answer, state, closed: () => closed };
  }
  const event = (route?: string) => ({ t: "SIGN_EVENT", value: "1", ...(route && { route }) });

  it("ends the connections of a board when its secret changes", async () => {
    const { route, id } = board.device;
    const mine = await connect(route, board.deviceSecret);
    assert.equal(mine.answer.t, "AUTH_OK");
    assert.equal((await mine.say(event())).status, "QUEUED");
    const bridge = await connect(route.split("/").slice(0, 2).join("/"), board.serverKey, "server");

    const { body } = await api(ctx.app, "POST", `/v1/devices/${id}/rotate-secret`, { token });
    assert.deepEqual([mine.closed(), bridge.closed()], [4003, null]);
    assert.equal((await connect(route, board.deviceSecret)).answer.t, "ERR");
    assert.equal((await connect(route, body.deviceSecret)).answer.t, "AUTH_OK");
    assert.equal((await bridge.say(event(route))).status, "QUEUED");
  });

  it("ends every connection of a project when its Server Key changes", async () => {
    const { route } = board.device;
    const project = route.split("/").slice(0, 2).join("/");
    const open = [await connect(project, board.serverKey, "server"), await connect(route, board.serverKey)];
    const other = await createServerWithDevice(ctx.app, token, { server: `Shop ${n}0` });
    const neighbour = await connect(other.device.route, other.deviceSecret);
    await api(ctx.app, "POST", `/v1/servers/${board.server.slug}/rotate-key`, { token });
    assert.deepEqual([...open, neighbour].map((c) => c.closed()), [4003, 4003, null]);
  });

  it("does not obey a connection whose key changed somewhere else", async () => {
    const mine = await connect(board.device.route, board.deviceSecret);
    await ctx.db.query("UPDATE devices SET device_secret_hash = 'another' WHERE id = $1", [board.device.id]);
    await mine.say(event());
    assert.equal(mine.closed(), 4003);
    const { rows } = await ctx.db.query("SELECT 1 FROM events WHERE device_ref = $1", [board.device.id]);
    assert.equal(rows.length, 0);
  });

  it("keeps the details of its own failures in the log", async () => {
    const mine = await connect(board.device.route, board.deviceSecret);
    mine.deps.db = { query: async () => { throw new Error("connect ECONNREFUSED db.internal:5432"); } } as unknown as typeof ctx.db;
    for (const frame of [event(), { t: "ACK", id: "x" }, { t: "ASK", id: "q", ask: "balance" }]) {
      const { error } = await mine.say(frame);
      assert.ok(error && !error.includes("db.internal"), error);
    }
    assert.equal(mine.errors.length, 3);
  });

  it("lets an API key stop a board and lower its limit, not the other way around", async () => {
    const { apiKey } = (await api(ctx.app, "POST", `/v1/servers/${board.server.slug}/api-keys`, { token, body: { name: "erp" } })).body;
    const set = async (path: string, body: object, who = apiKey) => (await api(ctx.app, "POST", `/v1/devices/${board.device.id}/${path}`, { token: who, body })).status;
    assert.deepEqual([await set("policy", { maxDailyTx: 10 }), await set("policy", { maxDailyTx: 11 }), await set("policy", { dailyLimitEnabled: false })], [200, 403, 403]);
    assert.deepEqual([await set("kill", { isActive: false }), await set("kill", { isActive: true }), await set("kill", {})], [200, 403, 403]);
    assert.deepEqual([await set("kill", { isActive: true }, token), await set("policy", { maxDailyTx: 50 }, token)], [200, 200]);
  });

  it("does not let an API key undo what the owner changes at that same moment", async () => {
    const { apiKey } = (await api(ctx.app, "POST", `/v1/servers/${board.server.slug}/api-keys`, { token, body: { name: "erp" } })).body;
    // The owner acts between the moment in which the request of the key reads the board and the one in which it writes.
    const meanwhile = async (change: string, path: string, body: object) => {
      const { query } = ctx.db;
      ctx.db.query = (async (sql: string, params?: unknown[]) => {
        if (/^UPDATE devices SET/.test(sql)) await query.call(ctx.db, `UPDATE devices SET ${change} WHERE id = $1`, [board.device.id]);
        return query.call(ctx.db, sql, params);
      }) as typeof query;
      try {
        return (await api(ctx.app, "POST", `/v1/devices/${board.device.id}/${path}`, { token: apiKey, body })).status;
      } finally {
        ctx.db.query = query;
      }
    };
    assert.equal(await meanwhile("is_active = false", "kill", { isActive: true }), 403);
    assert.equal(await meanwhile("max_daily_tx = 5", "policy", { maxDailyTx: 100 }), 403);
    assert.equal(await meanwhile("wallet_access = 'LINKED_ONLY', daily_spend_limit_wei = 7", "policy", { maxDailyTx: 4 }), 200);
    const { rows } = await ctx.db.query<Record<string, unknown>>("SELECT is_active, max_daily_tx, wallet_access, daily_spend_limit_wei::text AS spend FROM devices WHERE id = $1", [board.device.id]);
    assert.deepEqual({ ...rows[0] }, { is_active: false, max_daily_tx: 4, wallet_access: "LINKED_ONLY", spend: "7" });
  });

  it("does not repeat what a copied request asked for", async () => {
    const timestamp = Math.floor(Date.now() / 1000);
    const send = (body: object, at = timestamp) => hw(ctx.app, "POST", "/v1/hw/events", board.device.route, board.deviceSecret, body, { timestamp: at });
    const [first, copy, later] = [await send({ value: "5" }), await send({ value: "5" }), await send({ value: "5" }, timestamp + 1)];
    assert.deepEqual([first.status, copy.status, later.status], [202, 200, 202]);
    assert.deepEqual([copy.body.event_id === first.body.event_id, copy.body.cached, later.body.event_id === first.body.event_id], [true, true, false]);
  });
});
