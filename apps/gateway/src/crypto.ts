import crypto from "node:crypto";

function deriveAesKey(masterKey: string): Buffer {
  return crypto.createHash("sha256").update(masterKey, "utf8").digest();
}

export function sha256Bytes(input: string | Buffer): Buffer {
  return crypto.createHash("sha256").update(input).digest();
}

export function sha256Hex(input: string | Buffer): string {
  return sha256Bytes(input).toString("hex");
}

export function constantTimeHexEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(Buffer.from(a, "utf8"), Buffer.from(b, "utf8"));
}

export function hmacSha256Hex(secret: string, message: string): string {
  return crypto.createHmac("sha256", secret).update(message, "utf8").digest("hex");
}

export function randomToken(prefix: string, bytes = 20): string {
  return `${prefix}_${crypto.randomBytes(bytes).toString("hex")}`;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const [salt, expectedHex] = storedHash.split(":");
  if (!salt || !expectedHex) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(expectedHex, "hex");
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

export function encryptText(plain: string | Uint8Array, masterKey: string): string {
  const key = deriveAesKey(masterKey);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const buf = typeof plain === "string" ? Buffer.from(plain, "utf8") : Buffer.from(plain);
  const encrypted = Buffer.concat([cipher.update(buf), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString("hex")}:${tag.toString("hex")}:${encrypted.toString("hex")}`;
}

export function decryptBytes(cipherText: string, masterKey: string): Uint8Array {
  const [ivHex, tagHex, dataHex] = cipherText.split(":");
  if (!ivHex || !tagHex || !dataHex) {
    throw new Error("Invalid encrypted secret format");
  }
  const key = deriveAesKey(masterKey);
  const decipher = crypto.createDecipheriv(
    "aes-256-gcm",
    key,
    Buffer.from(ivHex, "hex")
  );
  decipher.setAuthTag(Buffer.from(tagHex, "hex"));
  return Uint8Array.from(
    Buffer.concat([decipher.update(Buffer.from(dataHex, "hex")), decipher.final()])
  );
}

export function decryptString(cipherText: string, masterKey: string): string {
  return Buffer.from(decryptBytes(cipherText, masterKey)).toString("utf8");
}

export interface SessionClaims {
  userId: string;
  username: string;
  iat: number;
}

export function signSessionToken(
  userId: string,
  username: string,
  sessionSecret: string
): string {
  const payload = Buffer.from(
    JSON.stringify({ userId, username, iat: Date.now() }),
    "utf8"
  ).toString("base64url");
  const sig = crypto
    .createHmac("sha256", sessionSecret)
    .update(payload)
    .digest("base64url");
  return `${payload}.${sig}`;
}

export function verifySessionToken(
  token: string,
  sessionSecret: string
): SessionClaims | null {
  const [payload, sig] = token.split(".");
  if (!payload || !sig) return null;
  const expected = crypto
    .createHmac("sha256", sessionSecret)
    .update(payload)
    .digest("base64url");
  if (sig.length !== expected.length) return null;
  if (!crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    if (!parsed.userId || !parsed.username) return null;
    return parsed as SessionClaims;
  } catch {
    return null;
  }
}
