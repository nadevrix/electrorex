/**
 * Deploys ElectrorexRegistry and the ElectrorexDeviceAccount (EIP-7702 delegation target) and records
 * them in deployments/<network>.json.
 *
 *   DEPLOYER_PRIVATE_KEY=0x... pnpm --filter @electrorex/contracts deploy:sepolia
 *
 * If it stops halfway, run it again with REGISTRY_TX (and DEVICE_ACCOUNT_TX), the hash of what was already sent.
 *
 * Neither contract has an admin or an upgrade path, so any account can deploy them; the deployer
 * gains no privileges.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { formatEther } from "viem";
import { network } from "hardhat";
import { deployContract } from "./deploy-contract.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

async function main() {
  const { viem, networkName } = await network.create();
  const publicClient = await viem.getPublicClient();
  const [deployer] = await viem.getWalletClients();
  if (!deployer) throw new Error("No deployer account. Set DEPLOYER_PRIVATE_KEY.");

  const chainId = await publicClient.getChainId();
  const balance = await publicClient.getBalance({ address: deployer.account.address });
  console.log(`Network:  ${networkName} (chainId ${chainId})`);
  console.log(`Deployer: ${deployer.account.address} (${formatEther(balance)} ETH)`);

  const { REGISTRY_TX, DEVICE_ACCOUNT_TX } = process.env;
  const registry = await deployContract(deployer, publicClient, "ElectrorexRegistry", [], REGISTRY_TX);
  const deviceAccount = await deployContract(deployer, publicClient, "ElectrorexDeviceAccount", [registry.address], DEVICE_ACCOUNT_TX);

  const record = {
    chainId,
    network: networkName,
    deployer: deployer.account.address,
    deployedAt: new Date().toISOString(),
    ElectrorexRegistry: { ...registry, eip712: { name: "ElectrorexRegistry", version: "2" } },
    ElectrorexDeviceAccount: { ...deviceAccount, eip712: { name: "ElectrorexDeviceAccount", version: "1" } },
  };
  const outDir = path.resolve(__dirname, "../deployments");
  fs.mkdirSync(outDir, { recursive: true });
  const outFile = path.join(outDir, `${networkName}.json`);
  fs.writeFileSync(outFile, JSON.stringify(record, null, 2) + "\n");

  console.log(`Saved ${path.relative(process.cwd(), outFile)}`);
  console.log(`Verify: hardhat verify --network ${networkName} ${registry.address}`);
  console.log(`        hardhat verify --network ${networkName} ${deviceAccount.address} ${registry.address}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
