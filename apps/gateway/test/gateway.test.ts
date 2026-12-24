import "./env.js";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { keccak256, toHex, type Hex } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { REGISTRY_TYPES, registryDomain, computeDeviceId } from "../src/chain/typedData.js";
import { REPO_ROOT } from "../src/config/files.js";
import { encodeValue } from "../src/modules/values.js";
import { api, createServerWithDevice, createTestApp, hw, registerUser } from "./helpers.js";

const vectors = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, "docs", "protocol-test-vectors.json"), "utf8"));

describe("protocol helpers", () => {
  it("reproduces the canonical test vectors", () => {
    const v = vectors.http_signed_request;
    assert.equal(crypto.createHmac("sha256", v.secret).update(v.canonical).digest("hex"), v.signature_hex);
    const e = vectors.edge_record_event;
    assert.equal(computeDeviceId(e.owner, e.route), e.device_id);
  });

  it("encodes decimal values losslessly", () => {
    assert.deepEqual(encodeValue("-3.25"), { text: "-3.25", scaled: -325n, decimals: 2 });
    assert.deepEqual(encodeValue("12"), { text: "12", scaled: 12n, decimals: 0 });
    assert.deepEqual(encodeValue("0.000000000000000001"), { text: "0.000000000000000001", scaled: 1n, decimals: 18 });
    assert.throws(() => encodeValue("1e5"));
    assert.throws(() => encodeValue("5,00"));
  });
});

describe("gateway (off-chain mode, real Postgres)", () => {
  let ctx: Awaited<ReturnType<typeof createTestApp>>;
  let token: string;
  let setup: Awaited<ReturnType<typeof createServerWithDevice>>;

  before(async () => {
    ctx = await createTestApp();
    token = await registerUser(ctx.app, "alice");
    setup = await createServerWithDevice(ctx.app, token);
  });
  after(async () => {
    await ctx.app.close();
    await ctx.db.close();
  });

  describe("accounts", () => {
    it("rejects weak passwords and duplicate usernames", async () => {
      assert.equal((await api(ctx.app, "POST", "/v1/auth/register", { body: { username: "bob", password: "1234" } })).status, 400);
      assert.equal((await api(ctx.app, "POST", "/v1/auth/register", { body: { username: "alice", password: "another-long-pass" } })).status, 409);
      const login = await api(ctx.app, "POST", "/v1/auth/login", { body: { username: "alice", password: "wrong-password" } });
      assert.equal(login.status, 401);
    });

    it("rejects forged session tokens", async () => {
      const [payload] = token.split(".");
      const forged = `${payload}.${Buffer.from("nope").toString("base64url")}`;
      assert.equal((await api(ctx.app, "GET", "/v1/auth/me", { token: forged })).status, 401);
      assert.equal((await api(ctx.app, "GET", "/v1/auth/me", { token })).status, 200);
    });

    it("only allows networks that are enabled on this gateway", async () => {
      const res = await api(ctx.app, "POST", "/v1/servers", { token, body: { name: "Mainnet try", chain: "arbitrum-one" } });
      assert.equal(res.status, 400);
      const health = await api(ctx.app, "GET", "/health");
      assert.deepEqual(health.body.enabledChains, ["arbitrum-sepolia"]);
      // What the dashboard draws its network switch from.
      assert.equal(health.body.chains["arbitrum-sepolia"].isTestnet, true);
      assert.equal(health.body.chains["arbitrum-one"].isTestnet, false);
    });
  });

  describe("multi-tenant isolation", () => {
    it("scopes API keys to one server and never exposes secrets to them", async () => {
      const key = await api(ctx.app, "POST", `/v1/servers/${setup.server.slug}/api-keys`, { token, body: { name: "erp" } });
      assert.equal(key.status, 201);
      const apiKey = key.body.apiKey as string;

      const other = await api(ctx.app, "POST", "/v1/servers", { token, body: { name: "Energy Plant" } });
      assert.equal((await api(ctx.app, "GET", `/v1/servers/${other.body.server.slug}`, { token: apiKey })).status, 403);
      assert.equal((await api(ctx.app, "POST", "/v1/servers", { token: apiKey, body: { name: "x" } })).status, 403);

      const view = await api(ctx.app, "GET", `/v1/servers/${setup.server.slug}`, { token: apiKey });
      assert.equal(view.status, 200);
      assert.equal(view.body.serverKey, undefined);
      assert.equal(view.body.devices[0].deviceSecret, undefined);

      const ownerView = await api(ctx.app, "GET", `/v1/servers/${setup.server.slug}`, { token });
      assert.equal(ownerView.body.serverKey, setup.serverKey);
    });

    it("hides other users' devices", async () => {
      const mallory = await registerUser(ctx.app, "mallory");
      assert.equal((await api(ctx.app, "GET", `/v1/devices/${setup.device.id}`, { token: mallory })).status, 404);
    });
  });

  describe("hardware ingestion", () => {
    const route = () => setup.device.route as string;

    it("accepts signed events, is idempotent per event_id and encodes values exactly", async () => {
      const body = { event_id: "evt_001", kind: "CASH_SALE", subject: "slot-1", value: "5.00", unit: "BOB", data: { pulses: 5 } };
      const first = await hw(ctx.app, "POST", "/v1/hw/events", route(), setup.deviceSecret, body);
      assert.equal(first.status, 202);
      assert.equal(first.body.status, "QUEUED");
      assert.equal(first.body.device_wallet, setup.device.device_wallet);

      const again = await hw(ctx.app, "POST", "/v1/hw/events", route(), setup.deviceSecret, body);
      assert.equal(again.status, 200);
      assert.equal(again.body.cached, true);

      const { rows } = await ctx.db.query<{ value_scaled: string; decimals: number; payload_hash: string }>(
        "SELECT value_scaled, decimals, payload_hash FROM events WHERE event_id = 'evt_001'"
      );
      assert.equal(rows.length, 1);
      assert.equal(rows[0]!.value_scaled, "500");
      assert.equal(rows[0]!.decimals, 2);
      assert.equal(rows[0]!.payload_hash, keccak256(toHex('{"pulses":5}')));
    });

    it("accepts the Server Key for any route of its server", async () => {
      const res = await hw(ctx.app, "POST", "/v1/hw/events", route(), setup.serverKey, { event_id: "evt_srv", value: "-3.25", unit: "C" });
      assert.equal(res.status, 202);
    });

    it("rejects bad signatures, stale timestamps and unknown routes without leaking which", async () => {
      const bad = await hw(ctx.app, "POST", "/v1/hw/events", route(), "sec_live_wrong", { value: "1" });
      assert.equal(bad.status, 401);
      const stale = await hw(ctx.app, "POST", "/v1/hw/events", route(), setup.deviceSecret, { value: "1" }, { timestamp: 1_000_000 });
      assert.equal(stale.status, 401);
      const unknown = await hw(ctx.app, "POST", "/v1/hw/events", "alice/nope/sp9", setup.deviceSecret, { value: "1" });
      assert.equal(unknown.status, 401);
      assert.equal(unknown.body.error, bad.body.error);
    });

    it("validates payloads", async () => {
      for (const body of [{ value: "1e3" }, { unit: "has space" }, { subject: "x".repeat(65) }, { kind: "MINT" }, { data_json: "{bad" }]) {
        const res = await hw(ctx.app, "POST", "/v1/hw/events", route(), setup.deviceSecret, body);
        assert.equal(res.status, 400, JSON.stringify(body));
      }
    });

    it("returns the device identity and the gateway clock", async () => {
      const id = await hw(ctx.app, "GET", "/v1/hw/identity", route(), setup.deviceSecret);
      assert.equal(id.status, 200);
      assert.equal(id.body.device_id, setup.device.device_id);
      assert.equal(id.body.chain_id, 421614);
      const time = await api(ctx.app, "GET", "/v1/hw/time");
      assert.ok(Math.abs(time.body.now - Date.now() / 1000) < 5);
      assert.ok(time.headers["x-electrorex-time"]);
    });

    it("signs queued events off-chain when no registry/relayer is configured", async () => {
      await ctx.worker.drain();
      const events = await api(ctx.app, "GET", `/v1/servers/${setup.server.slug}/events`, { token });
      const evt = events.body.events.find((e: { event_id: string }) => e.event_id === "evt_001");
      assert.equal(evt.status, "OFFCHAIN_SIGNED");
      assert.equal(evt.value, "5.00");
      assert.equal(evt.kind, "CASH_SALE");
      const { rows } = await ctx.db.query<{ signature: string }>("SELECT signature FROM events WHERE event_id = 'evt_001'");
      assert.match(rows[0]!.signature, /^0x[0-9a-f]{130}$/);
    });

    it("enforces the Kill Switch and the daily limit", async () => {
      const devId = setup.device.id;
      assert.equal((await api(ctx.app, "POST", `/v1/devices/${devId}/kill`, { token, body: { isActive: false } })).body.isActive, false);
      assert.equal((await hw(ctx.app, "POST", "/v1/hw/events", route(), setup.deviceSecret, { value: "1" })).status, 403);
      await api(ctx.app, "POST", `/v1/devices/${devId}/kill`, { token, body: { isActive: true } });

      await api(ctx.app, "POST", `/v1/devices/${devId}/policy`, { token, body: { dailyLimitEnabled: true, maxDailyTx: 2 } });
      assert.equal((await hw(ctx.app, "POST", "/v1/hw/events", route(), setup.deviceSecret, { value: "1" })).status, 429);
      await api(ctx.app, "POST", `/v1/devices/${devId}/policy`, { token, body: { maxDailyTx: 1000 } });
    });
  });

  describe("test events", () => {
    it("records one for the owner without making the device look online", async () => {
      const lab = await createServerWithDevice(ctx.app, token, { server: "Test Lab" });
      const url = `/v1/devices/${lab.device.id}/test-event`;
      const before = (await api(ctx.app, "GET", "/v1/overview", { token })).body.counts;

      const sent = await api(ctx.app, "POST", url, { token });
      assert.equal(sent.status, 202, JSON.stringify(sent.body));
      assert.equal(sent.body.status, "QUEUED");
      await ctx.worker.drain();

      const view = await api(ctx.app, "GET", `/v1/devices/${lab.device.id}`, { token });
      assert.equal(view.body.device.is_online, false);
      assert.equal(view.body.device.last_seen_at, null);
      assert.equal(view.body.events[0].subject, "test-event");
      assert.deepEqual(view.body.events[0].data, { test: true, source: "dashboard" });

      // Signed off-chain is not "confirmed on Arbitrum".
      const counts = (await api(ctx.app, "GET", "/v1/overview", { token })).body.counts;
      assert.equal(counts.eventsConfirmed, 0);
      assert.ok(counts.eventsSigned > before.eventsSigned);
    });

    it("is refused to API keys, other users, paused devices and devices that sign themselves", async () => {
      const lab = await createServerWithDevice(ctx.app, token, { server: "Refused Lab" });
      const url = `/v1/devices/${lab.device.id}/test-event`;
      const key = await api(ctx.app, "POST", `/v1/servers/${lab.server.slug}/api-keys`, { token, body: { name: "erp" } });
      assert.equal((await api(ctx.app, "POST", url, { token: key.body.apiKey })).status, 403);
      assert.equal((await api(ctx.app, "POST", url, { token: await registerUser(ctx.app, "eve") })).status, 404);
      await api(ctx.app, "POST", `/v1/devices/${lab.device.id}/kill`, { token, body: { isActive: false } });
      assert.equal((await api(ctx.app, "POST", url, { token })).status, 403);

      const edge = await api(ctx.app, "POST", `/v1/servers/${lab.server.slug}/devices`, {
        token,
        body: { name: "edge", signingMode: "EDGE_ECDSA", deviceWallet: privateKeyToAccount(generatePrivateKey()).address },
      });
      assert.equal((await api(ctx.app, "POST", `/v1/devices/${edge.body.device.id}/test-event`, { token })).status, 400);
    });
  });

  describe("edge devices (Level 2)", () => {
    it("accepts only events signed by the device key, with increasing nonces", async () => {
      const key = privateKeyToAccount(generatePrivateKey());
      const edge = await createServerWithDevice(ctx.app, token, {
        server: "Edge Lab",
        device: "sensor",
        body: { signingMode: "EDGE_ECDSA", deviceWallet: key.address },
      });
      assert.equal(edge.device.signing_mode, "EDGE_ECDSA");

      const dataJson = '{"sensor":"ds18b20"}';
      const deadline = Math.floor(Date.now() / 1000) + 3600;
      const sign = (signer: typeof key, nonce: number) =>
        signer.signTypedData({
          domain: registryDomain(421614, "0x0000000000000000000000000000000000000000"),
          types: REGISTRY_TYPES,
          primaryType: "RecordEvent",
          message: {
            deviceId: edge.device.device_id as Hex,
            kind: 1,
            subjectHash: keccak256(toHex("temperature")),
            value: -325n,
            decimals: 2,
            unit: "C",
            payloadHash: keccak256(toHex(dataJson)),
            nonce: BigInt(nonce),
            deadline: BigInt(deadline),
          },
        });
      const body = async (signer: typeof key, nonce: number, compact = false) => {
        const sig = await sign(signer, nonce);
        return { subject: "temperature", value: "-3.25", unit: "C", data_json: dataJson, nonce, deadline, signature: compact ? sig.slice(0, 130) : sig };
      };

      const ok = await hw(ctx.app, "POST", "/v1/hw/events", edge.device.route, edge.deviceSecret, await body(key, 1, true));
      assert.equal(ok.status, 202, JSON.stringify(ok.body));
      const replay = await hw(ctx.app, "POST", "/v1/hw/events", edge.device.route, edge.deviceSecret, await body(key, 1));
      assert.equal(replay.status, 400);
      const forged = await hw(ctx.app, "POST", "/v1/hw/events", edge.device.route, edge.deviceSecret, await body(privateKeyToAccount(generatePrivateKey()), 2));
      assert.equal(forged.status, 400);
      const missing = await hw(ctx.app, "POST", "/v1/hw/events", edge.device.route, edge.deviceSecret, { value: "1" });
      assert.equal(missing.status, 400);
    });
  });

  describe("commands", () => {
    it("delivers commands by polling and records the ACK once", async () => {
      const route = setup.device.route as string;
      const created = await api(ctx.app, "POST", `/v1/devices/${setup.device.id}/commands`, {
        token,
        body: { action: "DISPENSE", params: { slot: 1 }, ttlSeconds: 60 },
      });
      assert.equal(created.status, 201);
      const poll = await hw(ctx.app, "GET", "/v1/hw/commands/poll", route, setup.deviceSecret);
      assert.equal(poll.body.t, "CMD");
      assert.equal(poll.body.action, "DISPENSE");
      assert.deepEqual(poll.body.params, { slot: 1 });

      const ack = await hw(ctx.app, "POST", "/v1/hw/ack", route, setup.deviceSecret, { id: poll.body.id, status: "OK", data: { dispensed: true } });
      assert.equal(ack.body.status, "ACK_OK");
      const again = await hw(ctx.app, "POST", "/v1/hw/ack", route, setup.deviceSecret, { id: poll.body.id, status: "FAILED" });
      assert.equal(again.body.status, "ACK_OK");
      assert.equal((await hw(ctx.app, "GET", "/v1/hw/commands/poll", route, setup.deviceSecret)).body.t, "NOOP");
    });

    it("validates commands", async () => {
      for (const body of [{ action: "" }, { action: "X", params: [1] }, { action: "X", ttlSeconds: 5 }]) {
        assert.equal((await api(ctx.app, "POST", `/v1/devices/${setup.device.id}/commands`, { token, body })).status, 400);
      }
    });
  });

  describe("websocket", () => {
    it("authenticates with an HMAC challenge and rejects unauthenticated ACKs", async () => {
      const route = setup.device.route as string;
      const address = await ctx.app.listen({ port: 0, host: "127.0.0.1" });
      const ws = new WebSocket(`${address.replace("http", "ws")}/v1/connect`);
      await new Promise((resolve, reject) => {
        ws.onopen = resolve;
        ws.onerror = reject;
      });
      const frames: any[] = [];
      ws.onmessage = (m) => frames.push(JSON.parse(String(m.data)));
      const next = () =>
        new Promise<any>((resolve, reject) => {
          const started = Date.now();
          const take = () =>
            frames.length ? resolve(frames.shift()) : Date.now() - started > 3000 ? reject(new Error("no frame")) : setTimeout(take, 5);
          take();
        });

      // A frame whose type is not text is answered, and the server goes on.
      ws.send(JSON.stringify({ t: { toString: 1 } }));
      assert.equal((await next()).t, "ERR");

      ws.send(JSON.stringify({ t: "ACK", id: "cmd_x", status: "OK" }));
      assert.equal((await next()).t, "ERR");

      ws.send(JSON.stringify({ t: "AUTH_HELLO", route, mode: "device" }));
      const challenge = await next();
      assert.equal(challenge.t, "AUTH_CHALLENGE");
      ws.send(JSON.stringify({ t: "AUTH_VERIFY", sig: "00".repeat(32) }));
      assert.equal((await next()).t, "ERR");

      ws.send(JSON.stringify({ t: "AUTH_HELLO", route, mode: "device" }));
      const c2 = await next();
      const sig = crypto.createHmac("sha256", setup.deviceSecret).update(`${c2.challenge}.${route}`).digest("hex");
      ws.send(JSON.stringify({ t: "AUTH_VERIFY", sig }));
      const ok = await next();
      assert.equal(ok.t, "AUTH_OK");
      assert.equal(ok.device_id, setup.device.device_id);

      ws.send(JSON.stringify({ t: "SIGN_EVENT", event_id: "evt_ws_1", value: "1" }));
      const result = await next();
      assert.equal(result.t, "TX_RESULT");
      assert.equal(result.status, "QUEUED");
      const final = await next();
      assert.equal(final.t, "TX_RESULT");
      assert.equal(final.id, "evt_ws_1");
      assert.equal(final.status, "OFFCHAIN_SIGNED");

      ws.send(JSON.stringify({ t: "AUTH_HELLO", route, mode: "device" }));
      assert.equal((await next()).t, "ERR");
      ws.close();
    });
  });
});
