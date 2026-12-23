import type { Chain } from "viem";
import { arbitrum, arbitrumSepolia } from "viem/chains";

export interface NetworkDefinition {
  name: string;
  viemChain: Chain;
  defaultRpcUrl: string;
  explorerBaseUrl: string;
  isTestnet: boolean;
  /** Tokens a device can name by symbol instead of by address. */
  tokens: Record<string, `0x${string}`>;
}

/**
 * Every network the gateway knows. Nothing else in the gateway, the SDKs or the dashboard is tied to a
 * particular one: to add another Arbitrum chain follow docs/03-arbitrum-contratos-y-custodia.md §7.
 */
export const NETWORKS = {
  "arbitrum-sepolia": {
    name: "Arbitrum Sepolia",
    viemChain: arbitrumSepolia,
    defaultRpcUrl: "https://sepolia-rollup.arbitrum.io/rpc",
    explorerBaseUrl: "https://sepolia.arbiscan.io",
    isTestnet: true,
    tokens: { USDC: "0x75faf114eafb1BDbe2F0316DF893fd58CE46AA4d" },
  },
  "arbitrum-one": {
    name: "Arbitrum One",
    viemChain: arbitrum,
    defaultRpcUrl: "https://arb1.arbitrum.io/rpc",
    explorerBaseUrl: "https://arbiscan.io",
    isTestnet: false,
    tokens: { USDC: "0xaf88d065e77c8cC2239327C5EDb3A432268e5831" },
  },
} satisfies Record<string, NetworkDefinition>;

export type SupportedChainKey = keyof typeof NETWORKS;
export const DEFAULT_NETWORK: SupportedChainKey = "arbitrum-sepolia";
