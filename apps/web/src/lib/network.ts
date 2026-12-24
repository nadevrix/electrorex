"use client";

import { useEffect, useState } from "react";
import { GATEWAY_URL } from "@/lib/api";

/** A network a board can live on, as the gateway reports it in `GET /health`. */
export interface Network {
  key: string;
  /** What people call it: the word on the switch. */
  label: "Testnet" | "Mainnet";
  name: string;
  testnet: boolean;
  /** New projects can be created on it. A network that is not enabled is shown as "Soon". */
  enabled: boolean;
  /** The gateway is connected to it: transactions are really sent. */
  live: boolean;
}

interface Health {
  defaultChain: string;
  enabledChains: string[];
  chains: Record<string, { name: string; isTestnet: boolean; liveEnabled: boolean }>;
}

/** What is shown until the gateway answers, and if it never does. Mainnet is never offered by guessing. */
const KNOWN: Network[] = [
  { key: "arbitrum-sepolia", label: "Testnet", name: "Arbitrum Sepolia", testnet: true, enabled: true, live: false },
  { key: "arbitrum-one", label: "Mainnet", name: "Arbitrum One", testnet: false, enabled: false, live: false },
];

/** Where to ask for free coins of a test network. */
const FAUCETS: Record<string, string> = { "arbitrum-sepolia": "https://faucet.quicknode.com/arbitrum/sepolia" };

const STORED = "electrorex_network";
const CHANGED = "electrorex:network";

interface State {
  networks: Network[];
  defaultKey: string;
  loaded: boolean;
}

let state: State = { networks: KNOWN, defaultKey: KNOWN[0]!.key, loaded: false };
let asked: Promise<void> | null = null;

function ask(): Promise<void> {
  asked ??= fetch(`${GATEWAY_URL}/health`)
    .then((res) => res.json() as Promise<Health>)
    .then((health) => {
      const networks = Object.entries(health.chains)
        .map(([key, chain]): Network => ({
          key,
          label: chain.isTestnet ? "Testnet" : "Mainnet",
          name: chain.name,
          testnet: chain.isTestnet,
          enabled: health.enabledChains.includes(key),
          live: chain.liveEnabled,
        }))
        .sort((a, b) => Number(b.testnet) - Number(a.testnet));
      if (networks.length > 0) state = { networks, defaultKey: health.defaultChain, loaded: true };
    })
    .catch(() => {
      asked = null; // asked again by the next page
    })
    .then(() => {
      window.dispatchEvent(new Event(CHANGED));
    });
  return asked;
}

function chosen(): Network {
  const enabled = state.networks.filter((n) => n.enabled);
  const stored = typeof window === "undefined" ? null : localStorage.getItem(STORED);
  return enabled.find((n) => n.key === stored) ?? enabled.find((n) => n.key === state.defaultKey) ?? enabled[0] ?? state.networks[0]!;
}

/** The key of the network the person is working on, for code outside React. */
export const currentNetworkKey = () => chosen().key;

/** More than one network is open, so the dashboard shows one at a time. */
export const hasChoice = () => state.networks.filter((n) => n.enabled).length > 1;

export const isTestnet = (chain: string) => state.networks.find((n) => n.key === chain)?.testnet ?? chain !== "arbitrum-one";

export const faucetOf = (chain: string): string | null => FAUCETS[chain] ?? null;

export function selectNetwork(key: string): void {
  if (!state.networks.some((n) => n.key === key && n.enabled)) return;
  localStorage.setItem(STORED, key);
  window.dispatchEvent(new Event(CHANGED));
}

/** The networks of this gateway and the one in use. `loaded` is false until the gateway has answered. */
export function useNetwork(): { networks: Network[]; current: Network; loaded: boolean; choice: boolean } {
  const [, setVersion] = useState(0);
  // The first render is the same on the server and in the browser: what is stored is read after mounting.
  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    setMounted(true);
    const again = () => setVersion((v) => v + 1);
    window.addEventListener(CHANGED, again);
    window.addEventListener("storage", again);
    void ask();
    return () => {
      window.removeEventListener(CHANGED, again);
      window.removeEventListener("storage", again);
    };
  }, []);
  const networks = mounted ? state.networks : KNOWN;
  return { networks, current: mounted ? chosen() : KNOWN[0]!, loaded: mounted && state.loaded, choice: mounted && hasChoice() };
}

/** Of a list of projects or boards, the ones on the network in use. With a single open network, all of them. */
export function useOnNetwork(): <T extends { chain: string }>(items: T[]) => T[] {
  const { current, choice } = useNetwork();
  return (items) => (choice ? items.filter((item) => item.chain === current.key) : items);
}
