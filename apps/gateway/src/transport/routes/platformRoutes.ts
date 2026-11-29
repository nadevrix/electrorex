import crypto from "node:crypto";
import fs from "node:fs";
import archiver from "archiver";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { ChainAdapter, DeviceChainContext, SigningMode } from "../../chain/types.js";
import { CHAIN_CONFIGS, config, parseChainKey } from "../../config/env.js";
import { decryptString, encryptText, randomToken, sha256Hex } from "../../infra/crypto.js";
import type { DbClient } from "../../infra/db.js";
import { resolveUniqueSlug, sanitizeSlug } from "../../modules/slug.js";
import { createRequireAuth } from "../authMiddleware.js";
import { wsRegistry } from "../wsRegistry.js";

interface ServerRecord {
  id: string;
  user_id: string;
  slug: string;
  name: string;
  chain: string;
  chain_id: number;
  is_active: boolean;
  encrypted_server_key: string;
}

async function resolveAuthorizedServer(
  db: DbClient,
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

  const { rows } = await db.query<ServerRecord>(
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

async function resolveAuthorizedDevice(
  db: DbClient,
  req: FastifyRequest,
  reply: FastifyReply,
  deviceId: string
): Promise<
  | (DeviceChainContext & {
      user_id: string;
      server_id: string;
      name: string;
      chip_type: string;
      is_active: boolean;
      is_online: boolean;
      daily_limit_enabled: boolean;
      max_daily_tx: number;
      last_nonce: string | number;
      server_slug: string;
      server_name: string;
      encrypted_server_key: string;
      encrypted_device_secret: string;
    })
  | null
> {
  const { rows } = await db.query<
    DeviceChainContext & {
      user_id: string;
      server_id: string;
      name: string;
      chip_type: string;
      is_active: boolean;
      is_online: boolean;
      daily_limit_enabled: boolean;
      max_daily_tx: number;
      last_nonce: string | number;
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
  if (!device) {
    void reply.code(404).send({ error: "Microcontrolador no encontrado" });
    return null;
  }
  if (req.auth!.scopedServerId && device.server_id !== req.auth!.scopedServerId) {
    void reply.code(403).send({ error: "API Key sin acceso a este microcontrolador" });
    return null;
  }
  return device;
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
  deps: { db: DbClient; chain: ChainAdapter }
): Promise<void> {
  const { db, chain } = deps;
  const requireAuth = createRequireAuth(db);

  app.get("/health", async () => {
    const defaultStatus = chain.getChainStatus(config.defaultChain);
    return {
      ok: true,
      service: "electrorex-gateway",
      version: "0.2.0",
      defaultChain: config.defaultChain,
      chains: {
        "arbitrum-sepolia": chain.getChainStatus("arbitrum-sepolia"),
        "arbitrum-one": chain.getChainStatus("arbitrum-one"),
      },
      liveEnabled: defaultStatus.liveEnabled,
    };
  });

  app.get("/v1/ticker", async () => {
    const [evRes, devRes] = await Promise.all([
      db.query<{
        route: string;
        chain: string;
        action: string;
        event_type: string;
        sku: string | null;
        amount_text: string;
        currency: string;
        tx_hash: string | null;
        status: string;
      }>(
        "SELECT route, chain, action, event_type, sku, amount_text, currency, tx_hash, status FROM events ORDER BY created_at DESC LIMIT 8"
      ),
      db.query<{ total: string; online: string }>(
        "SELECT COUNT(*) AS total, COUNT(*) FILTER (WHERE is_online = true) AS online FROM devices"
      ),
    ]);

    const statusInfo = chain.getChainStatus(config.defaultChain);
    return {
      chain: statusInfo.chain,
      chainName: statusInfo.name,
      registryAddress: statusInfo.registryAddress,
      devicesOnline: Number(devRes.rows[0]?.online ?? 0),
      devicesTotal: Number(devRes.rows[0]?.total ?? 0),
      recent: evRes.rows.map((e) => ({
        route: e.route,
        chain: e.chain,
        action: e.action,
        eventType: e.event_type,
        sku: e.sku,
        amountText: e.amount_text,
        currency: e.currency,
        status: e.status,
        txShort: e.tx_hash ? `${e.tx_hash.slice(0, 6)}...${e.tx_hash.slice(-4)}` : null,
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
    const scopeClause = req.auth!.scopedServerId ? "server_id = $1" : "user_id = $1";
    const srvClause = req.auth!.scopedServerId ? "id = $1" : "user_id = $1";
    const scopeArg = req.auth!.scopedServerId ?? req.auth!.userId;

    const [srvRes, devRes, evRes, contractRes, keyRes, recentRes] = await Promise.all([
      db.query<{ cnt: string }>(`SELECT COUNT(*) AS cnt FROM servers WHERE ${srvClause}`, [
        scopeArg,
      ]),
      db.query<{ total: string; online: string }>(
        `SELECT COUNT(*) AS total, COUNT(*) FILTER (WHERE is_online = true) AS online FROM devices WHERE ${scopeClause}`,
        [scopeArg]
      ),
      db.query<{ total: string; confirmed: string; queued: string; failed: string }>(
        `SELECT COUNT(*) AS total,
                COUNT(*) FILTER (WHERE status IN ('TX_CONFIRMED','OFFCHAIN_SIGNED')) AS confirmed,
                COUNT(*) FILTER (WHERE status = 'QUEUED') AS queued,
                COUNT(*) FILTER (WHERE status = 'FAILED') AS failed
         FROM events WHERE ${scopeClause}`,
        [scopeArg]
      ),
      db.query<{ cnt: string }>(
        `SELECT COUNT(*) AS cnt FROM server_contracts WHERE ${scopeClause} AND is_active = true`,
        [scopeArg]
      ),
      db.query<{ cnt: string }>(
        `SELECT COUNT(*) AS cnt FROM api_keys WHERE ${scopeClause} AND revoked_at IS NULL`,
        [scopeArg]
      ),
      db.query(
        `SELECT id, event_id, route, server_slug, device_slug, device_wallet, chain, action,
                event_type, sku, amount_text, currency, tx_hash, explorer_url, status, created_at
         FROM events WHERE ${scopeClause} ORDER BY created_at DESC LIMIT 10`,
        [scopeArg]
      ),
    ]);

    const chainStatus = chain.getChainStatus(config.defaultChain);
    return {
      user: { id: req.auth!.userId, username: req.auth!.username },
      defaultChain: chainStatus.chain,
      chainStatus,
      counts: {
        servers: Number(srvRes.rows[0]?.cnt ?? 0),
        devices: Number(devRes.rows[0]?.total ?? 0),
        devicesOnline: Number(devRes.rows[0]?.online ?? 0),
        events: Number(evRes.rows[0]?.total ?? 0),
        eventsConfirmed: Number(evRes.rows[0]?.confirmed ?? 0),
        eventsQueued: Number(evRes.rows[0]?.queued ?? 0),
        eventsFailed: Number(evRes.rows[0]?.failed ?? 0),
        contracts: Number(contractRes.rows[0]?.cnt ?? 0),
        apiKeys: Number(keyRes.rows[0]?.cnt ?? 0),
      },
      recentEvents: recentRes.rows,
    };
  });

  // Servers CRUD ($0 on-chain)
  app.get("/v1/servers", { preHandler: requireAuth }, async (req) => {
    const where = req.auth!.scopedServerId ? "s.id = $1" : "s.user_id = $1";
    const param = req.auth!.scopedServerId ?? req.auth!.userId;
    const { rows } = await db.query(
      `SELECT s.id, s.slug, s.name, s.chain, s.chain_id, s.is_active, s.created_at,
              COUNT(d.id)::int AS device_count,
              COUNT(d.id) FILTER (WHERE d.is_online = true)::int AS online_count
       FROM servers s
       LEFT JOIN devices d ON d.server_id = s.id
       WHERE ${where}
       GROUP BY s.id
       ORDER BY s.created_at DESC`,
      [param]
    );
    return { servers: rows };
  });

  app.post("/v1/servers", { preHandler: requireAuth }, async (req, reply) => {
    if (req.auth!.scopedServerId) {
      return reply.code(403).send({
        error: "Usa la sesión de tu cuenta principal para crear nuevos servidores.",
      });
    }

    const body = (req.body ?? {}) as { name?: string; slug?: string; chain?: string };
    const name = (body.name ?? body.slug ?? "").trim();
    if (!name) {
      return reply.code(400).send({ error: "El nombre del servidor es obligatorio." });
    }

    const chainKey = parseChainKey(body.chain);
    const chainCfg = CHAIN_CONFIGS[chainKey];

    const requestedSlug = sanitizeSlug(body.slug || name, "servidor");
    const slug = body.slug
      ? requestedSlug
      : await resolveUniqueSlug(db, "servers", "user_id", req.auth!.userId, requestedSlug);

    const exists = await db.query(
      "SELECT id FROM servers WHERE user_id = $1 AND slug = $2",
      [req.auth!.userId, slug]
    );
    if (exists.rows.length > 0) {
      return reply.code(409).send({ error: `Ya existe el servidor '${slug}'.` });
    }

    const serverKey = randomToken("srv_live", 18);
    const { rows } = await db.query(
      `INSERT INTO servers (user_id, slug, name, chain, chain_id, server_key_hash, encrypted_server_key)
       VALUES ($1,$2,$3,$4,$5,$6,$7)
       RETURNING id, slug, name, chain, chain_id, is_active, created_at`,
      [
        req.auth!.userId,
        slug,
        name,
        chainKey,
        chainCfg.chainId,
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
    const server = await resolveAuthorizedServer(db, req, reply, serverSlug);
    if (!server) return;

    const [devRes, contractsRes] = await Promise.all([
      db.query(
        `SELECT id, slug, name, route, chip_type, chain, signing_mode,
                device_wallet, owner_address, onchain_registered,
                is_active, is_online, last_seen_at, daily_limit_enabled,
                max_daily_tx, created_at, encrypted_device_secret
         FROM devices WHERE server_id = $1 ORDER BY created_at DESC`,
        [server.id]
      ),
      db.query(
        `SELECT id, name, chain, contract_address, allowed_functions, is_active, created_at
         FROM server_contracts WHERE server_id = $1 ORDER BY created_at DESC`,
        [server.id]
      ),
    ]);

    const devices = devRes.rows.map((d) => ({
      id: d.id,
      slug: d.slug,
      name: d.name,
      route: d.route,
      chip_type: d.chip_type,
      chain: parseChainKey(d.chain),
      signing_mode: d.signing_mode,
      device_wallet: d.device_wallet,
      owner_address: d.owner_address,
      onchain_registered: d.onchain_registered,
      walletExplorerUrl: chain.explorerAddressUrl(parseChainKey(d.chain), d.device_wallet),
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
        chain: parseChainKey(server.chain),
        chainId: server.chain_id,
        is_active: server.is_active,
      },
      chainStatus: chain.getChainStatus(parseChainKey(server.chain)),
      routePrefix: `${req.auth!.username}/${server.slug}`,
      serverKey: decryptString(server.encrypted_server_key, config.masterKey),
      devices,
      contracts: contractsRes.rows,
    };
  });

  // Create Microcontroller (SP) — generates EVM 0x... wallet at $0.00 gas!
  app.post(
    "/v1/servers/:serverSlug/devices",
    { preHandler: requireAuth },
    async (req, reply) => {
      const { serverSlug } = req.params as { serverSlug: string };
      const server = await resolveAuthorizedServer(db, req, reply, serverSlug);
      if (!server) return;

      const body = (req.body ?? {}) as {
        name?: string;
        slug?: string;
        chipType?: string;
        signingMode?: SigningMode;
        deviceWallet?: string;
        ownerAddress?: string;
      };

      const name = (body.name ?? body.slug ?? "").trim();
      if (!name) {
        return reply.code(400).send({ error: "El nombre del microcontrolador es obligatorio." });
      }

      const signingMode: SigningMode =
        body.signingMode === "EDGE_ECDSA" ? "EDGE_ECDSA" : "CUSTODIAL_HMAC";
      if (signingMode === "EDGE_ECDSA" && !body.deviceWallet) {
        return reply.code(400).send({
          error: "Modo EDGE_ECDSA requiere la dirección pública EVM (deviceWallet) del chip.",
        });
      }
      if (body.ownerAddress && !chain.isValidAddress(body.ownerAddress)) {
        return reply.code(400).send({ error: "ownerAddress EVM inválida." });
      }

      const baseSlug = sanitizeSlug(body.slug || name, "sp1");
      const slug = body.slug
        ? baseSlug
        : await resolveUniqueSlug(db, "devices", "server_id", server.id, baseSlug);
      const route = `${req.auth!.username}/${server.slug}/${slug}`;

      const existing = await db.query("SELECT id FROM devices WHERE route = $1", [route]);
      if (existing.rows.length > 0) {
        return reply.code(409).send({ error: `Ya existe el nodo '${route}'.` });
      }

      let wallet: { address: `0x${string}`; encryptedPrivateKey: string };
      try {
        wallet = chain.generateWallet(signingMode === "EDGE_ECDSA" ? body.deviceWallet : undefined);
      } catch (err) {
        return reply.code(400).send({
          error: err instanceof Error ? err.message : "Error generando wallet EVM",
        });
      }

      const serverChain = parseChainKey(server.chain);
      const chainStatus = chain.getChainStatus(serverChain);
      const ownerAddress = body.ownerAddress ?? chainStatus.relayerAddress ?? "";
      const deviceSecret = randomToken("sec_live", 18);

      const { rows } = await db.query(
        `INSERT INTO devices (
           user_id, server_id, slug, name, route, chip_type, chain, signing_mode,
           device_wallet, encrypted_secret_key, device_secret_hash,
           encrypted_device_secret, owner_address, onchain_registered
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,false)
         RETURNING id, slug, name, route, chip_type, chain, signing_mode,
                   device_wallet, owner_address, onchain_registered,
                   is_active, is_online, daily_limit_enabled, max_daily_tx, created_at`,
        [
          req.auth!.userId,
          server.id,
          slug,
          name,
          route,
          body.chipType ?? "ESP8266",
          serverChain,
          signingMode,
          wallet.address,
          wallet.encryptedPrivateKey,
          sha256Hex(deviceSecret),
          encryptText(deviceSecret, config.masterKey),
          ownerAddress,
        ]
      );

      return reply.code(201).send({
        device: {
          ...rows[0],
          walletExplorerUrl: chain.explorerAddressUrl(serverChain, wallet.address),
        },
        deviceSecret,
        gasSpent: "0 ETH",
      });
    }
  );

  // Server Arbitrum Contracts (for CALL_CONTRACT intents)
  app.get("/v1/servers/:serverSlug/contracts", { preHandler: requireAuth }, async (req, reply) => {
    const { serverSlug } = req.params as { serverSlug: string };
    const server = await resolveAuthorizedServer(db, req, reply, serverSlug);
    if (!server) return;

    const { rows } = await db.query(
      `SELECT id, name, chain, contract_address, abi_json, allowed_functions, is_active, created_at
       FROM server_contracts WHERE server_id = $1 ORDER BY created_at DESC`,
      [server.id]
    );
    return { contracts: rows };
  });

  app.post("/v1/servers/:serverSlug/contracts", { preHandler: requireAuth }, async (req, reply) => {
    if (req.auth!.scopedServerId) {
      return reply.code(403).send({
        error: "Solo la sesión del dueño puede vincular contratos en el Servidor.",
      });
    }
    const { serverSlug } = req.params as { serverSlug: string };
    const server = await resolveAuthorizedServer(db, req, reply, serverSlug);
    if (!server) return;

    const body = (req.body ?? {}) as {
      name?: string;
      contractAddress?: string;
      abi?: unknown[];
      allowedFunctions?: string[];
    };

    const name = (body.name ?? "").trim();
    const contractAddress = (body.contractAddress ?? "").trim();
    if (!name || !chain.isValidAddress(contractAddress)) {
      return reply.code(400).send({ error: "Nombre y dirección EVM válida del contrato son requeridos." });
    }
    if (!Array.isArray(body.abi) || body.abi.length === 0) {
      return reply.code(400).send({ error: "Debes incluir el ABI JSON del contrato." });
    }

    const allowedFunctions = Array.isArray(body.allowedFunctions)
      ? body.allowedFunctions.map((f) => String(f).trim()).filter(Boolean)
      : [];

    const { rows } = await db.query(
      `INSERT INTO server_contracts (user_id, server_id, name, chain, contract_address, abi_json, allowed_functions)
       VALUES ($1,$2,$3,$4,$5,$6,$7)
       ON CONFLICT (server_id, contract_address) DO UPDATE
       SET name = EXCLUDED.name, abi_json = EXCLUDED.abi_json, allowed_functions = EXCLUDED.allowed_functions, is_active = true
       RETURNING id, name, chain, contract_address, allowed_functions, is_active, created_at`,
      [
        req.auth!.userId,
        server.id,
        name,
        parseChainKey(server.chain),
        contractAddress,
        JSON.stringify(body.abi),
        allowedFunctions,
      ]
    );

    return reply.code(201).send({ contract: rows[0] });
  });

  app.delete(
    "/v1/servers/:serverSlug/contracts/:id",
    { preHandler: requireAuth },
    async (req, reply) => {
      if (req.auth!.scopedServerId) {
        return reply.code(403).send({ error: "Solo la sesión del dueño puede eliminar contratos." });
      }
      const { serverSlug, id } = req.params as { serverSlug: string; id: string };
      const server = await resolveAuthorizedServer(db, req, reply, serverSlug);
      if (!server) return;

      await db.query("DELETE FROM server_contracts WHERE id = $1 AND server_id = $2", [
        id,
        server.id,
      ]);
      return { ok: true };
    }
  );

  // Scoped API Keys per Server
  app.get("/v1/servers/:serverSlug/api-keys", { preHandler: requireAuth }, async (req, reply) => {
    const { serverSlug } = req.params as { serverSlug: string };
    const server = await resolveAuthorizedServer(db, req, reply, serverSlug);
    if (!server) return;

    const { rows } = await db.query(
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
    const server = await resolveAuthorizedServer(db, req, reply, serverSlug);
    if (!server) return;

    const body = (req.body ?? {}) as { name?: string };
    const name = (body.name ?? "").trim();
    if (!name) return reply.code(400).send({ error: "El nombre de la API Key es obligatorio." });

    const rawKey = randomToken("erx_live", 20);
    const keyHash = sha256Hex(rawKey);
    const keyPrefix = `${rawKey.slice(0, 14)}...${rawKey.slice(-4)}`;

    const { rows } = await db.query(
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
      const server = await resolveAuthorizedServer(db, req, reply, serverSlug);
      if (!server) return;

      const { rowCount } = await db.query(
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
    const server = await resolveAuthorizedServer(db, req, reply, serverSlug);
    if (!server) return;

    const [hooksRes, logsRes] = await Promise.all([
      db.query(
        "SELECT id, url, is_active, created_at FROM webhooks WHERE server_id = $1 ORDER BY created_at DESC",
        [server.id]
      ),
      db.query(
        "SELECT id, route, event_type, status_code, ok, created_at FROM webhook_logs WHERE server_id = $1 ORDER BY created_at DESC LIMIT 30",
        [server.id]
      ),
    ]);
    return { webhooks: hooksRes.rows, logs: logsRes.rows };
  });

  app.post("/v1/servers/:serverSlug/webhooks", { preHandler: requireAuth }, async (req, reply) => {
    const { serverSlug } = req.params as { serverSlug: string };
    const server = await resolveAuthorizedServer(db, req, reply, serverSlug);
    if (!server) return;

    const body = (req.body ?? {}) as { url?: string };
    const url = (body.url ?? "").trim();
    if (!url.startsWith("http://") && !url.startsWith("https://")) {
      return reply.code(400).send({ error: "La URL del webhook debe iniciar con http:// o https://" });
    }

    const secret = randomToken("whsec", 18);
    const { rows } = await db.query(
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
      const server = await resolveAuthorizedServer(db, req, reply, serverSlug);
      if (!server) return;

      await db.query("DELETE FROM webhooks WHERE id = $1 AND server_id = $2", [
        id,
        server.id,
      ]);
      return { ok: true };
    }
  );

  // Scoped Events per Server
  app.get("/v1/servers/:serverSlug/events", { preHandler: requireAuth }, async (req, reply) => {
    const { serverSlug } = req.params as { serverSlug: string };
    const server = await resolveAuthorizedServer(db, req, reply, serverSlug);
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

    const { rows } = await db.query(
      `SELECT id, event_id, route, server_slug, device_slug, device_wallet, chain, action,
              event_type, sku, amount, amount_text, currency, contract_target, function_name,
              tx_hash, explorer_url, payload, status, error_message, created_at, confirmed_at
       FROM events
       WHERE ${conditions.join(" AND ")}
       ORDER BY created_at DESC LIMIT $${params.length}`,
      params
    );
    return {
      server: server.slug,
      chain: parseChainKey(server.chain),
      events: rows,
    };
  });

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
    const { rows } = await db.query(
      `SELECT id, event_id, route, server_slug, device_slug, device_wallet, chain, action,
              event_type, sku, amount, amount_text, currency, contract_target, function_name,
              tx_hash, explorer_url, payload, status, error_message, created_at, confirmed_at
       FROM events
       WHERE ${conditions.join(" AND ")}
       ORDER BY created_at DESC LIMIT $${params.length}`,
      params
    );

    return { events: rows };
  });

  // Device details, commands, withdraw & controls
  app.get("/v1/devices/:deviceId", { preHandler: requireAuth }, async (req, reply) => {
    const { deviceId } = req.params as { deviceId: string };
    const device = await resolveAuthorizedDevice(db, req, reply, deviceId);
    if (!device) return;

    const deviceChain = parseChainKey(device.chain);
    const [balances, evRes, cmdRes] = await Promise.all([
      chain.getDeviceState(device),
      db.query(
        `SELECT id, event_id, route, device_slug, device_wallet, chain, action,
                event_type, sku, amount, amount_text, currency, contract_target, function_name,
                tx_hash, explorer_url, payload, status, error_message, created_at, confirmed_at
         FROM events WHERE device_id = $1 ORDER BY created_at DESC LIMIT 40`,
        [device.id]
      ),
      db.query(
        `SELECT id, action, sku, slot, paid_amount, currency, status, expires_at, created_at
         FROM pending_commands WHERE device_id = $1 ORDER BY created_at DESC LIMIT 20`,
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
        chain: deviceChain,
        signing_mode: device.signing_mode,
        server_id: device.server_id,
        server_slug: device.server_slug,
        server_name: device.server_name,
        device_wallet: device.device_wallet,
        owner_address: device.owner_address,
        onchain_registered: device.onchain_registered,
        walletExplorerUrl: chain.explorerAddressUrl(deviceChain, device.device_wallet),
        is_active: device.is_active,
        is_online: wsRegistry.isRouteConnected(device.route) || device.is_online,
        daily_limit_enabled: device.daily_limit_enabled,
        max_daily_tx: device.max_daily_tx,
      },
      balances,
      deviceSecret: decryptString(device.encrypted_device_secret, config.masterKey),
      serverKey: decryptString(device.encrypted_server_key, config.masterKey),
      events: evRes.rows,
      commands: cmdRes.rows,
    };
  });

  app.post("/v1/devices/:deviceId/commands", { preHandler: requireAuth }, async (req, reply) => {
    const { deviceId } = req.params as { deviceId: string };
    const device = await resolveAuthorizedDevice(db, req, reply, deviceId);
    if (!device) return;
    if (!device.is_active) {
      return reply.code(409).send({ error: "El microcontrolador está pausado (Kill Switch)." });
    }

    const body = (req.body ?? {}) as {
      action?: string;
      sku?: string;
      slot?: number;
      paidAmount?: string;
      currency?: string;
      ttlSeconds?: number;
      txHash?: string;
      metadata?: Record<string, unknown>;
    };

    const action = (body.action ?? "ACTUATE").trim().slice(0, 32) || "ACTUATE";
    const ttlSeconds = Math.max(10, Math.min(3600, Number(body.ttlSeconds ?? 60)));
    const expiresAt = new Date(Date.now() + ttlSeconds * 1000).toISOString();
    const cmdId = `cmd_${crypto.randomBytes(8).toString("hex")}`;

    await db.query(
      `INSERT INTO pending_commands (
         id, user_id, server_id, device_id, route, action, sku, slot, paid_amount, currency, tx_hash, metadata, status, expires_at
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,'PENDING',$13)`,
      [
        cmdId,
        device.user_id,
        device.server_id,
        device.id,
        device.route,
        action,
        String(body.sku ?? "").slice(0, 64),
        Number(body.slot ?? 1),
        String(body.paidAmount ?? "0"),
        String(body.currency ?? "UNIT").slice(0, 16),
        body.txHash ?? null,
        JSON.stringify(body.metadata ?? {}),
        expiresAt,
      ]
    );

    const deliveredSockets = wsRegistry.pushCommand(device.route, device.device_wallet, {
      id: cmdId,
      route: device.route,
      action,
      sku: String(body.sku ?? ""),
      slot: Number(body.slot ?? 1),
      paidAmount: String(body.paidAmount ?? "0"),
      currency: String(body.currency ?? "UNIT"),
      txHash: body.txHash ?? null,
      expiresAt,
      metadata: body.metadata ?? {},
    });

    return reply.code(201).send({
      command: {
        id: cmdId,
        route: device.route,
        action,
        status: "PENDING",
        expiresAt,
        deliveredSockets,
      },
    });
  });

  app.post("/v1/devices/:deviceId/withdraw", { preHandler: requireAuth }, async (req, reply) => {
    if (req.auth!.scopedServerId) {
      return reply.code(403).send({
        error: "Solo la sesión del dueño autenticado puede autorizar retiros EVM.",
      });
    }
    const { deviceId } = req.params as { deviceId: string };
    const device = await resolveAuthorizedDevice(db, req, reply, deviceId);
    if (!device) return;

    const body = (req.body ?? {}) as { destination?: string; amountWei?: string };
    const destStr = (body.destination ?? "").trim();
    if (!destStr || !chain.isValidAddress(destStr)) {
      return reply.code(400).send({ error: "Ingresa una dirección EVM (0x...) válida para retiro." });
    }

    try {
      const wd = await chain.withdrawDeviceNative({
        device,
        destination: destStr as `0x${string}`,
        amountWei: body.amountWei,
      });
      return {
        ok: true,
        txHash: wd.txHash,
        amountWei: wd.amountWei,
        ethFormatted: wd.ethFormatted,
        explorerUrl: wd.explorerUrl,
      };
    } catch (err) {
      return reply.code(400).send({
        error: err instanceof Error ? err.message : "No se pudo ejecutar el retiro en Arbitrum",
      });
    }
  });

  app.post("/v1/devices/:deviceId/kill", { preHandler: requireAuth }, async (req, reply) => {
    const { deviceId } = req.params as { deviceId: string };
    const device = await resolveAuthorizedDevice(db, req, reply, deviceId);
    if (!device) return;

    const body = (req.body ?? {}) as { isActive?: boolean };
    const nextActive = typeof body.isActive === "boolean" ? body.isActive : !device.is_active;
    await db.query("UPDATE devices SET is_active = $1 WHERE id = $2", [nextActive, device.id]);
    return { ok: true, isActive: nextActive };
  });

  app.post("/v1/devices/:deviceId/policy", { preHandler: requireAuth }, async (req, reply) => {
    const { deviceId } = req.params as { deviceId: string };
    const device = await resolveAuthorizedDevice(db, req, reply, deviceId);
    if (!device) return;

    const body = (req.body ?? {}) as { dailyLimitEnabled?: boolean; maxDailyTx?: number };
    const enabled =
      typeof body.dailyLimitEnabled === "boolean"
        ? body.dailyLimitEnabled
        : device.daily_limit_enabled;
    const cap = Math.max(1, Math.min(100000, Number(body.maxDailyTx ?? device.max_daily_tx)));

    await db.query(
      "UPDATE devices SET daily_limit_enabled = $1, max_daily_tx = $2 WHERE id = $3",
      [enabled, cap, device.id]
    );
    return { ok: true, dailyLimitEnabled: enabled, maxDailyTx: cap };
  });
}
