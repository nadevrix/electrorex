/**
 * End-to-end test against a real EVM: a local Hardhat node posing as Arbitrum Sepolia (chainId 421614).
 *
 *   pnpm test:e2e
 *   EDGE=1 DATABASE_URL=postgres://… pnpm test:e2e   the gateway as it runs in Cloudflare; needs `pnpm build:web` before
 *
 * 1. Starts `hardhat node`, deploys ElectrorexRegistry, ElectrorexDeviceAccount and CoinCredit.
 * 2. Starts the gateway in live mode (embedded Postgres) with a relayer and a separate owner key.
 * 3. Uses the TypeScript SDK exactly like a dashboard and like devices would:
 *    - a custodial vending machine records a coin sale (lazy on-chain registration),
 *    - the same machine tokenizes the coins: it calls CoinCredit.tokenizeCoins as msg.sender (EIP-7702),
 *    - an edge (Level 2) sensor signs a negative reading on its own key,
 *    - a command round-trip (CMD -> ACK),
 *    - the machine uses its wallet: buys in a store nobody linked, sends the NFT, pays, sends tokens, signs.
 * 4. Verifies everything on-chain. The relayer pays all the gas.
 */
import fs from "node:fs";
import path from "node:path";
import { keccak256, parseAbiItem, parseEther, toHex, verifyMessage, type Address, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { ElectrorexClient, ElectrorexDevice } from "@electrorex/sdk";
import { startLocalNetwork, stopLocalNetwork } from "./local-network.js";

const EDGE_KEY = "0x4c0883a69102937d6231471b5dbb6204fe5129617082792ae468d01a3f362318" as Hex;
const GATEWAY_PORT = 4100;
const step = (msg: string) => console.log(`\n▶ ${msg}`);
const ok = (msg: string) => console.log(`  ✔ ${msg}`);

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(`Assertion failed: ${msg}`);
}

async function waitForEvent(client: ElectrorexClient, server: string, eventId: string, timeoutMs = 60_000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const { events } = await client.listServerEvents(server, { limit: 50 });
    const ev = events.find((e) => e.event_id === eventId);
    if (ev && (ev.status === "TX_CONFIRMED" || ev.status === "FAILED")) return ev;
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error(`Event ${eventId} did not settle`);
}

async function main() {
  const logDir = fs.mkdtempSync(path.join(process.env.TMPDIR ?? "/tmp", "electrorex-e2e-"));
  console.log(`Logs: ${logDir}`);

  step("Starting a local EVM as Arbitrum Sepolia (chainId 421614) and the gateway in live mode");
  const local = await startLocalNetwork({ rpcPort: 8546, gatewayPort: GATEWAY_PORT, databaseUrl: process.env.DATABASE_URL ?? "pglite://memory", logDir, edge: Boolean(process.env.EDGE) });
  const { publicClient, operator, registry, accountImpl, credit, store, gatewayUrl: GATEWAY } = local;
  ok(`registry ${registry.address}, account ${accountImpl.address}, store ${store.address}`);
  const client = new ElectrorexClient({ baseUrl: GATEWAY });
  const health = await client.health();
  assert(health.liveEnabled, "gateway should be live");
  ok(`live on ${health.defaultChain}, relayer ${health.chains["arbitrum-sepolia"].relayerAddress}`);

  step("Operator signs up, creates a server and a vending machine");
  const auth = await client.register("operator", "e2e-password-123");
  client.setToken(auth.token);
  const { server, serverKey } = await client.createServer({ name: "Vending North" });
  const { device: machine, deviceSecret } = await client.createDevice(server.slug, { name: "machine-1", chipType: "ESP32" });
  ok(`machine ${machine.route} wallet ${machine.device_wallet}`);

  step("A coin is inserted: the machine records a CASH_SALE");
  const esp32 = new ElectrorexDevice({ baseUrl: GATEWAY, route: machine.route, secret: deviceSecret });
  const sale = await esp32.recordEvent({ eventId: "coin_0001", kind: "CASH_SALE", subject: "coin-acceptor", value: "5.00", unit: "BOB", data: { pulses: 5 } });
  assert(sale.status === "QUEUED", "202 QUEUED");
  const saleEv = await waitForEvent(client, server.slug, "coin_0001");
  assert(saleEv.status === "TX_CONFIRMED", `sale confirmed (got ${saleEv.status}: ${saleEv.error_message})`);
  const recorded = await publicClient.getLogs({
    address: registry.address,
    event: parseAbiItem("event DataRecorded(bytes32 indexed deviceId, address indexed signer, uint8 indexed kind, bytes32 subjectHash, int256 value, uint8 decimals, string unit, bytes32 payloadHash, uint64 nonce)"),
    fromBlock: 0n,
  });
  assert(recorded.length === 1 && recorded[0]!.args.value === 500n && recorded[0]!.args.decimals === 2, "DataRecorded(500, 2)");
  ok(`on-chain ${saleEv.tx_hash}`);

  step("The machine tokenizes the coins: CoinCredit.tokenizeCoins(customer, 500) with msg.sender = machine");
  await operator.writeContract({
    address: credit.address,
    abi: credit.abi,
    functionName: "grantRole",
    args: [keccak256(toHex("MACHINE_ROLE")), machine.device_wallet as Address],
  });
  await client.upsertContract(server.slug, { name: "CoinCredit", contractAddress: credit.address, abi: credit.abi as unknown[], allowedFunctions: ["tokenizeCoins"] });
  const customer = "0x000000000000000000000000000000000000c0de" as Address;
  const receiptId = keccak256(toHex(`${machine.route}:coin_0001`));
  await esp32.callContract({ eventId: "mint_0001", contractTarget: credit.address, functionName: "tokenizeCoins", args: [customer, "500", receiptId] });
  const mintEv = await waitForEvent(client, server.slug, "mint_0001", 90_000);
  assert(mintEv.status === "TX_CONFIRMED", `mint confirmed (got ${mintEv.status}: ${mintEv.error_message})`);
  const balance = (await publicClient.readContract({ address: credit.address, abi: credit.abi, functionName: "balanceOf", args: [customer] })) as bigint;
  assert(balance === 500n, `customer holds 5.00 CREDIT (got ${balance})`);
  const code = await publicClient.getCode({ address: machine.device_wallet as Address });
  assert(code?.toLowerCase() === `0xef0100${accountImpl.address.slice(2).toLowerCase()}`, "machine wallet delegated via EIP-7702");
  assert((await publicClient.getBalance({ address: machine.device_wallet as Address })) === 0n, "machine holds 0 ETH");
  ok(`customer balance 5.00 CREDIT, machine still has 0 ETH (${mintEv.tx_hash})`);

  step("An edge (Level 2) sensor signs a negative reading with its own key");
  const edgeAddress = privateKeyToAccount(EDGE_KEY).address;
  const { device: sensor, deviceSecret: sensorSecret } = await client.createDevice(server.slug, {
    name: "freezer-sensor",
    chipType: "ESP32",
    signingMode: "EDGE_ECDSA",
    deviceWallet: edgeAddress,
  });
  const sensorClient = new ElectrorexDevice({ baseUrl: GATEWAY, route: sensor.route, secret: sensorSecret, edgePrivateKey: EDGE_KEY });
  await sensorClient.recordEvent({ eventId: "temp_0001", subject: "temperature", value: "-18.25", unit: "C", data: { probe: "ds18b20" } });
  const tempEv = await waitForEvent(client, server.slug, "temp_0001");
  assert(tempEv.status === "TX_CONFIRMED", `edge reading confirmed (got ${tempEv.status}: ${tempEv.error_message})`);
  ok(`signed on the device by ${edgeAddress}`);

  step("Command round-trip (CMD -> ACK) through the Server Key, like a USB bridge");
  const viaBridge = new ElectrorexDevice({ baseUrl: GATEWAY, route: machine.route, secret: serverKey });
  await client.sendCommand(machine.id, { action: "DISPENSE", params: { slot: 1 }, ttlSeconds: 60 });
  const cmd = await viaBridge.pollCommand();
  assert(cmd?.action === "DISPENSE", "command delivered");
  await viaBridge.ack(cmd!.id, "OK", { dispensed: true });
  const detail = await client.getDevice(machine.id);
  assert(detail.commands[0]?.status === "ACK_OK", "command acknowledged");
  ok("DISPENSE acknowledged");

  step("Wallet: the machine buys in a store that nobody linked to its server");
  const wallet = esp32.wallet;
  const machineWallet = machine.device_wallet as Address;
  const mined = async (hash: Hex) => publicClient.waitForTransactionReceipt({ hash });
  const refused = async (action: Promise<unknown>, pattern: RegExp) => {
    const err = await action.then(() => null, (e: Error) => e);
    assert(err && pattern.test(err.message), `expected a refusal like ${pattern}, got: ${err?.message ?? "success"}`);
    ok(`refused: ${err.message}`);
  };
  const price = parseEther("0.002");
  await mined(await operator.writeContract({ address: store.address, abi: store.abi, functionName: "addItem", args: ["Cold drink", price, 1n] }));
  const buy = { contract: store.address, function: "buy(uint256)", args: [0], value: "0.002" };
  await refused(wallet.call(buy), /Not enough ETH/);

  await mined(await operator.sendTransaction({ to: machineWallet, value: parseEther("0.1") }));
  assert((await wallet.balance()) === "0.1", "the machine sees its balance");
  assert((await wallet.read({ contract: store.address, function: "priceOf(uint256) returns (uint256)", args: [0] })) === price.toString(), "reads the price");
  await refused(wallet.call({ ...buy, value: "0.001" }), /would fail: wrong price/);
  const bought = await wallet.waitFor(await wallet.call({ ...buy, eventId: "buy_0001" }), { intervalMs: 300 });
  const ownerOf = async () => (await publicClient.readContract({ address: store.address, abi: store.abi, functionName: "ownerOf", args: [1n] })) as Address;
  assert((await ownerOf()).toLowerCase() === machineWallet.toLowerCase(), "the machine owns what it bought");
  assert((await publicClient.getBalance({ address: machineWallet })) === parseEther("0.098"), "it paid the price and no gas");
  const again = await wallet.call({ ...buy, eventId: "buy_0001" });
  assert(again.cached && again.tx_hash === bought.tx_hash, "a retry does not buy twice");
  await refused(wallet.call(buy), /would fail: sold out/);
  ok(`bought for 0.002 ETH (${bought.tx_hash})`);

  step("Wallet: send the NFT, pay a person and send tokens, one after another");
  const friend = "0x000000000000000000000000000000000000bEEF" as Address;
  await mined(await operator.writeContract({ address: credit.address, abi: credit.abi, functionName: "grantRole", args: [keccak256(toHex("MACHINE_ROLE")), operator.account.address] }));
  await mined(await operator.writeContract({ address: credit.address, abi: credit.abi, functionName: "tokenizeCoins", args: [machineWallet, 300n, keccak256(toHex("e2e"))] }));
  const sent = [
    await wallet.sendNft({ contract: store.address, tokenId: 1, to: friend }),
    await wallet.send({ to: friend, amount: "0.003" }),
    await wallet.send({ to: friend, amount: "1.25", token: credit.address }),
  ];
  for (const action of sent) await wallet.waitFor(action, { intervalMs: 300 });
  assert((await ownerOf()) === friend, "NFT delivered");
  assert((await publicClient.getBalance({ address: friend })) === parseEther("0.003"), "payment delivered");
  assert((await wallet.balance(credit.address)) === "1.75", "1.75 CREDIT left");
  ok("NFT, 0.003 ETH and 1.25 CREDIT delivered");

  step("Wallet: one board charges and another one pays it");
  const { device: seller, deviceSecret: sellerSecret } = await client.createDevice(server.slug, { name: "Battery machine", chipType: "ESP32" });
  const till = new ElectrorexDevice({ baseUrl: GATEWAY, route: seller.route, secret: sellerSecret }).wallet;
  assert((await till.waitForPayment("0.0005", { timeoutMs: 0 })) === false, "nobody has paid yet");
  const paying = wallet.send({ to: seller.device_wallet, amount: "0.0005" });
  assert(await till.waitForPayment("0.0005", { timeoutMs: 20_000, intervalMs: 300 }), "the seller knows that it was paid");
  await wallet.waitFor(await paying, { intervalMs: 300 });
  assert((await till.waitForPayment("0.0005", { timeoutMs: 0 })) === false, "one payment counts once");
  assert((await till.balance()) === "0.0005", "the money is in the wallet of the seller");
  ok("0.0005 ETH from one board to another, and the seller delivered");

  step("Wallet: signature and the limits set by the owner");
  const signed = await wallet.sign("hello from the machine");
  assert(await verifyMessage({ address: machineWallet, message: signed.message, signature: signed.signature }), "valid signature");
  await refused(wallet.send({ to: friend, amount: "0.06" }), /Daily spending limit/);
  await client.updateDevicePolicy(machine.id, { walletAccess: "LINKED_ONLY" });
  await refused(wallet.send({ to: friend, amount: "0.001" }), /approved contracts/);
  await esp32.callContract({ eventId: "mint_0002", contractTarget: credit.address, functionName: "tokenizeCoins", args: [customer, "100", keccak256(toHex("e2e-2"))] });
  assert((await waitForEvent(client, server.slug, "mint_0002")).status === "TX_CONFIRMED", "linked contracts still work");
  const anyTarget = (await publicClient.readContract({ address: registry.address, abi: registry.abi, functionName: "ANY_TARGET" })) as Address;
  const open = () => publicClient.readContract({ address: registry.address, abi: registry.abi, functionName: "isAllowedTarget", args: [machine.device_id, anyTarget] });
  assert((await open()) === false, "the restriction is enforced on-chain");
  const rescue = await client.sendFromDevice(machine.id, { to: operator.account.address, amount: "0.09" });
  const rescued = await waitForEvent(client, server.slug, rescue.event_id);
  assert(rescued.status === "TX_CONFIRMED", `the owner can always move the funds (got ${rescued.status}: ${rescued.error_message})`);
  assert((await open()) === false, "moving funds as the owner does not open the wallet");
  ok("restricted on-chain; the owner moved 0.09 ETH out");

  step("A board is deleted and another one takes its name: the new wallet works");
  const { device: first, deviceSecret: firstSecret } = await client.createDevice(server.slug, { name: "Garden", chipType: "ESP32" });
  const garden = (secret: string) => new ElectrorexDevice({ baseUrl: GATEWAY, route: first.route, secret });
  await garden(firstSecret).recordEvent({ eventId: "soil_0001", subject: "soil", value: "41", unit: "%" });
  assert((await waitForEvent(client, server.slug, "soil_0001")).status === "TX_CONFIRMED", "the first board wrote its reading");
  await client.deleteDevice(server.slug, first.id);
  const { device: second, deviceSecret: secondSecret } = await client.createDevice(server.slug, { name: "Garden", chipType: "ESP32" });
  assert(second.route === first.route && second.device_wallet !== first.device_wallet, "same route, another wallet");
  await garden(secondSecret).recordEvent({ eventId: "soil_0002", subject: "soil", value: "39", unit: "%" });
  const rewritten = await waitForEvent(client, server.slug, "soil_0002");
  assert(rewritten.status === "TX_CONFIRMED", `the new board writes too (got ${rewritten.status}: ${rewritten.error_message})`);
  const onchain = (await publicClient.readContract({ address: registry.address, abi: registry.abi, functionName: "getDevice", args: [second.device_id] })) as { signer: Address };
  assert(onchain.signer.toLowerCase() === second.device_wallet.toLowerCase(), "the registry names the new wallet");
  ok("the registry follows the board that exists now");

  console.log("\n✅ End-to-end test passed.");
}

main()
  .catch((err) => {
    console.error(`\n❌ ${err instanceof Error ? err.stack : err}`);
    process.exitCode = 1;
  })
  .finally(() => {
    stopLocalNetwork();
  });
