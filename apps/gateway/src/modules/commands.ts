import crypto from "node:crypto";
import type { DbClient } from "../infra/db.js";
import { commandFrame, type CommandRow } from "./serializers.js";
import { dispatchWebhooks } from "./webhookDispatcher.js";
import { ValidationError } from "./values.js";

const ACK_STATUS = { OK: "ACK_OK", FAILED: "FAILED", EXPIRED: "EXPIRED" } as const;
const ACTION_RE = /^[A-Za-z0-9_.:-]{1,32}$/;
const MAX_PARAMS_BYTES = 1024;

export interface CommandTarget {
  id: string;
  user_id: string;
  server_id: string;
  route: string;
}

export async function createCommand(
  db: DbClient,
  device: CommandTarget,
  input: { action?: unknown; params?: unknown; ttlSeconds?: unknown }
): Promise<CommandRow> {
  const action = typeof input.action === "string" ? input.action.trim() : "";
  if (!ACTION_RE.test(action)) throw new ValidationError("action must match [A-Za-z0-9_.:-]{1,32}.");
  const params = input.params ?? {};
  if (typeof params !== "object" || params === null || Array.isArray(params)) {
    throw new ValidationError("params must be a JSON object.");
  }
  if (Buffer.byteLength(JSON.stringify(params)) > MAX_PARAMS_BYTES) {
    throw new ValidationError(`params must be at most ${MAX_PARAMS_BYTES} bytes (devices have little RAM).`);
  }
  const ttl = input.ttlSeconds === undefined ? 60 : Number(input.ttlSeconds);
  if (!Number.isInteger(ttl) || ttl < 10 || ttl > 3600) throw new ValidationError("ttlSeconds must be 10..3600.");

  const { rows } = await db.query<CommandRow>(
    `INSERT INTO commands (id, user_id, server_id, device_ref, route, action, params, expires_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7, now() + make_interval(secs => $8))
     RETURNING id, route, action, params, status, ack_data, expires_at, created_at`,
    [`cmd_${crypto.randomBytes(8).toString("hex")}`, device.user_id, device.server_id, device.id, device.route, action, JSON.stringify(params), ttl]
  );
  return rows[0]!;
}

/** Pending, unexpired commands of a route (oldest first). Expired ones are marked EXPIRED. */
export async function pendingCommands(db: DbClient, route: string, limit = 10): Promise<ReturnType<typeof commandFrame>[]> {
  await db.query("UPDATE commands SET status = 'EXPIRED' WHERE route = $1 AND status = 'PENDING' AND expires_at <= now()", [route]);
  const { rows } = await db.query<CommandRow>(
    `SELECT id, route, action, params, status, ack_data, expires_at, created_at FROM commands
     WHERE route = $1 AND status = 'PENDING' ORDER BY created_at LIMIT $2`,
    [route, limit]
  );
  return rows.map(commandFrame);
}

/** Records a device ACK (idempotent) and notifies the server's webhooks. */
export async function acknowledgeCommand(
  db: DbClient,
  device: CommandTarget & { server_slug: string },
  input: { id?: unknown; status?: unknown; data?: unknown }
): Promise<{ id: string; status: string }> {
  if (typeof input.id !== "string" || !input.id) throw new ValidationError("id is required.");
  const key = (typeof input.status === "string" ? input.status.toUpperCase() : "OK") as keyof typeof ACK_STATUS;
  const status = ACK_STATUS[key];
  if (!status) throw new ValidationError("status must be OK, FAILED or EXPIRED.");
  const data = input.data ?? {};
  if (typeof data !== "object" || data === null || Array.isArray(data)) throw new ValidationError("data must be a JSON object.");

  const { rows } = await db.query<{ id: string }>(
    `UPDATE commands SET status = $3, ack_data = $4, acked_at = now()
     WHERE id = $1 AND route = $2 AND status = 'PENDING' RETURNING id`,
    [input.id, device.route, status, JSON.stringify(data)]
  );
  if (!rows[0]) {
    const existing = await db.query<{ status: string }>("SELECT status FROM commands WHERE id = $1 AND route = $2", [input.id, device.route]);
    if (!existing.rows[0]) throw new ValidationError("Unknown command id for this device.");
    return { id: input.id, status: existing.rows[0].status };
  }
  dispatchWebhooks(db, {
    userId: device.user_id,
    serverId: device.server_id,
    serverSlug: device.server_slug,
    route: device.route,
    event: "command.ack",
    data: { command_id: input.id, status, data },
  });
  return { id: input.id, status };
}
