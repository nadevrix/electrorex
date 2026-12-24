import path from "node:path";
import dotenv from "dotenv";
import { parseEther } from "viem";
import { hasDisk, readRepoFile, REPO_ROOT } from "./files.js";
import { DEFAULT_NETWORK, NETWORKS, type NetworkDefinition, type SupportedChainKey } from "./networks.js";

if (hasDisk()) {
  dotenv.config({ path: path.join(REPO_ROOT, ".env") });
  dotenv.config();
}

export type { SupportedChainKey };
export type Hex = `0x${string}`;

export interface ChainNetworkConfig extends NetworkDefinition {
  key: SupportedChainKey;
  chainId: number;
  /** Its nodes, in order of preference: the next one answers when one fails. */
  rpcUrls: string[];
  registryAddress: Hex | null;
  /** ElectrorexDeviceAccount implementation that device wallets delegate to (EIP-7702). */
  accountImplAddress: Hex | null;
}

const env = process.env;
const isTest = env.NODE_ENV === "test";
/** Unless it is said otherwise: a gateway that nobody configured must not start with keys that anyone can read here. */
export const isProduction = !isTest && env.NODE_ENV !== "development";

function address(raw: string | undefined): Hex | null {
  const val = (raw ?? "").trim();
  return /^0x[a-fA-F0-9]{40}$/.test(val) ? (val as Hex) : null;
}

function privateKey(name: string): Hex | null {
  const raw = (env[name] ?? "").trim();
  if (!raw) return null;
  const val = raw.startsWith("0x") ? raw : `0x${raw}`;
  if (!/^0x[a-fA-F0-9]{64}$/.test(val)) {
    throw new Error(`${name} must be a 32-byte hex private key.`);
  }
  return val as Hex;
}

function int(name: string, fallback: number, min: number, max: number): number {
  const raw = env[name];
  if (raw === undefined || raw === "") return fallback;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < min || n > max) {
    throw new Error(`${name} must be an integer between ${min} and ${max}.`);
  }
  return n;
}

function ether(name: string, fallback: string): bigint {
  const raw = env[name] || fallback;
  if (!/^\d+(\.\d{1,18})?$/.test(raw)) throw new Error(`${name} must be an amount such as 0.05.`);
  return parseEther(raw);
}

/** Addresses recorded by `contracts/scripts/deploy.ts`, used when no env override is set. */
function deployed(network: string, contract: "ElectrorexRegistry" | "ElectrorexDeviceAccount"): Hex | null {
  if (isTest) return null;
  const file = readRepoFile(`contracts/deployments/${network}.json`);
  return file ? address(JSON.parse(file)[contract]?.address) : null;
}

function secret(name: string, devFallback: string): string {
  const val = (env[name] ?? "").trim();
  if (val) {
    if (isProduction && val.length < 32) throw new Error(`${name} must be at least 32 characters in production.`);
    return val;
  }
  if (isProduction) throw new Error(`${name} is required in production.`);
  return devFallback;
}

function networkConfig(key: SupportedChainKey): ChainNetworkConfig {
  const net: NetworkDefinition = NETWORKS[key];
  const suffix = key.toUpperCase().replace(/-/g, "_"); // arbitrum-sepolia -> ARBITRUM_SEPOLIA
  const deployment = key.replace(/-([a-z])/g, (_m, c: string) => c.toUpperCase()); // -> arbitrumSepolia
  return {
    ...net,
    key,
    chainId: net.viemChain.id,
    rpcUrls: (env[`${suffix}_RPC_URL`] || net.defaultRpcUrl).split(",").map((url) => url.trim()),
    registryAddress: address(env[`REGISTRY_ADDRESS_${suffix}`]) ?? deployed(deployment, "ElectrorexRegistry"),
    accountImplAddress: address(env[`DEVICE_ACCOUNT_ADDRESS_${suffix}`]) ?? deployed(deployment, "ElectrorexDeviceAccount"),
  };
}

export const CHAIN_KEYS = Object.keys(NETWORKS) as SupportedChainKey[];

export const CHAIN_CONFIGS = Object.fromEntries(CHAIN_KEYS.map((key) => [key, networkConfig(key)])) as Record<
  SupportedChainKey,
  ChainNetworkConfig
>;

const isChainKey = (raw: unknown): raw is SupportedChainKey => CHAIN_KEYS.includes(raw as SupportedChainKey);

export function parseChainKey(raw?: string | null): SupportedChainKey {
  return isChainKey(raw) ? raw : config.defaultChain;
}

/**
 * Networks opened besides the default one. A network opens when the addresses of its two contracts are
 * written in the settings (REGISTRY_ADDRESS_… and DEVICE_ACCOUNT_ADDRESS_…): placing the contracts is all it
 * takes, and nothing else opens it. Until then the dashboard shows it as "Soon". One address without the
 * other is a mistake, and the gateway says so instead of starting.
 */
function extraChains(): SupportedChainKey[] {
  return CHAIN_KEYS.filter((key) => {
    const suffix = key.toUpperCase().replace(/-/g, "_");
    const registry = (env[`REGISTRY_ADDRESS_${suffix}`] ?? "").trim();
    const account = (env[`DEVICE_ACCOUNT_ADDRESS_${suffix}`] ?? "").trim();
    if (!registry && !account) return false;
    const net = NETWORKS[key];
    if (!address(registry) || !address(account)) {
      throw new Error(`${net.name} needs both REGISTRY_ADDRESS_${suffix} and DEVICE_ACCOUNT_ADDRESS_${suffix}, each an address of 0x and 40 characters.`);
    }
    return true;
  });
}

/** Networks on which new projects may be created: the default one, and those whose contracts are in the settings. */
export function enabledChains(): SupportedChainKey[] {
  return CHAIN_KEYS.filter((k) => k === config.defaultChain || config.extraChains.includes(k));
}

/** A misspelled network must not silently become another one. */
function defaultChain(): SupportedChainKey {
  const raw = (env.DEFAULT_CHAIN ?? "").trim();
  if (!raw) return DEFAULT_NETWORK;
  if (!isChainKey(raw)) throw new Error(`DEFAULT_CHAIN: '${raw}' is not a known network. Use ${CHAIN_KEYS.join(" or ")}.`);
  return raw;
}

const relayerPrivateKey = privateKey("RELAYER_PRIVATE_KEY");

export const config = {
  env: isTest ? "test" : isProduction ? "production" : "development",
  isProduction,
  port: int("PORT", 4000, 1, 65535),
  host: env.HOST || "0.0.0.0",
  databaseUrl: env.DATABASE_URL || "postgres://electrorex:electrorex@127.0.0.1:5432/electrorex",
  databaseSsl: env.DATABASE_SSL === "true" ? true : env.DATABASE_SSL === "false" ? false : null,
  defaultChain: defaultChain(),
  extraChains: extraChains(),
  /** Native coin a new device may spend in 24 hours. */
  defaultDailySpendWei: ether("DEFAULT_DAILY_SPEND_ETH", "0.05"),
  /** Most gas the relayer pays for a single device action. */
  maxSponsoredGas: BigInt(int("MAX_SPONSORED_GAS", 1_500_000, 100_000, 30_000_000)),
  /** Pays gas for every transaction. Holds only ETH. */
  relayerPrivateKey,
  /**
   * Owner of custodial devices on-chain (pause, rotate, allow-list). Defaults to the relayer key;
   * keep it separate in production so a leaked hot relayer key cannot take over devices.
   */
  ownerPrivateKey: privateKey("PLATFORM_OWNER_PRIVATE_KEY") ?? relayerPrivateKey,
  masterKey: secret("MASTER_KEY", "electrorex-local-development-master-key"),
  sessionSecret: secret("SESSION_SECRET", "electrorex-local-development-session-secret"),
  sessionTtlSeconds: int("SESSION_TTL_SECONDS", 7 * 24 * 3600, 300, 90 * 24 * 3600),
  corsOrigins: (env.CORS_ORIGINS ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean),
  workerPollIntervalMs: int("WORKER_POLL_INTERVAL_MS", 2000, 200, 60_000),
  defaultDailyTxLimit: int("DEFAULT_DAILY_TX_LIMIT", 1000, 1, 1_000_000),
  hwRateLimitPerMinute: int("HW_RATE_LIMIT_PER_MINUTE", 120, 1, 100_000),
  apiRateLimitPerMinute: int("API_RATE_LIMIT_PER_MINUTE", 300, 1, 100_000),
  /** Everything that one address may ask for: many boards can share it. */
  ipRateLimitPerMinute: int("IP_RATE_LIMIT_PER_MINUTE", 1200, 1, 1_000_000),
  authRateLimitPerMinute: int("AUTH_RATE_LIMIT_PER_MINUTE", 10, 1, 10_000),
  /** Model of the assistant: Claude, or else any service with the chat completions format. Without either, no assistant. */
  claude: env.ANTHROPIC_API_KEY ? { key: env.ANTHROPIC_API_KEY, model: env.CLAUDE_MODEL || "claude-haiku-5-5" } : null,
  ai: env.AI_URL && env.AI_MODEL ? { url: env.AI_URL, model: env.AI_MODEL, key: env.AI_KEY ?? "" } : null,
  assistantMessagesPerDay: int("ASSISTANT_MESSAGES_PER_DAY", 100, 1, 100_000),
  /** Of everyone together: whoever opens many accounts cannot spend the credit of the model. */
  assistantMessagesPerDayInAll: int("ASSISTANT_MESSAGES_PER_DAY_IN_ALL", 2000, 1, 10_000_000),
  allowPrivateWebhooks: env.ALLOW_PRIVATE_WEBHOOKS === "true" || (!isProduction && env.ALLOW_PRIVATE_WEBHOOKS !== "false"),
  /** Proxies in front of this server. With 0 the address of a visitor is the one that connects, whatever its headers say. */
  trustProxy: int("TRUST_PROXY", 0, 0, 10),
};

export const GATEWAY_VERSION = "0.3.0";
