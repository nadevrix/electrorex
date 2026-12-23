import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { inspect } from "node:util";
import { network } from "hardhat";
import {
  createWalletClient,
  custom,
  encodeAbiParameters,
  encodeFunctionData,
  getAddress,
  keccak256,
  parseEther,
  toFunctionSelector,
  toHex,
  zeroHash,
  type Address,
  type Hex,
} from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";

const FAR_FUTURE = 2n ** 63n;
const ROUTE = "alice/vending-north/sp1";

const REGISTRY_TYPES = {
  RegisterDevice: [
    { name: "routeHash", type: "bytes32" },
    { name: "owner", type: "address" },
    { name: "signer", type: "address" },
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

const ACCOUNT_TYPES = {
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
} as const;

async function expectRevert(promise: Promise<unknown>, errorName: string): Promise<void> {
  try {
    await promise;
  } catch (err) {
    const text = inspect(err, { depth: 8 });
    assert.ok(
      text.includes(`${errorName}(`) || text.includes(toFunctionSelector(`${errorName}()`)),
      `expected revert ${errorName}, got: ${text.split("\n").slice(0, 3).join(" | ")}`,
    );
    return;
  }
  assert.fail(`expected revert ${errorName}, but the call succeeded`);
}

async function setup() {
  const { viem, provider } = await network.create();
  const publicClient = await viem.getPublicClient();
  const [funder] = await viem.getWalletClients();
  const chainId = await publicClient.getChainId();

  // A relayer with a local key, so it can send EIP-7702 (type 4) transactions.
  const relayerAccount = privateKeyToAccount(generatePrivateKey());
  await funder.sendTransaction({ to: relayerAccount.address, value: parseEther("10") });
  const relayer = createWalletClient({ account: relayerAccount, chain: publicClient.chain, transport: custom(provider) });

  const registry = await viem.deployContract("ElectrorexRegistry");
  const accountImpl = await viem.deployContract("ElectrorexDeviceAccount", [registry.address]);
  const target = await viem.deployContract("CallTarget");
  const credit = await viem.deployContract("CoinCredit", [funder.account.address]);

  const owner = privateKeyToAccount(generatePrivateKey());
  const device = privateKeyToAccount(generatePrivateKey());
  const deviceId = keccak256(
    encodeAbiParameters([{ type: "address" }, { type: "bytes32" }], [owner.address, keccak256(toHex(ROUTE))]),
  );
  const registryDomain = { name: "ElectrorexRegistry", version: "2", chainId, verifyingContract: registry.address } as const;
  const accountDomain = { name: "ElectrorexDeviceAccount", version: "1", chainId, verifyingContract: device.address } as const;

  const ownerSig = await owner.signTypedData({
    domain: registryDomain,
    types: REGISTRY_TYPES,
    primaryType: "RegisterDevice",
    message: { routeHash: keccak256(toHex(ROUTE)), owner: owner.address, signer: device.address, deadline: FAR_FUTURE },
  });
  await registry.write.registerDeviceWithSig([{ route: ROUTE, owner: owner.address, signer: device.address, deadline: FAR_FUTURE }, ownerSig]);

  let policyNonce = 0n;
  async function allow(addr: Address, allowed = true) {
    policyNonce += 1n;
    const sig = await owner.signTypedData({
      domain: registryDomain, types: REGISTRY_TYPES, primaryType: "SetAllowedTarget",
      message: { deviceId, target: addr, allowed, policyNonce, deadline: FAR_FUTURE },
    });
    await registry.write.setAllowedTargetWithSig([deviceId, addr, allowed, policyNonce, FAR_FUTURE, sig]);
  }
  async function setActive(active: boolean) {
    policyNonce += 1n;
    const sig = await owner.signTypedData({
      domain: registryDomain, types: REGISTRY_TYPES, primaryType: "SetPolicy",
      message: { deviceId, active, signer: device.address, policyNonce, deadline: FAR_FUTURE },
    });
    await registry.write.setPolicyWithSig([deviceId, active, device.address, policyNonce, FAR_FUTURE, sig]);
  }

  let delegated = false;
  /** Relays a device-signed batch to the device's own address, delegating it on first use. */
  async function execute(calls: { target: Address; value: bigint; data: Hex }[], nonce: bigint, signer = device) {
    const signature = await signer.signTypedData({
      domain: accountDomain, types: ACCOUNT_TYPES, primaryType: "Execute",
      message: { deviceId, calls, payloadHash: zeroHash, nonce, deadline: FAR_FUTURE },
    });
    const data = encodeFunctionData({
      abi: accountImpl.abi,
      functionName: "execute",
      args: [deviceId, calls, zeroHash, nonce, FAR_FUTURE, signature],
    });
    const authorizationList = delegated
      ? undefined
      : [await device.signAuthorization({ contractAddress: accountImpl.address, chainId, nonce: 0 })];
    await publicClient.call({ account: relayerAccount, to: device.address, data, authorizationList });
    const hash = await relayer.sendTransaction({ to: device.address, data, authorizationList });
    const receipt = await publicClient.waitForTransactionReceipt({ hash });
    assert.equal(receipt.status, "success");
    delegated = true;
  }

  const asAccount = () => viem.getContractAt("ElectrorexDeviceAccount", device.address);

  return { publicClient, viem, funder, registry, accountImpl, target, credit, device, deviceId, allow, setActive, execute, asAccount };
}

const ping = (v: bigint) => encodeFunctionData({ abi: [{ type: "function", name: "ping", inputs: [{ name: "value", type: "uint256" }], outputs: [], stateMutability: "payable" }], args: [v] });

describe("ElectrorexDeviceAccount (EIP-7702)", () => {
  it("lets a 0-ETH device act as msg.sender on allowed contracts, gas paid by a relayer", async () => {
    const { publicClient, target, device, allow, execute, asAccount } = await setup();
    await allow(target.address);
    await execute([{ target: target.address, value: 0n, data: ping(42n) }], 0n);

    assert.equal(getAddress(await target.read.lastSender()), getAddress(device.address));
    assert.equal(await target.read.lastValue(), 42n);
    assert.equal(await publicClient.getBalance({ address: device.address }), 0n);
    assert.equal(await (await asAccount()).read.nonce(), 1n);

    await execute([{ target: target.address, value: 0n, data: ping(7n) }], 1n);
    assert.equal(await target.read.lastValue(), 7n);
  });

  it("tokenizes physical coins: the machine mints CoinCredit to a customer as a plain role holder", async () => {
    const { funder, credit, device, allow, execute } = await setup();
    const customer = privateKeyToAccount(generatePrivateKey()).address;
    await credit.write.grantRole([await credit.read.MACHINE_ROLE(), device.address], { account: funder.account });
    await allow(credit.address);

    const receipt = keccak256(toHex("alice/vending-north/sp1:evt_001"));
    const mint = encodeFunctionData({ abi: credit.abi, functionName: "tokenizeCoins", args: [customer, 500n, receipt] });
    await execute([{ target: credit.address, value: 0n, data: mint }], 0n);
    assert.equal(await credit.read.balanceOf([customer]), 500n);

    const [ev] = await credit.getEvents.CoinsTokenized();
    assert.equal(getAddress(ev.args.machine!), getAddress(device.address));
  });

  it("enforces the owner's policy: allowed targets and Kill Switch", async () => {
    const { target, allow, setActive, execute } = await setup();
    const call = [{ target: target.address, value: 0n, data: ping(1n) }];
    await expectRevert(execute(call, 0n), "NotAllowed");

    await allow(target.address);
    await setActive(false);
    await expectRevert(execute(call, 0n), "NotAllowed");

    await setActive(true);
    await execute(call, 0n);
    await allow(target.address, false);
    await expectRevert(execute(call, 1n), "NotAllowed");
  });

  it("rejects foreign signatures and replays, and bubbles failing calls", async () => {
    const { target, allow, execute } = await setup();
    await allow(target.address);
    const ok = [{ target: target.address, value: 0n, data: ping(1n) }];

    await expectRevert(execute(ok, 0n, privateKeyToAccount(generatePrivateKey())), "InvalidSignature");
    await execute(ok, 0n);
    await expectRevert(execute(ok, 0n), "InvalidNonce");

    const boom = encodeFunctionData({ abi: target.abi, functionName: "boom" });
    await expectRevert(execute([{ target: target.address, value: 0n, data: boom }], 1n), "CallFailed");
  });

  it("validates device signatures for other protocols (ERC-1271) and accepts NFTs", async () => {
    const { device, allow, target, execute, asAccount } = await setup();
    await allow(target.address);
    await execute([{ target: target.address, value: 0n, data: ping(1n) }], 0n); // delegates the account
    const account = await asAccount();
    const hash = keccak256(toHex("hello"));
    const sig = await device.sign({ hash });
    assert.equal(await account.read.isValidSignature([hash, sig]), "0x1626ba7e");
    const other = await privateKeyToAccount(generatePrivateKey()).sign({ hash });
    assert.equal(await account.read.isValidSignature([hash, other]), "0xffffffff");
    assert.equal(await account.read.supportsInterface(["0x150b7a02"]), true);
  });

  it("opens the wallet to any address with one policy, except the registry, and can close it again", async () => {
    const { registry, target, credit, allow, setActive, execute } = await setup();
    const any = await registry.read.ANY_TARGET();
    const call = [{ target: target.address, value: 0n, data: ping(1n) }];
    await expectRevert(execute(call, 0n), "NotAllowed");

    await allow(any);
    await execute(call, 0n);
    const approve = encodeFunctionData({ abi: credit.abi, functionName: "approve", args: [target.address, 5n] });
    await execute([{ target: credit.address, value: 0n, data: approve }], 1n);
    const register = encodeFunctionData({ abi: registry.abi, functionName: "registerDevice", args: ["x", target.address] });
    await expectRevert(execute([{ target: registry.address, value: 0n, data: register }], 2n), "NotAllowed");

    await setActive(false);
    await expectRevert(execute(call, 2n), "NotAllowed");
    await setActive(true);
    await allow(any, false);
    await expectRevert(execute(call, 2n), "NotAllowed");
  });

  it("buys in a third-party store with its own balance, receives the NFT and sends it on", async () => {
    const { publicClient, viem, funder, registry, device, allow, execute } = await setup();
    const seller = privateKeyToAccount(generatePrivateKey()).address;
    const store = await viem.deployContract("DemoStore", [funder.account.address]);
    const price = parseEther("0.01");
    await store.write.addItem(["Cold drink", price, 2n], { account: funder.account });
    await allow(await registry.read.ANY_TARGET());
    await funder.sendTransaction({ to: device.address, value: parseEther("0.025") });

    const buy = encodeFunctionData({ abi: store.abi, functionName: "buy", args: [0n] });
    await expectRevert(execute([{ target: store.address, value: price - 1n, data: buy }], 0n), "CallFailed");
    await execute([{ target: store.address, value: price, data: buy }], 0n);
    assert.equal(getAddress(await store.read.ownerOf([1n])), getAddress(device.address));
    assert.equal(await publicClient.getBalance({ address: device.address }), parseEther("0.015"));
    assert.equal(await publicClient.getBalance({ address: store.address }), price);

    // Plain payment and NFT transfer in the same batch.
    const give = encodeFunctionData({ abi: store.abi, functionName: "safeTransferFrom", args: [device.address, seller, 1n] });
    await execute([{ target: seller, value: parseEther("0.005"), data: "0x" }, { target: store.address, value: 0n, data: give }], 1n);
    assert.equal(await publicClient.getBalance({ address: seller }), parseEther("0.005"));
    assert.equal(getAddress(await store.read.ownerOf([1n])), getAddress(seller));
  });
});
