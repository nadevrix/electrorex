import crypto from "node:crypto";
import dns from "node:dns/promises";
import net from "node:net";
import { config } from "../config/env.js";
import { hasDisk } from "../config/files.js";
import { decryptText, hmacSha256Hex } from "../infra/crypto.js";
import type { DbClient } from "../infra/db.js";

export type WebhookEvent = "event.confirmed" | "event.failed" | "event.signed" | "command.ack";

const RETRY_DELAYS_MS = [1_000, 5_000, 25_000];
const TIMEOUT_MS = 5_000;

function isPrivateIp(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split(".").map(Number) as [number, number];
    return (
      a === 0 || a === 10 || a === 127 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || a >= 224
    );
  }
  const v6 = ip.toLowerCase();
  if (v6.startsWith("::ffff:")) return isPrivateIp(v6.slice(7));
  return v6 === "::" || v6 === "::1" || v6.startsWith("fc") || v6.startsWith("fd") || v6.startsWith("fe80");
}

async function addressesOf(host: string): Promise<string[]> {
  if (net.isIP(host)) return [host];
  if (hasDisk()) return (await dns.lookup(host, { all: true })).map((a) => a.address);
  // There is no system resolver there, only DNS queries.
  const found = await Promise.allSettled([dns.resolve4(host), dns.resolve6(host)]);
  return found.flatMap((r) => (r.status === "fulfilled" ? r.value : []));
}

/**
 * Rejects URLs that are not http(s), are not HTTPS in production, or resolve to private,
 * loopback or link-local addresses (SSRF protection). Returns an error message or null.
 */
export async function validateWebhookUrl(raw: string): Promise<string | null> {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return "Invalid URL.";
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return "Webhook URL must use http(s).";
  if (config.isProduction && url.protocol !== "https:") return "Webhook URL must use HTTPS.";
  if (url.username || url.password) return "Webhook URL must not contain credentials.";
  if (config.allowPrivateWebhooks) return null;
  try {
    const host = url.hostname.replace(/^\[|\]$/g, "");
    const addresses = await addressesOf(host);
    if (addresses.length === 0 || addresses.some(isPrivateIp)) {
      return "Webhook URL must resolve to a public address.";
    }
  } catch {
    return "Webhook host could not be resolved.";
  }
  return null;
}

interface WebhookTarget {
  id: string;
  url: string;
  encrypted_secret: string;
}

async function deliver(
  db: DbClient,
  hook: WebhookTarget,
  ctx: { userId: string; serverId: string; route: string | null; event: WebhookEvent; body: string; deliveryId: string }
): Promise<void> {
  const secret = decryptText(hook.encrypted_secret, config.masterKey);
  for (let attempt = 1; attempt <= RETRY_DELAYS_MS.length + 1; attempt++) {
    let statusCode: number | null = null;
    let error: string | null = null;
    try {
      // Re-validate on every delivery: DNS may have changed since the hook was created.
      const invalid = await validateWebhookUrl(hook.url);
      if (invalid) throw new Error(invalid);
      const ts = Math.floor(Date.now() / 1000);
      const res = await fetch(hook.url, {
        method: "POST",
        redirect: "manual",
        headers: {
          "Content-Type": "application/json",
          "User-Agent": "Electrorex-Webhooks/1.0",
          "X-Electrorex-Event": ctx.event,
          "X-Electrorex-Delivery": ctx.deliveryId,
          "X-Electrorex-Timestamp": String(ts),
          "X-Electrorex-Signature": `sha256=${hmacSha256Hex(secret, `${ts}.${ctx.body}`)}`,
        },
        body: ctx.body,
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      statusCode = res.status;
      await res.body?.cancel().catch(() => {});
    } catch (err) {
      error = (err as Error).message.slice(0, 300);
    }
    const ok = statusCode !== null && statusCode >= 200 && statusCode < 300;
    await db
      .query(
        `INSERT INTO webhook_logs (user_id, server_id, webhook_id, delivery_id, route, event_type, attempt, status_code, ok, error)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
        [ctx.userId, ctx.serverId, hook.id, ctx.deliveryId, ctx.route, ctx.event, attempt, statusCode, ok, error]
      )
      .catch(() => {});
    if (ok) return;
    const delay = RETRY_DELAYS_MS[attempt - 1];
    if (delay === undefined) return;
    await new Promise((r) => setTimeout(r, delay).unref?.());
  }
}

/** Fire-and-forget delivery of one event to every active webhook of a server. */
export function dispatchWebhooks(
  db: DbClient,
  params: { userId: string; serverId: string; serverSlug: string; route: string | null; event: WebhookEvent; data: unknown }
): void {
  void (async () => {
    const { rows } = await db.query<WebhookTarget>(
      "SELECT id, url, encrypted_secret FROM webhooks WHERE server_id = $1 AND is_active = true",
      [params.serverId]
    );
    await Promise.all(
      rows.map((hook) => {
        const deliveryId = crypto.randomUUID();
        const body = JSON.stringify({
          id: deliveryId,
          event: params.event,
          server: params.serverSlug,
          route: params.route,
          timestamp: new Date().toISOString(),
          data: params.data,
        });
        return deliver(db, hook, { ...params, body, deliveryId });
      })
    );
  })().catch(() => {});
}
