/**
 * @electrorex/sdk — official TypeScript SDK for Electrorex.
 *
 * - `ElectrorexClient`: platform REST API (servers, devices, events, commands, webhooks…).
 * - `ElectrorexDevice`: hardware protocol (signed HTTP, edge EIP-712 signing, commands).
 * - Pure helpers: request signing, value encoding, device ids, EIP-712, webhook verification.
 */
export { ElectrorexClient, type ElectrorexClientOptions } from "./client.js";
export {
  ElectrorexDevice,
  type ElectrorexDeviceOptions,
  type RecordEventParams,
  type CallContractParams,
  type CallContractByName,
  type CallContractByCallData,
} from "./device.js";
export {
  DeviceWallet,
  type ReadContractParams,
  type SendNftParams,
  type SendParams,
  type WalletCallParams,
} from "./wallet.js";
export { ElectrorexApiError } from "./errors.js";
export {
  ACCOUNT_DOMAIN_NAME,
  ACCOUNT_DOMAIN_VERSION,
  EIP712_DOMAIN_NAME,
  EIP712_DOMAIN_VERSION,
  EIP712_TYPES,
  EVENT_ID_PATTERN,
  EVENT_KIND_CODE,
  ROUTE_PATTERN,
  VALUE_PATTERN,
  buildExecuteTypedData,
  buildRecordEventTypedData,
  canonicalRequestString,
  computeDeviceId,
  encodeValue,
  generateEventId,
  hashUtf8,
  hmacSha256Hex,
  signEdgeAuthorization,
  signEdgeEvent,
  signEdgeIntent,
  signHardwareRequest,
  signWsChallenge,
  timingSafeEqualStrings,
  type EdgeSignature,
  type EncodedValue,
  type EventKind,
  type EdgeAuthorization,
  type EdgeAuthorizationInput,
  type ExecuteCall,
  type ExecuteInput,
  type HardwareRequestToSign,
  type RecordEventInput,
  type RegistryDomain,
  type SignedHardwareRequest,
} from "./protocol.js";
export {
  computeWebhookSignature,
  verifyWebhookSignature,
  type HeaderSource,
  type VerifyWebhookOptions,
  type WebhookSignatureParts,
} from "./webhooks.js";
export * from "./types.js";
