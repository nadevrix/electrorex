import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import http from "node:http";
import { ElectrorexClient } from "../packages/sdk-ts/dist/index.js";

const BASE = process.env.GATEWAY_URL ?? "http://127.0.0.1:4000";
const ARB_RPC = process.env.ARBITRUM_SEPOLIA_RPC_URL ?? "https://sepolia-rollup.arbitrum.io/rpc";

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

async function waitForArbitrumReceipt(txHash) {
  for (let i = 0; i < 15; i++) {
    const res = await fetch(ARB_RPC, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "eth_getTransactionReceipt",
        params: [txHash],
      }),
    });
    const json = await res.json();
    if (json?.result) return json.result;
    await new Promise((r) => setTimeout(r, 1000));
  }
  throw new Error(`Transaction ${txHash} not visible on Arbitrum RPC in time`);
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
    console.log("1. Health check & all 4 SDK ZIP downloads...");
    const health = await req("/health");
    assert.equal(health.ok, true);
    assert.ok(health.chains["arbitrum-sepolia"]);
    assert.ok(health.chains["arbitrum-one"]);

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

    console.log(`2. Register PostgreSQL account (${username})...`);
    const reg = await req("/v1/auth/register", {
      method: "POST",
      body: JSON.stringify({ username, password }),
    });
    const jwt = reg.token;
    assert.ok(jwt);

    console.log("3. Create 2 Isolated Client Servers ($0 gas each)...");
    const srvARes = await req(
      "/v1/servers",
      { method: "POST", body: JSON.stringify({ name: "Maquinas Norte", chain: "arbitrum-sepolia" }) },
      jwt
    );
    const srvBRes = await req(
      "/v1/servers",
      { method: "POST", body: JSON.stringify({ name: "Planta Energia", chain: "arbitrum-one" }) },
      jwt
    );
    const slugA = srvARes.server.slug;
    const slugB = srvBRes.server.slug;
    assert.equal(slugA, "maquinas-norte");
    assert.equal(slugB, "planta-energia");
    assert.ok(srvARes.serverKey.startsWith("srv_live_"));

    console.log("4. Create scoped API Keys & isolated Webhooks per Server...");
    const keyARes = await req(
      `/v1/servers/${slugA}/api-keys`,
      { method: "POST", body: JSON.stringify({ name: "ERP Norte" }) },
      jwt
    );
    const keyBRes = await req(
      `/v1/servers/${slugB}/api-keys`,
      { method: "POST", body: JSON.stringify({ name: "SCADA Energia" }) },
      jwt
    );

    const clientA = new ElectrorexClient({ baseUrl: BASE, apiKey: keyARes.apiKey });
    const clientB = new ElectrorexClient({ baseUrl: BASE, apiKey: keyBRes.apiKey });

    const whA = await clientA.createServerWebhook(slugA, hookAUrl);
    await clientB.createServerWebhook(slugB, hookBUrl);

    console.log("5. Verify STRICT multi-tenant isolation...");
    const listFromA = await clientA.listServers();
    assert.equal(listFromA.servers.length, 1);
    assert.equal(listFromA.servers[0].slug, slugA);
    await assert.rejects(() => clientA.getServer(slugB), (e) => /restringida|403/.test(String(e.message)));

    console.log("6. Create Microcontrollers ($0 EVM wallets)...");
    const sp1 = await clientA.createDevice(slugA, { name: "Dispensador P1", chipType: "ESP8266" });
    const sp2 = await clientA.createDevice(slugA, { name: "Dispensador P2", chipType: "ESP32" });
    const rpi1 = await clientB.createDevice(slugB, { name: "Medidor Principal", chipType: "RASPBERRY_PI" });

    assert.match(sp1.device.device_wallet, /^0x[a-fA-F0-9]{40}$/);
    assert.notEqual(sp1.device.device_wallet, sp2.device.device_wallet);
    assert.notEqual(sp1.device.device_wallet, rpi1.device.device_wallet);

    console.log("7. SP1 (TS) & SP2 (Python) both use Server A Server Key -> isolated device wallets...");
    const sale1 = await clientA.recordHardwareEvent({
      route: sp1.device.route,
      secret: srvARes.serverKey,
      itemCode: "slot-1",
      amount: "5",
      currency: "BOB",
      data: { sp: "sp1", wifi: "direct" },
    });
    assert.ok(["QUEUED", "TX_CONFIRMED", "OFFCHAIN_SIGNED"].includes(sale1.status));
    assert.equal(sale1.device_wallet, sp1.device.device_wallet);

    const pyOut = execFileSync(
      "python3",
      [
        "-c",
        `import sys, json; sys.path.insert(0, 'packages/sdk-python'); from electrorex import ElectrorexClient; c = ElectrorexClient('${BASE}', hw_secret='${srvARes.serverKey}'); r = c.record_sale('${sp2.device.route}', 'slot-2', '10', 'BOB', {'via': 'raspberry_python'}); print(json.dumps(r))`,
      ],
      { encoding: "utf8" }
    );
    const sale2 = JSON.parse(pyOut.trim());
    assert.equal(sale2.device_wallet, sp2.device.device_wallet);

    const telemetry = await clientB.recordHardwareEvent({
      route: rpi1.device.route,
      secret: rpi1.deviceSecret,
      kind: "DEVICE_RECORD",
      itemCode: "substation-daily",
      amount: "142.8",
      currency: "kWh",
    });
    assert.equal(telemetry.device_wallet, rpi1.device.device_wallet);

    if (health.liveEnabled && sale1.tx_hash) {
      const receipt = await waitForArbitrumReceipt(sale1.tx_hash);
      assert.equal(receipt.status, "0x1");
    }

    console.log("8. Wait briefly for worker & verify webhooks...");
    await new Promise((r) => setTimeout(r, 1200));
    const eventsSp1 = await clientA.getServerEvents(slugA, { device: sp1.device.slug });
    assert.equal(eventsSp1.events.length, 1);
    assert.equal(eventsSp1.events[0].device_wallet, sp1.device.device_wallet);

    assert.equal(hookA.received.length, 2);
    assert.equal(hookB.received.length, 1);
    for (const h of hookA.received) {
      assert.equal(ElectrorexClient.verifyWebhookSignature(whA.webhook.secret, h.raw, h.sig), true);
    }

    console.log("9. Verify Manual Daily Limit & Kill Switch...");
    await clientA.updateDevicePolicy(sp1.device.id, { dailyLimitEnabled: true, maxDailyTx: 1 });
    await assert.rejects(() =>
      clientA.recordHardwareEvent({
        route: sp1.device.route,
        secret: sp1.deviceSecret,
        itemCode: "slot-3",
        amount: "2",
        currency: "BOB",
      })
    );
    await clientA.toggleKillSwitch(sp2.device.id, false);
    await assert.rejects(() =>
      clientA.recordHardwareEvent({
        route: sp2.device.route,
        secret: sp2.deviceSecret,
        itemCode: "blocked",
        amount: "1",
        currency: "BOB",
      })
    );

    console.log("\nALL ELECTROREX v2 ARBITRUM E2E CHECKS PASSED!");
  } finally {
    hookA.server.close();
    hookB.server.close();
  }
}

run().catch((err) => {
  console.error("E2E FAILED:", err);
  process.exit(1);
});
