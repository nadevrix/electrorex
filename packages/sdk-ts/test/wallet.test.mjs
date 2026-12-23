// The wallet of a device, and the same wallet used by its owner, against a fake gateway.
import assert from "node:assert/strict";
import { test } from "node:test";
import { ElectrorexApiError, ElectrorexClient, ElectrorexDevice, signHardwareRequest } from "../dist/index.js";

const SECRET = "sec_live_test";
const ROUTE = "alice/kiosks/entrance";
const SHOP = "0x000000000000000000000000000000000000bEEF";

function setup(replies = {}) {
  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    const { pathname } = new URL(url);
    const headers = new Headers(init.headers);
    const body = init.body ? JSON.parse(init.body) : undefined;
    calls.push({ pathname, method: init.method ?? "GET", body, headers, raw: init.body ?? "" });
    const reply = replies[pathname];
    const [status, json] = (typeof reply === "function" ? reply(body) : reply) ?? [202, { status: "QUEUED", event_id: body?.event_id, tx_hash: null }];
    return new Response(JSON.stringify(json), { status, headers: { "Content-Type": "application/json", "X-Electrorex-Time": String(Math.floor(Date.now() / 1000)) } });
  };
  const device = new ElectrorexDevice({ baseUrl: "http://gw.test", route: ROUTE, secret: SECRET, fetch: fetchImpl });
  const client = new ElectrorexClient({ baseUrl: "http://gw.test", token: "session", fetch: fetchImpl });
  return { wallet: device.wallet, client, calls };
}

test("charging remembers what the wallet held, for each token", async () => {
  const answers = [{ paid: false, since: "100" }, { paid: true, since: "110" }, { paid: false, since: "110" }, { paid: true, since: "7" }];
  const { wallet, calls } = setup({ "/v1/hw/wallet/incoming": () => [200, answers.shift()] });
  assert.equal(await wallet.waitForPayment("0.001", { intervalMs: 1 }), true);
  assert.equal(await wallet.waitForPayment("0.001", { timeoutMs: 0 }), false);
  assert.equal(await wallet.waitForPayment("1.50", { token: "USDC" }), true);
  assert.deepEqual(calls.map((c) => c.body), [
    { amount: "0.001" },
    { amount: "0.001", since: "100" },
    { amount: "0.001", since: "110" },
    { amount: "1.50", token: "USDC" },
  ]);
});

test("actions are signed, carry an event_id and use the names of the protocol", async () => {
  const { wallet, calls } = setup();
  await wallet.send({ to: SHOP, amount: "0.01" });
  await wallet.send({ to: SHOP, amount: "1.5", token: "USDC", eventId: "pay_1" });
  await wallet.sendNft({ contract: SHOP, tokenId: 2n ** 80n, to: SHOP });
  await wallet.call({ contract: SHOP, function: "buy(uint256,uint8[])", args: [2n ** 80n, [1n]], value: "0.002" });

  assert.deepEqual(calls.map((c) => c.pathname), ["send", "send", "send-nft", "call"].map((a) => `/v1/hw/wallet/${a}`));
  assert.match(calls[0].body.event_id, /^act_/);
  assert.deepEqual(calls[1].body, { event_id: "pay_1", to: SHOP, amount: "1.5", token: "USDC" });
  assert.equal(calls[2].body.token_id, (2n ** 80n).toString());
  assert.deepEqual(calls[3].body.args, [(2n ** 80n).toString(), ["1"]]);
  assert.equal(calls[3].body.value, "0.002");
  for (const c of calls) {
    const timestamp = Number(c.headers.get("X-Electrorex-Timestamp"));
    const expected = signHardwareRequest({ secret: SECRET, route: ROUTE, method: "POST", path: c.pathname, body: c.raw, timestamp });
    assert.equal(c.headers.get("X-Electrorex-Signature"), expected.signature);
  }
  assert.throws(() => wallet.send({ to: SHOP, amount: "1", eventId: "not valid!" }), /Invalid eventId/);
});

test("reads balances, contracts and signatures", async () => {
  const { wallet } = setup({
    "/v1/hw/wallet": [200, { balance: "0.093" }],
    "/v1/hw/wallet/tokens/USDC": [200, { balance: "5" }],
    "/v1/hw/wallet/read": [200, { result: "2000000000000000" }],
    "/v1/hw/wallet/sign": (body) => [200, { address: SHOP, message: body.message, signature: "0x01" }],
  });
  assert.equal(await wallet.balance(), "0.093");
  assert.equal(await wallet.balance("USDC"), "5");
  assert.equal(await wallet.read({ contract: SHOP, function: "priceOf(uint256) returns (uint256)", args: [7] }), "2000000000000000");
  assert.equal((await wallet.sign("door opened")).message, "door opened");
});

test("a refusal is thrown with its reason", async () => {
  const { wallet } = setup({ "/v1/hw/wallet/call": [400, { error: "The action would fail: sold out." }] });
  await assert.rejects(
    wallet.call({ contract: SHOP, function: "buy(uint256)", args: [7] }),
    (err) => err instanceof ElectrorexApiError && err.status === 400 && /sold out/.test(err.message),
  );
});

test("waitFor follows an action to its end", async () => {
  const states = ["QUEUED", "SUBMITTED", "TX_CONFIRMED"];
  const { wallet } = setup({
    "/v1/hw/wallet/actions/pay_1": () => [200, { event_id: "pay_1", status: states.shift(), tx_hash: "0x1" }],
    "/v1/hw/wallet/actions/pay_2": [200, { event_id: "pay_2", status: "FAILED", error: "sold out" }],
    "/v1/hw/wallet/actions/pay_3": [200, { event_id: "pay_3", status: "QUEUED" }],
  });
  const fast = { intervalMs: 1, timeoutMs: 30 };
  assert.equal((await wallet.waitFor({ event_id: "pay_1" }, { intervalMs: 1 })).status, "TX_CONFIRMED");
  await assert.rejects(wallet.waitFor("pay_2", fast), /sold out/);
  await assert.rejects(wallet.waitFor("pay_3", fast), /still QUEUED\. It was not cancelled/);
});

test("the owner uses the same wallet from the platform API", async () => {
  const { client, calls } = setup({ "/v1/devices": [200, { devices: [{ id: "d1", server_slug: "kiosks" }] }] });
  assert.equal((await client.listDevices()).devices[0].server_slug, "kiosks");
  await client.sendFromDevice("d1", { to: SHOP, amount: "0.5" });
  await client.callFromDevice("d1", { contract: SHOP, function: "buy(uint256)", args: [2n ** 80n] });
  assert.deepEqual(calls.slice(1).map((c) => c.pathname), ["/v1/devices/d1/wallet/send", "/v1/devices/d1/wallet/call"]);
  assert.deepEqual(calls[2].body.args, [(2n ** 80n).toString()]);
  assert.equal(calls[1].headers.get("Authorization"), "Bearer session");
});
