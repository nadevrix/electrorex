import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";

dotenv.config();

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = path.resolve(__dirname, "../../../..");

export type SupportedChainKey = "arbitrum-sepolia" | "arbitrum-one";

export interface ChainNetworkConfig {
  key: SupportedChainKey;
  name: string;
  chainId: number;
  rpcUrl: string;
  explorerBaseUrl: string;
  registryAddress: `0x${string}` | null;
  isTestnet: boolean;
}

function normalizeAddress(raw?: string): `0x${string}` | null {
  const val = (raw ?? "").trim();
  if (/^0x[a-fA-F0-9]{40}$/.test(val)) {
    return val as `0x${string}`;
  }
  return null;
}

function resolveRegistryAbiPath(): string {
  const compiled = path.join(REPO_ROOT, "contracts", "abi", "ElectrorexRegistry.json");
  if (fs.existsSync(compiled)) return compiled;
  return path.join(REPO_ROOT, "contracts", "artifacts", "src", "ElectrorexRegistry.sol", "ElectrorexRegistry.json");
}

const defaultChainRaw = (process.env.DEFAULT_CHAIN ?? "arbitrum-sepolia").trim();
export const DEFAULT_CHAIN: SupportedChainKey =
  defaultChainRaw === "arbitrum-one" ? "arbitrum-one" : "arbitrum-sepolia";

const sharedRegistry = normalizeAddress(process.env.ELECTROREX_REGISTRY_ADDRESS);

export const CHAIN_CONFIGS: Record<SupportedChainKey, ChainNetworkConfig> = {
  "arbitrum-sepolia": {
    key: "arbitrum-sepolia",
    name: "Arbitrum Sepolia",
    chainId: 421614,
    rpcUrl: process.env.ARBITRUM_SEPOLIA_RPC_URL ?? "https://sepolia-rollup.arbitrum.io/rpc",
    explorerBaseUrl: "https://sepolia.arbiscan.io",
    registryAddress: normalizeAddress(process.env.ELECTROREX_REGISTRY_SEPOLIA) ?? sharedRegistry,
    isTestnet: true,
  },
  "arbitrum-one": {
    key: "arbitrum-one",
    name: "Arbitrum One",
    chainId: 42161,
    rpcUrl: process.env.ARBITRUM_ONE_RPC_URL ?? "https://arb1.arbitrum.io/rpc",
    explorerBaseUrl: "https://arbiscan.io",
    registryAddress: normalizeAddress(process.env.ELECTROREX_REGISTRY_ONE) ?? sharedRegistry,
    isTestnet: false,
  },
};

export function parseChainKey(raw?: string | null): SupportedChainKey {
  if (raw === "arbitrum-one") return "arbitrum-one";
  if (raw === "arbitrum-sepolia") return "arbitrum-sepolia";
  return DEFAULT_CHAIN;
}

export const config = {
  port: Number(process.env.PORT ?? 4000),
  databaseUrl:
    process.env.DATABASE_URL ?? "postgres://electrorex:electrorex@127.0.0.1:5432/electrorex",
  databaseSsl: process.env.DATABASE_SSL === "true",
  defaultChain: DEFAULT_CHAIN,
  relayerPrivateKey: (process.env.RELAYER_PRIVATE_KEY ?? "").trim(),
  masterKey: process.env.MASTER_KEY ?? "electrorex-local-master-key-dev",
  sessionSecret: process.env.SESSION_SECRET ?? "electrorex-local-session-secret-dev",
  workerPollIntervalMs: Math.max(500, Number(process.env.WORKER_POLL_INTERVAL_MS ?? 2000)),
  syncConfirmOnRequest: process.env.SYNC_CONFIRM_ON_REQUEST === "true",
  registryAbiPath: resolveRegistryAbiPath(),
  arduinoSdkDir: path.join(REPO_ROOT, "packages", "sdk-arduino"),
  pythonSdkDir: path.join(REPO_ROOT, "packages", "sdk-python"),
  nodeBridgeDir: path.join(REPO_ROOT, "packages", "s1-bridge"),
  nodeSdkDir: path.join(REPO_ROOT, "packages", "sdk-ts"),
};
