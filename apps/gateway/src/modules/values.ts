/**
 * Validation and lossless encoding of hardware payload fields (docs/02-hardware-protocol.md §3.3).
 */

export class ValidationError extends Error {
  readonly statusCode = 400;
}

const VALUE_RE = /^-?\d{1,60}(\.\d{1,18})?$/;
const EVENT_ID_RE = /^[A-Za-z0-9_.:-]{1,64}$/;
const UNIT_RE = /^[\x21-\x7e]{1,16}$/;
export const MAX_DATA_BYTES = 4096;

/** "-3.25" -> { scaled: -325n, decimals: 2 } */
export function encodeValue(raw: unknown): { text: string; scaled: bigint; decimals: number } {
  const text = raw === undefined || raw === null || raw === "" ? "0" : typeof raw === "number" ? String(raw) : raw;
  if (typeof text !== "string" || !VALUE_RE.test(text)) {
    throw new ValidationError("value must be a decimal string such as \"5.00\" or \"-3.25\" (max 18 decimals).");
  }
  const negative = text.startsWith("-");
  const [intPart, fracPart = ""] = (negative ? text.slice(1) : text).split(".");
  const magnitude = BigInt(intPart + fracPart);
  return { text, scaled: negative ? -magnitude : magnitude, decimals: fracPart.length };
}

export function parseEventId(raw: unknown, fallback: () => string): string {
  if (raw === undefined || raw === null || raw === "") return fallback();
  if (typeof raw !== "string" || !EVENT_ID_RE.test(raw)) {
    throw new ValidationError("event_id must match [A-Za-z0-9_.:-]{1,64}.");
  }
  return raw;
}

export function parseSubject(raw: unknown): string {
  const subject = raw === undefined || raw === null || raw === "" ? "event" : raw;
  if (typeof subject !== "string" || Buffer.byteLength(subject, "utf8") > 64) {
    throw new ValidationError("subject must be a string of at most 64 bytes.");
  }
  return subject;
}

export function parseUnit(raw: unknown): string {
  const unit = raw === undefined || raw === null || raw === "" ? "UNIT" : raw;
  if (typeof unit !== "string" || !UNIT_RE.test(unit)) {
    throw new ValidationError("unit must be 1-16 printable ASCII characters without spaces.");
  }
  return unit;
}

/** Returns the exact JSON text that is hashed into payloadHash, and the parsed object. */
export function parseData(data: unknown, dataJson: unknown): { json: string; obj: Record<string, unknown> } {
  let json: string;
  if (dataJson !== undefined && dataJson !== null) {
    if (typeof dataJson !== "string") throw new ValidationError("data_json must be a string.");
    json = dataJson;
  } else {
    json = JSON.stringify(data ?? {});
  }
  if (Buffer.byteLength(json, "utf8") > MAX_DATA_BYTES) {
    throw new ValidationError(`data must be at most ${MAX_DATA_BYTES} bytes once serialized.`);
  }
  let obj: unknown;
  try {
    obj = JSON.parse(json);
  } catch {
    throw new ValidationError("data_json is not valid JSON.");
  }
  if (typeof obj !== "object" || obj === null || Array.isArray(obj)) {
    throw new ValidationError("data must be a JSON object.");
  }
  return { json, obj: obj as Record<string, unknown> };
}
