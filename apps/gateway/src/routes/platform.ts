import crypto from "node:crypto";
import fs from "node:fs";
import archiver from "archiver";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { LAMPORTS_PER_SOL, PublicKey } from "@solana/web3.js";
import { config } from "../config.js";
import { decryptString, encryptText, randomToken, sha256Hex } from "../crypto.js";
import { pool } from "../db.js";
import { DeviceDbRow, explorerAddrUrl, explorerTxUrl, SolanaService } from "../solana.js";
import { wsRegistry } from "../wsRegistry.js";
import { requireAuth } from "./auth.js";

interface ServerRecord {
  id: string;
  user_id: string;
  slug: string;
  name: string;
  is_active: boolean;
  encrypted_server_key: string;
}

function sanitizeSlug(raw: string, fallback: string): string {
  const clean = raw
    .trim()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 24);
  return clean || fallback;
}

async function resolveUniqueServerSlug(userId: string, base: string): Promise<string> {
  const { rows } = await pool.query<{ slug: string }>(
    "SELECT slug FROM servers WHERE user_id = $1",
    [userId]
  );
  const used = new Set(rows.map((r) => r.slug));
  if (!used.has(base)) return base;
  for (let i = 2; i < 1000; i++) {
    const candidate = `${base.slice(0, 20)}-${i}`;
    if (!used.has(candidate)) return candidate;
  }
  return `${base.slice(0, 16)}-${crypto.randomBytes(2).toString("hex")}`;
}

async function resolveUniqueDeviceSlug(serverId: string, base: string): Promise<string> {
  const { rows } = await pool.query<{ slug: string }>(
    "SELECT slug FROM devices WHERE server_id = $1",
    [serverId]
  );
  const used = new Set(rows.map((r) => r.slug));
  if (!used.has(base)) return base;
  for (let i = 2; i < 1000; i++) {
    const candidate = `${base.slice(0, 20)}-${i}`;
    if (!used.has(candidate)) return candidate;
  }
  return `${base.slice(0, 16)}-${crypto.randomBytes(2).toString("hex")}`;
}

async function resolveAuthorizedServer(
  req: FastifyRequest,
  reply: FastifyReply,
  serverSlug: string
): Promise<ServerRecord | null> {
  if (req.auth?.scopedServerId && req.auth.scopedServerSlug !== serverSlug) {
    void reply.code(403).send({
      error: `API Key restringida al servidor '${req.auth.scopedServerSlug}'.`,
    });
    return null;
  }

  const { rows } = await pool.query<ServerRecord>(
    "SELECT * FROM servers WHERE user_id = $1 AND slug = $2",
    [req.auth!.userId, serverSlug]
  );
  const server = rows[0];
  if (!server) {
    void reply.code(404).send({ error: "Servidor no encontrado" });
    return null;
  }
  if (req.auth?.scopedServerId && server.id !== req.auth.scopedServerId) {
    void reply.code(403).send({ error: "API Key no autorizada para este servidor" });
    return null;
  }
  return server;
}

async function streamSdkZip(
  reply: FastifyReply,
  downloadFilename: string,
  entries: Array<{ sourceDir: string; zipFolder: string; ignore?: string[] }>
) {
  for (const e of entries) {
    if (!fs.existsSync(e.sourceDir)) {
      return reply.code(404).send({ error: `SDK no encontrado: ${e.zipFolder}` });
    }
  }
  reply.header("Content-Type", "application/zip");
  reply.header("Content-Disposition", `attachment; filename="${downloadFilename}"`);

  const archive = archiver("zip", { zlib: { level: 9 } });
  for (const e of entries) {
    if (e.ignore && e.ignore.length > 0) {
      archive.glob("**/*", { cwd: e.sourceDir, ignore: e.ignore }, { prefix: e.zipFolder });
    } else {
      archive.directory(e.sourceDir, e.zipFolder);
    }
  }
  void archive.finalize();
  return reply.send(archive);
}

export async function registerPlatformRoutes(
  app: FastifyInstance,
  solana: SolanaService
): Promise<void> {
  app.get("/health", async () => ({
    ok: true,
    service: "electrorex-gateway",
    programId: solana.programId.toBase58(),
    rpc: config.solanaRpcUrl,
  }));

  app.get("/v1/ticker", async () => {
    const [evRes, devRes] = await Promise.all([
      pool.query<{
        route: string;
        event_type: string;
        sku: string | null;
        amount_text: string;
        currency: string;
        tx_hash: string | null;
      }>(
        "SELECT route, event_type, sku, amount_text, currency, tx_hash FROM events ORDER BY created_at DESC LIMIT 8"
      ),
      pool.query<{ total: string; online: string }>(
        "SELECT COUNT(*) AS total, COUNT(*) FILTER (WHERE is_online = true) AS online FROM devices"
      ),
    ]);

    return {
      programId: solana.programId.toBase58(),
      devicesOnline: Number(devRes.rows[0]?.online ?? 0),
      devicesTotal: Number(devRes.rows[0]?.total ?? 0),
      recent: evRes.rows.map((e) => ({
        route: e.route,
        eventType: e.event_type,
        sku: e.sku,
        amountText: e.amount_text,
        currency: e.currency,
        txShort: e.tx_hash ? `${e.tx_hash.slice(0, 4)}...${e.tx_hash.slice(-4)}` : null,
      })),
    };
  });

  app.get("/v1/sdk/esp8266.zip", async (_req, reply) =>
    streamSdkZip(reply, "Electrorex-ESP8266.zip", [
      { sourceDir: config.arduinoSdkDir, zipFolder: "Electrorex" },
    ])
  );

  app.get("/v1/sdk/esp32.zip", async (_req, reply) =>
    streamSdkZip(reply, "Electrorex-ESP32.zip", [
      { sourceDir: config.arduinoSdkDir, zipFolder: "Electrorex" },
    ])
  );

  app.get("/v1/sdk/raspberry-python.zip", async (_req, reply) =>
    streamSdkZip(reply, "Electrorex-Raspberry-Python.zip", [
      {
        sourceDir: config.pythonSdkDir,
        zipFolder: "electrorex-python",
        ignore: ["__pycache__/**", "*.pyc"],
      },
    ])
  );

  app.get("/v1/sdk/linux-node.zip", async (_req, reply) =>
    streamSdkZip(reply, "Electrorex-Linux-Node.zip", [
      {
        sourceDir: config.nodeSdkDir,
        zipFolder: "electrorex-node/sdk-ts",
        ignore: ["node_modules/**", "dist/**"],
      },
      {
        sourceDir: config.nodeBridgeDir,
        zipFolder: "electrorex-node/linux-bridge",
        ignore: ["node_modules/**", "dist/**"],
      },
    ])
  );

  app.get("/v1/overview", { preHandler: requireAuth }, async (req) => {
    const filterByServer = req.auth!.scopedServerId;
    const [srvRes, devRes, evRes, keyRes] = await Promise.all([
      filterByServer
        ? pool.query<{ cnt: string }>("SELECT COUNT(*) AS cnt FROM servers WHERE id = $1", [
            filterByServer,
          ])
        : pool.query<{ cnt: string }>("SELECT COUNT(*) AS cnt FROM servers WHERE user_id = $1", [
            req.auth!.userId,
          ]),
      filterByServer
        ? pool.query<{ cnt: string }>("SELECT COUNT(*) AS cnt FROM devices WHERE server_id = $1", [
            filterByServer,
          ])
        : pool.query<{ cnt: string }>("SELECT COUNT(*) AS cnt FROM devices WHERE user_id = $1", [
            req.auth!.userId,
          ]),
      filterByServer
        ? pool.query<{ cnt: string }>("SELECT COUNT(*) AS cnt FROM events WHERE server_id = $1", [
            filterByServer,
          ])
        : pool.query<{ cnt: string }>("SELECT COUNT(*) AS cnt FROM events WHERE user_id = $1", [
            req.auth!.userId,
          ]),
      filterByServer
        ? pool.query<{ cnt: string }>(
            "SELECT COUNT(*) AS cnt FROM api_keys WHERE server_id = $1 AND revoked_at IS NULL",
            [filterByServer]
          )
        : pool.query<{ cnt: string }>(
            "SELECT COUNT(*) AS cnt FROM api_keys WHERE user_id = $1 AND revoked_at IS NULL",
            [req.auth!.userId]
          ),
    ]);

    return {
      user: { id: req.auth!.userId, username: req.auth!.username },
      programId: solana.programId.toBase58(),
      programExplorerUrl: explorerAddrUrl(solana.programId.toBase58()),
      counts: {
        servers: Number(srvRes.rows[0]?.cnt ?? 0),
        devices: Number(devRes.rows[0]?.cnt ?? 0),
        events: Number(evRes.rows[0]?.cnt ?? 0),
        apiKeys: Number(keyRes.rows[0]?.cnt ?? 0),
      },
    };
  });

  // Servers CRUD (Logical Client Container — 0 SOL)
  app.get("/v1/servers", { preHandler: requireAuth }, async (req) => {
    const query = req.auth!.scopedServerId
      ? pool.query(
          `SELECT s.id, s.slug, s.name, s.is_active, s.created_at,
                  COUNT(d.id)::int AS device_count,
                  COUNT(d.id) FILTER (WHERE d.is_online = true)::int AS online_count
           FROM servers s
           LEFT JOIN devices d ON d.server_id = s.id
           WHERE s.id = $1
           GROUP BY s.id`,
          [req.auth!.scopedServerId]
        )
      : pool.query(
          `SELECT s.id, s.slug, s.name, s.is_active, s.created_at,
                  COUNT(d.id)::int AS device_count,
                  COUNT(d.id) FILTER (WHERE d.is_online = true)::int AS online_count
           FROM servers s
           LEFT JOIN devices d ON d.server_id = s.id
           WHERE s.user_id = $1
           GROUP BY s.id
           ORDER BY s.created_at DESC`,
          [req.auth!.userId]
        );
    const { rows } = await query;
    return { servers: rows };
  });

  app.post("/v1/servers", { preHandler: requireAuth }, async (req, reply) => {
    if (req.auth!.scopedServerId) {
      return reply.code(403).send({
        error: "Usa la sesión de tu cuenta principal para crear nuevos servidores.",
      });
    }

    const body = (req.body ?? {}) as { name?: string; slug?: string };
    const name = (body.name ?? body.slug ?? "").trim();
    if (!name) {
      return reply.code(400).send({ error: "El nombre del servidor es obligatorio." });
    }

    const requestedSlug = sanitizeSlug(body.slug || name, "servidor");
    const slug = body.slug
      ? requestedSlug
      : await resolveUniqueServerSlug(req.auth!.userId, requestedSlug);

    const exists = await pool.query(
      "SELECT id FROM servers WHERE user_id = $1 AND slug = $2",
      [req.auth!.userId, slug]
    );
    if (exists.rows.length > 0) {
      return reply.code(409).send({ error: `Ya existe el servidor '${slug}'.` });
    }

    const serverKey = randomToken("srv_live", 18);
    const { rows } = await pool.query(
      `INSERT INTO servers (user_id, slug, name, server_key_hash, encrypted_server_key)
       VALUES ($1,$2,$3,$4,$5)
       RETURNING id, slug, name, is_active, created_at`,
      [
        req.auth!.userId,
        slug,
        name,
        sha256Hex(serverKey),
        encryptText(serverKey, config.masterKey),
      ]
    );

    return reply.code(201).send({
      server: rows[0],
      serverKey,
      routePrefix: `${req.auth!.username}/${slug}`,
    });
  });

  app.get("/v1/servers/:serverSlug", { preHandler: requireAuth }, async (req, reply) => {
    const { serverSlug } = req.params as { serverSlug: string };
    const server = await resolveAuthorizedServer(req, reply, serverSlug);
    if (!server) return;

    const devRes = await pool.query(
      `SELECT id, slug, name, route, chip_type, device_wallet, device_pda,
              is_active, is_online, last_seen_at, daily_limit_enabled,
              max_daily_tx, created_at, encrypted_device_secret
       FROM devices WHERE server_id = $1 ORDER BY created_at DESC`,
      [server.id]
    );

    const devices = devRes.rows.map((d) => ({
      id: d.id,
      slug: d.slug,
      name: d.name,
      route: d.route,
      chip_type: d.chip_type,
      device_wallet: d.device_wallet,
      device_pda: d.device_pda,
      walletExplorerUrl: explorerAddrUrl(d.device_wallet),
      is_active: d.is_active,
      is_online: wsRegistry.isRouteConnected(d.route) || d.is_online,
      last_seen_at: d.last_seen_at,
      daily_limit_enabled: d.daily_limit_enabled,
      max_daily_tx: d.max_daily_tx,
      created_at: d.created_at,
      deviceSecret: decryptString(d.encrypted_device_secret, config.masterKey),
    }));

    return {
      server: {
        id: server.id,
        slug: server.slug,
        name: server.name,
        is_active: server.is_active,
      },
      routePrefix: `${req.auth!.username}/${server.slug}`,
      serverKey: decryptString(server.encrypted_server_key, config.masterKey),
      devices,
    };
  });

  // Create Microcontroller (SP) inside Server — generates unique Solana device_wallet + Devnet PDA!
  app.post(
    "/v1/servers/:serverSlug/devices",
    { preHandler: requireAuth },
    async (req, reply) => {
      const { serverSlug } = req.params as { serverSlug: string };
      const server = await resolveAuthorizedServer(req, reply, serverSlug);
      if (!server) return;

      const body = (req.body ?? {}) as { name?: string; slug?: string; chipType?: string };
      const name = (body.name ?? body.slug ?? "").trim();
      if (!name) {
        return reply.code(400).send({ error: "El nombre del microcontrolador es obligatorio." });
      }

      const baseSlug = sanitizeSlug(body.slug || name, "sp1");
      const slug = body.slug
        ? baseSlug
        : await resolveUniqueDeviceSlug(server.id, baseSlug);
      const route = `${req.auth!.username}/${server.slug}/${slug}`;

      const existing = await pool.query("SELECT id FROM devices WHERE route = $1", [route]);
      if (existing.rows.length > 0) {
        return reply.code(409).send({ error: `Ya existe el nodo '${route}'.` });
      }

      const wallet = solana.generateEncryptedWallet();
      const deviceSecret = randomToken("sec_live", 18);

      try {
        const reg = await solana.registerDeviceOnChain({
          route,
          deviceWallet: new PublicKey(wallet.publicKey),
          maxDailyTx: 10000,
        });

        const { rows } = await pool.query(
          `INSERT INTO devices (
             user_id, server_id, slug, name, route, chip_type,
             device_wallet, encrypted_secret_key, device_secret_hash,
             encrypted_device_secret, device_pda, owner_authority, payout_destination
           ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$12)
           RETURNING id, slug, name, route, chip_type, device_wallet, device_pda,
                     is_active, is_online, daily_limit_enabled, max_daily_tx, created_at`,
          [
            req.auth!.userId,
            server.id,
            slug,
            name,
            route,
            body.chipType ?? "ESP8266",
            wallet.publicKey,
            wallet.encryptedSecretKey,
            sha256Hex(deviceSecret),
            encryptText(deviceSecret, config.masterKey),
            reg.devicePda,
            reg.ownerAuthority,
          ]
        );

        return reply.code(201).send({
          device: {
            ...rows[0],
            walletExplorerUrl: explorerAddrUrl(wallet.publicKey),
          },
          deviceSecret,
          txHash: reg.txHash,
          explorerUrl: explorerTxUrl(reg.txHash),
        });
      } catch (err) {
        return reply.code(500).send({
          error:
            err instanceof Error
              ? err.message
              : "Error registrando la wallet del microcontrolador en Solana Devnet",
        });
      }
    }
  );

  // Scoped API Keys per Server
  app.get("/v1/servers/:serverSlug/api-keys", { preHandler: requireAuth }, async (req, reply) => {
    const { serverSlug } = req.params as { serverSlug: string };
    const server = await resolveAuthorizedServer(req, reply, serverSlug);
    if (!server) return;

    const { rows } = await pool.query(
      `SELECT id, name, key_prefix, last_used_at, revoked_at, created_at
       FROM api_keys WHERE server_id = $1 ORDER BY created_at DESC`,
      [server.id]
    );
    return { apiKeys: rows };
  });

  app.post("/v1/servers/:serverSlug/api-keys", { preHandler: requireAuth }, async (req, reply) => {
    if (req.auth!.scopedServerId) {
      return reply.code(403).send({
        error: "Solo la sesión del dueño puede crear API Keys.",
      });
    }
    const { serverSlug } = req.params as { serverSlug: string };
    const server = await resolveAuthorizedServer(req, reply, serverSlug);
    if (!server) return;

    const body = (req.body ?? {}) as { name?: string };
    const name = (body.name ?? "").trim();
    if (!name) return reply.code(400).send({ error: "El nombre de la API Key es obligatorio." });

    const rawKey = randomToken("erx_live", 20);
    const keyHash = sha256Hex(rawKey);
    const keyPrefix = `${rawKey.slice(0, 14)}...${rawKey.slice(-4)}`;

    const { rows } = await pool.query(
      `INSERT INTO api_keys (user_id, server_id, name, key_prefix, key_hash)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING id, name, key_prefix, created_at`,
      [req.auth!.userId, server.id, name, keyPrefix, keyHash]
    );

    return reply.code(201).send({
      apiKey: rawKey,
      serverSlug: server.slug,
      record: rows[0],
    });
  });

  app.delete(
    "/v1/servers/:serverSlug/api-keys/:id",
    { preHandler: requireAuth },
    async (req, reply) => {
      if (req.auth!.scopedServerId) {
        return reply.code(403).send({
          error: "Solo la sesión del dueño puede revocar API Keys.",
        });
      }
      const { serverSlug, id } = req.params as { serverSlug: string; id: string };
      const server = await resolveAuthorizedServer(req, reply, serverSlug);
      if (!server) return;

      const { rowCount } = await pool.query(
        "UPDATE api_keys SET revoked_at = now() WHERE id = $1 AND server_id = $2",
        [id, server.id]
      );
      if (!rowCount) return reply.code(404).send({ error: "API Key no encontrada" });
      return { ok: true };
    }
  );

  // Scoped Webhooks per Server
  app.get("/v1/servers/:serverSlug/webhooks", { preHandler: requireAuth }, async (req, reply) => {
    const { serverSlug } = req.params as { serverSlug: string };
    const server = await resolveAuthorizedServer(req, reply, serverSlug);
    if (!server) return;

    const [hooksRes, logsRes] = await Promise.all([
      pool.query(
        "SELECT id, url, is_active, created_at FROM webhooks WHERE server_id = $1 ORDER BY created_at DESC",
        [server.id]
      ),
      pool.query(
        "SELECT id, route, event_type, status_code, ok, created_at FROM webhook_logs WHERE server_id = $1 ORDER BY created_at DESC LIMIT 30",
        [server.id]
      ),
    ]);
    return { webhooks: hooksRes.rows, logs: logsRes.rows };
  });

  app.post("/v1/servers/:serverSlug/webhooks", { preHandler: requireAuth }, async (req, reply) => {
    const { serverSlug } = req.params as { serverSlug: string };
    const server = await resolveAuthorizedServer(req, reply, serverSlug);
    if (!server) return;

    const body = (req.body ?? {}) as { url?: string };
    const url = (body.url ?? "").trim();
    if (!url.startsWith("http://") && !url.startsWith("https://")) {
      return reply.code(400).send({ error: "La URL del webhook debe iniciar con http:// o https://" });
    }

    const secret = randomToken("whsec", 18);
    const { rows } = await pool.query(
      `INSERT INTO webhooks (user_id, server_id, url, secret)
       VALUES ($1, $2, $3, $4)
       RETURNING id, url, secret, is_active, created_at`,
      [req.auth!.userId, server.id, url, secret]
    );
    return reply.code(201).send({ webhook: rows[0] });
  });

  app.delete(
    "/v1/servers/:serverSlug/webhooks/:id",
    { preHandler: requireAuth },
    async (req, reply) => {
      const { serverSlug, id } = req.params as { serverSlug: string; id: string };
      const server = await resolveAuthorizedServer(req, reply, serverSlug);
      if (!server) return;

      await pool.query("DELETE FROM webhooks WHERE id = $1 AND server_id = $2", [
        id,
        server.id,
      ]);
      return { ok: true };
    }
  );

  // Scoped RPC Events per Server (shows each SP's individual device_wallet!)
  app.get("/v1/servers/:serverSlug/events", { preHandler: requireAuth }, async (req, reply) => {
    const { serverSlug } = req.params as { serverSlug: string };
    const server = await resolveAuthorizedServer(req, reply, serverSlug);
    if (!server) return;

    const q = req.query as { device?: string; limit?: string };
    const limit = Math.max(1, Math.min(200, Number(q.limit ?? 50)));
    const conditions = ["server_id = $1"];
    const params: unknown[] = [server.id];
    if (q.device) {
      params.push(q.device);
      conditions.push(`device_slug = $${params.length}`);
    }
    params.push(limit);

    const { rows } = await pool.query(
      `SELECT id, event_id, route, server_slug, device_slug, device_wallet,
              event_type, sku, amount, amount_text, currency,
              tx_hash, explorer_url, payload, status, created_at
       FROM events
       WHERE ${conditions.join(" AND ")}
       ORDER BY created_at DESC LIMIT $${params.length}`,
      params
    );
    return {
      server: server.slug,
      events: rows,
    };
  });

  // Query API (/v1/events) strictly locked to scopedServerId if authenticated by API Key
  app.get("/v1/events", { preHandler: requireAuth }, async (req, reply) => {
    const q = req.query as { route?: string; server?: string; limit?: string };
    const limit = Math.max(1, Math.min(200, Number(q.limit ?? 50)));

    if (req.auth!.scopedServerId && q.server && q.server !== req.auth!.scopedServerSlug) {
      return reply.code(403).send({
        error: `API Key restringida al servidor '${req.auth!.scopedServerSlug}'.`,
      });
    }

    const conditions = ["user_id = $1"];
    const params: unknown[] = [req.auth!.userId];

    if (req.auth!.scopedServerId) {
      params.push(req.auth!.scopedServerId);
      conditions.push(`server_id = $${params.length}`);
    } else if (q.server) {
      params.push(q.server);
      conditions.push(`server_slug = $${params.length}`);
    }

    if (q.route) {
      params.push(q.route);
      conditions.push(`route = $${params.length}`);
    }

    params.push(limit);
    const { rows } = await pool.query(
      `SELECT id, event_id, route, server_slug, device_slug, device_wallet,
              event_type, sku, amount, amount_text, currency,
              tx_hash, explorer_url, payload, status, created_at
       FROM events
       WHERE ${conditions.join(" AND ")}
       ORDER BY created_at DESC LIMIT $${params.length}`,
      params
    );

    return { events: rows };
  });

  // Individual Microcontroller (SP) details, SOL vault & controls
  app.get("/v1/devices/:deviceId", { preHandler: requireAuth }, async (req, reply) => {
    const { deviceId } = req.params as { deviceId: string };
    const { rows } = await pool.query<
      DeviceDbRow & {
        server_slug: string;
        server_name: string;
        encrypted_server_key: string;
        encrypted_device_secret: string;
      }
    >(
      `SELECT d.*, s.slug AS server_slug, s.name AS server_name, s.encrypted_server_key
       FROM devices d
       JOIN servers s ON s.id = d.server_id
       WHERE d.id = $1 AND d.user_id = $2`,
      [deviceId, req.auth!.userId]
    );

    const device = rows[0];
    if (!device) return reply.code(404).send({ error: "Microcontrolador no encontrado" });
    if (req.auth!.scopedServerId && device.server_id !== req.auth!.scopedServerId) {
      return reply.code(403).send({ error: "API Key sin acceso a este microcontrolador" });
    }

    const [balances, evRes] = await Promise.all([
      solana.getDeviceBalances(device),
      pool.query(
        `SELECT id, event_id, route, device_slug, device_wallet,
                event_type, sku, amount, amount_text, currency,
                tx_hash, explorer_url, payload, status, created_at
         FROM events WHERE device_id = $1 ORDER BY created_at DESC LIMIT 40`,
        [device.id]
      ),
    ]);

    return {
      device: {
        id: device.id,
        slug: device.slug,
        name: device.name,
        route: device.route,
        chip_type: device.chip_type,
        server_id: device.server_id,
        server_slug: device.server_slug,
        server_name: device.server_name,
        device_wallet: device.device_wallet,
        device_pda: device.device_pda,
        walletExplorerUrl: explorerAddrUrl(device.device_wallet),
        is_active: device.is_active,
        is_online: wsRegistry.isRouteConnected(device.route) || device.is_online,
        daily_limit_enabled: device.daily_limit_enabled,
        max_daily_tx: device.max_daily_tx,
      },
      balances,
      deviceSecret: decryptString(device.encrypted_device_secret, config.masterKey),
      serverKey: decryptString(device.encrypted_server_key, config.masterKey),
      events: evRes.rows,
    };
  });

  app.post("/v1/devices/:deviceId/withdraw", { preHandler: requireAuth }, async (req, reply) => {
    if (req.auth!.scopedServerId) {
      return reply.code(403).send({
        error: "Solo la sesión del dueño autenticado puede autorizar retiros SOL.",
      });
    }
    const { deviceId } = req.params as { deviceId: string };
    const { rows } = await pool.query<DeviceDbRow>(
      "SELECT * FROM devices WHERE id = $1 AND user_id = $2",
      [deviceId, req.auth!.userId]
    );
    const device = rows[0];
    if (!device) return reply.code(404).send({ error: "Microcontrolador no encontrado" });
    if (req.auth!.scopedServerId && device.server_id !== req.auth!.scopedServerId) {
      return reply.code(403).send({ error: "API Key sin acceso a este dispositivo" });
    }

    const body = (req.body ?? {}) as { destination?: string; amountRaw?: string };
    const destStr = (body.destination ?? "").trim();
    if (!destStr) {
      return reply.code(400).send({ error: "Ingresa la dirección Solana destino del retiro." });
    }

    let destination: PublicKey;
    try {
      destination = new PublicKey(destStr);
    } catch {
      return reply.code(400).send({ error: "Dirección Solana destino inválida." });
    }

    try {
      const wd = await solana.withdrawDeviceSol({
        device,
        destination,
        amountRaw: body.amountRaw,
      });
      return {
        ok: true,
        txHash: wd.txHash,
        amountLamports: wd.amount,
        solUi: (Number(wd.amount) / LAMPORTS_PER_SOL).toFixed(4),
        explorerUrl: wd.explorerUrl,
      };
    } catch (err) {
      return reply.code(400).send({
        error: err instanceof Error ? err.message : "No se pudo ejecutar el retiro SOL",
      });
    }
  });

  app.post("/v1/devices/:deviceId/kill", { preHandler: requireAuth }, async (req, reply) => {
    const { deviceId } = req.params as { deviceId: string };
    const body = (req.body ?? {}) as { isActive?: boolean };
    const { rows } = await pool.query<DeviceDbRow>(
      "SELECT * FROM devices WHERE id = $1 AND user_id = $2",
      [deviceId, req.auth!.userId]
    );
    const device = rows[0];
    if (!device) return reply.code(404).send({ error: "Microcontrolador no encontrado" });
    if (req.auth!.scopedServerId && device.server_id !== req.auth!.scopedServerId) {
      return reply.code(403).send({ error: "API Key sin acceso a este dispositivo" });
    }

    const nextActive = typeof body.isActive === "boolean" ? body.isActive : !device.is_active;
    await pool.query("UPDATE devices SET is_active = $1 WHERE id = $2", [nextActive, device.id]);
    return { ok: true, isActive: nextActive };
  });

  app.post("/v1/devices/:deviceId/policy", { preHandler: requireAuth }, async (req, reply) => {
    const { deviceId } = req.params as { deviceId: string };
    const body = (req.body ?? {}) as { dailyLimitEnabled?: boolean; maxDailyTx?: number };
    const { rows } = await pool.query<DeviceDbRow>(
      "SELECT * FROM devices WHERE id = $1 AND user_id = $2",
      [deviceId, req.auth!.userId]
    );
    const device = rows[0];
    if (!device) return reply.code(404).send({ error: "Microcontrolador no encontrado" });
    if (req.auth!.scopedServerId && device.server_id !== req.auth!.scopedServerId) {
      return reply.code(403).send({ error: "API Key sin acceso a este dispositivo" });
    }

    const enabled =
      typeof body.dailyLimitEnabled === "boolean"
        ? body.dailyLimitEnabled
        : device.daily_limit_enabled;
    const cap = Math.max(1, Math.min(100000, Number(body.maxDailyTx ?? device.max_daily_tx)));

    await pool.query(
      "UPDATE devices SET daily_limit_enabled = $1, max_daily_tx = $2 WHERE id = $3",
      [enabled, cap, device.id]
    );
    return { ok: true, dailyLimitEnabled: enabled, maxDailyTx: cap };
  });
}
