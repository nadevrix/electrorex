/**
 * Deploys DemoStore, a shop where a board can buy, with two items on sale, and records it in
 * deployments/<network>.demo.json. The deployer is the seller and receives the payments.
 *
 * A board buys with: wallet.call(store, "buy(uint256)", "[0]", "0.0001")
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseEther } from "viem";
import { network } from "hardhat";
import { deployContract } from "./deploy-contract.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ITEMS = [
  { name: "Cold soda", price: "0.0001", stock: 1000n },
  { name: "Spare battery", price: "0.0005", stock: 100n },
];

async function main() {
  const { viem, networkName } = await network.create();
  const publicClient = await viem.getPublicClient();
  const [deployer] = await viem.getWalletClients();
  if (!deployer) throw new Error("No deployer account. Set DEPLOYER_PRIVATE_KEY.");

  const store = await deployContract(deployer, publicClient, "DemoStore", [deployer.account.address], process.env.DEMO_STORE_TX);
  const contract = await viem.getContractAt("DemoStore", store.address);

  for (const [id, item] of ITEMS.entries()) {
    const hash = await contract.write.addItem([item.name, parseEther(item.price), item.stock]);
    await publicClient.waitForTransactionReceipt({ hash });
    console.log(`  item ${id}: ${item.name}, ${item.price} ETH`);
  }

  const outFile = path.resolve(__dirname, `../deployments/${networkName}.demo.json`);
  fs.mkdirSync(path.dirname(outFile), { recursive: true });
  const record = {
    chainId: await publicClient.getChainId(),
    network: networkName,
    seller: deployer.account.address,
    DemoStore: store,
    items: ITEMS.map((item, id) => ({ id, name: item.name, price: item.price })),
  };
  fs.writeFileSync(outFile, JSON.stringify(record, null, 2) + "\n");
  console.log(`Saved ${path.relative(process.cwd(), outFile)}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
