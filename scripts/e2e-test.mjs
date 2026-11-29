import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import http from "node:http";
import { ElectrorexClient } from "../packages/sdk-ts/dist/index.js";

const BASE = process.env.GATEWAY_URL ?? "http://127.0.0.1:4000";
const SOLANA_RPC = process.env.SOLANA_RPC_URL ?? "https://api.devnet.solana.com";

async function req(path, opts = {}, token = null) {
  const res = await fetch(`${BASE}${path}`, {
    ...opts,
    headers: {
      ...(opts.body ? { "Content-Type": "application/json" } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(opts.headers ?? {}),
    },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(`${path} failed (${res.status}): ${JSON.stringify(data)}`);
    err.status = res.status;
    throw err;
  }
  return data;
}

async function waitForDevnetSignature(txHash) {
  for (let i = 0; i < 15; i++) {
    const res = await fetch(SOLANA_RPC, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "getTransaction",
        params: [
          txHash,
          { encoding: "jsonParsed", commitment: "confirmed", maxSupportedTransactionVersion: 0 },
        ],
      }),
    });
    const json = await res.json();
    if (json?.result) return json.result;
    await new Promise((r) => setTimeout(r, 1000));
  }
  throw new Error(`Transaction ${txHash} not visible on Solana Devnet RPC in time`);
}

function startWebhookCollector() {
  const received = [];
  const server = http.createServer((request, response) => {
    let raw = "";
    request.on("data", (c) => {
      raw += c;
    });
    request.on("end", () => {
      received.push({
        sig: String(request.headers["x-electrorex-signature"] ?? ""),
        raw,
        json: JSON.parse(raw),
      });
      response.writeHead(200, { "Content-Type": "application/json" });
      response.end(JSON.stringify({ ok: true }));
    });
  });
  return { server, received };
}

async function run() {
  const hookA = startWebhookCollector();
  const hookB = startWebhookCollector();
  await Promise.all([
    new Promise((r) => hookA.server.listen(0, "127.0.0.1", r)),
    new Promise((r) => hookB.server.listen(0, "127.0.0.1", r)),
  ]);
  const hookAUrl = `http://127.0.0.1:${hookA.server.address().port}/hook-a`;
  const hookBUrl = `http://127.0.0.1:${hookB.server.address().port}/hook-b`;

  try {
    console.log("1. Health check & all 4 real SDK ZIP downloads...");
    const health = await req("/health");
    assert.equal(health.ok, true);

    for (const sdkPath of [
      "/v1/sdk/esp8266.zip",
      "/v1/sdk/esp32.zip",
      "/v1/sdk/raspberry-python.zip",
      "/v1/sdk/linux-node.zip",
    ]) {
      const z = await fetch(`${BASE}${sdkPath}`);
      assert.equal(z.status, 200, `${sdkPath} must return 200`);
      const buf = Buffer.from(await z.arrayBuffer());
      assert.equal(buf.subarray(0, 2).toString("utf8"), "PK", `${sdkPath} must be valid ZIP`);
    }

    const username = `acme_${Date.now().toString(36)}`;
    const password = `Pass_${Date.now()}`;

    console.log(`2. Register PostgreSQL B2B company account (${username})...`);
    const reg = await req("/v1/auth/register", {
      method: "POST",
      body: JSON.stringify({ username, password }),
    });
    const jwt = reg.token;
    assert.ok(jwt);

    console.log("3. Create 2 Isolated Client Servers (0 SOL each)...");
    const srvARes = await req(
      "/v1/servers",
      { method: "POST", body: JSON.stringify({ name: "Cafetería Centro" }) },
      jwt
    );
    const srvBRes = await req(
      "/v1/servers",
      { method: "POST", body: JSON.stringify({ name: "Ganadería Norte" }) },
      jwt
    );
    const slugA = srvARes.server.slug;
    const slugB = srvBRes.server.slug;
    assert.equal(slugA, "cafeteria-centro");
    assert.equal(slugB, "ganaderia-norte");
    assert.ok(srvARes.serverKey.startsWith("srv_live_"));

    console.log("4. Create scoped API Keys & isolated Webhooks per Server...");
    const keyARes = await req(
      `/v1/servers/${slugA}/api-keys`,
      { method: "POST", body: JSON.stringify({ name: "Software Cafetería" }) },
      jwt
    );
    const keyBRes = await req(
      `/v1/servers/${slugB}/api-keys`,
      { method: "POST", body: JSON.stringify({ name: "Software Ganadería" }) },
      jwt
    );

    const clientA = new ElectrorexClient({ baseUrl: BASE, apiKey: keyARes.apiKey });
    const clientB = new ElectrorexClient({ baseUrl: BASE, apiKey: keyBRes.apiKey });

    const whA = await clientA.createServerWebhook(slugA, hookAUrl);
    await clientB.createServerWebhook(slugB, hookBUrl);

    console.log("5. Verify STRICT multi-tenant isolation between Client A and Client B...");
    const listFromA = await clientA.listServers();
    assert.equal(listFromA.servers.length, 1);
    assert.equal(listFromA.servers[0].slug, slugA);
    await assert.rejects(() => clientA.getServer(slugB), (e) => /restringida|403/.test(String(e.message)));

    console.log("6. Create Microcontrollers (Each SP gets its OWN unique Solana wallet & PDA)...");
    const sp1 = await clientA.createDevice(slugA, {
      name: "Expendedora P1",
      chipType: "ESP8266",
    });
    const sp2 = await clientA.createDevice(slugA, {
      name: "Expendedora P2",
      chipType: "ESP32",
    });
    const rpi1 = await clientB.createDevice(slugB, {
      name: "Sensor Vaca",
      chipType: "RASPBERRY_PI",
    });

    assert.notEqual(sp1.device.device_wallet, sp2.device.device_wallet);
    assert.notEqual(sp1.device.device_wallet, rpi1.device.device_wallet);
    assert.equal(sp1.device.daily_limit_enabled, false, "Daily limit disabled by default");
    console.log("   SP1 wallet:", sp1.device.device_wallet, "PDA tx:", sp1.txHash);
    console.log("   SP2 wallet:", sp2.device.device_wallet, "PDA tx:", sp2.txHash);
    console.log("   B-SP wallet:", rpi1.device.device_wallet, "PDA tx:", rpi1.txHash);

    console.log("7. SP1 (Pepsi 2 Bs) & Python SP2 (CocaCola 2 Bs) BOTH use Server A's shared Server Key -> DIFFERENT Solana Wallets sign!");
    const sale1 = await clientA.recordHardwareEvent({
      route: sp1.device.route,
      secret: srvARes.serverKey,
      itemCode: "Pepsi",
      amount: "2",
      currency: "Bs",
      data: { sp: "sp1", wifi: "direct" },
    });
    assert.equal(sale1.status, "TX_CONFIRMED");
    assert.equal(sale1.device_wallet, sp1.device.device_wallet);
    console.log("   SP1 Pepsi Devnet TX:", sale1.tx_hash);

    const pyOut = execFileSync(
      "python3",
      [
        "-c",
        `import sys, json; sys.path.insert(0, 'packages/sdk-python'); from electrorex import ElectrorexClient; c = ElectrorexClient('${BASE}', hw_secret='${srvARes.serverKey}'); r = c.record_sale('${sp2.device.route}', 'CocaCola', '2', 'Bs', {'via': 'raspberry_python'}); print(json.dumps(r))`,
      ],
      { encoding: "utf8" }
    );
    const sale2 = JSON.parse(pyOut.trim());
    assert.equal(sale2.status, "TX_CONFIRMED");
    assert.equal(sale2.device_wallet, sp2.device.device_wallet);
    console.log("   SP2 CocaCola Python Devnet TX:", sale2.tx_hash);

    console.log("8. Client B Raspberry node signs with its own Device Secret -> Client B SP Wallet...");
    const cowEv = await clientB.recordHardwareEvent({
      route: rpi1.device.route,
      secret: rpi1.deviceSecret,
      kind: "DEVICE_RECORD",
      itemCode: "vaca-042",
      amount: "38.5",
      currency: "C",
    });
    assert.equal(cowEv.device_wallet, rpi1.device.device_wallet);
    console.log("   Client B Devnet TX:", cowEv.tx_hash);

    console.log("9. Verify on Solana Devnet RPC that SP1 TX signed with SP1 wallet and SP2 TX signed with SP2 wallet...");
    const [tx1, tx2] = await Promise.all([
      waitForDevnetSignature(sale1.tx_hash),
      waitForDevnetSignature(sale2.tx_hash),
    ]);
    const keys1 = tx1.transaction.message.accountKeys.map((k) =>
      typeof k === "string" ? k : k.pubkey
    );
    const keys2 = tx2.transaction.message.accountKeys.map((k) =>
      typeof k === "string" ? k : k.pubkey
    );
    assert.ok(keys1.includes(sp1.device.device_wallet));
    assert.ok(!keys1.includes(sp2.device.device_wallet));
    assert.ok(keys2.includes(sp2.device.device_wallet));
    assert.ok(!keys2.includes(sp1.device.device_wallet));

    console.log("10. Verify Scoped Query API & Isolated Webhooks...");
    await new Promise((r) => setTimeout(r, 800));
    const eventsSp1 = await clientA.getServerEvents(slugA, { device: sp1.device.slug });
    assert.equal(eventsSp1.events.length, 1);
    assert.equal(eventsSp1.events[0].sku, "Pepsi");
    assert.equal(eventsSp1.events[0].device_wallet, sp1.device.device_wallet);

    assert.equal(hookA.received.length, 2);
    assert.equal(hookB.received.length, 1);
    for (const h of hookA.received) {
      assert.equal(ElectrorexClient.verifyWebhookSignature(whA.webhook.secret, h.raw, h.sig), true);
    }

    console.log("11. Verify optional Manual Daily Limit & Kill Switch on SP...");
    await clientA.updateDevicePolicy(sp1.device.id, { dailyLimitEnabled: true, maxDailyTx: 1 });
    await assert.rejects(() =>
      clientA.recordHardwareEvent({
        route: sp1.device.route,
        secret: sp1.deviceSecret,
        itemCode: "Agua",
        amount: "1",
        currency: "Bs",
      })
    );
    await clientA.toggleKillSwitch(sp2.device.id, false);
    await assert.rejects(() =>
      clientA.recordHardwareEvent({
        route: sp2.device.route,
        secret: sp2.deviceSecret,
        itemCode: "Blocked",
        amount: "1",
        currency: "Bs",
      })
    );

    console.log("\nALL PER-SP WALLET + SHARED SERVER API + ISOLATED MULTI-TENANT E2E CHECKS PASSED!");
  } finally {
    hookA.server.close();
    hookB.server.close();
  }
}

run().catch((err) => {
  console.error("E2E FAILED:", err);
  process.exit(1);
});
