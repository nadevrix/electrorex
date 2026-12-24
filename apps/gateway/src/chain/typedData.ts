import { encodeAbiParameters, keccak256, toHex, type Address, type Hex } from "viem";

/** EIP-712 domain name/version of ElectrorexRegistry (see contracts/src/ElectrorexRegistry.sol). */
export const EIP712_NAME = "ElectrorexRegistry";
export const EIP712_VERSION = "2";

export const REGISTRY_TYPES = {
  RegisterDevice: [
    { name: "routeHash", type: "bytes32" },
    { name: "owner", type: "address" },
    { name: "signer", type: "address" },
    { name: "deadline", type: "uint256" },
  ],
  RecordEvent: [
    { name: "deviceId", type: "bytes32" },
    { name: "kind", type: "uint8" },
    { name: "subjectHash", type: "bytes32" },
    { name: "value", type: "int256" },
    { name: "decimals", type: "uint8" },
    { name: "unit", type: "string" },
    { name: "payloadHash", type: "bytes32" },
    { name: "nonce", type: "uint64" },
    { name: "deadline", type: "uint256" },
  ],
  SetPolicy: [
    { name: "deviceId", type: "bytes32" },
    { name: "active", type: "bool" },
    { name: "signer", type: "address" },
    { name: "policyNonce", type: "uint64" },
    { name: "deadline", type: "uint256" },
  ],
  SetAllowedTarget: [
    { name: "deviceId", type: "bytes32" },
    { name: "target", type: "address" },
    { name: "allowed", type: "bool" },
    { name: "policyNonce", type: "uint64" },
    { name: "deadline", type: "uint256" },
  ],
} as const;

/** EIP-712 types of ElectrorexDeviceAccount (EIP-7702 delegation target). */
export const ACCOUNT_TYPES = {
  Execute: [
    { name: "deviceId", type: "bytes32" },
    { name: "calls", type: "Call[]" },
    { name: "payloadHash", type: "bytes32" },
    { name: "nonce", type: "uint256" },
    { name: "deadline", type: "uint256" },
  ],
  Call: [
    { name: "target", type: "address" },
    { name: "value", type: "uint256" },
    { name: "data", type: "bytes" },
  ],
} as const;

/** The device account domain is bound to the device wallet itself (the delegated EOA). */
export function accountDomain(chainId: number, deviceWallet: Address) {
  return { name: "ElectrorexDeviceAccount", version: "1", chainId, verifyingContract: deviceWallet } as const;
}

export function registryDomain(chainId: number, registry: Address) {
  return { name: EIP712_NAME, version: EIP712_VERSION, chainId, verifyingContract: registry } as const;
}

export function routeHash(route: string): Hex {
  return keccak256(toHex(route));
}

/** deviceId = keccak256(abi.encode(owner, keccak256(bytes(route)))) */
export function computeDeviceId(owner: Address, route: string): Hex {
  return keccak256(encodeAbiParameters([{ type: "address" }, { type: "bytes32" }], [owner, routeHash(route)]));
}

export function utf8Hash(text: string): Hex {
  return keccak256(toHex(text));
}

export const KIND_CODES = { CASH_SALE: 0, DEVICE_RECORD: 1, CONTRACT_CALL: 2 } as const;
export type EventKind = keyof typeof KIND_CODES;
/** What the dashboard shows an action as. Payments and NFT transfers are contract calls on-chain. */
export type ActivityKind = EventKind | "PAYMENT" | "NFT_TRANSFER";
