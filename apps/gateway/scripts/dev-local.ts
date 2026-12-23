/**
 * Electrorex on this computer, with play money and without touching the internet:
 *
 *   pnpm dev:local
 *
 * Then open the dashboard (`pnpm dev:web`), add a board, and paste the address of its wallet here to load it.
 * Everything disappears when you close it.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import readline from "node:readline";
import { isAddress, parseEther, type Address } from "viem";
import { startLocalNetwork, stopLocalNetwork } from "./local-network.js";

const logDir = fs.mkdtempSync(path.join(os.tmpdir(), "electrorex-local-"));
process.on("SIGINT", () => process.exit(0));
process.on("SIGTERM", () => process.exit(0));
process.on("exit", stopLocalNetwork);

const { gatewayUrl, operator, publicClient, store } = await startLocalNetwork({
  rpcPort: 8545,
  gatewayPort: 4000,
  databaseUrl: "pglite://memory",
  logDir,
  host: "0.0.0.0", // boards on the same Wi-Fi can reach it
});
for (const [name, price, stock] of [["Cold soda", "0.002", 100n], ["Spare battery", "0.01", 5n]] as const) {
  const hash = await operator.writeContract({ address: store.address, abi: store.abi, functionName: "addItem", args: [name, parseEther(price), stock] });
  await publicClient.waitForTransactionReceipt({ hash });
}

const lan = Object.values(os.networkInterfaces()).flat().find((i) => i && i.family === "IPv4" && !i.internal)?.address;
console.log(`
Electrorex is running on this computer, on a local network with play money.

  Gateway      ${gatewayUrl}${lan ? `   (for boards on your Wi-Fi: http://${lan}:4000)` : ""}
  Demo store   ${store.address}
               buy(uint256): item 0 costs 0.002 ETH, item 1 costs 0.01 ETH
  Logs         ${logDir}

Paste the address of a wallet to load it with 0.1 ETH. Ctrl+C to close.
`);

readline.createInterface({ input: process.stdin }).on("line", async (line) => {
  const address = line.trim();
  if (!address) return;
  if (!isAddress(address)) return console.log("That is not an address.");
  const hash = await operator.sendTransaction({ to: address as Address, value: parseEther("0.1") });
  await publicClient.waitForTransactionReceipt({ hash });
  console.log(`Loaded ${address} with 0.1 ETH.`);
});
