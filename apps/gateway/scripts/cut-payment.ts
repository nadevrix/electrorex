/**
 * Stops the gateway in the middle of a payment, in each place where it could happen, starts another one on the
 * same database and checks on a local network that the money left the wallet exactly once.
 *
 *   pnpm test:cut
 */
import fs from "node:fs";
import path from "node:path";
import { parseEther, type Address, type Hex } from "viem";
import { OWNER_KEY, RELAYER_KEY, startLocalNetwork, stopLocalNetwork } from "./local-network.js";

const RPC_PORT = Number(process.env.RPC_PORT ?? 8556);
const SHOP = "0x00000000000000000000000000000000c0ffee00" as Address;
const PRICE = parseEther("0.001");
/** Another copy of src/ to test, such as an older one. */
const SRC = process.env.GATEWAY_SRC ?? "../src";

async function main() {
  const logDir = fs.mkdtempSync(path.join(process.env.TMPDIR ?? "/tmp", "electrorex-cut-"));
  const net = await startLocalNetwork({ rpcPort: RPC_PORT, gatewayPort: RPC_PORT + 1000, databaseUrl: "pglite://memory", logDir });
  Object.assign(process.env, {
    NODE_ENV: "development",
    ARBITRUM_SEPOLIA_RPC_URL: net.rpcUrl,
    REGISTRY_ADDRESS_ARBITRUM_SEPOLIA: net.registry.address,
    DEVICE_ACCOUNT_ADDRESS_ARBITRUM_SEPOLIA: net.accountImpl.address,
    RELAYER_PRIVATE_KEY: RELAYER_KEY,
    PLATFORM_OWNER_PRIVATE_KEY: OWNER_KEY,
  });
  const { EvmAdapter } = await import(`${SRC}/chain/evmAdapter.js`);
  const { TxWorker } = await import(`${SRC}/modules/txWorker.js`);
  const { buildGatewayApp } = await import(`${SRC}/app.js`);
  const { createPgliteDb } = await import(`${SRC}/infra/pglite.js`);
  const { migrateDatabase } = await import(`${SRC}/infra/db.js`);
  const db = await createPgliteDb("pglite://memory");
  await migrateDatabase(db);
  const { app } = await buildGatewayApp({ db, workerIntervalMs: 3_600_000 });
  await app.ready();
  const call = async (url: string, body?: unknown, token?: string) => {
    const res = await app.inject({ method: body ? "POST" : "GET", url, payload: body as object, headers: token ? { authorization: `Bearer ${token}` } : {} });
    if (res.statusCode >= 300) throw new Error(`${url}: ${res.statusCode} ${res.body}`);
    return res.json();
  };
  const { token } = await call("/v1/auth/register", { username: "shopkeeper", password: "cut-payment-123" });
  const { server } = await call("/v1/servers", { name: "shop" }, token);

  const dead = new Promise<never>(() => {});
  type Submit = (this: any, original: (...args: any[]) => Promise<any>, ...args: any[]) => Promise<any>;
  const lostAnswer = (when: "before" | "after"): Submit =>
    function (original, ...args) {
      const [job, onchain, record] = args;
      return original.call(this, job, onchain, async (tx: { rawTx: Hex }) => {
        await record(tx);
        if (when === "after") await net.publicClient.sendRawTransaction({ serializedTransaction: tx.rawTx });
        await dead;
      });
    };
  const cuts: Record<string, Submit> = {
    "before writing the payment down": async function (original, job, onchain) {
      return original.call(this, job, onchain, () => dead);
    },
    "after writing it down, before sending it": lostAnswer("before"),
    "right after sending it": SRC === "../src" ? lostAnswer("after") : async function (original, ...args) {
      await original.apply(this, args);
      return dead;
    },
    "never sent, and the gateway account moved on": async function (original, job, onchain, record) {
      return original.call(this, job, onchain, async (tx: { rawTx: Hex }) => {
        await record(tx);
        const { privateKeyToAccount } = await import("viem/accounts");
        const hash = await net.operator.sendTransaction({ account: privateKeyToAccount(RELAYER_KEY), to: SHOP, value: 0n });
        await net.publicClient.waitForTransactionReceipt({ hash });
        await dead;
      });
    },
  };

  let failed = 0;
  const only = process.env.CUT;
  for (const [name, submit] of Object.entries(cuts)) {
    if (only && !name.includes(only)) continue;
    const { device } = await call(`/v1/servers/${server.slug}/devices`, { name: "machine", chipType: "ESP32" }, token);
    await net.publicClient.waitForTransactionReceipt({ hash: await net.operator.sendTransaction({ to: device.device_wallet, value: parseEther("0.01") }) });
    // A first payment so that the wallet is registered and ready, as in daily use.
    await call(`/v1/devices/${device.id}/wallet/send`, { to: SHOP, amount: "0.0001", event_id: "warm_up" }, token);
    const healthy = new TxWorker(db, new EvmAdapter(), 3_600_000);
    await healthy.drain();

    const start = await net.publicClient.getBalance({ address: SHOP });
    await call(`/v1/devices/${device.id}/wallet/send`, { to: SHOP, amount: "0.001", event_id: "soda" }, token);
    const cut = new EvmAdapter();
    const original = cut.submit;
    cut.submit = function (this: unknown, ...args: any[]) {
      return submit.call(this, original, ...args);
    };
    await Promise.race([new TxWorker(db, cut, 3_600_000).drain(), new Promise((r) => setTimeout(r, 2500))]);

    // Another gateway takes over once the lease of the dead one ends.
    const next = new TxWorker(db, new EvmAdapter(), 3_600_000);
    const status = async () =>
      (await db.query("SELECT status, error_message FROM events WHERE event_id = 'soda' AND device_ref = $1", [device.id])).rows[0] as { status: string; error_message: string | null };
    for (let i = 0; i < 12 && !["TX_CONFIRMED", "FAILED"].includes((await status()).status); i++) {
      await db.query("UPDATE events SET locked_until = NULL, next_retry_at = now()");
      await next.drain();
    }
    const paid = (await net.publicClient.getBalance({ address: SHOP })) - start;
    const end = await status();
    const good = paid === PRICE && end.status === "TX_CONFIRMED";
    if (!good) failed++;
    console.log(`${good ? "✔" : "✘"} cut ${name}: paid ${Number(paid) / Number(PRICE)} time(s), ${end.status}${end.error_message ? ` (${end.error_message})` : ""}`);
  }
  return failed;
}

main().then(
  (failed) => (stopLocalNetwork(), process.exit(failed ? 1 : 0)),
  (err) => (console.error(err), stopLocalNetwork(), process.exit(1))
);
