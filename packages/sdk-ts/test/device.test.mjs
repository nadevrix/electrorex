// ElectrorexDevice / ElectrorexClient behaviour against an in-memory fake gateway.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { recoverTypedDataAddress } from "viem";
import {
  ElectrorexApiError,
  ElectrorexClient,
  ElectrorexDevice,
  buildExecuteTypedData,
  buildRecordEventTypedData,
  signHardwareRequest,
} from "../dist/index.js";

const vectors = JSON.parse(readFileSync(new URL("../../../docs/protocol-test-vectors.json", import.meta.url), "utf8"));
const SECRET = vectors.http_signed_request.secret;
const ROUTE = vectors.http_signed_request.route;

/** Fake gateway that verifies signed requests the way the real one must. */
function fakeGateway({ clockSkewSec = 0, identity = {} } = {}) {
  const calls = [];
  const serverNow = () => Math.floor(Date.now() / 1000) + clockSkewSec;
  const json = (status, body) =>
    new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", "X-Electrorex-Time": String(serverNow()) } });

  const fetchImpl = async (url, init = {}) => {
    const { pathname } = new URL(url);
    const headers = new Headers(init.headers);
    const body = init.body ?? "";
    const method = init.method ?? "GET";
    calls.push({ pathname, method, headers, body: body ? JSON.parse(body) : undefined });
    if (pathname === "/v1/hw/time") return json(200, { now: serverNow() });

    const ts = Number(headers.get("X-Electrorex-Timestamp"));
    const expected = signHardwareRequest({ secret: SECRET, route: headers.get("X-Electrorex-Route"), method, path: pathname, body, timestamp: ts });
    if (Math.abs(ts - serverNow()) > 300) return json(401, { error: "Timestamp outside the allowed window" });
    if (expected.signature !== headers.get("X-Electrorex-Signature")) return json(401, { error: "Bad signature" });

    switch (pathname) {
      case "/v1/hw/identity":
        return json(200, {
          route: ROUTE,
          device_id: vectors.edge_record_event.device_id,
          device_wallet: vectors.edge_record_event.device_wallet,
          owner: vectors.edge_record_event.owner,
          signing_mode: "CUSTODIAL_HMAC",
          chain: "arbitrum-sepolia",
          chain_id: 421614,
          registry: vectors.edge_record_event.domain.verifyingContract,
          last_nonce: 41,
          account_impl: "0x5555555555555555555555555555555555555555",
          account_delegated: false,
          account_nonce: 0,
          server_time: serverNow(),
          ...identity,
        });
      case "/v1/hw/events":
      case "/v1/hw/intents": {
        const parsed = JSON.parse(body);
        return json(202, { status: "QUEUED", event_id: parsed.event_id, route: ROUTE, tx_hash: null, explorer_url: null, cached: false });
      }
      case "/v1/hw/commands/poll":
        return json(200, calls.filter((c) => c.pathname === pathname).length === 1
          ? { t: "CMD", id: "cmd_1", action: "DISPENSE", params: { slot: 1 }, expires_at: serverNow() + 60 }
          : { t: "NOOP" });
      case "/v1/hw/ack":
        return json(200, { ok: true });
      default:
        return json(404, { error: "Not found" });
    }
  };
  return { fetchImpl, calls };
}

test("recordEvent signs the request, sends data_json and generates an event_id", async () => {
  const gw = fakeGateway();
  const device = new ElectrorexDevice({ baseUrl: "http://gw.test/", route: ROUTE, secret: SECRET, fetch: gw.fetchImpl });
  const res = await device.recordEvent({ kind: "CASH_SALE", subject: "slot-1", value: "5.00", unit: "BOB", data: { pulses: 5 } });
  assert.equal(res.status, "QUEUED");
  const sent = gw.calls.at(-1).body;
  assert.match(sent.event_id, /^evt_[a-z0-9]+_[0-9a-f]{12}$/);
  assert.equal(sent.data_json, '{"pulses":5}');
  assert.equal(sent.unit, "BOB");
  assert.equal(sent.signature, undefined);
  assert.equal(gw.calls.at(-1).headers.get("X-Electrorex-Secret"), null, "the secret must never travel");
});

test("recordEvent rejects malformed values before sending", async () => {
  const gw = fakeGateway();
  const device = new ElectrorexDevice({ baseUrl: "http://gw.test", route: ROUTE, secret: SECRET, fetch: gw.fetchImpl });
  await assert.rejects(device.recordEvent({ value: "1e3" }), RangeError);
  assert.equal(gw.calls.length, 0);
});

test("a 401 caused by clock skew is retried once with the gateway clock", async () => {
  const gw = fakeGateway({ clockSkewSec: 3600 });
  const device = new ElectrorexDevice({ baseUrl: "http://gw.test", route: ROUTE, secret: SECRET, fetch: gw.fetchImpl });
  const res = await device.recordEvent({ eventId: "evt_skew" });
  assert.equal(res.event_id, "evt_skew");
  assert.equal(gw.calls.length, 2);
  assert.ok(Math.abs(device.clockOffsetSec - 3600) <= 1);
});

test("a wrong secret surfaces as ElectrorexApiError(401) without retry loops", async () => {
  const gw = fakeGateway();
  const device = new ElectrorexDevice({ baseUrl: "http://gw.test", route: ROUTE, secret: "sec_live_wrong", fetch: gw.fetchImpl });
  await assert.rejects(device.identity(), (err) => err instanceof ElectrorexApiError && err.status === 401 && err.message === "Bad signature");
  assert.equal(gw.calls.length, 1);
});

test("pollCommand returns CMD then null; ack posts the command id", async () => {
  const gw = fakeGateway();
  const device = new ElectrorexDevice({ baseUrl: "http://gw.test", route: ROUTE, secret: SECRET, fetch: gw.fetchImpl });
  const cmd = await device.pollCommand();
  assert.equal(cmd.action, "DISPENSE");
  assert.equal(device.isCommandExpired(cmd), false);
  assert.equal(device.isCommandExpired({ expires_at: device.now() - 1 }), true);
  assert.equal(await device.pollCommand(), null);
  await device.ack(cmd.id, "OK", { dispensed: true });
  assert.deepEqual(gw.calls.at(-1).body, { id: "cmd_1", status: "OK", data: { dispensed: true } });
});

test("edge devices sign RecordEvent with nonce = max(local, last_nonce) + 1", async () => {
  const v = vectors.edge_record_event;
  const gw = fakeGateway({ identity: { signing_mode: "EDGE_ECDSA" } });
  const device = new ElectrorexDevice({ baseUrl: "http://gw.test", route: ROUTE, secret: SECRET, edgePrivateKey: v.private_key, fetch: gw.fetchImpl });

  await device.recordEvent({ eventId: "evt_a", kind: "CASH_SALE", subject: "slot-1", value: "-3.25", unit: "BOB", dataJson: v.input.data_json });
  await device.recordEvent({ eventId: "evt_b" });
  const [first, second] = gw.calls.filter((c) => c.pathname === "/v1/hw/events").map((c) => c.body);
  assert.equal(first.nonce, 42);
  assert.equal(second.nonce, 43);
  assert.match(first.signature, /^0x[0-9a-f]{130}$/);

  const typed = buildRecordEventTypedData({
    chainId: 421614, registry: v.domain.verifyingContract, deviceId: v.device_id,
    kind: "CASH_SALE", subject: "slot-1", value: "-3.25", unit: "BOB", dataJson: v.input.data_json,
    nonce: first.nonce, deadline: first.deadline,
  });
  assert.equal(await recoverTypedDataAddress({ ...typed, signature: first.signature }), v.device_wallet);
});

test("edge intents sign Execute with the account nonce and send the 7702 authorization once", async () => {
  const v = vectors.edge_record_event;
  const gw = fakeGateway({ identity: { signing_mode: "EDGE_ECDSA", account_nonce: 7 } });
  const device = new ElectrorexDevice({ baseUrl: "http://gw.test", route: ROUTE, secret: SECRET, edgePrivateKey: v.private_key, fetch: gw.fetchImpl });
  const abi = [{ type: "function", name: "dispense", stateMutability: "nonpayable", inputs: [{ name: "slot", type: "uint256" }], outputs: [] }];
  const target = "0x3333333333333333333333333333333333333333";
  await device.callContract({ contractTarget: target, abi, functionName: "dispense", args: [1n] });
  await device.callContract({ contractTarget: target, abi, functionName: "dispense", args: [2n] });
  const [first, second] = gw.calls.filter((c) => c.pathname === "/v1/hw/intents").map((c) => c.body);

  assert.match(first.call_data, /^0x[0-9a-f]{8}0{63}1$/);
  assert.equal(first.nonce, 7);
  assert.equal(second.nonce, 8, "account nonces are sequential");
  assert.equal(first.authorization.address, "0x5555555555555555555555555555555555555555");
  assert.equal(first.authorization.nonce, 0);
  assert.equal(second.authorization, undefined, "the authorization is only sent with the first intent");

  const typed = buildExecuteTypedData({
    chainId: 421614, deviceWallet: v.device_wallet, deviceId: v.device_id, target,
    callData: first.call_data, dataJson: first.data_json, nonce: first.nonce, deadline: first.deadline,
  });
  assert.equal(await recoverTypedDataAddress({ ...typed, signature: first.signature }), v.device_wallet);

  // Records keep their own registry nonce sequence.
  await device.recordEvent({ eventId: "evt_after_intents" });
  assert.equal(gw.calls.at(-1).body.nonce, 42);

  await assert.rejects(device.callContract({ contractTarget: target, functionName: "dispense" }), TypeError);
});

test("an already delegated wallet sends no authorization", async () => {
  const v = vectors.edge_record_event;
  const gw = fakeGateway({ identity: { signing_mode: "EDGE_ECDSA", account_delegated: true } });
  const device = new ElectrorexDevice({ baseUrl: "http://gw.test", route: ROUTE, secret: SECRET, edgePrivateKey: v.private_key, fetch: gw.fetchImpl });
  await device.callContract({ contractTarget: "0x3333333333333333333333333333333333333333", callData: "0xa9059cbb" });
  assert.equal(gw.calls.at(-1).body.authorization, undefined);
  assert.equal(gw.calls.at(-1).body.nonce, 0);
});

test("edge key that does not match the registered wallet is refused", async () => {
  const gw = fakeGateway({ identity: { signing_mode: "EDGE_ECDSA" } });
  const device = new ElectrorexDevice({
    baseUrl: "http://gw.test", route: ROUTE, secret: SECRET, fetch: gw.fetchImpl,
    edgePrivateKey: "0x0123456789012345678901234567890123456789012345678901234567890123",
  });
  await assert.rejects(device.recordEvent(), /registered with wallet/);
});

test("ElectrorexClient sends the bearer credential, builds filters and maps errors", async () => {
  const seen = [];
  const fetchImpl = async (url, init) => {
    seen.push({ url, init });
    if (url.includes("/missing")) return new Response(JSON.stringify({ error: "Server not found" }), { status: 404 });
    return new Response(JSON.stringify({ events: [] }), { status: 200 });
  };
  const client = new ElectrorexClient({ baseUrl: "http://gw.test/", apiKey: "erx_live_x", fetch: fetchImpl });
  await client.listServerEvents("vending-north", { device: "sp1", status: "FAILED", limit: 10, before: new Date(0) });
  assert.equal(seen[0].url, "http://gw.test/v1/servers/vending-north/events?device=sp1&status=FAILED&limit=10&before=1970-01-01T00%3A00%3A00.000Z");
  assert.equal(seen[0].init.headers.Authorization, "Bearer erx_live_x");
  await assert.rejects(client.getServer("missing"), (err) => err instanceof ElectrorexApiError && err.status === 404 && err.message === "Server not found");
});
