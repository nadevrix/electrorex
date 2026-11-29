import crypto from "node:crypto";
import type { FastifyInstance } from "fastify";
import { constantTimeHexEqual, sha256Hex } from "../crypto.js";
import { pool } from "../db.js";
import { DeviceDbRow, explorerTxUrl, SolanaService } from "../solana.js";
import { dispatchServerWebhooks } from "../webhooks.js";
import { wsRegistry } from "../wsRegistry.js";

type JoinedDevice = DeviceDbRow & {
  server_slug: string;
  server_name: string;
  server_is_active: boolean;
  server_key_hash: string;
  device_secret_hash: string;
};

async function findAuthorizedDevice(
  route: string,
  secret?: string
): Promise<{ device: JoinedDevice | null; error: string | null }> {
  const { rows } = await pool.query<JoinedDevice>(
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

export async function processSignEvent(params: {
  solana: SolanaService;
  device: JoinedDevice;
  eventId: string;
  kind: "CASH_SALE" | "DEVICE_RECORD";
  itemCode: string;
  amountText: string;
  currency: string;
  dataObj: Record<string, unknown>;
}): Promise<{
  status: "TX_CONFIRMED";
  eventId: string;
  route: string;
  deviceWallet: string;
  txHash: string;
  explorerUrl: string;
  cached: boolean;
}> {
  const existing = await pool.query<{
    event_id: string;
    route: string;
    device_wallet: string;
    tx_hash: string;
    explorer_url: string;
  }>(
    "SELECT event_id, route, device_wallet, tx_hash, explorer_url FROM events WHERE route = $1 AND event_id = $2",
    [params.device.route, params.eventId]
  );

  if (existing.rows[0]?.tx_hash) {
    const r = existing.rows[0];
    return {
      status: "TX_CONFIRMED",
      eventId: r.event_id,
      route: r.route,
      deviceWallet: r.device_wallet,
      txHash: r.tx_hash,
      explorerUrl: r.explorer_url || explorerTxUrl(r.tx_hash),
      cached: true,
    };
  }

  if (params.device.daily_limit_enabled) {
    const countRes = await pool.query<{ cnt: string }>(
      `SELECT COUNT(*)::text AS cnt FROM events
       WHERE device_id = $1 AND created_at >= date_trunc('day', now())`,
      [params.device.id]
    );
    const todayCount = Number(countRes.rows[0]?.cnt ?? 0);
    if (todayCount >= params.device.max_daily_tx) {
      throw new Error(
        `Límite diario manual alcanzado (${todayCount}/${params.device.max_daily_tx})`
      );
    }
  }

  // Atomically reserve the next monotonic device nonce per microcontroller
  const nonceRes = await pool.query<{ last_nonce: string }>(
    "UPDATE devices SET last_nonce = last_nonce + 1, is_online = true, last_seen_at = now() WHERE id = $1 RETURNING last_nonce",
    [params.device.id]
  );
  const nextNonce = Number(nonceRes.rows[0]?.last_nonce ?? 1);

  const { txHash, explorerUrl } = await params.solana.signDeviceEventOnChain({
    device: params.device,
    kind: params.kind,
    itemCode: params.itemCode,
    amountText: params.amountText,
    currency: params.currency,
    dataObj: params.dataObj,
    nonce: nextNonce,
  });

  const amountNum = Number(params.amountText);
  const amountBigInt =
    Number.isFinite(amountNum) && amountNum >= 0 ? Math.round(amountNum * 100) : 0;

  await pool.query(
    `INSERT INTO events (
       user_id, server_id, device_id, event_id, route, server_slug, device_slug,
       device_wallet, event_type, sku, amount, amount_text, currency,
       tx_hash, explorer_url, payload, status
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,'TX_CONFIRMED')
     ON CONFLICT (route, event_id) DO NOTHING`,
    [
      params.device.user_id,
      params.device.server_id,
      params.device.id,
      params.eventId,
      params.device.route,
      params.device.server_slug,
      params.device.slug,
      params.device.device_wallet,
      params.kind,
      params.itemCode,
      amountBigInt,
      params.amountText,
      params.currency,
      txHash,
      explorerUrl,
      JSON.stringify({
        sp: params.device.slug,
        item: params.itemCode,
        amount: params.amountText,
        currency: params.currency,
        data: params.dataObj,
      }),
    ]
  );

  void dispatchServerWebhooks(
    params.device.user_id,
    params.device.server_id,
    params.device.route,
    "device.signed",
    {
      event_id: params.eventId,
      server: params.device.server_slug,
      sp: params.device.slug,
      kind: params.kind,
      item_code: params.itemCode,
      amount: params.amountText,
      currency: params.currency,
      device_wallet: params.device.device_wallet,
      tx_hash: txHash,
      explorer_url: explorerUrl,
      data: params.dataObj,
    }
  );

  return {
    status: "TX_CONFIRMED",
    eventId: params.eventId,
    route: params.device.route,
    deviceWallet: params.device.device_wallet,
    txHash,
    explorerUrl,
    cached: false,
  };
}

export async function registerHardwareRoutes(
  app: FastifyInstance,
  solana: SolanaService
): Promise<void> {
  app.post("/v1/hw/events", async (req, reply) => {
    const body = (req.body ?? {}) as {
      id?: string;
      event_id?: string;
      route?: string;
      sp?: string;
      kind?: string;
      item_code?: string;
      amount?: string | number;
      currency?: string;
      data?: Record<string, unknown>;
    };

    let route = body.route ?? (req.headers["x-electrorex-route"] as string | undefined);
    const serverHeader = req.headers["x-electrorex-server"] as string | undefined;
    const spHeader = body.sp ?? (req.headers["x-electrorex-device"] as string | undefined);
    if (!route && serverHeader && spHeader) {
      route = `${serverHeader}/${spHeader}`;
    }

    const secret = req.headers["x-electrorex-secret"] as string | undefined;
    if (!route) return reply.code(400).send({ error: "Missing device route" });

    const { device, error } = await findAuthorizedDevice(route, secret);
    if (!device || error) {
      return reply.code(401).send({ error: error ?? "Unauthorized hardware request" });
    }

    const eventId = body.id ?? body.event_id ?? `evt_${crypto.randomBytes(6).toString("hex")}`;
    const kind = body.kind === "DEVICE_RECORD" ? "DEVICE_RECORD" : "CASH_SALE";
    const itemCode = String(body.item_code ?? "evento").slice(0, 64);
    const amountText = String(body.amount ?? "0").trim() || "0";
    const currency = String(body.currency ?? "Bs").trim().slice(0, 16) || "Bs";

    try {
      const result = await processSignEvent({
        solana,
        device,
        eventId,
        kind,
        itemCode,
        amountText,
        currency,
        dataObj: body.data ?? {},
      });
      return {
        status: result.status,
        event_id: result.eventId,
        route: result.route,
        sp: device.slug,
        device_wallet: result.deviceWallet,
        tx_hash: result.txHash,
        explorer_url: result.explorerUrl,
        cached: result.cached,
      };
    } catch (err) {
      return reply.code(500).send({
        error: err instanceof Error ? err.message : "Solana signing failed",
      });
    }
  });

  app.get("/v1/hw/commands/poll", async (req, reply) => {
    const query = req.query as { route?: string };
    const route = query.route ?? (req.headers["x-electrorex-route"] as string);
    const secret = req.headers["x-electrorex-secret"] as string | undefined;
    if (!route) return reply.code(400).send({ error: "Missing route" });

    const { device, error } = await findAuthorizedDevice(route, secret);
    if (!device || error) return reply.code(401).send({ error: error ?? "Unauthorized" });

    await pool.query(
      "UPDATE devices SET is_online = true, last_seen_at = now() WHERE id = $1",
      [device.id]
    );

    const { rows } = await pool.query<{
      id: string;
      route: string;
      action: string;
      sku: string;
      slot: number;
      paid_amount: string;
      currency: string;
      tx_hash: string | null;
    }>(
      "SELECT id, route, action, sku, slot, paid_amount, currency, tx_hash FROM pending_commands WHERE route = $1 AND status = 'PENDING' ORDER BY created_at ASC LIMIT 1",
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
    };
  });

  app.post("/v1/hw/ack", async (req, reply) => {
    const body = (req.body ?? {}) as { id?: string; route?: string; status?: string };
    const route = body.route ?? (req.headers["x-electrorex-route"] as string);
    const secret = req.headers["x-electrorex-secret"] as string | undefined;
    if (!route || !body.id) return reply.code(400).send({ error: "Missing route or id" });

    const { device, error } = await findAuthorizedDevice(route, secret);
    if (!device || error) return reply.code(401).send({ error: error ?? "Unauthorized" });

    const nextStatus = body.status === "EXPIRED" ? "EXPIRED" : "ACK_OK";
    await pool.query(
      "UPDATE pending_commands SET status = $1 WHERE id = $2 AND route = $3",
      [nextStatus, body.id, route]
    );

    void dispatchServerWebhooks(device.user_id, device.server_id, route, "device.ack", {
      command_id: body.id,
      status: nextStatus,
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
          const { rows } = await pool.query<{ id: string; server_key_hash: string }>(
            `SELECT s.id, s.server_key_hash
             FROM servers s
             JOIN users u ON u.id = s.user_id
             WHERE u.username = $1 AND s.slug = $2`,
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

        const { device, error } = await findAuthorizedDevice(route, secret);
        if (!device || error) {
          socket.send(JSON.stringify({ t: "ERR", error: error ?? "Unauthorized" }));
          return;
        }
        authedRoute = route;
        isAuthed = true;
        await pool.query(
          "UPDATE devices SET is_online = true, last_seen_at = now() WHERE id = $1",
          [device.id]
        );
        wsRegistry.addDeviceSocket(route, socket);
        socket.send(
          JSON.stringify({
            t: "AUTH_OK",
            route,
            device_wallet: device.device_wallet,
          })
        );
        return;
      }

      if (type === "SIGN_EVENT") {
        const route = String(msg.route ?? (authedMode === "device" ? authedRoute ?? "" : ""));
        const secret = String(msg.secret ?? "");
        if (!route) {
          socket.send(JSON.stringify({ t: "ERR", error: "Missing route" }));
          return;
        }

        let device: JoinedDevice | null = null;
        const sessionCoversRoute =
          isAuthed &&
          authedRoute &&
          ((authedMode === "device" && authedRoute === route) ||
            (authedMode === "server" && route.startsWith(`${authedRoute}/`)));

        if (sessionCoversRoute) {
          const { rows } = await pool.query<JoinedDevice>(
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
          const checked = await findAuthorizedDevice(route, secret);
          if (!checked.device || checked.error) {
            socket.send(JSON.stringify({ t: "ERR", error: checked.error ?? "Unauthorized" }));
            return;
          }
          device = checked.device;
        }

        const eventId = String(msg.id ?? `evt_${crypto.randomBytes(5).toString("hex")}`);
        const kind = msg.kind === "DEVICE_RECORD" ? "DEVICE_RECORD" : "CASH_SALE";
        const itemCode = String(msg.item_code ?? "evento").slice(0, 64);
        const amountText = String(msg.amount ?? "0").trim() || "0";
        const currency = String(msg.currency ?? "Bs").trim().slice(0, 16) || "Bs";
        const dataObj = (msg.data as Record<string, unknown>) ?? {};

        try {
          const result = await processSignEvent({
            solana,
            device,
            eventId,
            kind,
            itemCode,
            amountText,
            currency,
            dataObj,
          });
          socket.send(
            JSON.stringify({
              t: "TX_RESULT",
              id: result.eventId,
              route: result.route,
              status: "TX_CONFIRMED",
              tx: result.txHash,
              signer: result.deviceWallet,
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
        const nextStatus = msg.status === "EXPIRED" ? "EXPIRED" : "ACK_OK";
        await pool.query(
          "UPDATE pending_commands SET status = $1 WHERE id = $2 AND route = $3",
          [nextStatus, cmdId, route]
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
          void pool.query("UPDATE devices SET is_online = false WHERE route = $1", [r]);
        }
      }
    });
  });
}
