import { config } from "../config/env.js";
import { decryptText, hmacSha256Hex, safeEqual, sha256Hex } from "../infra/crypto.js";
import type { DbClient } from "../infra/db.js";
import type { SigningMode } from "../chain/types.js";

/** Accepted clock skew for signed hardware requests (docs/02 §3.1). */
export const SIGNATURE_WINDOW_SECONDS = 300;

/** Device row joined with its server, as needed by the hardware endpoints. */
export interface HardwareDevice {
  id: string;
  user_id: string;
  server_id: string;
  slug: string;
  name: string;
  route: string;
  chain: string;
  signing_mode: SigningMode;
  device_wallet: string;
  encrypted_private_key: string | null;
  owner_address: string;
  device_id: string;
  registered_on: string | null;
  is_active: boolean;
  last_nonce: string;
  daily_limit_enabled: boolean;
  max_daily_tx: number;
  wallet_access: "OPEN" | "LINKED_ONLY";
  daily_spend_limit_wei: string | null;
  device_secret_hash: string;
  encrypted_device_secret: string;
  server_slug: string;
  server_is_active: boolean;
  server_key_hash: string;
  encrypted_server_key: string;
}

export class HardwareAuthError extends Error {
  constructor(message: string, readonly statusCode = 401) {
    super(message);
  }
}

const DEVICE_SELECT = `
  SELECT d.*, s.slug AS server_slug, s.is_active AS server_is_active,
         s.server_key_hash, s.encrypted_server_key
  FROM devices d JOIN servers s ON s.id = d.server_id`;

export async function loadDeviceByRoute(db: DbClient, route: string): Promise<HardwareDevice | null> {
  const { rows } = await db.query<HardwareDevice>(`${DEVICE_SELECT} WHERE d.route = $1`, [route]);
  return rows[0] ?? null;
}

/** Both secrets that may authenticate a route: its Device Secret and its server's Server Key. */
export function deviceSecrets(device: HardwareDevice): string[] {
  return [
    decryptText(device.encrypted_device_secret, config.masterKey),
    decryptText(device.encrypted_server_key, config.masterKey),
  ];
}

export function assertDeviceUsable(device: HardwareDevice): void {
  if (!device.server_is_active) throw new HardwareAuthError("Server is paused", 403);
  if (!device.is_active) throw new HardwareAuthError("Device is paused (Kill Switch)", 403);
}

export interface HardwareCredentials {
  route?: string;
  plainSecret?: string;
  timestamp?: string;
  signature?: string;
  method: string;
  path: string;
  rawBody: string;
}

/**
 * Authenticates a hardware HTTP request (signed or plain mode) and returns its device.
 * Errors are deliberately generic so they do not reveal whether a route exists.
 */
export async function authenticateHardwareRequest(db: DbClient, cred: HardwareCredentials): Promise<HardwareDevice> {
  if (!cred.route) throw new HardwareAuthError("Missing X-Electrorex-Route header", 400);
  const device = await loadDeviceByRoute(db, cred.route);
  const unauthorized = new HardwareAuthError("Invalid hardware credentials");

  if (cred.signature) {
    const ts = Number(cred.timestamp);
    if (!Number.isInteger(ts)) throw new HardwareAuthError("Missing or invalid X-Electrorex-Timestamp", 400);
    if (Math.abs(Math.floor(Date.now() / 1000) - ts) > SIGNATURE_WINDOW_SECONDS) {
      throw new HardwareAuthError("Request timestamp outside the allowed window; sync the device clock");
    }
    if (!device) throw unauthorized;
    const canonical = `${ts}.${cred.method.toUpperCase()}.${cred.path}.${cred.route}.${cred.rawBody}`;
    const provided = cred.signature.toLowerCase();
    const ok = deviceSecrets(device).some((secret) => safeEqual(hmacSha256Hex(secret, canonical), provided));
    if (!ok) throw unauthorized;
  } else if (cred.plainSecret) {
    if (!device) throw unauthorized;
    const hash = sha256Hex(cred.plainSecret);
    if (!safeEqual(hash, device.device_secret_hash) && !safeEqual(hash, device.server_key_hash)) throw unauthorized;
  } else {
    throw new HardwareAuthError("Missing credentials: send X-Electrorex-Signature (recommended) or X-Electrorex-Secret");
  }

  assertDeviceUsable(device);
  return device;
}

/** What a board shows to open a live connection: the signature of a challenge, or its secret as it is. */
export type ChallengeProof = { sig: string; challenge: string; route: string } | { plain: string };

/** Which of the `secrets` made the proof, as its hash; null when none did. sig = HMAC(secret, challenge + "." + route). */
export function provenCredential(secrets: string[], proof: ChallengeProof): string | null {
  const made = secrets.find((secret) =>
    "sig" in proof
      ? safeEqual(hmacSha256Hex(secret, `${proof.challenge}.${proof.route}`), proof.sig.toLowerCase())
      : safeEqual(sha256Hex(proof.plain), sha256Hex(secret))
  );
  return made === undefined ? null : sha256Hex(made);
}

export async function touchDevice(db: DbClient, deviceRef: string): Promise<void> {
  await db.query("UPDATE devices SET is_online = true, last_seen_at = now() WHERE id = $1", [deviceRef]);
}
