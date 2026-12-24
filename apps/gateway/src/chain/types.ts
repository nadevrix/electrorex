import type { Address, Hex, SignedAuthorization } from "viem";
import type { SupportedChainKey } from "../config/env.js";

export type SigningMode = "CUSTODIAL_HMAC" | "EDGE_ECDSA";
export type EventAction = "RECORD_DATA" | "CALL_CONTRACT";

export interface ChainStatusInfo {
  chain: SupportedChainKey;
  name: string;
  chainId: number;
  /** Its money is worth nothing: free to try. */
  isTestnet: boolean;
  explorerBaseUrl: string;
  registryAddress: Address | null;
  registryExplorerUrl: string | null;
  accountImplAddress: Address | null;
  /** True when a registry is configured and a relayer key is loaded: events are sent on-chain. */
  liveEnabled: boolean;
  relayerAddress: Address | null;
  ownerAddress: Address | null;
}

export interface OnchainDevice {
  registered: boolean;
  owner: Address;
  signer: Address;
  nonce: bigint;
  policyNonce: bigint;
  active: boolean;
}

/** Everything the chain layer needs to send one queued event or intent. */
export interface ChainJob {
  chain: SupportedChainKey;
  route: string;
  deviceId: Hex;
  deviceWallet: Address;
  ownerAddress: Address;
  signingMode: SigningMode;
  encryptedPrivateKey: string | null;
  action: EventAction;
  kind: number;
  subject: string;
  value: bigint;
  decimals: number;
  unit: string;
  payloadHash: Hex;
  nonce: bigint;
  /** True when this action was already signed with `nonce`: only that number may be used again. */
  nonceIsFinal: boolean;
  deadline: bigint;
  /** Edge devices: their 65-byte signature (already normalized). */
  edgeSignature: Hex | null;
  /** CALL_CONTRACT only. */
  target: Address | null;
  callData: Hex | null;
  /** CALL_CONTRACT only: native coin (wei) the device pays with the call. */
  callValue: bigint;
  /** True when the owner lets this wallet act on any address, false when only on linked contracts. */
  openWallet: boolean;
  /** CALL_CONTRACT from an edge device that is not delegated yet: its EIP-7702 authorization. */
  edgeAuthorization: SignedAuthorization | null;
}

/** A signed transaction, before it reaches the network. */
export interface SignedTx {
  txHash: Hex;
  rawTx: Hex;
  /** Device signature (custodial: produced by the gateway; edge: the device's). */
  signature: Hex;
  nonce: bigint;
}

export type ReceiptOutcome =
  | { state: "success"; blockNumber: bigint }
  | { state: "reverted"; reason: string }
  | { state: "pending" }
  | { state: "not_found" };

export interface TokenInfo {
  symbol: string;
  decimals: number;
  balance: bigint;
}

/** The network could not be reached: nothing was sent and the device may try again. */
export class ChainUnavailableError extends Error {
  readonly statusCode = 503;
  readonly expose = true;
  constructor(message = "Could not reach the network. Nothing was sent; try again.") {
    super(message);
  }
}

export interface DeviceChainState {
  chain: SupportedChainKey;
  chainId: number;
  ethWei: string;
  ethFormatted: string;
  onChainNonce: string;
  isRegisteredOnChain: boolean;
  isActiveOnChain: boolean;
}

export interface ChainAdapter {
  status(chain: SupportedChainKey): ChainStatusInfo;
  isLive(chain: SupportedChainKey): boolean;
  /** Address that owns custodial devices on-chain, or null when no owner key is configured. */
  ownerAddress(): Address | null;
  generateCustodialWallet(): { address: Address; encryptedPrivateKey: string };
  explorerTxUrl(chain: SupportedChainKey, txHash: string): string;
  explorerAddressUrl(chain: SupportedChainKey, address: string): string;

  /**
   * Checks an edge device signature over its RecordEvent / ExecuteIntent message.
   * Accepts 64-byte (r‖s) or 65-byte signatures, normalizes high-s, recovers v, and returns the
   * canonical 65-byte signature, or null when it was not produced by `deviceWallet`.
   */
  normalizeEdgeSignature(job: ChainJob, signature: Hex): Promise<Hex | null>;

  getOnchainDevice(chain: SupportedChainKey, deviceId: Hex): Promise<OnchainDevice | null>;

  /**
   * Signs (custodial) and broadcasts the job via the relayer, registering the device, allow-listing
   * the target and delegating the device account (EIP-7702) when needed. Custodial intents use the
   * account's current nonce, unless the job has a final one.
   *
   * `record` runs with the signed transaction before it is broadcast. Once it has run, a failure to
   * broadcast is not an error: the caller knows the transaction and follows it.
   *
   * "prepared" means that the action was not sent yet: one step that it needed, such as registering the
   * wallet, is done, and it has to be submitted again. Each step is short, for hosts that limit the work of a turn.
   */
  submit(job: ChainJob, onchain: OnchainDevice | null, record: (tx: SignedTx) => Promise<void>): Promise<"sent" | "prepared">;

  /**
   * Broadcasts a recorded transaction again. "gone" means that it can never be included, because the
   * relayer used its place for another one.
   */
  rebroadcast(chain: SupportedChainKey, txHash: Hex, rawTx: Hex): Promise<"sent" | "gone">;

  /** EIP-7702 status of a device wallet: whether it is delegated to the account implementation, and its nonce. */
  getAccountState(chain: SupportedChainKey, deviceWallet: Address): Promise<{ delegated: boolean; nonce: bigint }>;

  /** Produces the device signature without sending anything (off-chain mode). */
  signOffchain(job: ChainJob): Promise<Hex>;

  /** Outcome of a transaction, waiting up to `timeoutMs`; with 0 it only looks. */
  waitForReceipt(chain: SupportedChainKey, txHash: Hex, timeoutMs: number): Promise<ReceiptOutcome>;

  getDeviceState(params: {
    chain: SupportedChainKey;
    deviceId: Hex;
    deviceWallet: string;
  }): Promise<DeviceChainState>;

  // Wallet (docs/02-hardware-protocol.md §3.6)

  getBalance(chain: SupportedChainKey, address: Address): Promise<bigint>;
  /** Token data and the holder's balance, or null when the address is not an ERC-20 token. */
  getToken(chain: SupportedChainKey, token: Address, holder: Address): Promise<TokenInfo | null>;
  /** NFT standard the contract declares through ERC-165, or null. */
  getNftStandard(chain: SupportedChainKey, contract: Address): Promise<"ERC721" | "ERC1155" | null>;
  isContract(chain: SupportedChainKey, address: Address): Promise<boolean>;
  /** Runs a call without sending it. */
  tryCall(
    chain: SupportedChainKey,
    call: { from: Address; to: Address; data: Hex; value: bigint }
  ): Promise<{ ok: true; data: Hex } | { ok: false; reason: string }>;
  /** EIP-191 signature of a text message with a custodial key. */
  signMessage(encryptedPrivateKey: string, message: string): Promise<Hex>;

  withdrawNative(params: {
    chain: SupportedChainKey;
    encryptedPrivateKey: string;
    destination: Address;
    amountWei?: bigint;
  }): Promise<{ txHash: Hex; amountWei: bigint; explorerUrl: string }>;
}
