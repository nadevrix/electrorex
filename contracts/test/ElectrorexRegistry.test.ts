import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { inspect } from "node:util";
import { network } from "hardhat";
import {
  encodeAbiParameters,
  encodeFunctionData,
  getAddress,
  keccak256,
  parseSignature,
  serializeSignature,
  toFunctionSelector,
  toHex,
  type Address,
  type Hex,
} from "viem";
import { generatePrivateKey, privateKeyToAccount, type PrivateKeyAccount } from "viem/accounts";

const SECP256K1_N = 0xfffffffffffffffffffffffffffffffebaaedce6af48a03bbfd25e8cd0364141n;

const TYPES = {
  RegisterDevice: [
    { name: "routeHash", type: "bytes32" },
    { name: "owner", type: "address" },
    { name: "signer", type: "address" },
    { name: "deadline", type: "uint256" },
  ],
  RecordEvent: [
    { name: "deviceId", type: "bytes32" },
    { name: "kind", type: "uint8" },
    { name: "subjectHash", type: "bytes32" },
    { name: "value", type: "int256" },
    { name: "decimals", type: "uint8" },
    { name: "unit", type: "string" },
    { name: "payloadHash", type: "bytes32" },
    { name: "nonce", type: "uint64" },
    { name: "deadline", type: "uint256" },
  ],
  SetPolicy: [
    { name: "deviceId", type: "bytes32" },
    { name: "active", type: "bool" },
    { name: "signer", type: "address" },
    { name: "policyNonce", type: "uint64" },
    { name: "deadline", type: "uint256" },
  ],
  SetAllowedTarget: [
    { name: "deviceId", type: "bytes32" },
    { name: "target", type: "address" },
    { name: "allowed", type: "bool" },
    { name: "policyNonce", type: "uint64" },
    { name: "deadline", type: "uint256" },
  ],
} as const;

async function expectRevert(promise: Promise<unknown>, errorName: string): Promise<void> {
  try {
    await promise;
  } catch (err) {
    const text = inspect(err, { depth: 8 });
    const selector = toFunctionSelector(`${errorName}()`);
    assert.ok(text.includes(`${errorName}(`) || text.includes(selector), `expected revert ${errorName}, got: ${text.split("\n").slice(0, 3).join(" | ")}`);
    return;
  }
  assert.fail(`expected revert ${errorName}, but the call succeeded`);
}

const ROUTE = "alice/vending-north/sp1";
const FAR_FUTURE = 2n ** 63n;

function deviceIdOf(owner: Address, route: string): Hex {
  return keccak256(encodeAbiParameters([{ type: "address" }, { type: "bytes32" }], [owner, keccak256(toHex(route))]));
}

async function setup() {
  const { viem } = await network.create();
  const publicClient = await viem.getPublicClient();
  const [relayer, stranger] = await viem.getWalletClients();
  const registry = await viem.deployContract("ElectrorexRegistry");
  const chainId = await publicClient.getChainId();
  const domain = { name: "ElectrorexRegistry", version: "2", chainId, verifyingContract: registry.address } as const;

  const owner = privateKeyToAccount(generatePrivateKey());
  const device = privateKeyToAccount(generatePrivateKey());
  const deviceId = deviceIdOf(owner.address, ROUTE);

  const signRegistration = (acc: PrivateKeyAccount, route: string, ownerAddr: Address, signer: Address, deadline = FAR_FUTURE) =>
    acc.signTypedData({
      domain,
      types: TYPES,
      primaryType: "RegisterDevice",
      message: { routeHash: keccak256(toHex(route)), owner: ownerAddr, signer, deadline },
    });

  const record = (overrides: Partial<{ deviceId: Hex; kind: number; value: bigint; decimals: number; unit: string; nonce: bigint; deadline: bigint }> = {}) => ({
    deviceId: overrides.deviceId ?? deviceId,
    kind: overrides.kind ?? 1,
    subjectHash: keccak256(toHex("temperature")),
    value: overrides.value ?? -325n,
    decimals: overrides.decimals ?? 2,
    unit: overrides.unit ?? "C",
    payloadHash: keccak256(toHex('{"sensor":"ds18b20"}')),
    nonce: overrides.nonce ?? 1n,
    deadline: overrides.deadline ?? FAR_FUTURE,
  });

  const signRecord = (acc: PrivateKeyAccount, r: ReturnType<typeof record>) =>
    acc.signTypedData({ domain, types: TYPES, primaryType: "RecordEvent", message: r });

  const registration = { route: ROUTE, owner: owner.address, signer: device.address, deadline: FAR_FUTURE };

  async function registerViaRelayer() {
    const ownerSig = await signRegistration(owner, ROUTE, owner.address, device.address);
    await registry.write.registerDeviceWithSig([registration, ownerSig], { account: relayer.account });
  }

  async function allowTarget(target: Address, policyNonce = 1n) {
    const sig = await owner.signTypedData({
      domain,
      types: TYPES,
      primaryType: "SetAllowedTarget",
      message: { deviceId, target, allowed: true, policyNonce, deadline: FAR_FUTURE },
    });
    await registry.write.setAllowedTargetWithSig([deviceId, target, true, policyNonce, FAR_FUTURE, sig], {
      account: relayer.account,
    });
  }

  return {
    viem, publicClient, relayer, stranger, registry, domain, owner, device, deviceId,
    registration, signRegistration, record, signRecord, registerViaRelayer, allowTarget,
  };
}

describe("ElectrorexRegistry", () => {
  describe("registration", () => {
    it("derives the device id from owner and route", async () => {
      const { registry, owner, deviceId } = await setup();
      assert.equal(await registry.read.deviceIdOf([owner.address, ROUTE]), deviceId);
    });

    it("registers lazily together with the first record, with 0 ETH on owner and device", async () => {
      const { viem, registry, relayer, publicClient, owner, device, deviceId, registration, signRegistration, record, signRecord } = await setup();
      const ownerSig = await signRegistration(owner, ROUTE, owner.address, device.address);
      const r = record();
      const deviceSig = await signRecord(device, r);

      const hash = await registry.write.registerAndRecordWithSig([registration, ownerSig, r, deviceSig], { account: relayer.account });
      await publicClient.waitForTransactionReceipt({ hash });

      const stored = await registry.read.getDevice([deviceId]);
      assert.equal(stored.owner, owner.address);
      assert.equal(stored.signer, device.address);
      assert.equal(stored.nonce, 1n);
      assert.equal(stored.active, true);
      assert.equal(await publicClient.getBalance({ address: owner.address }), 0n);
      assert.equal(await publicClient.getBalance({ address: device.address }), 0n);

      const [registered] = await registry.getEvents.DeviceRegistered();
      assert.equal(registered.args.route, ROUTE);
      const [recorded] = await registry.getEvents.DataRecorded();
      assert.equal(recorded.args.value, -325n);
      assert.equal(recorded.args.decimals, 2);
      assert.equal(recorded.args.unit, "C");
      assert.equal(recorded.args.signer, device.address);

      // Second call skips registration even with a stale owner signature.
      const r2 = record({ nonce: 2n });
      await registry.write.registerAndRecordWithSig([registration, "0x", r2, await signRecord(device, r2)], { account: relayer.account });
      assert.equal((await registry.read.getDevice([deviceId])).nonce, 2n);
      void viem;
    });

    it("cannot be squatted: another owner registering the same route gets a different id", async () => {
      const { registry, stranger, owner, device, deviceId, registerViaRelayer } = await setup();
      await registry.write.registerDevice([ROUTE, stranger.account.address], { account: stranger.account });
      const squatId = deviceIdOf(stranger.account.address, ROUTE);
      assert.notEqual(squatId, deviceId);
      await registerViaRelayer();
      assert.equal((await registry.read.getDevice([deviceId])).signer, device.address);
      void owner;
    });

    it("rejects double registration, zero addresses, empty routes and bad owner signatures", async () => {
      const { viem, registry, relayer, owner, device, registration, signRegistration, registerViaRelayer } = await setup();
      await registerViaRelayer();
      await expectRevert(registry.write.registerDeviceWithSig([registration, await signRegistration(owner, ROUTE, owner.address, device.address)], { account: relayer.account }), "AlreadyRegistered");
      await expectRevert(registry.write.registerDevice(["x/y/z", "0x0000000000000000000000000000000000000000"]), "ZeroAddress");
      await expectRevert(registry.write.registerDevice(["", device.address]), "EmptyRoute");

      const other = { ...registration, route: "alice/vending-north/sp2" };
      const forged = await signRegistration(device, other.route, owner.address, device.address);
      await expectRevert(registry.write.registerDeviceWithSig([other, forged], { account: relayer.account }), "InvalidSignature");
    });

    it("rejects expired owner signatures", async () => {
      const { viem, registry, relayer, owner, device, signRegistration } = await setup();
      const reg = { route: ROUTE, owner: owner.address, signer: device.address, deadline: 1n };
      const sig = await signRegistration(owner, ROUTE, owner.address, device.address, 1n);
      await expectRevert(registry.write.registerDeviceWithSig([reg, sig], { account: relayer.account }), "SignatureExpired");
    });

    it("accepts ERC-1271 smart-account owners (e.g. a Safe)", async () => {
      const { viem, registry, relayer, device, domain } = await setup();
      const controller = privateKeyToAccount(generatePrivateKey());
      const safe = await viem.deployContract("MockSmartAccount", [controller.address]);
      const reg = { route: ROUTE, owner: safe.address, signer: device.address, deadline: FAR_FUTURE };
      const sig = await controller.signTypedData({
        domain,
        types: TYPES,
        primaryType: "RegisterDevice",
        message: { routeHash: keccak256(toHex(ROUTE)), owner: safe.address, signer: device.address, deadline: FAR_FUTURE },
      });
      await registry.write.registerDeviceWithSig([reg, sig], { account: relayer.account });
      assert.equal(getAddress((await registry.read.getDevice([deviceIdOf(safe.address, ROUTE)])).owner), getAddress(safe.address));
    });
  });

  describe("records", () => {
    it("enforces signer, strictly increasing nonces (gaps allowed), deadlines and limits", async () => {
      const { viem, registry, relayer, owner, device, record, signRecord, registerViaRelayer } = await setup();
      await registerViaRelayer();

      const r5 = record({ nonce: 5n });
      await registry.write.recordWithSig([r5, await signRecord(device, r5)], { account: relayer.account });

      const replay = registry.write.recordWithSig([r5, await signRecord(device, r5)], { account: relayer.account });
      await expectRevert(replay, "InvalidNonce");

      const r6 = record({ nonce: 6n });
      await expectRevert(registry.write.recordWithSig([r6, await signRecord(owner, r6)], { account: relayer.account }), "InvalidSignature");

      const expired = record({ nonce: 7n, deadline: 1n });
      await expectRevert(registry.write.recordWithSig([expired, await signRecord(device, expired)], { account: relayer.account }), "SignatureExpired");

      const longUnit = record({ nonce: 8n, unit: "x".repeat(17) });
      await expectRevert(registry.write.recordWithSig([longUnit, await signRecord(device, longUnit)], { account: relayer.account }), "InvalidRecord");

      const unregistered = record({ deviceId: deviceIdOf(owner.address, "nobody/here/sp9") });
      await expectRevert(registry.write.recordWithSig([unregistered, await signRecord(device, unregistered)], { account: relayer.account }), "DeviceNotRegistered");
    });

    it("rejects high-s (malleable) signatures", async () => {
      const { viem, registry, relayer, device, record, signRecord, registerViaRelayer } = await setup();
      await registerViaRelayer();
      const r = record();
      const sig = parseSignature(await signRecord(device, r));
      const malleable = serializeSignature({
        r: sig.r,
        s: toHex(SECP256K1_N - BigInt(sig.s), { size: 32 }),
        yParity: sig.yParity === 0 ? 1 : 0,
      });
      await expectRevert(registry.write.recordWithSig([r, malleable], { account: relayer.account }), "InvalidSignature");
    });

    it("rejects a record whose device id does not match the registration", async () => {
      const { viem, registry, relayer, owner, device, registration, signRegistration, record, signRecord } = await setup();
      const r = record({ deviceId: deviceIdOf(owner.address, "alice/other/sp1") });
      await expectRevert(registry.write.registerAndRecordWithSig(
          [registration, await signRegistration(owner, ROUTE, owner.address, device.address), r, await signRecord(device, r)],
          { account: relayer.account },
        ), "InvalidRecord");
    });
  });

  describe("policy", () => {
    it("Kill Switch blocks records; owner can rotate the signer; only the owner can act", async () => {
      const { viem, registry, relayer, stranger, owner, device, deviceId, domain, record, signRecord, registerViaRelayer } = await setup();
      await registerViaRelayer();

      await expectRevert(registry.write.setPolicy([deviceId, false, device.address], { account: stranger.account }), "NotOwner");

      const pause = await owner.signTypedData({
        domain, types: TYPES, primaryType: "SetPolicy",
        message: { deviceId, active: false, signer: device.address, policyNonce: 1n, deadline: FAR_FUTURE },
      });
      await registry.write.setPolicyWithSig([deviceId, false, device.address, 1n, FAR_FUTURE, pause], { account: relayer.account });

      const r = record();
      await expectRevert(registry.write.recordWithSig([r, await signRecord(device, r)], { account: relayer.account }), "DevicePaused");

      await expectRevert(registry.write.setPolicyWithSig([deviceId, false, device.address, 1n, FAR_FUTURE, pause], { account: relayer.account }), "InvalidNonce");

      const newDevice = privateKeyToAccount(generatePrivateKey());
      const rotate = await owner.signTypedData({
        domain, types: TYPES, primaryType: "SetPolicy",
        message: { deviceId, active: true, signer: newDevice.address, policyNonce: 2n, deadline: FAR_FUTURE },
      });
      await registry.write.setPolicyWithSig([deviceId, true, newDevice.address, 2n, FAR_FUTURE, rotate], { account: relayer.account });

      await expectRevert(registry.write.recordWithSig([r, await signRecord(device, r)], { account: relayer.account }), "InvalidSignature");
      await registry.write.recordWithSig([r, await signRecord(newDevice, r)], { account: relayer.account });
    });

    it("transfers ownership without changing the device id", async () => {
      const { viem, registry, stranger, deviceId } = await setup();
      const controller = privateKeyToAccount(generatePrivateKey());
      const safe = await viem.deployContract("MockSmartAccount", [controller.address]);
      const device = privateKeyToAccount(generatePrivateKey());
      // Register directly from the smart account, then hand over to `stranger`.
      const [funder] = await viem.getWalletClients();
      await funder.sendTransaction({ to: controller.address, value: 10n ** 18n });
      const id = deviceIdOf(safe.address, ROUTE);
      await safe.write.execute(
        [registry.address, encodeFunctionData({ abi: registry.abi, functionName: "registerDevice", args: [ROUTE, device.address] })],
        { account: controller },
      );
      await safe.write.execute(
        [registry.address, encodeFunctionData({ abi: registry.abi, functionName: "transferDeviceOwnership", args: [id, stranger.account.address] })],
        { account: controller },
      );
      assert.equal(getAddress((await registry.read.getDevice([id])).owner), getAddress(stranger.account.address));
      await expectRevert(registry.write.transferDeviceOwnership([id, "0x0000000000000000000000000000000000000000"], { account: stranger.account }), "ZeroAddress");
      void deviceId;
    });
  });
});
