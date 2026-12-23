/**
 * Webhook verification (docs/04-platform-api.md §3).
 *
 * The gateway sends
 *   X-Electrorex-Timestamp: <unix seconds>
 *   X-Electrorex-Signature: sha256=<hex HMAC-SHA256(webhookSecret, "<timestamp>.<raw body>")>
 */
import { hmacSha256Hex, timingSafeEqualStrings } from "./protocol.js";

/** Anything that looks like request headers: a Fetch `Headers`, Node's `IncomingHttpHeaders` or a plain object. */
export type HeaderSource =
  | { get(name: string): string | null }
  | Record<string, string | string[] | undefined>;

export interface WebhookSignatureParts {
  /** Value of `X-Electrorex-Signature` (with or without the `sha256=` prefix). */
  signature: string;
  /** Value of `X-Electrorex-Timestamp` (unix seconds). */
  timestamp: string | number;
}

export interface VerifyWebhookOptions {
  /** Maximum accepted age (and future skew) of the timestamp, in seconds. Default 300. */
  toleranceSec?: number;
  /** Current unix time in seconds; injectable for tests. */
  nowSec?: number;
}

function readHeader(headers: HeaderSource, name: string): string | undefined {
  if (typeof (headers as { get?: unknown }).get === "function") {
    return (headers as { get(name: string): string | null }).get(name) ?? undefined;
  }
  const record = headers as Record<string, string | string[] | undefined>;
  const lower = name.toLowerCase();
  const key = Object.keys(record).find((k) => k.toLowerCase() === lower);
  const value = key === undefined ? undefined : record[key];
  return Array.isArray(value) ? value[0] : value;
}

function isSignatureParts(value: unknown): value is WebhookSignatureParts {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as { get?: unknown }).get !== "function" &&
    "signature" in value &&
    "timestamp" in value
  );
}

/** Computes the `sha256=<hex>` header value the gateway would send for a body. */
export function computeWebhookSignature(rawBody: string | Uint8Array, secret: string, timestamp: string | number): string {
  if (typeof rawBody === "string") return `sha256=${hmacSha256Hex(secret, `${timestamp}.${rawBody}`)}`;
  // Sign the exact received bytes: never decode/re-encode a raw body.
  const prefix = new TextEncoder().encode(`${timestamp}.`);
  const message = new Uint8Array(prefix.length + rawBody.length);
  message.set(prefix, 0);
  message.set(rawBody, prefix.length);
  return `sha256=${hmacSha256Hex(secret, message)}`;
}

/**
 * Verifies an incoming webhook. Pass the **raw** request body exactly as received
 * (do not re-serialize parsed JSON). Returns `false` on a bad signature, a missing
 * header or a timestamp outside the tolerance window. The comparison is constant-time.
 */
export function verifyWebhookSignature(
  rawBody: string | Uint8Array,
  headersOrParts: HeaderSource | WebhookSignatureParts,
  secret: string,
  options: VerifyWebhookOptions = {},
): boolean {
  const parts = isSignatureParts(headersOrParts)
    ? headersOrParts
    : {
        signature: readHeader(headersOrParts, "X-Electrorex-Signature") ?? "",
        timestamp: readHeader(headersOrParts, "X-Electrorex-Timestamp") ?? "",
      };

  const timestampText = String(parts.timestamp).trim();
  if (!/^\d{1,12}$/.test(timestampText) || !parts.signature || !secret) return false;

  const tolerance = options.toleranceSec ?? 300;
  const now = options.nowSec ?? Math.floor(Date.now() / 1000);
  if (Math.abs(now - Number(timestampText)) > tolerance) return false;

  const provided = parts.signature.trim().replace(/^sha256=/i, "").toLowerCase();
  const expected = computeWebhookSignature(rawBody, secret, timestampText).slice("sha256=".length);
  return timingSafeEqualStrings(provided, expected);
}
