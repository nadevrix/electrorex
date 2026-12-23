import { artifacts } from "hardhat";
import type { Address, Hex, PublicClient, WalletClient } from "viem";

/**
 * Deploys a contract and waits for it. It does not ask for the transaction right after sending it, because a
 * public node may take a moment to know it. With `sent`, the hash of an earlier deployment, it uses that one.
 */
export async function deployContract(deployer: WalletClient, publicClient: PublicClient, name: string, args: readonly unknown[] = [], sent?: string) {
  const { abi, bytecode } = await artifacts.readArtifact(name);
  const hash = (sent as Hex | undefined) ??
    (await deployer.deployContract({ abi, bytecode: bytecode as Hex, args, account: deployer.account!, chain: deployer.chain } as never));
  const receipt = await publicClient.waitForTransactionReceipt({ hash, timeout: 60_000 });
  if (receipt.status !== "success" || !receipt.contractAddress) throw new Error(`${name} deployment reverted`);
  if (sent) {
    const { input } = await publicClient.getTransaction({ hash });
    if (!input.startsWith(bytecode)) throw new Error(`${hash} deployed something else, not this ${name}`);
  }
  console.log(`${name.padEnd(24)} ${receipt.contractAddress}  (tx ${hash})`);
  return { address: receipt.contractAddress as Address, transactionHash: hash, blockNumber: Number(receipt.blockNumber) };
}
