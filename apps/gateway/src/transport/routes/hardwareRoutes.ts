import crypto from "node:crypto";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { ChainAdapter, EventAction } from "../../chain/types.js";
import { parseChainKey } from "../../config/env.js";
import { constantTimeHexEqual, sha256Hex } from "../../infra/crypto.js";
import type { DbClient } from "../../infra/db.js";
import {
  enqueueDeviceEvent,
  type AuthorizedDeviceRow,
} from "../../modules/eventProcessor.js";
import type { TxWorker } from "../../modules/txWorker.js";
import { dispatchServerWebhooks } from "../../modules/webhookDispatcher.js";
import { wsRegistry } from "../wsRegistry.js";

function extractHardwareSecret(req: FastifyRequest, bodySecret?: string): string | undefined {
  const headerSecret = req.headers["x-electrorex-secret"] as string | undefined;
  if (headerSecret) return headerSecret.trim();
  const auth = req.headers.authorization;
  if (auth && auth.startsWith("Bearer ")) return auth.slice(7).trim();
  if (bodySecret) return bodySecret.trim();
  return undefined;
}

async function findAuthorizedDevice(
  db: DbClient,
  route: string,
  secret?: string
): Promise<{ device: AuthorizedDeviceRow | null; error: string | null }> {
  const { rows } = await db.query<AuthorizedDeviceRow>(
    `SELECT d.*,
            s.slug AS server_slug,
            s.name AS server_name,
            s.is_active AS server_is_active,
            s.server_key_hash
     FROM devices d
     JOIN servers s ON s.id = d.server_id
     WHERE d.route = $1`,
    [route]
  );

  const row = rows[0];
  if (!row) return { device: null, error: `Ruta desconocida: ${route}` };
  if (!row.server_is_active) return { device: null, error: "Servidor pausado" };
  if (!row.is_active) return { device: null, error: "Microcontrolador pausado (Kill Switch)" };
  if (!secret) return { device: null, error: "Falta credencial (Server Key o Device Secret)" };

  const providedHash = sha256Hex(secret);
  if (
    constantTimeHexEqual(providedHash, row.device_secret_hash) ||
    constantTimeHexEqual(providedHash, row.server_key_hash)
  ) {
    return { device: row, error: null };
  }

  return { device: null, error: "Credencial inválida para este microcontrolador" };
}

interface HardwarePayloadBody {
  id?: string;
  event_id?: string;
  route?: string;
  sp?: string;
  secret?: string;
  action?: string;
  kind?: string;
  subject?: string;
  item_code?: string;
  amount?: string | number;
  value?: string | number;
  unit?: string;
  currency?: string;
  contract_target?: string;
  function_name?: string;
  args?: unknown[];
  signature?: string;
  nonce?: number;
  deadline?: number;
  sync?: boolean;
  data?: Record<string, unknown>;
}

async function handleHardwareIngest(
  req: FastifyRequest,
  reply: FastifyReply,
  deps: { db: DbClient; chain: ChainAdapter; worker: TxWorker },
  defaultAction: EventAction
) {
  const body = (req.body ?? {}) as HardwarePayloadBody;
  let route = body.route ?? (req.headers["x-electrorex-route"] as string | undefined);
  const serverHeader = req.headers["x-electrorex-server"] as string | undefined;
  const spHeader = body.sp ?? (req.headers["x-electrorex-device"] as string | undefined);
  if (!route && serverHeader && spHeader) {
    route = `${serverHeader}/${spHeader}`;
  }

  const secret = extractHardwareSecret(req, body.secret);
  if (!route) return reply.code(400).send({ error: "Missing device route" });

  const { device, error } = await findAuthorizedDevice(deps.db, route, secret);
  if (!device || error) {
    return reply.code(401).send({ error: error ?? "Unauthorized hardware request" });
  }

  const action: EventAction =
    body.action === "CALL_CONTRACT" || defaultAction === "CALL_CONTRACT"
      ? "CALL_CONTRACT"
      : "RECORD_DATA";

  const eventId = body.id ?? body.event_id ?? `evt_${crypto.randomBytes(6).toString("hex")}`;
  const kind =
    action === "CALL_CONTRACT"
      ? "CONTRACT_CALL"
      : body.kind === "CASH_SALE"
      ? "CASH_SALE"
      : "DEVICE_RECORD";

  const subject = String(body.subject ?? body.item_code ?? "evento").slice(0, 64);
  const amountText = String(body.value ?? body.amount ?? "0").trim() || "0";
  const unit = String(body.unit ?? body.currency ?? "UNIT").trim().slice(0, 16) || "UNIT";
  const querySync = (req.query as { sync?: string } | undefined)?.sync === "true";

  try {
    const result = await enqueueDeviceEvent({
      db: deps.db,
      chain: deps.chain,
      worker: deps.worker,
      input: {
        device,
        eventId,
        action,
        kind,
        subject,
        amountText,
        unit,
        dataObj: body.data ?? {},
        contractTarget: body.contract_target,
        functionName: body.function_name,
        functionArgs: body.args,
        edgeSignature: body.signature,
        edgeNonce: body.nonce,
        edgeDeadline: body.deadline,
        sync: body.sync ?? querySync,
      },
    });

    const httpCode = result.status === "QUEUED" && !result.cached ? 202 : 200;
    return reply.code(httpCode).send({
      status: result.status,
      event_id: result.eventId,
      route: result.route,
      sp: device.slug,
      chain: parseChainKey(result.chain),
      device_wallet: result.deviceWallet,
      tx_hash: result.txHash,
      explorer_url: result.explorerUrl,
      cached: result.cached,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to queue hardware event";
    const isClientErr =
      message.includes("inválid") ||
      message.includes("requiere") ||
      message.includes("whitelist") ||
      message.includes("Nonce") ||
      message.includes("Límite");
    return reply.code(isClientErr ? 400 : 500).send({ error: message });
  }
}

export async function registerHardwareRoutes(
  app: FastifyInstance,
  deps: { db: DbClient; chain: ChainAdapter; worker: TxWorker }
): Promise<void> {
  app.post("/v1/hw/events", (req, reply) =>
    handleHardwareIngest(req, reply, deps, "RECORD_DATA")
  );

  app.post("/v1/hw/intents", (req, reply) =>
    handleHardwareIngest(req, reply, deps, "CALL_CONTRACT")
  );

  app.get("/v1/hw/commands/poll", async (req, reply) => {
    const query = req.query as { route?: string };
    const route = query.route ?? (req.headers["x-electrorex-route"] as string);
    const secret = extractHardwareSecret(req);
    if (!route) return reply.code(400).send({ error: "Missing route" });

    const { device, error } = await findAuthorizedDevice(deps.db, route, secret);
    if (!device || error) return reply.code(401).send({ error: error ?? "Unauthorized" });

    await deps.db.query(
      "UPDATE devices SET is_online = true, last_seen_at = now() WHERE id = $1",
      [device.id]
    );

    // Expire stale pending commands automatically
    await deps.db.query(
      "UPDATE pending_commands SET status = 'EXPIRED' WHERE route = $1 AND status = 'PENDING' AND expires_at <= now()",
      [route]
    );

    const { rows } = await deps.db.query<{
      id: string;
      route: string;
      action: string;
      sku: string;
      slot: number;
      paid_amount: string;
      currency: string;
      tx_hash: string | null;
      metadata: Record<string, unknown>;
      expires_at: string;
    }>(
      `SELECT id, route, action, sku, slot, paid_amount, currency, tx_hash, metadata, expires_at
       FROM pending_commands
       WHERE route = $1 AND status = 'PENDING' AND expires_at > now()
       ORDER BY created_at ASC LIMIT 1`,
      [route]
    );

    const cmd = rows[0];
    if (!cmd) return { t: "NOOP" };
    return {
      t: "CMD",
      id: cmd.id,
      route: cmd.route,
      action: cmd.action,
      sku: cmd.sku,
      slot: cmd.slot,
      paid_amount: cmd.paid_amount,
      currency: cmd.currency,
      tx: cmd.tx_hash,
      metadata: cmd.metadata ?? {},
      expires_at: Math.floor(new Date(cmd.expires_at).getTime() / 1000),
    };
  });

  app.post("/v1/hw/ack", async (req, reply) => {
    const body = (req.body ?? {}) as {
      id?: string;
      route?: string;
      status?: string;
      data?: Record<string, unknown>;
    };
    const route = body.route ?? (req.headers["x-electrorex-route"] as string);
    const secret = extractHardwareSecret(req);
    if (!route || !body.id) return reply.code(400).send({ error: "Missing route or id" });

    const { device, error } = await findAuthorizedDevice(deps.db, route, secret);
    if (!device || error) return reply.code(401).send({ error: error ?? "Unauthorized" });

    const nextStatus =
      body.status === "EXPIRED" ? "EXPIRED" : body.status === "FAILED" ? "FAILED" : "ACK_OK";
    await deps.db.query(
      "UPDATE pending_commands SET status = $1, ack_payload = $2 WHERE id = $3 AND route = $4",
      [nextStatus, JSON.stringify(body.data ?? {}), body.id, route]
    );

    void dispatchServerWebhooks(deps.db, device.user_id, device.server_id, route, "device.ack", {
      command_id: body.id,
      status: nextStatus,
      data: body.data ?? {},
    });

    return { ok: true, id: body.id, status: nextStatus };
  });

  app.get("/v1/connect", { websocket: true }, (socket) => {
    let authedRoute: string | null = null;
    let authedMode: "device" | "server" = "device";
    let isAuthed = false;
    let challenge = crypto.randomBytes(8).toString("hex");

    socket.on("message", async (rawMsg: Buffer) => {
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(rawMsg.toString("utf8"));
      } catch {
        socket.send(JSON.stringify({ t: "ERR", error: "Invalid JSON" }));
        return;
      }

      const type = String(msg.t ?? "");

      if (type === "AUTH_HELLO") {
        authedMode = msg.mode === "server" ? "server" : "device";
        authedRoute = String(msg.route ?? "");
        challenge = crypto.randomBytes(8).toString("hex");
        socket.send(
          JSON.stringify({
            t: "AUTH_CHALLENGE",
            challenge,
            server_ts: Math.floor(Date.now() / 1000),
          })
        );
        return;
      }

      if (type === "AUTH_VERIFY") {
        const route = String(msg.route ?? authedRoute ?? "");
        const secret = String(msg.secret ?? "");
        if (!secret) {
          socket.send(JSON.stringify({ t: "ERR", error: "Missing secret" }));
          return;
        }

        if (authedMode === "server") {
          const [username = "", slug = ""] = route.split("/");
          const { rows } = await deps.db.query<{ id: string; server_key_hash: string }>(
            `SELECT s.id, s.server_key_hash
             FROM servers s
             JOIN users u ON u.id = s.user_id
             WHERE u.username = $1 AND s.slug = $2 AND s.is_active = true`,
            [username, slug]
          );
          if (!rows[0] || !constantTimeHexEqual(sha256Hex(secret), rows[0].server_key_hash)) {
            socket.send(JSON.stringify({ t: "ERR", error: "Invalid server auth" }));
            return;
          }
          authedRoute = `${username}/${slug}`;
          isAuthed = true;
          wsRegistry.addServerSocket(authedRoute, socket);
          socket.send(JSON.stringify({ t: "AUTH_OK", route: authedRoute, mode: "server" }));
          return;
        }

        const { device, error } = await findAuthorizedDevice(deps.db, route, secret);
        if (!device || error) {
          socket.send(JSON.stringify({ t: "ERR", error: error ?? "Unauthorized" }));
          return;
        }
        authedRoute = route;
        isAuthed = true;
        await deps.db.query(
          "UPDATE devices SET is_online = true, last_seen_at = now() WHERE id = $1",
          [device.id]
        );
        wsRegistry.addDeviceSocket(route, socket);
        socket.send(
          JSON.stringify({
            t: "AUTH_OK",
            route,
            chain: device.chain,
            device_wallet: device.device_wallet,
          })
        );

        // Flush pending unexpired commands upon connect
        const pendingRes = await deps.db.query<{
          id: string;
          route: string;
          action: string;
          sku: string;
          slot: number;
          paid_amount: string;
          currency: string;
          tx_hash: string | null;
          expires_at: string;
          metadata: Record<string, unknown>;
        }>(
          `SELECT id, route, action, sku, slot, paid_amount, currency, tx_hash, expires_at, metadata
           FROM pending_commands
           WHERE route = $1 AND status = 'PENDING' AND expires_at > now()
           ORDER BY created_at ASC`,
          [route]
        );
        for (const cmd of pendingRes.rows) {
          wsRegistry.pushCommand(route, device.device_wallet, {
            id: cmd.id,
            route: cmd.route,
            action: cmd.action,
            sku: cmd.sku,
            slot: cmd.slot,
            paidAmount: cmd.paid_amount,
            currency: cmd.currency,
            txHash: cmd.tx_hash,
            expiresAt: cmd.expires_at,
            metadata: cmd.metadata,
          });
        }
        return;
      }

      if (type === "SIGN_EVENT" || type === "CALL_CONTRACT") {
        const route = String(msg.route ?? (authedMode === "device" ? authedRoute ?? "" : ""));
        const secret = String(msg.secret ?? "");
        if (!route) {
          socket.send(JSON.stringify({ t: "ERR", error: "Missing route" }));
          return;
        }

        let device: AuthorizedDeviceRow | null = null;
        const sessionCoversRoute =
          isAuthed &&
          authedRoute &&
          ((authedMode === "device" && authedRoute === route) ||
            (authedMode === "server" && route.startsWith(`${authedRoute}/`)));

        if (sessionCoversRoute) {
          const { rows } = await deps.db.query<AuthorizedDeviceRow>(
            `SELECT d.*,
                    s.slug AS server_slug,
                    s.name AS server_name,
                    s.is_active AS server_is_active,
                    s.server_key_hash
             FROM devices d JOIN servers s ON s.id = d.server_id
             WHERE d.route = $1`,
            [route]
          );
          device = rows[0] ?? null;
          if (!device || !device.is_active || !device.server_is_active) {
            socket.send(JSON.stringify({ t: "ERR", error: "Device unavailable" }));
            return;
          }
        } else {
          const checked = await findAuthorizedDevice(deps.db, route, secret);
          if (!checked.device || checked.error) {
            socket.send(JSON.stringify({ t: "ERR", error: checked.error ?? "Unauthorized" }));
            return;
          }
          device = checked.device;
        }

        const action: EventAction =
          type === "CALL_CONTRACT" || msg.action === "CALL_CONTRACT"
            ? "CALL_CONTRACT"
            : "RECORD_DATA";
        const eventId = String(msg.id ?? `evt_${crypto.randomBytes(5).toString("hex")}`);
        const kind =
          action === "CALL_CONTRACT"
            ? "CONTRACT_CALL"
            : msg.kind === "CASH_SALE"
            ? "CASH_SALE"
            : "DEVICE_RECORD";

        try {
          const result = await enqueueDeviceEvent({
            db: deps.db,
            chain: deps.chain,
            worker: deps.worker,
            input: {
              device,
              eventId,
              action,
              kind,
              subject: String(msg.subject ?? msg.item_code ?? "evento").slice(0, 64),
              amountText: String(msg.value ?? msg.amount ?? "0").trim() || "0",
              unit: String(msg.unit ?? msg.currency ?? "UNIT").trim().slice(0, 16) || "UNIT",
              dataObj: (msg.data as Record<string, unknown>) ?? {},
              contractTarget: msg.contract_target ? String(msg.contract_target) : undefined,
              functionName: msg.function_name ? String(msg.function_name) : undefined,
              functionArgs: Array.isArray(msg.args) ? msg.args : undefined,
              edgeSignature: msg.signature ? String(msg.signature) : undefined,
              edgeNonce: typeof msg.nonce === "number" ? msg.nonce : undefined,
              edgeDeadline: typeof msg.deadline === "number" ? msg.deadline : undefined,
              sync: Boolean(msg.sync),
            },
          });
          socket.send(
            JSON.stringify({
              t: "TX_RESULT",
              id: result.eventId,
              route: result.route,
              chain: result.chain,
              status: result.status,
              tx: result.txHash,
              device_wallet: result.deviceWallet,
              explorer_url: result.explorerUrl,
            })
          );
        } catch (err) {
          socket.send(
            JSON.stringify({
              t: "TX_RESULT",
              id: eventId,
              status: "ERR_REJECTED",
              error: err instanceof Error ? err.message : "Failed",
            })
          );
        }
        return;
      }

      if (type === "ACK") {
        const route = String(msg.route ?? authedRoute ?? "");
        const cmdId = String(msg.id ?? "");
        const nextStatus =
          msg.status === "EXPIRED" ? "EXPIRED" : msg.status === "FAILED" ? "FAILED" : "ACK_OK";
        await deps.db.query(
          "UPDATE pending_commands SET status = $1, ack_payload = $2 WHERE id = $3 AND route = $4",
          [nextStatus, JSON.stringify((msg.data as Record<string, unknown>) ?? {}), cmdId, route]
        );
        return;
      }

      if (type === "PING") {
        socket.send(JSON.stringify({ t: "PONG", ts: Date.now() }));
      }
    });

    socket.on("close", () => {
      const removed = wsRegistry.removeSocket(socket);
      for (const r of removed) {
        if (!wsRegistry.isRouteConnected(r)) {
          void deps.db.query("UPDATE devices SET is_online = false WHERE route = $1", [r]);
        }
      }
    });
  });
}
