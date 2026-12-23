/**
 * Response and request types of the Electrorex REST API (docs/04-platform-api.md)
 * and hardware API (docs/02-hardware-protocol.md).
 */

export type ChainKey = "arbitrum-sepolia" | "arbitrum-one" | (string & {});
export type SigningMode = "CUSTODIAL_HMAC" | "EDGE_ECDSA";
export type EventStatus = "QUEUED" | "SUBMITTED" | "TX_CONFIRMED" | "OFFCHAIN_SIGNED" | "FAILED";
export type CommandStatus = "PENDING" | "ACK_OK" | "FAILED" | "EXPIRED";
export type AckStatus = "OK" | "FAILED" | "EXPIRED";
/** `OPEN`: the wallet may act on any address. `LINKED_ONLY`: only on the contracts linked to its server. */
export type WalletAccess = "OPEN" | "LINKED_ONLY";
export type JsonObject = { [key: string]: unknown };

// ---------------------------------------------------------------------------
// Platform resources
// ---------------------------------------------------------------------------

export interface User {
  id: string;
  username: string;
  scopedServerId?: string | null;
  scopedServerSlug?: string | null;
}

export interface AuthResponse {
  token: string;
  user: User;
}

export interface ChainStatus {
  chain: ChainKey;
  name: string;
  chainId: number;
  explorerBaseUrl: string;
  registryAddress: string | null;
  registryExplorerUrl: string | null;
  liveEnabled: boolean;
  relayerAddress: string | null;
  ownerAddress: string | null;
}

export interface Server {
  id: string;
  slug: string;
  name: string;
  chain: ChainKey;
  chain_id: number;
  is_active: boolean;
  created_at: string;
  device_count?: number;
  online_count?: number;
}

export interface Device {
  id: string;
  slug: string;
  name: string;
  route: string;
  chip_type: string | null;
  chain: ChainKey;
  signing_mode: SigningMode;
  device_wallet: string;
  device_id: string;
  owner_address: string | null;
  onchain_registered: boolean;
  walletExplorerUrl: string | null;
  is_active: boolean;
  is_online: boolean;
  last_seen_at: string | null;
  last_nonce: number;
  daily_limit_enabled: boolean;
  max_daily_tx: number;
  wallet_access: WalletAccess;
  /** Native coin the device may spend in 24 hours, or null for no limit. */
  daily_spend_limit: string | null;
  created_at: string;
  /** Only returned to the owner session. */
  deviceSecret?: string;
}

export interface DeviceInServer extends Omit<Device, "deviceSecret"> {
  server_slug: string;
  server_name: string;
}

export interface Contract {
  id: string;
  name: string;
  chain: ChainKey;
  contract_address: string;
  abi_json: unknown[];
  allowed_functions: string[];
  is_active: boolean;
  created_at: string;
}

export interface DeviceEvent {
  id: string;
  event_id: string;
  route: string;
  server_slug: string;
  device_slug: string;
  device_wallet: string;
  device_id: string;
  chain: ChainKey;
  action: "RECORD_DATA" | "CALL_CONTRACT";
  kind: "DEVICE_RECORD" | "CASH_SALE" | "CONTRACT_CALL" | "PAYMENT" | "NFT_TRANSFER";
  subject: string | null;
  value: string | null;
  unit: string | null;
  contract_target: string | null;
  function_name: string | null;
  args: unknown[] | null;
  /** Started by the owner from the dashboard, not by the device. */
  by_owner: boolean;
  data: JsonObject | null;
  status: EventStatus;
  tx_hash: string | null;
  explorer_url: string | null;
  error_message: string | null;
  created_at: string;
  confirmed_at: string | null;
}

export interface Command {
  id: string;
  action: string;
  params: JsonObject;
  status: CommandStatus;
  ack_data: JsonObject | null;
  expires_at: string;
  created_at: string;
}

export interface ApiKeyRecord {
  id: string;
  name: string;
  key_prefix: string;
  last_used_at?: string | null;
  revoked_at?: string | null;
  created_at: string;
}

export interface Webhook {
  id: string;
  url: string;
  is_active: boolean;
  created_at: string;
  /** Only returned once, on creation. */
  secret?: string;
}

export interface WebhookLog {
  id: string;
  webhook_id: string;
  route: string;
  event_type: string;
  status_code: number | null;
  ok: boolean;
  attempt: number;
  created_at: string;
}

export interface DeviceBalances {
  chain: ChainKey;
  chainId: number;
  ethWei: string;
  ethFormatted: string;
  onChainNonce: number | string | null;
  isRegisteredOnChain: boolean;
  isActiveOnChain: boolean;
}

// ---------------------------------------------------------------------------
// Responses
// ---------------------------------------------------------------------------

export interface HealthResponse {
  ok: boolean;
  service: string;
  version: string;
  db: unknown;
  defaultChain: ChainKey;
  liveEnabled: boolean;
  chains: Record<string, ChainStatus>;
}

export interface OverviewResponse {
  user: User;
  defaultChain: ChainKey;
  chainStatus: ChainStatus;
  counts: {
    servers: number;
    devices: number;
    devicesOnline: number;
    events: number;
    /** `TX_CONFIRMED` only. */
    eventsConfirmed: number;
    /** `OFFCHAIN_SIGNED`: signed but not sent to Arbitrum. */
    eventsSigned: number;
    eventsQueued: number;
    eventsFailed: number;
    events24h: number;
    contracts: number;
    apiKeys: number;
  };
  recentEvents: DeviceEvent[];
}

export interface TickerResponse {
  chain: ChainKey;
  chainName: string;
  registryAddress: string | null;
  devicesOnline: number;
  devicesTotal: number;
  recent: Array<{ chain: ChainKey; action: string; kind: string; value: string | null; unit: string | null; status: EventStatus; txShort: string | null }>;
}

export interface CreateServerResponse {
  server: Server;
  serverKey: string;
  routePrefix: string;
}

export interface ServerDetailResponse {
  server: Server;
  chainStatus: ChainStatus;
  routePrefix: string;
  serverKey?: string;
  devices: Device[];
  contracts: Contract[];
}

export interface CreateDeviceInput {
  name: string;
  slug?: string;
  chipType?: string;
  signingMode?: SigningMode;
  /** Required for `EDGE_ECDSA`: the address of the key that lives on the device. */
  deviceWallet?: string;
}

export interface CreateDeviceResponse {
  device: Device;
  deviceSecret: string;
}

export interface DeviceDetailResponse {
  device: Device;
  balances: DeviceBalances;
  deviceSecret?: string;
  serverKey?: string;
  events: DeviceEvent[];
  commands: Command[];
}

export interface SendCommandInput {
  action: string;
  params?: JsonObject;
  /** 10..3600, default 60. */
  ttlSeconds?: number;
}

export interface SendCommandResponse {
  command: { id: string; action: string; params: JsonObject; status: "PENDING"; expiresAt: string; deliveredSockets: number };
}

export interface EventFilters {
  status?: EventStatus;
  /** 1..200. */
  limit?: number;
  /** Only events created before this instant (ISO string or Date). */
  before?: string | Date;
}

export interface ServerEventFilters extends EventFilters {
  /** SP slug, e.g. `sp1`. */
  device?: string;
}

export interface AccountEventFilters extends EventFilters {
  server?: string;
  route?: string;
}

export interface EventsResponse {
  server?: Server | string;
  chain?: ChainKey;
  events: DeviceEvent[];
}

export interface UpsertContractInput {
  name: string;
  contractAddress: string;
  abi: unknown[];
  /** Empty list = every non-view function in the ABI. */
  allowedFunctions?: string[];
}

export interface WithdrawResponse {
  txHash: string;
  amountWei: string;
  ethFormatted: string;
  explorerUrl: string;
}

export interface OkResponse {
  ok: boolean;
}

// ---------------------------------------------------------------------------
// Hardware API
// ---------------------------------------------------------------------------

export interface DeviceIdentity {
  route: string;
  device_id: `0x${string}`;
  device_wallet: `0x${string}`;
  owner: `0x${string}`;
  signing_mode: SigningMode;
  chain: ChainKey;
  chain_id: number;
  registry: `0x${string}` | null;
  /** Last registry nonce (records). */
  last_nonce: number;
  /** ElectrorexDeviceAccount implementation the wallet delegates to with EIP-7702. */
  account_impl: `0x${string}` | null;
  /** Whether the device wallet already carries the EIP-7702 delegation. */
  account_delegated: boolean;
  /** Next account nonce (intents; sequential). */
  account_nonce: number;
  server_time: number;
}

export interface HardwareSubmitResponse {
  status: EventStatus;
  event_id: string;
  route: string;
  device_id: string;
  device_wallet: string;
  tx_hash: string | null;
  explorer_url: string | null;
  cached: boolean;
}

export interface WalletInfo {
  address: `0x${string}`;
  chain: ChainKey;
  chain_id: number;
  /** Symbol of the native coin. */
  symbol: string;
  balance: string;
  balance_wei: string;
  access: WalletAccess;
  daily_spend_limit: string | null;
  spent_today: string;
}

export interface TokenBalance {
  /** Null for the native coin. */
  token: `0x${string}` | null;
  symbol: string;
  decimals: number;
  balance: string;
  balance_raw: string;
}

/** The wallet as seen by its owner. */
export interface OwnerWalletInfo extends WalletInfo {
  explorer_url: string;
  tokens: TokenBalance[];
}

export interface SignedMessage {
  address: `0x${string}`;
  message: string;
  signature: `0x${string}`;
}

export interface ActionStatus {
  event_id: string;
  status: EventStatus;
  tx_hash: string | null;
  explorer_url: string | null;
  error: string | null;
}

export interface DevicePolicy {
  dailyLimitEnabled: boolean;
  maxDailyTx: number;
  walletAccess: WalletAccess;
  dailySpendLimit: string | null;
}

export interface HardwareCommand {
  t: "CMD";
  id: string;
  action: string;
  params: JsonObject;
  /** Unix seconds. */
  expires_at: number;
  route?: string;
}
