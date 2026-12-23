// Conformance tests against docs/protocol-test-vectors.json. Run with `pnpm test`.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { concat, encodeAbiParameters, hashTypedData, keccak256, recoverTypedDataAddress, toHex } from "viem";
import { recoverAuthorizationAddress } from "viem/utils";
import {
  buildExecuteTypedData,
  buildRecordEventTypedData,
  computeDeviceId,
  computeWebhookSignature,
  encodeValue,
  hashUtf8,
  signEdgeAuthorization,
  signEdgeEvent,
  signEdgeIntent,
  signHardwareRequest,
  signWsChallenge,
  verifyWebhookSignature,
} from "../dist/index.js";

const vectors = JSON.parse(readFileSync(new URL("../../../docs/protocol-test-vectors.json", import.meta.url), "utf8"));

test("signed HTTP request matches the canonical vector", () => {
  const v = vectors.http_signed_request;
  const signed = signHardwareRequest({
    secret: v.secret,
    route: v.route,
    method: v.method.toLowerCase(),
    path: v.path,
    body: v.body,
    timestamp: v.timestamp,
  });
  assert.equal(signed.canonical, v.canonical);
  assert.equal(signed.signature, v.signature_hex);
  assert.equal(signed.headers["X-Electrorex-Signature"], v.signature_hex);
  assert.equal(signed.headers["X-Electrorex-Timestamp"], String(v.timestamp));
  assert.equal(signed.headers["X-Electrorex-Route"], v.route);
});

test("query strings are excluded from the signed path", () => {
  const v = vectors.http_signed_request;
  const signed = signHardwareRequest({ ...v, path: `${v.path}?x=1`, timestamp: v.timestamp });
  assert.equal(signed.signature, v.signature_hex);
});

test("WebSocket challenge signature matches the vector", () => {
  const v = vectors.ws_auth;
  assert.equal(signWsChallenge(v.secret, v.challenge, v.route), v.sig_hex);
});

test("encodeValue follows the spec grammar", () => {
  assert.deepEqual(encodeValue("-3.25"), { value: -325n, decimals: 2 });
  assert.deepEqual(encodeValue("−3.25"), { value: -325n, decimals: 2 });
  assert.deepEqual(encodeValue("12"), { value: 12n, decimals: 0 });
  assert.deepEqual(encodeValue("5.00"), { value: 500n, decimals: 2 });
  assert.deepEqual(encodeValue("0.000000000000000001"), { value: 1n, decimals: 18 });
  assert.deepEqual(encodeValue("-0"), { value: 0n, decimals: 0 });
  for (const bad of ["", "1.", ".5", "+1", "1e3", "1.0000000000000000001", "abc", "1,5", "1".repeat(61)]) {
    assert.throws(() => encodeValue(bad), RangeError, bad);
  }
});

test("device id and route hash match the vector", () => {
  const v = vectors.edge_record_event;
  assert.equal(hashUtf8(v.route), v.route_hash);
  assert.equal(computeDeviceId(v.owner, v.route), v.device_id);
});

function edgeInput(v) {
  return {
    chainId: v.domain.chainId,
    registry: v.domain.verifyingContract,
    deviceId: v.device_id,
    kind: v.input.kind,
    subject: v.input.subject,
    value: v.input.value,
    unit: v.input.unit,
    dataJson: v.input.data_json,
    nonce: v.input.nonce,
    deadline: v.input.deadline,
  };
}

test("RecordEvent typed data and digest match the vector", () => {
  const v = vectors.edge_record_event;
  const typed = buildRecordEventTypedData(edgeInput(v));
  assert.equal(typed.domain.name, v.domain.name);
  assert.equal(typed.domain.version, v.domain.version);
  const m = typed.message;
  assert.equal(m.deviceId, v.message.deviceId);
  assert.equal(m.kind, v.message.kind);
  assert.equal(m.subjectHash, v.message.subjectHash);
  assert.equal(m.value.toString(), v.message.value);
  assert.equal(m.decimals, v.message.decimals);
  assert.equal(m.unit, v.message.unit);
  assert.equal(m.payloadHash, v.message.payloadHash);
  assert.equal(m.nonce.toString(), v.message.nonce);
  assert.equal(m.deadline.toString(), v.message.deadline);
  assert.equal(hashTypedData(typed), v.eip712_digest);
});

test("signEdgeEvent produces a signature that recovers to the device wallet", async () => {
  const v = vectors.edge_record_event;
  const result = await signEdgeEvent(v.private_key, edgeInput(v));
  assert.equal(result.digest, v.eip712_digest);
  assert.equal(result.signer, v.device_wallet);
  assert.equal(result.signature, v.signature);
  const recovered = await recoverTypedDataAddress({ ...buildRecordEventTypedData(edgeInput(v)), signature: result.signature });
  assert.equal(recovered, v.device_wallet);
});

test("verifyWebhookSignature accepts valid and rejects tampered/stale deliveries", () => {
  const secret = "whsec_test";
  const body = '{"id":"6f1c","event":"event.confirmed","data":{"value":"5.00"}}';
  const ts = 1767225600;
  const signature = computeWebhookSignature(body, secret, ts);
  const opts = { nowSec: ts + 10 };

  // Plain object headers (any case), Fetch Headers, explicit parts, raw bytes.
  assert.equal(verifyWebhookSignature(body, { "x-electrorex-signature": signature, "x-electrorex-timestamp": String(ts) }, secret, opts), true);
  assert.equal(verifyWebhookSignature(body, new Headers({ "X-Electrorex-Signature": signature, "X-Electrorex-Timestamp": String(ts) }), secret, opts), true);
  assert.equal(verifyWebhookSignature(body, { signature, timestamp: ts }, secret, opts), true);
  assert.equal(verifyWebhookSignature(Buffer.from(body), { signature: signature.slice(7), timestamp: ts }, secret, opts), true);

  assert.equal(verifyWebhookSignature(body + " ", { signature, timestamp: ts }, secret, opts), false);
  assert.equal(verifyWebhookSignature(body, { signature, timestamp: ts + 1 }, secret, opts), false);
  assert.equal(verifyWebhookSignature(body, { signature, timestamp: ts }, "other", opts), false);
  assert.equal(verifyWebhookSignature(body, { signature, timestamp: ts }, secret, { nowSec: ts + 301 }), false);
  assert.equal(verifyWebhookSignature(body, { signature, timestamp: ts }, secret, { nowSec: ts + 3000, toleranceSec: 3600 }), true);
  assert.equal(verifyWebhookSignature(body, {}, secret, opts), false);
});

// ---------------------------------------------------------------------------
// Intents: ElectrorexDeviceAccount `Execute` (EIP-712) + EIP-7702 authorization
// ---------------------------------------------------------------------------

const EXECUTE_FIXTURE = {
  chainId: 421614,
  deviceWallet: vectors.edge_record_event.device_wallet,
  deviceId: vectors.edge_record_event.device_id,
  target: "0x3333333333333333333333333333333333333333",
  // mint(0x4444…4444, 1000)
  callData: "0x40c10f19000000000000000000000000444444444444444444444444444444444444444400000000000000000000000000000000000000000000000000000000000003e8",
  dataJson: vectors.edge_record_event.input.data_json,
  nonce: 0,
  deadline: 1767229200,
};
// Pinned so sdk-python and sdk-arduino can assert the same value.
const EXECUTE_DIGEST = "0x0dd25c1101986cbbc5a9b1918ca6bc50df2948f311cd1a294aadb7fdf0e4f299";

test("Execute digest matches viem hashTypedData over a hand-written typed data", () => {
  const f = EXECUTE_FIXTURE;
  const handWritten = {
    domain: { name: "ElectrorexDeviceAccount", version: "1", chainId: f.chainId, verifyingContract: f.deviceWallet },
    types: {
      Execute: [
        { name: "deviceId", type: "bytes32" },
        { name: "calls", type: "Call[]" },
        { name: "payloadHash", type: "bytes32" },
        { name: "nonce", type: "uint256" },
        { name: "deadline", type: "uint256" },
      ],
      Call: [
        { name: "target", type: "address" },
        { name: "value", type: "uint256" },
        { name: "data", type: "bytes" },
      ],
    },
    primaryType: "Execute",
    message: {
      deviceId: f.deviceId,
      calls: [{ target: f.target, value: 0n, data: f.callData }],
      payloadHash: keccak256(toHex(f.dataJson)),
      nonce: 0n,
      deadline: BigInt(f.deadline),
    },
  };
  assert.equal(hashTypedData(buildExecuteTypedData(f)), hashTypedData(handWritten));
  assert.equal(hashTypedData(handWritten), EXECUTE_DIGEST);
});

test("Execute digest matches the Solidity struct hashing of ElectrorexDeviceAccount", () => {
  const f = EXECUTE_FIXTURE;
  const enc = (types, values) => encodeAbiParameters(types.map((type) => ({ type })), values);
  const CALL_TYPEHASH = keccak256(toHex("Call(address target,uint256 value,bytes data)"));
  const EXECUTE_TYPEHASH = keccak256(
    toHex("Execute(bytes32 deviceId,Call[] calls,bytes32 payloadHash,uint256 nonce,uint256 deadline)Call(address target,uint256 value,bytes data)"),
  );
  const DOMAIN_TYPEHASH = keccak256(toHex("EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)"));
  const callHash = keccak256(enc(["bytes32", "address", "uint256", "bytes32"], [CALL_TYPEHASH, f.target, 0n, keccak256(f.callData)]));
  const callsHash = keccak256(concat([callHash]));
  const structHash = keccak256(
    enc(["bytes32", "bytes32", "bytes32", "bytes32", "uint256", "uint256"], [EXECUTE_TYPEHASH, f.deviceId, callsHash, keccak256(toHex(f.dataJson)), 0n, BigInt(f.deadline)]),
  );
  const domainSeparator = keccak256(
    enc(["bytes32", "bytes32", "bytes32", "uint256", "address"], [DOMAIN_TYPEHASH, keccak256(toHex("ElectrorexDeviceAccount")), keccak256(toHex("1")), BigInt(f.chainId), f.deviceWallet]),
  );
  assert.equal(keccak256(concat(["0x1901", domainSeparator, structHash])), EXECUTE_DIGEST);
});

test("signEdgeIntent signs Execute with the device key", async () => {
  const v = vectors.edge_record_event;
  const result = await signEdgeIntent(v.private_key, EXECUTE_FIXTURE);
  assert.equal(result.digest, EXECUTE_DIGEST);
  const recovered = await recoverTypedDataAddress({ ...buildExecuteTypedData(EXECUTE_FIXTURE), signature: result.signature });
  assert.equal(recovered, v.device_wallet);
  // A batch with the same single call hashes identically.
  const { target, callData, ...rest } = EXECUTE_FIXTURE;
  assert.equal(hashTypedData(buildExecuteTypedData({ ...rest, calls: [{ target, data: callData }] })), EXECUTE_DIGEST);
});

test("signEdgeAuthorization produces an EIP-7702 authorization that recovers to the device wallet", async () => {
  const v = vectors.edge_record_event;
  const accountImpl = "0x5555555555555555555555555555555555555555";
  const { authorization, signer } = await signEdgeAuthorization(v.private_key, { chainId: 421614, accountImpl });
  assert.equal(signer, v.device_wallet);
  assert.deepEqual(Object.keys(authorization).sort(), ["address", "chain_id", "nonce", "r", "s", "y_parity"]);
  assert.equal(authorization.chain_id, 421614);
  assert.equal(authorization.nonce, 0);
  assert.equal(authorization.address, accountImpl);
  assert.ok(authorization.y_parity === 0 || authorization.y_parity === 1);
  const recovered = await recoverAuthorizationAddress({
    authorization: { address: accountImpl, chainId: 421614, nonce: 0 },
    signature: { r: authorization.r, s: authorization.s, yParity: authorization.y_parity },
  });
  assert.equal(recovered, v.device_wallet);
});
