import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { network } from "hardhat";
import { encodeFunctionData, keccak256, toHex } from "viem";
import { privateKeyToAccount, generatePrivateKey } from "viem/accounts";

describe("ElectrorexRegistry (Arbitrum EVM)", () => {
  const DOMAIN_NAME = "ElectrorexRegistry";
  const DOMAIN_VERSION = "2";

  const TYPES = {
    RegisterDevice: [
      { name: "routeHash", type: "bytes32" },
      { name: "owner", type: "address" },
      { name: "deviceWallet", type: "address" },
      { name: "policyNonce", type: "uint64" },
      { name: "deadline", type: "uint256" },
    ],
    RecordEvent: [
      { name: "routeHash", type: "bytes32" },
      { name: "kind", type: "uint8" },
      { name: "subjectHash", type: "bytes32" },
      { name: "numericValue", type: "uint256" },
      { name: "unit", type: "string" },
      { name: "payloadHash", type: "bytes32" },
      { name: "nonce", type: "uint64" },
      { name: "deadline", type: "uint256" },
    ],
    ExecuteIntent: [
      { name: "routeHash", type: "bytes32" },
      { name: "target", type: "address" },
      { name: "callDataHash", type: "bytes32" },
      { name: "payloadHash", type: "bytes32" },
      { name: "nonce", type: "uint64" },
      { name: "deadline", type: "uint256" },
    ],
    SetPolicy: [
      { name: "routeHash", type: "bytes32" },
      { name: "isActive", type: "bool" },
      { name: "newDeviceWallet", type: "address" },
      { name: "policyNonce", type: "uint64" },
      { name: "deadline", type: "uint256" },
    ],
    SetContractWhitelist: [
      { name: "routeHash", type: "bytes32" },
      { name: "target", type: "address" },
      { name: "allowed", type: "bool" },
      { name: "policyNonce", type: "uint64" },
      { name: "deadline", type: "uint256" },
    ],
  } as const;

  async function setup() {
    const conn = await network.create();
    const { viem } = conn;
    const publicClient = await viem.getPublicClient();
    const [relayerClient, externalOwnerClient] = await viem.getWalletClients();
    const registry = await viem.deployContract("ElectrorexRegistry");
    const target = await viem.deployContract("MockClientTarget");
    const chainId = await publicClient.getChainId();

    const domain = {
      name: DOMAIN_NAME,
      version: DOMAIN_VERSION,
      chainId,
      verifyingContract: registry.address,
    } as const;

    const ownerAccount = privateKeyToAccount(generatePrivateKey());
    const deviceAccount = privateKeyToAccount(generatePrivateKey());

    return {
      publicClient,
      relayerClient,
      externalOwnerClient,
      registry,
      target,
      domain,
      ownerAccount,
      deviceAccount,
    };
  }

  it("bootstraps device on first event and records subsequent events with 0 ETH on owner and device", async () => {
    const { publicClient, registry, domain, ownerAccount, deviceAccount } = await setup();

    const route = "acme/expendedoras-norte/sp1";
    const routeHash = keccak256(toHex(route));
    const subjectHash = keccak256(toHex("slot-1-bebida"));
    const payloadHash = keccak256(toHex(JSON.stringify({ pulses: 5, source: "COIN_ACCEPTOR" })));
    const deadline = BigInt(Math.floor(Date.now() / 1000) + 3600);

    // Verify 0 ETH on both off-chain accounts
    assert.equal(await publicClient.getBalance({ address: ownerAccount.address }), 0n);
    assert.equal(await publicClient.getBalance({ address: deviceAccount.address }), 0n);

    const ownerSig = await ownerAccount.signTypedData({
      domain,
      types: TYPES,
      primaryType: "RegisterDevice",
      message: {
        routeHash,
        owner: ownerAccount.address,
        deviceWallet: deviceAccount.address,
        policyNonce: 0n,
        deadline,
      },
    });

    const deviceSig1 = await deviceAccount.signTypedData({
      domain,
      types: TYPES,
      primaryType: "RecordEvent",
      message: {
        routeHash,
        kind: 0,
        subjectHash,
        numericValue: 500n,
        unit: "BOB",
        payloadHash,
        nonce: 1n,
        deadline,
      },
    });

    await registry.write.bootstrapAndRecordEventWithSig([
      routeHash,
      route,
      ownerAccount.address,
      deviceAccount.address,
      deadline,
      ownerSig,
      0,
      subjectHash,
      500n,
      "BOB",
      payloadHash,
      1n,
      deadline,
      deviceSig1,
    ]);

    const devState = (await registry.read.devices([routeHash])) as readonly [
      `0x${string}`,
      `0x${string}`,
      bigint,
      bigint,
      boolean,
      boolean,
    ];
    assert.equal(devState[0].toLowerCase(), ownerAccount.address.toLowerCase());
    assert.equal(devState[1].toLowerCase(), deviceAccount.address.toLowerCase());
    assert.equal(devState[2], 1n); // nonce
    assert.equal(devState[4], true); // isActive
    assert.equal(devState[5], true); // registered

    // Subsequent event directly via recordEventWithSig
    const deviceSig2 = await deviceAccount.signTypedData({
      domain,
      types: TYPES,
      primaryType: "RecordEvent",
      message: {
        routeHash,
        kind: 1,
        subjectHash: keccak256(toHex("daily-summary")),
        numericValue: 42n,
        unit: "kWh",
        payloadHash,
        nonce: 2n,
        deadline,
      },
    });

    await registry.write.recordEventWithSig([
      routeHash,
      1,
      keccak256(toHex("daily-summary")),
      42n,
      "kWh",
      payloadHash,
      2n,
      deadline,
      deviceSig2,
    ]);

    const updated = (await registry.read.devices([routeHash])) as readonly [
      `0x${string}`,
      `0x${string}`,
      bigint,
      bigint,
      boolean,
      boolean,
    ];
    assert.equal(updated[2], 2n);

    // Reject replay with stale nonce
    await assert.rejects(
      registry.write.recordEventWithSig([
        routeHash,
        1,
        keccak256(toHex("daily-summary")),
        42n,
        "kWh",
        payloadHash,
        2n,
        deadline,
        deviceSig2,
      ])
    );
  });

  it("enforces owner whitelist and executes delegated contract intents (CALL_CONTRACT)", async () => {
    const { externalOwnerClient, registry, target, domain, deviceAccount } = await setup();

    const route = "ganado/finca-a/balanza-1";
    const routeHash = keccak256(toHex(route));
    const deadline = BigInt(Math.floor(Date.now() / 1000) + 3600);

    // Owner registers device directly (externalOwnerClient is msg.sender)
    await registry.write.registerDevice([routeHash, route, deviceAccount.address], {
      account: externalOwnerClient.account,
    });

    const callData = encodeFunctionData({
      abi: target.abi,
      functionName: "recordAsset",
      args: ["lote-042", 418n],
    });
    const callDataHash = keccak256(callData);
    const payloadHash = keccak256(toHex(JSON.stringify({ asset: "lote-042", kg: 418 })));

    const intentSig1 = await deviceAccount.signTypedData({
      domain,
      types: TYPES,
      primaryType: "ExecuteIntent",
      message: {
        routeHash,
        target: target.address,
        callDataHash,
        payloadHash,
        nonce: 1n,
        deadline,
      },
    });

    // Must fail before owner whitelists target
    await assert.rejects(
      registry.write.executeContractIntentWithSig([
        routeHash,
        target.address,
        callData,
        payloadHash,
        1n,
        deadline,
        intentSig1,
      ])
    );

    // Whitelist target as owner
    await registry.write.setContractWhitelist([routeHash, target.address, true], {
      account: externalOwnerClient.account,
    });

    await registry.write.executeContractIntentWithSig([
      routeHash,
      target.address,
      callData,
      payloadHash,
      1n,
      deadline,
      intentSig1,
    ]);

    const lastCaller = (await target.read.lastCaller()) as `0x${string}`;
    assert.equal(lastCaller.toLowerCase(), registry.address.toLowerCase());
    assert.equal(await target.read.lastAssetId(), "lote-042");
    assert.equal(await target.read.lastValue(), 418n);
    assert.equal(await target.read.callCount(), 1n);
  });

  it("blocks events when Kill Switch is activated by owner (direct or EIP-712)", async () => {
    const { registry, domain, ownerAccount, deviceAccount } = await setup();

    const route = "planta/linea-1/sp9";
    const routeHash = keccak256(toHex(route));
    const deadline = BigInt(Math.floor(Date.now() / 1000) + 3600);

    const ownerSig = await ownerAccount.signTypedData({
      domain,
      types: TYPES,
      primaryType: "RegisterDevice",
      message: {
        routeHash,
        owner: ownerAccount.address,
        deviceWallet: deviceAccount.address,
        policyNonce: 0n,
        deadline,
      },
    });

    await registry.write.registerDeviceWithSig([
      routeHash,
      route,
      ownerAccount.address,
      deviceAccount.address,
      deadline,
      ownerSig,
    ]);

    // Pause device via EIP-712 signed by owner (0 ETH on owner)
    const pauseSig = await ownerAccount.signTypedData({
      domain,
      types: TYPES,
      primaryType: "SetPolicy",
      message: {
        routeHash,
        isActive: false,
        newDeviceWallet: deviceAccount.address,
        policyNonce: 1n,
        deadline,
      },
    });

    await registry.write.setDevicePolicyWithSig([
      routeHash,
      false,
      deviceAccount.address,
      1n,
      deadline,
      pauseSig,
    ]);

    const payloadHash = keccak256(toHex("{}"));
    const subjectHash = keccak256(toHex("ping"));
    const devSig = await deviceAccount.signTypedData({
      domain,
      types: TYPES,
      primaryType: "RecordEvent",
      message: {
        routeHash,
        kind: 1,
        subjectHash,
        numericValue: 1n,
        unit: "unit",
        payloadHash,
        nonce: 1n,
        deadline,
      },
    });

    await assert.rejects(
      registry.write.recordEventWithSig([
        routeHash,
        1,
        subjectHash,
        1n,
        "unit",
        payloadHash,
        1n,
        deadline,
        devSig,
      ])
    );
  });
});
