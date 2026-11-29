import type { SupportedChainKey } from "../config/env.js";

export type SigningMode = "CUSTODIAL_HMAC" | "EDGE_ECDSA";
export type EventAction = "RECORD_DATA" | "CALL_CONTRACT";

export interface DeviceChainContext {
  id: string;
  route: string;
  slug: string;
  chain: SupportedChainKey;
  signing_mode: SigningMode;
  device_wallet: string;
  encrypted_secret_key: string;
  owner_address: string;
  onchain_registered: boolean;
}

export interface SubmitEventInput {
  device: DeviceChainContext;
  kind: number;
  action: EventAction;
  subject: string;
  numericValue: bigint;
  unit: string;
  payloadHash: `0x${string}`;
  nonce: number;
  edgeSignature?: `0x${string}`;
  edgeDeadline?: number;
  contractCall?: {
    target: `0x${string}`;
    abiJson: unknown[];
    functionName: string;
    args: unknown[];
  };
}

export interface SubmitEventResult {
  status: "TX_CONFIRMED" | "OFFCHAIN_SIGNED";
  txHash: string | null;
  explorerUrl: string | null;
  signature: `0x${string}`;
  registeredOnChain: boolean;
}

export interface DeviceBalanceState {
  chain: SupportedChainKey;
  chainId: number;
  ethWei: string;
  ethFormatted: string;
  onChainNonce: string;
  isRegisteredOnChain: boolean;
  isActiveOnChain: boolean;
}

export interface ChainStatusInfo {
  chain: SupportedChainKey;
  name: string;
  chainId: number;
  explorerBaseUrl: string;
  registryAddress: string | null;
  liveEnabled: boolean;
  relayerAddress: string | null;
}

export interface ChainAdapter {
  generateWallet(publicAddressOverride?: string): {
    address: `0x${string}`;
    encryptedPrivateKey: string;
  };
  isValidAddress(address: string): boolean;
  explorerAddressUrl(chain: SupportedChainKey, address: string): string;
  explorerTxUrl(chain: SupportedChainKey, txHash: string): string;
  getChainStatus(chain: SupportedChainKey): ChainStatusInfo;
  verifyEdgeRecordSignature(params: {
    chain: SupportedChainKey;
    deviceWallet: `0x${string}`;
    route: string;
    kind: number;
    subject: string;
    numericValue: bigint;
    unit: string;
    payloadHash: `0x${string}`;
    nonce: number;
    deadline: number;
    signature: `0x${string}`;
  }): Promise<boolean>;
  submitEvent(input: SubmitEventInput): Promise<SubmitEventResult>;
  getDeviceState(device: DeviceChainContext): Promise<DeviceBalanceState>;
  withdrawDeviceNative(params: {
    device: DeviceChainContext;
    destination: `0x${string}`;
    amountWei?: string;
  }): Promise<{ txHash: string; amountWei: string; ethFormatted: string; explorerUrl: string }>;
}
