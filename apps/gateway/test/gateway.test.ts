import assert from "node:assert/strict";
import crypto from "node:crypto";
import { describe, it } from "node:test";
import { keccak256, toHex } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { buildGatewayApp } from "../src/app.js";
import { ArbitrumAdapter, REGISTRY_EIP712_TYPES } from "../src/chain/arbitrumAdapter.js";
import type { DbClient } from "../src/infra/db.js";

/**
 * Lightweight deterministic in-memory PostgreSQL stub covering gateway SQL queries
 * so unit/integration tests run offline without external database dependencies.
 */
class InMemoryDb implements DbClient {
  users: Array<Record<string, any>> = [];
  servers: Array<Record<string, any>> = [];
  apiKeys: Array<Record<string, any>> = [];
  devices: Array<Record<string, any>> = [];
  contracts: Array<Record<string, any>> = [];
  events: Array<Record<string, any>> = [];
  commands: Array<Record<string, any>> = [];
  webhooks: Array<Record<string, any>> = [];
  webhookLogs: Array<Record<string, any>> = [];

  async query<T = any>(
    rawSql: string,
    params: unknown[] = []
  ): Promise<{ rows: T[]; rowCount: number | null }> {
    const sql = rawSql.replace(/\s+/g, " ").trim();

    if (sql.startsWith("SELECT id FROM users WHERE username = $1")) {
      const rows = this.users.filter((u) => u.username === params[0]);
      return { rows: rows as T[], rowCount: rows.length };
    }
    if (sql.startsWith("INSERT INTO users")) {
      const user = { id: crypto.randomUUID(), username: params[0], password_hash: params[1] };
      this.users.push(user);
      return { rows: [{ id: user.id, username: user.username }] as T[], rowCount: 1 };
    }
    if (sql.startsWith("SELECT id, username, password_hash FROM users WHERE username = $1")) {
      const rows = this.users.filter((u) => u.username === params[0]);
      return { rows: rows as T[], rowCount: rows.length };
    }
    if (sql.startsWith("SELECT id, username FROM users WHERE id = $1")) {
      const rows = this.users.filter((u) => u.id === params[0]);
      return { rows: rows as T[], rowCount: rows.length };
    }

    if (sql.includes("FROM api_keys ak JOIN users u")) {
      const ak = this.apiKeys.find((k) => k.key_hash === params[0] && !k.revoked_at);
      if (!ak) return { rows: [] as T[], rowCount: 0 };
      const u = this.users.find((x) => x.id === ak.user_id)!;
      const s = this.servers.find((x) => x.id === ak.server_id)!;
      return {
        rows: [
          {
            user_id: ak.user_id,
            server_id: ak.server_id,
            server_slug: s.slug,
            username: u.username,
          },
        ] as T[],
        rowCount: 1,
      };
    }
    if (sql.startsWith("UPDATE api_keys SET last_used_at")) {
      return { rows: [] as T[], rowCount: 1 };
    }

    if (sql.startsWith("SELECT COUNT(*) AS cnt FROM servers")) {
      const cnt = sql.includes("WHERE id = $1")
        ? this.servers.filter((s) => s.id === params[0]).length
        : this.servers.filter((s) => s.user_id === params[0]).length;
      return { rows: [{ cnt: String(cnt) }] as T[], rowCount: 1 };
    }
    if (sql.startsWith("SELECT COUNT(*) AS total, COUNT(*) FILTER (WHERE is_online = true) AS online FROM devices WHERE")) {
      const list = sql.includes("server_id = $1")
        ? this.devices.filter((d) => d.server_id === params[0])
        : this.devices.filter((d) => d.user_id === params[0]);
      return {
        rows: [{ total: String(list.length), online: String(list.filter((d) => d.is_online).length) }] as T[],
        rowCount: 1,
      };
    }
    if (sql.includes("FROM events WHERE") && sql.includes("FILTER (WHERE status IN")) {
      const list = sql.includes("server_id = $1")
        ? this.events.filter((e) => e.server_id === params[0])
        : this.events.filter((e) => e.user_id === params[0]);
      return {
        rows: [
          {
            total: String(list.length),
            confirmed: String(
              list.filter((e) => e.status === "TX_CONFIRMED" || e.status === "OFFCHAIN_SIGNED").length
            ),
            queued: String(list.filter((e) => e.status === "QUEUED").length),
            failed: String(list.filter((e) => e.status === "FAILED").length),
          },
        ] as T[],
        rowCount: 1,
      };
    }
    if (sql.startsWith("SELECT COUNT(*) AS cnt FROM server_contracts")) {
      const list = sql.includes("server_id = $1")
        ? this.contracts.filter((c) => c.server_id === params[0] && c.is_active)
        : this.contracts.filter((c) => c.user_id === params[0] && c.is_active);
      return { rows: [{ cnt: String(list.length) }] as T[], rowCount: 1 };
    }
    if (sql.startsWith("SELECT COUNT(*) AS cnt FROM api_keys")) {
      const list = sql.includes("server_id = $1")
        ? this.apiKeys.filter((k) => k.server_id === params[0] && !k.revoked_at)
        : this.apiKeys.filter((k) => k.user_id === params[0] && !k.revoked_at);
      return { rows: [{ cnt: String(list.length) }] as T[], rowCount: 1 };
    }

    if (sql.startsWith("SELECT slug FROM servers WHERE user_id = $1")) {
      return { rows: this.servers.filter((s) => s.user_id === params[0]) as T[], rowCount: 1 };
    }
    if (sql.startsWith("SELECT id FROM servers WHERE user_id = $1 AND slug = $2")) {
      const rows = this.servers.filter((s) => s.user_id === params[0] && s.slug === params[1]);
      return { rows: rows as T[], rowCount: rows.length };
    }
    if (sql.startsWith("INSERT INTO servers")) {
      const srv = {
        id: crypto.randomUUID(),
        user_id: params[0],
        slug: params[1],
        name: params[2],
        chain: params[3],
        chain_id: params[4],
        server_key_hash: params[5],
        encrypted_server_key: params[6],
        is_active: true,
        created_at: new Date().toISOString(),
      };
      this.servers.push(srv);
      return { rows: [srv] as T[], rowCount: 1 };
    }
    if (sql.startsWith("SELECT s.id, s.slug, s.name, s.chain")) {
      const list = sql.includes("WHERE s.id = $1")
        ? this.servers.filter((s) => s.id === params[0])
        : this.servers.filter((s) => s.user_id === params[0]);
      const rows = list.map((s) => ({
        ...s,
        device_count: this.devices.filter((d) => d.server_id === s.id).length,
        online_count: this.devices.filter((d) => d.server_id === s.id && d.is_online).length,
      }));
      return { rows: rows as T[], rowCount: rows.length };
    }
    if (sql.startsWith("SELECT * FROM servers WHERE user_id = $1 AND slug = $2")) {
      const rows = this.servers.filter((s) => s.user_id === params[0] && s.slug === params[1]);
      return { rows: rows as T[], rowCount: rows.length };
    }

    if (sql.startsWith("SELECT slug FROM devices WHERE server_id = $1")) {
      return { rows: this.devices.filter((d) => d.server_id === params[0]) as T[], rowCount: 1 };
    }
    if (sql.startsWith("SELECT id FROM devices WHERE route = $1")) {
      const rows = this.devices.filter((d) => d.route === params[0]);
      return { rows: rows as T[], rowCount: rows.length };
    }
    if (sql.startsWith("INSERT INTO devices")) {
      const dev = {
        id: crypto.randomUUID(),
        user_id: params[0],
        server_id: params[1],
        slug: params[2],
        name: params[3],
        route: params[4],
        chip_type: params[5],
        chain: params[6],
        signing_mode: params[7],
        device_wallet: params[8],
        encrypted_secret_key: params[9],
        device_secret_hash: params[10],
        encrypted_device_secret: params[11],
        owner_address: params[12],
        onchain_registered: false,
        is_active: true,
        is_online: false,
        last_seen_at: null,
        last_nonce: 0,
        daily_limit_enabled: false,
        max_daily_tx: 100,
        created_at: new Date().toISOString(),
      };
      this.devices.push(dev);
      return { rows: [dev] as T[], rowCount: 1 };
    }
    if (sql.includes("FROM devices WHERE server_id = $1 ORDER BY")) {
      const rows = this.devices.filter((d) => d.server_id === params[0]);
      return { rows: rows as T[], rowCount: rows.length };
    }
    if (sql.includes("FROM devices d JOIN servers s ON s.id = d.server_id WHERE d.route = $1")) {
      const d = this.devices.find((x) => x.route === params[0]);
      if (!d) return { rows: [] as T[], rowCount: 0 };
      const s = this.servers.find((x) => x.id === d.server_id)!;
      return {
        rows: [
          {
            ...d,
            server_slug: s.slug,
            server_name: s.name,
            server_is_active: s.is_active,
            server_key_hash: s.server_key_hash,
          },
        ] as T[],
        rowCount: 1,
      };
    }
    if (sql.includes("FROM devices d JOIN servers s ON s.id = d.server_id WHERE d.id = $1 AND d.user_id = $2")) {
      const d = this.devices.find((x) => x.id === params[0] && x.user_id === params[1]);
      if (!d) return { rows: [] as T[], rowCount: 0 };
      const s = this.servers.find((x) => x.id === d.server_id)!;
      return {
        rows: [
          {
            ...d,
            server_slug: s.slug,
            server_name: s.name,
            encrypted_server_key: s.encrypted_server_key,
          },
        ] as T[],
        rowCount: 1,
      };
    }

    if (sql.startsWith("UPDATE devices SET is_active = $1 WHERE id = $2")) {
      const d = this.devices.find((x) => x.id === params[1]);
      if (d) d.is_active = params[0];
      return { rows: [] as T[], rowCount: 1 };
    }
    if (sql.startsWith("UPDATE devices SET daily_limit_enabled = $1, max_daily_tx = $2 WHERE id = $3")) {
      const d = this.devices.find((x) => x.id === params[2]);
      if (d) {
        d.daily_limit_enabled = params[0];
        d.max_daily_tx = params[1];
      }
      return { rows: [] as T[], rowCount: 1 };
    }
    if (sql.startsWith("UPDATE devices SET last_nonce = last_nonce + 1")) {
      const d = this.devices.find((x) => x.id === params[0]);
      if (!d) return { rows: [] as T[], rowCount: 0 };
      d.last_nonce = Number(d.last_nonce) + 1;
      d.is_online = true;
      return { rows: [{ last_nonce: String(d.last_nonce) }] as T[], rowCount: 1 };
    }
    if (sql.startsWith("UPDATE devices SET last_nonce = $2")) {
      const d = this.devices.find((x) => x.id === params[0] && Number(x.last_nonce) < Number(params[1]));
      if (!d) return { rows: [] as T[], rowCount: 0 };
      d.last_nonce = Number(params[1]);
      d.is_online = true;
      return { rows: [{ last_nonce: String(d.last_nonce) }] as T[], rowCount: 1 };
    }
    if (sql.startsWith("UPDATE devices SET is_online = true")) {
      const d = this.devices.find((x) => x.id === params[0]);
      if (d) d.is_online = true;
      return { rows: [] as T[], rowCount: 1 };
    }

    if (sql.startsWith("INSERT INTO server_contracts")) {
      const existing = this.contracts.find(
        (c) => c.server_id === params[1] && c.contract_address === params[4]
      );
      if (existing) {
        existing.name = params[2];
        existing.abi_json = JSON.parse(String(params[5]));
        existing.allowed_functions = params[6];
        existing.is_active = true;
        return { rows: [existing] as T[], rowCount: 1 };
      }
      const c = {
        id: crypto.randomUUID(),
        user_id: params[0],
        server_id: params[1],
        name: params[2],
        chain: params[3],
        contract_address: params[4],
        abi_json: JSON.parse(String(params[5])),
        allowed_functions: params[6],
        is_active: true,
        created_at: new Date().toISOString(),
      };
      this.contracts.push(c);
      return { rows: [c] as T[], rowCount: 1 };
    }
    if (sql.startsWith("SELECT allowed_functions, is_active FROM server_contracts")) {
      const rows = this.contracts.filter(
        (c) => c.server_id === params[0] && c.contract_address.toLowerCase() === String(params[1]).toLowerCase()
      );
      return { rows: rows as T[], rowCount: rows.length };
    }
    if (sql.startsWith("SELECT abi_json FROM server_contracts")) {
      const rows = this.contracts.filter(
        (c) => c.server_id === params[0] && c.contract_address.toLowerCase() === String(params[1]).toLowerCase()
      );
      return { rows: rows as T[], rowCount: rows.length };
    }
    if (sql.includes("FROM server_contracts WHERE server_id = $1")) {
      const rows = this.contracts.filter((c) => c.server_id === params[0]);
      return { rows: rows as T[], rowCount: rows.length };
    }

    if (sql.startsWith("INSERT INTO api_keys")) {
      const k = {
        id: crypto.randomUUID(),
        user_id: params[0],
        server_id: params[1],
        name: params[2],
        key_prefix: params[3],
        key_hash: params[4],
        revoked_at: null,
        created_at: new Date().toISOString(),
      };
      this.apiKeys.push(k);
      return { rows: [k] as T[], rowCount: 1 };
    }
    if (sql.includes("FROM api_keys WHERE server_id = $1")) {
      const rows = this.apiKeys.filter((k) => k.server_id === params[0]);
      return { rows: rows as T[], rowCount: rows.length };
    }
    if (sql.includes("FROM webhooks WHERE server_id = $1 AND is_active = true")) {
      const rows = this.webhooks.filter((w) => w.server_id === params[0] && w.is_active);
      return { rows: rows as T[], rowCount: rows.length };
    }
    if (sql.includes("FROM webhooks WHERE server_id = $1")) {
      const rows = this.webhooks.filter((w) => w.server_id === params[0]);
      return { rows: rows as T[], rowCount: rows.length };
    }
    if (sql.includes("FROM webhook_logs WHERE server_id = $1")) {
      const rows = this.webhookLogs.filter((l) => l.server_id === params[0]);
      return { rows: rows as T[], rowCount: rows.length };
    }

    if (sql.startsWith("SELECT event_id, route, chain, device_wallet, tx_hash, explorer_url, status FROM events WHERE route = $1 AND event_id = $2")) {
      const rows = this.events.filter((e) => e.route === params[0] && e.event_id === params[1]);
      return { rows: rows as T[], rowCount: rows.length };
    }
    if (sql.startsWith("SELECT COUNT(*)::text AS cnt FROM events WHERE device_id = $1")) {
      const cnt = this.events.filter((e) => e.device_id === params[0]).length;
      return { rows: [{ cnt: String(cnt) }] as T[], rowCount: 1 };
    }
    if (sql.startsWith("INSERT INTO events")) {
      const dup = this.events.find((e) => e.route === params[4] && e.event_id === params[3]);
      if (dup) return { rows: [] as T[], rowCount: 0 };
      const ev = {
        id: crypto.randomUUID(),
        user_id: params[0],
        server_id: params[1],
        device_id: params[2],
        event_id: params[3],
        route: params[4],
        server_slug: params[5],
        device_slug: params[6],
        device_wallet: params[7],
        chain: params[8],
        action: params[9],
        event_type: params[10],
        sku: params[11],
        amount: params[12],
        amount_text: params[13],
        currency: params[14],
        contract_target: params[15],
        function_name: params[16],
        eip712_signature: params[17],
        payload_hash: params[18],
        nonce: params[19],
        payload: JSON.parse(String(params[20])),
        status: "QUEUED",
        tx_hash: null,
        explorer_url: null,
        attempts: 0,
        error_message: null,
        created_at: new Date().toISOString(),
        confirmed_at: null,
      };
      this.events.push(ev);
      return { rows: [{ id: ev.id }] as T[], rowCount: 1 };
    }
    if (sql.includes("FROM events e JOIN devices d ON d.id = e.device_id WHERE e.id = $1")) {
      const ev = this.events.find((e) => e.id === params[0]);
      if (!ev) return { rows: [] as T[], rowCount: 0 };
      const d = this.devices.find((x) => x.id === ev.device_id)!;
      return {
        rows: [
          {
            ...ev,
            signing_mode: d.signing_mode,
            encrypted_secret_key: d.encrypted_secret_key,
            owner_address: d.owner_address,
            onchain_registered: d.onchain_registered,
          },
        ] as T[],
        rowCount: 1,
      };
    }
    if (sql.startsWith("SELECT e.id FROM events e WHERE e.status = 'QUEUED'")) {
      const queued = this.events.filter((e) => {
        if (e.status !== "QUEUED") return false;
        const hasEarlier = this.events.some(
          (prev) =>
            prev.device_id === e.device_id &&
            prev.status === "QUEUED" &&
            Number(prev.nonce) < Number(e.nonce)
        );
        return !hasEarlier;
      });
      return { rows: queued.slice(0, 1).map((e) => ({ id: e.id })) as T[], rowCount: queued.length };
    }
    if (sql.startsWith("UPDATE events SET status = $1, tx_hash = $2")) {
      const ev = this.events.find((e) => e.id === params[4]);
      if (ev) {
        ev.status = params[0];
        ev.tx_hash = params[1];
        ev.explorer_url = params[2];
        ev.eip712_signature = params[3];
        ev.confirmed_at = new Date().toISOString();
      }
      return { rows: [] as T[], rowCount: 1 };
    }
    if (sql.startsWith("UPDATE events SET status = 'FAILED'")) {
      const ev = this.events.find((e) => e.id === params[1]);
      if (ev) {
        ev.status = "FAILED";
        ev.error_message = params[0];
      }
      return { rows: [] as T[], rowCount: 1 };
    }
    if (sql.includes("FROM events WHERE")) {
      let list = [...this.events];
      if (sql.includes("server_id = $1")) list = list.filter((e) => e.server_id === params[0]);
      else if (sql.includes("device_id = $1")) list = list.filter((e) => e.device_id === params[0]);
      else if (sql.includes("user_id = $1")) list = list.filter((e) => e.user_id === params[0]);
      return { rows: list.reverse() as T[], rowCount: list.length };
    }

    if (sql.startsWith("INSERT INTO pending_commands")) {
      const cmd = {
        id: params[0],
        user_id: params[1],
        server_id: params[2],
        device_id: params[3],
        route: params[4],
        action: params[5],
        sku: params[6],
        slot: params[7],
        paid_amount: params[8],
        currency: params[9],
        tx_hash: params[10],
        metadata: JSON.parse(String(params[11])),
        status: "PENDING",
        expires_at: params[12],
        created_at: new Date().toISOString(),
      };
      this.commands.push(cmd);
      return { rows: [cmd] as T[], rowCount: 1 };
    }
    if (sql.startsWith("UPDATE pending_commands SET status = 'EXPIRED'")) {
      return { rows: [] as T[], rowCount: 0 };
    }
    if (sql.includes("FROM pending_commands WHERE route = $1 AND status = 'PENDING'")) {
      const rows = this.commands.filter((c) => c.route === params[0] && c.status === "PENDING");
      return { rows: rows.slice(0, 1) as T[], rowCount: rows.length };
    }
    if (sql.startsWith("UPDATE pending_commands SET status = $1, ack_payload = $2")) {
      const cmd = this.commands.find((c) => c.id === params[2] && c.route === params[3]);
      if (cmd) {
        cmd.status = params[0];
        cmd.ack_payload = JSON.parse(String(params[1]));
      }
      return { rows: [] as T[], rowCount: 1 };
    }
    if (sql.includes("FROM pending_commands WHERE device_id = $1")) {
      const rows = this.commands.filter((c) => c.device_id === params[0]);
      return { rows: rows as T[], rowCount: rows.length };
    }

    return { rows: [] as T[], rowCount: 0 };
  }
}

describe("Electrorex Gateway v2 (Arbitrum Modular API)", () => {
  it("isolates multi-tenant servers, generates $0 EVM wallets, enforces idempotency, EDGE_ECDSA, contracts & CMD/ACK", async () => {
    const db = new InMemoryDb();
    const adapter = new ArbitrumAdapter();
    const { app, worker } = await buildGatewayApp({ db, chain: adapter });

    // 1. Health reports Arbitrum networks
    const healthRes = await app.inject({ method: "GET", url: "/health" });
    assert.equal(healthRes.statusCode, 200);
    const health = healthRes.json();
    assert.equal(health.defaultChain, "arbitrum-sepolia");
    assert.equal(health.chains["arbitrum-one"].chainId, 42161);

    // 2. Register company user
    const regRes = await app.inject({
      method: "POST",
      url: "/v1/auth/register",
      payload: { username: "electrolab", password: "secret-password" },
    });
    assert.equal(regRes.statusCode, 201);
    const { token: jwt } = regRes.json();

    // 3. Create 2 isolated Servers (Client A on arbitrum-sepolia, Client B on arbitrum-one)
    const srvARes = await app.inject({
      method: "POST",
      url: "/v1/servers",
      headers: { authorization: `Bearer ${jwt}` },
      payload: { name: "Maquinas Norte", chain: "arbitrum-sepolia" },
    });
    assert.equal(srvARes.statusCode, 201);
    const srvA = srvARes.json();
    assert.equal(srvA.server.chain, "arbitrum-sepolia");

    const srvBRes = await app.inject({
      method: "POST",
      url: "/v1/servers",
      headers: { authorization: `Bearer ${jwt}` },
      payload: { name: "Planta Energia", chain: "arbitrum-one" },
    });
    assert.equal(srvBRes.statusCode, 201);
    const srvB = srvBRes.json();
    assert.equal(srvB.server.chain, "arbitrum-one");

    // 4. Scoped API Key on Server A cannot access Server B
    const keyRes = await app.inject({
      method: "POST",
      url: `/v1/servers/${srvA.server.slug}/api-keys`,
      headers: { authorization: `Bearer ${jwt}` },
      payload: { name: "ERP Norte" },
    });
    assert.equal(keyRes.statusCode, 201);
    const apiKeyA = keyRes.json().apiKey;

    const forbiddenB = await app.inject({
      method: "GET",
      url: `/v1/servers/${srvB.server.slug}/events`,
      headers: { authorization: `Bearer ${apiKeyA}` },
    });
    assert.equal(forbiddenB.statusCode, 403);

    // 5. Create SP1 (CUSTODIAL_HMAC for ESP8266) at $0 gas
    const sp1Res = await app.inject({
      method: "POST",
      url: `/v1/servers/${srvA.server.slug}/devices`,
      headers: { authorization: `Bearer ${jwt}` },
      payload: { name: "Expendedora 1", chipType: "ESP8266" },
    });
    assert.equal(sp1Res.statusCode, 201);
    const sp1 = sp1Res.json();
    assert.match(sp1.device.device_wallet, /^0x[a-fA-F0-9]{40}$/);
    assert.equal(sp1.gasSpent, "0 ETH");

    // 6. Hardware ingests event using shared Server Key -> returns 202 QUEUED immediately
    const hwRes = await app.inject({
      method: "POST",
      url: "/v1/hw/events",
      headers: { "x-electrorex-secret": srvA.serverKey },
      payload: {
        route: sp1.device.route,
        event_id: "coin_001",
        kind: "CASH_SALE",
        subject: "slot-1",
        value: "5.00",
        unit: "BOB",
        data: { pulses: 5 },
      },
    });
    assert.equal(hwRes.statusCode, 202);
    assert.equal(hwRes.json().status, "QUEUED");

    // Worker signs EIP-712 cleanly (OFFCHAIN_SIGNED when RPC/contract env not configured)
    await worker.drainOnce();

    // Idempotent retry returns cached processed state
    const retryRes = await app.inject({
      method: "POST",
      url: "/v1/hw/events",
      headers: { "x-electrorex-secret": srvA.serverKey },
      payload: {
        route: sp1.device.route,
        event_id: "coin_001",
        kind: "CASH_SALE",
        subject: "slot-1",
        value: "5.00",
        unit: "BOB",
      },
    });
    assert.equal(retryRes.statusCode, 200);
    assert.equal(retryRes.json().cached, true);
    assert.equal(retryRes.json().status, "OFFCHAIN_SIGNED");

    // 7. Create SP2 in EDGE_ECDSA mode (ESP32 signs directly with its own secp256k1 key)
    const edgeAccount = privateKeyToAccount(generatePrivateKey());
    const sp2Res = await app.inject({
      method: "POST",
      url: `/v1/servers/${srvB.server.slug}/devices`,
      headers: { authorization: `Bearer ${jwt}` },
      payload: {
        name: "Medidor Solar",
        chipType: "ESP32",
        signingMode: "EDGE_ECDSA",
        deviceWallet: edgeAccount.address,
      },
    });
    assert.equal(sp2Res.statusCode, 201);
    const sp2 = sp2Res.json();

    const edgePayload = { kwh: 12.5 };
    const fullCanonical = {
      sp: sp2.device.slug,
      action: "RECORD_DATA",
      subject: "solar-meter",
      amount: "12.50",
      unit: "kWh",
      contractTarget: null,
      functionName: null,
      args: null,
      data: edgePayload,
    };
    const payloadHash = keccak256(toHex(JSON.stringify(fullCanonical)));
    const deadline = Math.floor(Date.now() / 1000) + 600;
    const edgeSig = await edgeAccount.signTypedData({
      domain: adapter.getEip712Domain("arbitrum-one"),
      types: REGISTRY_EIP712_TYPES,
      primaryType: "RecordEvent",
      message: {
        routeHash: keccak256(toHex(sp2.device.route)),
        kind: 1,
        subjectHash: keccak256(toHex("solar-meter")),
        numericValue: 1250n,
        unit: "kWh",
        payloadHash,
        nonce: 1n,
        deadline: BigInt(deadline),
      },
    });

    const edgeRes = await app.inject({
      method: "POST",
      url: "/v1/hw/events",
      headers: { "x-electrorex-secret": sp2.deviceSecret },
      payload: {
        route: sp2.device.route,
        event_id: "solar_001",
        subject: "solar-meter",
        value: "12.50",
        unit: "kWh",
        data: edgePayload,
        nonce: 1,
        deadline,
        signature: edgeSig,
        sync: true,
      },
    });
    assert.equal(edgeRes.statusCode, 200);
    assert.equal(edgeRes.json().status, "OFFCHAIN_SIGNED");

    // 8. Register client Arbitrum contract & verify whitelist for CALL_CONTRACT
    const targetAddr = "0x1111111111111111111111111111111111111111";
    const regContract = await app.inject({
      method: "POST",
      url: `/v1/servers/${srvA.server.slug}/contracts`,
      headers: { authorization: `Bearer ${jwt}` },
      payload: {
        name: "Inventario Maquinas",
        contractAddress: targetAddr,
        allowedFunctions: ["recordSale"],
        abi: [
          {
            type: "function",
            name: "recordSale",
            inputs: [{ name: "sku", type: "string" }],
            outputs: [],
            stateMutability: "nonpayable",
          },
        ],
      },
    });
    assert.equal(regContract.statusCode, 201);

    const badIntent = await app.inject({
      method: "POST",
      url: "/v1/hw/intents",
      headers: { "x-electrorex-secret": srvA.serverKey },
      payload: {
        route: sp1.device.route,
        event_id: "int_bad",
        contract_target: targetAddr,
        function_name: "unauthorizedDrain",
        args: ["slot-1"],
      },
    });
    assert.equal(badIntent.statusCode, 400);

    const goodIntent = await app.inject({
      method: "POST",
      url: "/v1/hw/intents",
      headers: { "x-electrorex-secret": srvA.serverKey },
      payload: {
        route: sp1.device.route,
        event_id: "int_ok",
        contract_target: targetAddr,
        function_name: "recordSale",
        args: ["slot-1"],
        sync: true,
      },
    });
    assert.equal(goodIntent.statusCode, 200);
    assert.equal(goodIntent.json().status, "OFFCHAIN_SIGNED");

    // 9. Bidirectional CMD -> POLL -> ACK
    const cmdRes = await app.inject({
      method: "POST",
      url: `/v1/devices/${sp1.device.id}/commands`,
      headers: { authorization: `Bearer ${apiKeyA}` },
      payload: { action: "DISPENSE", sku: "bebida-1", slot: 2, ttlSeconds: 120 },
    });
    assert.equal(cmdRes.statusCode, 201);
    const cmdId = cmdRes.json().command.id;

    const pollRes = await app.inject({
      method: "GET",
      url: `/v1/hw/commands/poll?route=${encodeURIComponent(sp1.device.route)}`,
      headers: { "x-electrorex-secret": srvA.serverKey },
    });
    assert.equal(pollRes.statusCode, 200);
    assert.equal(pollRes.json().t, "CMD");
    assert.equal(pollRes.json().id, cmdId);

    const ackRes = await app.inject({
      method: "POST",
      url: "/v1/hw/ack",
      headers: { "x-electrorex-secret": srvA.serverKey },
      payload: { id: cmdId, route: sp1.device.route, status: "OK" },
    });
    assert.equal(ackRes.statusCode, 200);
    assert.equal(ackRes.json().status, "ACK_OK");

    // 10. Kill Switch blocks further events
    await app.inject({
      method: "POST",
      url: `/v1/devices/${sp1.device.id}/kill`,
      headers: { authorization: `Bearer ${jwt}` },
      payload: { isActive: false },
    });
    const killedRes = await app.inject({
      method: "POST",
      url: "/v1/hw/events",
      headers: { "x-electrorex-secret": srvA.serverKey },
      payload: { route: sp1.device.route, event_id: "after_kill", subject: "x" },
    });
    assert.equal(killedRes.statusCode, 401);

    await app.close();
  });
});
