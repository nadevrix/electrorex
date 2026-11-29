import { network } from "hardhat";

async function main() {
  const conn = await network.create();
  const { viem } = conn;
  const publicClient = await viem.getPublicClient();
  const [deployer] = await viem.getWalletClients();

  console.log(`Deploying ElectrorexRegistry from ${deployer.account.address} on chainId ${publicClient.chain.id}...`);

  const registry = await viem.deployContract("ElectrorexRegistry");
  console.log(`ElectrorexRegistry deployed at: ${registry.address}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
