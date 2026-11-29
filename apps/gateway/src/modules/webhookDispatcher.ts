import crypto from "node:crypto";
import { hmacSha256Hex } from "../infra/crypto.js";
import type { DbClient } from "../infra/db.js";

export async function dispatchServerWebhooks(
  db: DbClient,
  userId: string,
  serverId: string,
  route: string,
  eventType: string,
  payload: Record<string, unknown>
): Promise<void> {
  const { rows: hooks } = await db.query<{
    id: string;
    url: string;
    secret: string;
  }>(
    "SELECT id, url, secret FROM webhooks WHERE server_id = $1 AND is_active = true",
    [serverId]
  );

  for (const hook of hooks) {
    const body = JSON.stringify({
      id: crypto.randomUUID(),
      event: eventType,
      server_id: serverId,
      route,
      timestamp: new Date().toISOString(),
      data: payload,
    });
    const sig = hmacSha256Hex(hook.secret, body);
    let statusCode: number | null = null;
    let ok = false;

    try {
      const res = await fetch(hook.url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Electrorex-Signature": `sha256=${sig}`,
        },
        body,
        signal: AbortSignal.timeout(5000),
      });
      statusCode = res.status;
      ok = res.ok;
    } catch {
      ok = false;
    }

    await db
      .query(
        "INSERT INTO webhook_logs (user_id, server_id, webhook_id, route, event_type, status_code, ok) VALUES ($1, $2, $3, $4, $5, $6, $7)",
        [userId, serverId, hook.id, route, eventType, statusCode, ok]
      )
      .catch(() => {});
  }
}
