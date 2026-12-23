// Shapes returned by the gateway REST API (docs/04-platform-api.md).
// The API says "server" and "device"; on screen they are "project" and "board".

export interface ChainStatus {
  chain: string;
  name: string;
  chainId: number;
  explorerBaseUrl: string;
  registryAddress: string | null;
  liveEnabled: boolean;
  relayerAddress: string | null;
}

export type ActionStatus = "QUEUED" | "SUBMITTED" | "TX_CONFIRMED" | "OFFCHAIN_SIGNED" | "FAILED";

/** Something a board did (or its owner did with the board's wallet). */
export interface ActivityRecord {
  id: string;
  event_id: string;
  route: string;
  server_slug: string;
  device_slug: string;
  device_wallet: string;
  chain: string;
  action: string;
  kind: string;
  subject: string | null;
  value: string | null;
  unit: string | null;
  contract_target: string | null;
  function_name: string | null;
  args: unknown[] | null;
  by_owner: boolean;
  status: ActionStatus | string;
  tx_hash: string | null;
  explorer_url: string | null;
  error_message: string | null;
  created_at: string;
}

export type WalletAccess = "OPEN" | "LINKED_ONLY";

export interface Board {
  id: string;
  slug: string;
  name: string;
  route: string;
  chip_type: string;
  /** It has parts and rules: the Machine tab shows them. */
  has_machine?: boolean;
  chain: string;
  signing_mode: string;
  device_wallet: string;
  walletExplorerUrl: string;
  is_active: boolean;
  is_online: boolean;
  last_seen_at: string | null;
  daily_limit_enabled: boolean;
  max_daily_tx: number;
  wallet_access: WalletAccess;
  daily_spend_limit: string | null;
  created_at: string;
}

export interface BoardInProject extends Board {
  server_slug: string;
  server_name: string;
}

export interface TokenBalance {
  token: string | null;
  symbol: string;
  decimals: number;
  balance: string;
  balance_raw: string;
}

export interface Wallet {
  address: string;
  chain: string;
  chain_id: number;
  symbol: string;
  balance: string;
  balance_wei: string;
  access: WalletAccess;
  daily_spend_limit: string | null;
  spent_today: string;
  explorer_url: string;
  tokens: TokenBalance[];
}

export interface Command {
  id: string;
  action: string;
  params: Record<string, unknown> | null;
  status: string;
  ack_data: Record<string, unknown> | null;
  expires_at: string;
  created_at: string;
}

export interface LinkedContract {
  id: string;
  name: string;
  contract_address: string;
  allowed_functions: string[];
  created_at: string;
}

export interface ProjectSummary {
  id: string;
  slug: string;
  name: string;
  chain: string;
  created_at: string;
  device_count: number;
  online_count: number;
}
