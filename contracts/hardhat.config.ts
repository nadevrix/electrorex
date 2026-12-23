import { configVariable, defineConfig } from "hardhat/config";
import hardhatNodeTestRunner from "@nomicfoundation/hardhat-node-test-runner";
import hardhatVerify from "@nomicfoundation/hardhat-verify";
import hardhatViem from "@nomicfoundation/hardhat-viem";

const deployerKey = process.env.DEPLOYER_PRIVATE_KEY ? [configVariable("DEPLOYER_PRIVATE_KEY")] : [];

export default defineConfig({
  plugins: [hardhatViem, hardhatNodeTestRunner, hardhatVerify],
  solidity: {
    version: "0.8.28",
    settings: {
      optimizer: { enabled: true, runs: 10_000 },
      viaIR: true,
      evmVersion: "cancun",
    },
  },
  paths: {
    sources: "./src",
    tests: "./test",
    artifacts: "./artifacts",
    cache: "./cache",
  },
  networks: {
    arbitrumSepolia: {
      type: "http",
      chainId: 421614,
      url: process.env.ARBITRUM_SEPOLIA_RPC_URL ?? "https://sepolia-rollup.arbitrum.io/rpc",
      accounts: deployerKey,
    },
    arbitrumOne: {
      type: "http",
      chainId: 42161,
      url: process.env.ARBITRUM_ONE_RPC_URL ?? "https://arb1.arbitrum.io/rpc",
      accounts: deployerKey,
    },
  },
  verify: {
    etherscan: {
      // Etherscan API v2 key (works for Arbiscan). Optional: Sourcify verification needs no key.
      apiKey: process.env.ETHERSCAN_API_KEY ?? "",
    },
  },
});
