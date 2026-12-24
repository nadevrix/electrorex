import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { formatEther, isAddress, parseEther, type Abi, type Address, type Hex } from "viem";
import { computeDeviceId } from "../../chain/typedData.js";
import { PermanentChainError } from "../../chain/evmAdapter.js";
import type { ChainAdapter, SigningMode } from "../../chain/types.js";
import { CHAIN_CONFIGS, CHAIN_KEYS, config, enabledChains, GATEWAY_VERSION, parseChainKey, type SupportedChainKey } from "../../config/env.js";
import { decryptText, encryptText, randomToken, sha256Hex } from "../../infra/crypto.js";
import type { DbClient } from "../../infra/db.js";
import { parseFunctionSignature } from "../../modules/abi.js";
import { createCommand } from "../../modules/commands.js";
import { ingestDeviceEvent } from "../../modules/eventProcessor.js";
import { assertDeviceUsable, loadDeviceByRoute, type HardwareDevice } from "../../modules/hardwareAuth.js";
import { commandFrame, commandToApi, EVENT_COLUMNS, eventToApi, type CommandRow, type EventRow } from "../../modules/serializers.js";
import { resolveUniqueSlug, sanitizeSlug } from "../../modules/slug.js";
import type { TxWorker } from "../../modules/txWorker.js";
import { knownTokenBalances, performWalletAction, remainingFunds, walletView, type WalletAction } from "../../modules/wallet.js";
import { validateWebhookUrl } from "../../modules/webhookDispatcher.js";
import { createRequireAuth, HttpError, isOwnerSession, requireOwner } from "../authMiddleware.js";
import type { LiveBoards } from "../liveBoards.js";
import { ingestResponse } from "./hardwareRoutes.js";

const ZERO_ADDRESS = "0x0000000000000000000000000000000000000000";
const ONLINE_WINDOW_SECONDS = 120;
const CHIP_TYPES = new Set(["ESP8266", "ESP32", "ARDUINO", "RASPBERRY_PI", "LINUX", "OTHER"]);
const EVENT_STATUSES = new Set(["QUEUED", "SUBMITTED", "TX_CONFIRMED", "OFFCHAIN_SIGNED", "FAILED"]);

interface ServerRow {
  id: string;
  user_id: string;
  slug: string;
  name: string;
  chain: string;
  chain_id: number;
  is_active: boolean;
  encrypted_server_key: string;
  created_at: Date;
}

interface DeviceRow {
  id: string;
  user_id: string;
  server_id: string;
  slug: string;
  name: string;
  route: string;
  chip_type: string;
  machine: unknown;
  chain: string;
  signing_mode: SigningMode;
  device_wallet: string;
  encrypted_private_key: string | null;
  encrypted_device_secret: string;
  owner_address: string;
  device_id: string;
  registered_on: string | null;
  is_active: boolean;
  last_seen_at: Date | null;
  last_nonce: string;
  daily_limit_enabled: boolean;
  max_daily_tx: number;
  wallet_access: "OPEN" | "LINKED_ONLY";
  daily_spend_limit_wei: string | null;
  created_at: Date;
  server_slug: string;
  server_name: string;
  encrypted_server_key: string;
}

export async function registerPlatformRoutes(
  app: FastifyInstance,
  deps: { db: DbClient; chain: ChainAdapter; worker: Pick<TxWorker, "kick">; ws: LiveBoards }
): Promise<void> {
  const { db, chain } = deps;
  const requireAuth = createRequireAuth(db);
  const auth = { preHandler: requireAuth };

  // -------------------------------------------------------------------------
  // Helpers
  // -------------------------------------------------------------------------

  const isOnline = (d: { route: string; last_seen_at: Date | null }) =>
    deps.ws.isConnected(d.route) ||
    (d.last_seen_at !== null && Date.now() - new Date(d.last_seen_at).getTime() < ONLINE_WINDOW_SECONDS * 1000);

  function deviceToApi(d: DeviceRow, withSecret: boolean) {
    const chainKey = parseChainKey(d.chain);
    const registry = CHAIN_CONFIGS[chainKey].registryAddress;
    return {
      id: d.id,
      slug: d.slug,
      name: d.name,
      route: d.route,
      chip_type: d.chip_type,
      has_machine: d.machine !== null,
      chain: chainKey,
      signing_mode: d.signing_mode,
      device_wallet: d.device_wallet,
      device_id: d.device_id,
      owner_address: d.owner_address,
      onchain_registered: Boolean(registry && d.registered_on?.toLowerCase() === registry.toLowerCase()),
      walletExplorerUrl: chain.explorerAddressUrl(chainKey, d.device_wallet),
      is_active: d.is_active,
      is_online: isOnline(d),
      last_seen_at: d.last_seen_at,
      last_nonce: Number(d.last_nonce),
      daily_limit_enabled: d.daily_limit_enabled,
      max_daily_tx: d.max_daily_tx,
      wallet_access: d.wallet_access,
      daily_spend_limit: d.daily_spend_limit_wei === null ? null : formatEther(BigInt(d.daily_spend_limit_wei)),
      created_at: d.created_at,
      ...(withSecret ? { deviceSecret: decryptText(d.encrypted_device_secret, config.masterKey) } : {}),
    };
  }

  async function loadServer(req: FastifyRequest, slug: string): Promise<ServerRow> {
    if (req.auth!.scopedServerSlug && req.auth!.scopedServerSlug !== slug) {
      throw new HttpError(403, `This API key only has access to server '${req.auth!.scopedServerSlug}'.`);
    }
    const { rows } = await db.query<ServerRow>("SELECT * FROM servers WHERE user_id = $1 AND slug = $2", [req.auth!.userId, slug]);
    if (!rows[0]) throw new HttpError(404, "Server not found");
    return rows[0];
  }

  async function loadDevice(req: FastifyRequest, deviceId: string): Promise<DeviceRow> {
    if (!/^[0-9a-f-]{36}$/i.test(deviceId)) throw new HttpError(404, "Device not found");
    const { rows } = await db.query<DeviceRow>(
      `SELECT d.*, s.slug AS server_slug, s.name AS server_name, s.encrypted_server_key
       FROM devices d JOIN servers s ON s.id = d.server_id WHERE d.id = $1 AND d.user_id = $2`,
      [deviceId, req.auth!.userId]
    );
    const device = rows[0];
    if (!device || (req.auth!.scopedServerId && device.server_id !== req.auth!.scopedServerId)) {
      throw new HttpError(404, "Device not found");
    }
    return device;
  }

  function listQuery(q: Record<string, string | undefined>) {
    const limit = Math.max(1, Math.min(200, Number(q.limit ?? 50) || 50));
    if (q.status && !EVENT_STATUSES.has(q.status)) throw new HttpError(400, "Unknown status filter");
    const before = q.before ? new Date(q.before) : null;
    if (before && Number.isNaN(before.getTime())) throw new HttpError(400, "before must be an ISO date");
    return { limit, status: q.status ?? null, before };
  }

  async function queryEvents(where: string[], params: unknown[], q: ReturnType<typeof listQuery>) {
    if (q.status) {
      params.push(q.status);
      where.push(`status = $${params.length}`);
    }
    if (q.before) {
      params.push(q.before.toISOString());
      where.push(`created_at < $${params.length}`);
    }
    params.push(q.limit);
    const { rows } = await db.query<EventRow>(
      `SELECT ${EVENT_COLUMNS} FROM events WHERE ${where.join(" AND ")} ORDER BY created_at DESC LIMIT $${params.length}`,
      params
    );
    return rows.map(eventToApi);
  }

  // -------------------------------------------------------------------------
  // Public
  // -------------------------------------------------------------------------

  app.get("/health", async () => {
    let dbOk = true;
    try {
      await db.query("SELECT 1");
    } catch {
      dbOk = false;
    }
    return {
      ok: dbOk,
      service: "electrorex-gateway",
      version: GATEWAY_VERSION,
      db: dbOk ? "ok" : "unreachable",
      defaultChain: config.defaultChain,
      enabledChains: enabledChains(),
      liveEnabled: chain.isLive(config.defaultChain),
      chains: Object.fromEntries(CHAIN_KEYS.map((key) => [key, chain.status(key)])),
    };
  });

  app.get("/v1/ticker", async () => {
    const [ev, dev] = await Promise.all([
      db.query<{ chain: string; action: string; kind: string; value: string; unit: string; status: string; tx_hash: string | null }>(
        "SELECT chain, action, kind, value, unit, status, tx_hash FROM events ORDER BY created_at DESC LIMIT 8"
      ),
      db.query<{ total: string; online: string }>(
        `SELECT count(*)::text AS total,
                count(*) FILTER (WHERE last_seen_at > now() - make_interval(secs => $1))::text AS online
         FROM devices`,
        [ONLINE_WINDOW_SECONDS]
      ),
    ]);
    const status = chain.status(config.defaultChain);
    return {
      chain: status.chain,
      chainName: status.name,
      registryAddress: status.registryAddress,
      devicesOnline: Number(dev.rows[0]?.online ?? 0),
      devicesTotal: Number(dev.rows[0]?.total ?? 0),
      recent: ev.rows.map((e) => ({
        chain: e.chain,
        action: e.action,
        kind: e.kind,
        value: e.value,
        unit: e.unit,
        status: e.status,
        txShort: e.tx_hash ? `${e.tx_hash.slice(0, 6)}…${e.tx_hash.slice(-4)}` : null,
      })),
    };
  });

  // -------------------------------------------------------------------------
  // Overview & servers
  // -------------------------------------------------------------------------

  app.get("/v1/overview", auth, async (req) => {
    const scoped = req.auth!.scopedServerId;
    const col = scoped ? "server_id" : "user_id";
    const arg = scoped ?? req.auth!.userId;
    const [srv, dev, ev, contracts, keys, recent] = await Promise.all([
      db.query<{ n: string }>(`SELECT count(*)::text AS n FROM servers WHERE ${scoped ? "id" : "user_id"} = $1`, [arg]),
      db.query<{ total: string; online: string }>(
        `SELECT count(*)::text AS total,
                count(*) FILTER (WHERE last_seen_at > now() - make_interval(secs => $2))::text AS online
         FROM devices WHERE ${col} = $1`,
        [arg, ONLINE_WINDOW_SECONDS]
      ),
      db.query<{ total: string; confirmed: string; signed: string; queued: string; failed: string; day: string }>(
        `SELECT count(*)::text AS total,
                count(*) FILTER (WHERE status = 'TX_CONFIRMED')::text AS confirmed,
                count(*) FILTER (WHERE status = 'OFFCHAIN_SIGNED')::text AS signed,
                count(*) FILTER (WHERE status IN ('QUEUED', 'SUBMITTED'))::text AS queued,
                count(*) FILTER (WHERE status = 'FAILED')::text AS failed,
                count(*) FILTER (WHERE created_at > now() - interval '24 hours')::text AS day
         FROM events WHERE ${col} = $1`,
        [arg]
      ),
      db.query<{ n: string }>(`SELECT count(*)::text AS n FROM server_contracts WHERE ${col} = $1 AND is_active`, [arg]),
      db.query<{ n: string }>(`SELECT count(*)::text AS n FROM api_keys WHERE ${col} = $1 AND revoked_at IS NULL`, [arg]),
      db.query<EventRow>(`SELECT ${EVENT_COLUMNS} FROM events WHERE ${col} = $1 ORDER BY created_at DESC LIMIT 10`, [arg]),
    ]);
    const chainStatus = chain.status(config.defaultChain);
    return {
      user: { id: req.auth!.userId, username: req.auth!.username },
      defaultChain: chainStatus.chain,
      enabledChains: enabledChains(),
      chainStatus,
      counts: {
        servers: Number(srv.rows[0]?.n ?? 0),
        devices: Number(dev.rows[0]?.total ?? 0),
        devicesOnline: Number(dev.rows[0]?.online ?? 0),
        events: Number(ev.rows[0]?.total ?? 0),
        eventsConfirmed: Number(ev.rows[0]?.confirmed ?? 0),
        eventsSigned: Number(ev.rows[0]?.signed ?? 0),
        eventsQueued: Number(ev.rows[0]?.queued ?? 0),
        eventsFailed: Number(ev.rows[0]?.failed ?? 0),
        events24h: Number(ev.rows[0]?.day ?? 0),
        contracts: Number(contracts.rows[0]?.n ?? 0),
        apiKeys: Number(keys.rows[0]?.n ?? 0),
      },
      recentEvents: recent.rows.map(eventToApi),
    };
  });

  app.get("/v1/servers", auth, async (req) => {
    const scoped = req.auth!.scopedServerId;
    const { rows } = await db.query(
      `SELECT s.id, s.slug, s.name, s.chain, s.chain_id, s.is_active, s.created_at,
              count(d.id)::int AS device_count,
              count(d.id) FILTER (WHERE d.last_seen_at > now() - make_interval(secs => $2))::int AS online_count
       FROM servers s LEFT JOIN devices d ON d.server_id = s.id
       WHERE ${scoped ? "s.id" : "s.user_id"} = $1
       GROUP BY s.id ORDER BY s.created_at DESC`,
      [scoped ?? req.auth!.userId, ONLINE_WINDOW_SECONDS]
    );
    return { servers: rows };
  });

  app.post("/v1/servers", auth, async (req, reply) => {
    requireOwner(req, "create servers");
    const body = (req.body ?? {}) as { name?: unknown; slug?: unknown; chain?: unknown };
    const name = typeof body.name === "string" ? body.name.trim().slice(0, 64) : "";
    if (!name) throw new HttpError(400, "Server name is required.");
    const chainKey = typeof body.chain === "string" ? (body.chain as SupportedChainKey) : config.defaultChain;
    if (!enabledChains().includes(chainKey)) {
      throw new HttpError(400, `Network '${String(body.chain)}' is not enabled on this gateway.`);
    }
    const requested = sanitizeSlug(typeof body.slug === "string" && body.slug ? body.slug : name, "server");
    const slug = body.slug ? requested : await resolveUniqueSlug(db, "servers", "user_id", req.auth!.userId, requested);
    const serverKey = randomToken("srv_live", 18);
    const { rows } = await db.query(
      `INSERT INTO servers (user_id, slug, name, chain, chain_id, server_key_hash, encrypted_server_key)
       VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT (user_id, slug) DO NOTHING
       RETURNING id, slug, name, chain, chain_id, is_active, created_at`,
      [req.auth!.userId, slug, name, chainKey, CHAIN_CONFIGS[chainKey].chainId, sha256Hex(serverKey), encryptText(serverKey, config.masterKey)]
    );
    if (!rows[0]) throw new HttpError(409, `A server with id '${slug}' already exists.`);
    return reply.code(201).send({ server: rows[0], serverKey, routePrefix: `${req.auth!.username}/${slug}` });
  });

  app.get("/v1/servers/:slug", auth, async (req) => {
    const server = await loadServer(req, (req.params as { slug: string }).slug);
    const owner = isOwnerSession(req);
    const [devices, contracts] = await Promise.all([
      db.query<DeviceRow>(
        `SELECT d.*, $2::text AS server_slug, $3::text AS server_name, ''::text AS encrypted_server_key
         FROM devices d WHERE d.server_id = $1 ORDER BY d.created_at DESC`,
        [server.id, server.slug, server.name]
      ),
      db.query(
        `SELECT id, name, chain, contract_address, abi_json, allowed_functions, is_active, created_at
         FROM server_contracts WHERE server_id = $1 ORDER BY created_at DESC`,
        [server.id]
      ),
    ]);
    const chainKey = parseChainKey(server.chain);
    return {
      server: { id: server.id, slug: server.slug, name: server.name, chain: chainKey, chainId: server.chain_id, is_active: server.is_active },
      chainStatus: chain.status(chainKey),
      routePrefix: `${req.auth!.username}/${server.slug}`,
      ...(owner ? { serverKey: decryptText(server.encrypted_server_key, config.masterKey) } : {}),
      devices: devices.rows.map((d) => deviceToApi(d, owner)),
      contracts: contracts.rows,
    };
  });

  app.post("/v1/servers/:slug/rotate-key", auth, async (req) => {
    requireOwner(req, "rotate the Server Key");
    const server = await loadServer(req, (req.params as { slug: string }).slug);
    const serverKey = randomToken("srv_live", 18);
    await db.query("UPDATE servers SET server_key_hash = $2, encrypted_server_key = $3 WHERE id = $1", [
      server.id,
      sha256Hex(serverKey),
      encryptText(serverKey, config.masterKey),
    ]);
    deps.ws.disconnect(`${req.auth!.username}/${server.slug}`);
    return { serverKey };
  });

  // -------------------------------------------------------------------------
  // Devices
  // -------------------------------------------------------------------------

  app.post("/v1/servers/:slug/devices", auth, async (req, reply) => {
    const server = await loadServer(req, (req.params as { slug: string }).slug);
    const body = (req.body ?? {}) as { name?: unknown; slug?: unknown; chipType?: unknown; signingMode?: unknown; deviceWallet?: unknown };
    const name = typeof body.name === "string" ? body.name.trim().slice(0, 64) : "";
    if (!name) throw new HttpError(400, "Device name is required.");
    const chipType = typeof body.chipType === "string" && CHIP_TYPES.has(body.chipType.toUpperCase()) ? body.chipType.toUpperCase() : "OTHER";
    const signingMode: SigningMode = body.signingMode === "EDGE_ECDSA" ? "EDGE_ECDSA" : "CUSTODIAL_HMAC";

    let wallet: { address: Address; encryptedPrivateKey: string | null };
    if (signingMode === "EDGE_ECDSA") {
      if (typeof body.deviceWallet !== "string" || !isAddress(body.deviceWallet)) {
        throw new HttpError(400, "EDGE_ECDSA devices need deviceWallet: the address printed by the device.");
      }
      wallet = { address: body.deviceWallet as Address, encryptedPrivateKey: null };
    } else {
      wallet = chain.generateCustodialWallet();
    }

    const requested = sanitizeSlug(typeof body.slug === "string" && body.slug ? body.slug : name, "device");
    const slug = body.slug ? requested : await resolveUniqueSlug(db, "devices", "server_id", server.id, requested);
    const route = `${req.auth!.username}/${server.slug}/${slug}`;
    const owner = (chain.ownerAddress() ?? ZERO_ADDRESS) as Address;
    const deviceSecret = randomToken("sec_live", 18);

    const { rows } = await db.query<DeviceRow>(
      `INSERT INTO devices (user_id, server_id, slug, name, route, chip_type, chain, signing_mode, device_wallet,
         encrypted_private_key, device_secret_hash, encrypted_device_secret, owner_address, device_id, max_daily_tx,
         daily_spend_limit_wei)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)
       ON CONFLICT DO NOTHING
       RETURNING *, $17::text AS server_slug, $18::text AS server_name, ''::text AS encrypted_server_key`,
      [
        req.auth!.userId, server.id, slug, name, route, chipType, server.chain, signingMode, wallet.address,
        wallet.encryptedPrivateKey, sha256Hex(deviceSecret), encryptText(deviceSecret, config.masterKey), owner,
        computeDeviceId(owner, route), config.defaultDailyTxLimit, config.defaultDailySpendWei.toString(), server.slug, server.name,
      ]
    );
    if (!rows[0]) throw new HttpError(409, `A device with id '${slug}' already exists in this server.`);
    return reply.code(201).send({ device: deviceToApi(rows[0], false), deviceSecret });
  });

  app.delete("/v1/servers/:slug/devices/:id", auth, async (req) => {
    requireOwner(req, "delete devices");
    const { slug, id } = req.params as { slug: string; id: string };
    const server = await loadServer(req, slug);
    const target = await loadDevice(req, id);
    if (target.server_id !== server.id) throw new HttpError(404, "Device not found");
    // The key goes with the device, so nobody could ever move what is left inside.
    const funds = await remainingFunds(chain, (await loadDeviceByRoute(db, target.route))!);
    if (funds) throw new HttpError(409, `This wallet still holds ${funds}. Send it somewhere else first: deleting the board deletes its wallet.`);
    await db.query("DELETE FROM devices WHERE id = $1 AND server_id = $2", [id, server.id]);
    deps.ws.disconnect(target.route);
    return { ok: true };
  });

  app.get("/v1/devices", auth, async (req) => {
    const scoped = req.auth!.scopedServerId;
    const { rows } = await db.query<DeviceRow>(
      `SELECT d.*, s.slug AS server_slug, s.name AS server_name, ''::text AS encrypted_server_key
       FROM devices d JOIN servers s ON s.id = d.server_id
       WHERE ${scoped ? "d.server_id" : "d.user_id"} = $1 ORDER BY d.created_at DESC`,
      [scoped ?? req.auth!.userId]
    );
    return { devices: rows.map((d) => ({ ...deviceToApi(d, false), server_slug: d.server_slug, server_name: d.server_name })) };
  });

  app.get("/v1/devices/:id", auth, async (req) => {
    const device = await loadDevice(req, (req.params as { id: string }).id);
    const owner = isOwnerSession(req);
    const chainKey = parseChainKey(device.chain);
    const [balances, events, commands] = await Promise.all([
      chain.getDeviceState({ chain: chainKey, deviceId: device.device_id as Hex, deviceWallet: device.device_wallet }),
      db.query<EventRow>(`SELECT ${EVENT_COLUMNS} FROM events WHERE device_ref = $1 ORDER BY created_at DESC LIMIT 50`, [device.id]),
      db.query<CommandRow>(
        `SELECT id, route, action, params, status, ack_data, expires_at, created_at FROM commands
         WHERE device_ref = $1 ORDER BY created_at DESC LIMIT 20`,
        [device.id]
      ),
    ]);
    return {
      device: { ...deviceToApi(device, false), server_id: device.server_id, server_slug: device.server_slug, server_name: device.server_name },
      balances,
      ...(owner
        ? {
            deviceSecret: decryptText(device.encrypted_device_secret, config.masterKey),
            serverKey: decryptText(device.encrypted_server_key, config.masterKey),
          }
        : {}),
      events: events.rows.map(eventToApi),
      commands: commands.rows.map(commandToApi),
    };
  });

  app.post("/v1/devices/:id/kill", auth, async (req) => {
    const device = await loadDevice(req, (req.params as { id: string }).id);
    const body = (req.body ?? {}) as { isActive?: unknown };
    const isActive = typeof body.isActive === "boolean" ? body.isActive : !device.is_active;
    // A key may stop a board, but not undo it: whoever stole the key would undo what the owner stopped.
    // It is checked while writing, because the owner may be stopping it right now.
    const { rowCount } = await db.query("UPDATE devices SET is_active = $2 WHERE id = $1 AND ($3 OR is_active OR NOT $2)", [
      device.id,
      isActive,
      isOwnerSession(req),
    ]);
    if (!rowCount) requireOwner(req, "turn a paused board back on");
    return { ok: true, isActive };
  });

  app.post("/v1/devices/:id/policy", auth, async (req) => {
    const device = await loadDevice(req, (req.params as { id: string }).id);
    const body = (req.body ?? {}) as { dailyLimitEnabled?: unknown; maxDailyTx?: unknown; walletAccess?: unknown; dailySpendLimit?: unknown };
    const enabled = typeof body.dailyLimitEnabled === "boolean" ? body.dailyLimitEnabled : null;
    const cap = body.maxDailyTx === undefined ? null : Number(body.maxDailyTx);
    if (cap !== null && (!Number.isInteger(cap) || cap < 1 || cap > 1_000_000)) throw new HttpError(400, "maxDailyTx must be 1..1000000.");
    // What the wallet may do is the owner's call, not something an API key can loosen.
    if (body.walletAccess !== undefined || body.dailySpendLimit !== undefined) requireOwner(req, "change what a wallet may do");
    const access = body.walletAccess ?? null;
    if (access !== null && access !== "OPEN" && access !== "LINKED_ONLY") throw new HttpError(400, "walletAccess must be OPEN or LINKED_ONLY.");
    let spend: string | null = null;
    if (body.dailySpendLimit !== undefined && body.dailySpendLimit !== null) {
      if (typeof body.dailySpendLimit !== "string" || !/^\d{1,9}(\.\d{1,18})?$/.test(body.dailySpendLimit)) {
        throw new HttpError(400, 'dailySpendLimit must be an amount in text such as "0.05", or null for no limit.');
      }
      spend = parseEther(body.dailySpendLimit).toString();
    }
    // Only what came is written, and a key may only make the limit stricter than it is at that moment.
    const { rows } = await db.query<Pick<HardwareDevice, "daily_limit_enabled" | "max_daily_tx" | "wallet_access" | "daily_spend_limit_wei">>(
      `UPDATE devices SET
         daily_limit_enabled = COALESCE($2::boolean, daily_limit_enabled),
         max_daily_tx = COALESCE($3::int, max_daily_tx),
         wallet_access = COALESCE($4::text, wallet_access),
         daily_spend_limit_wei = CASE WHEN $5::boolean THEN $6::numeric ELSE daily_spend_limit_wei END
       WHERE id = $1
         AND ($7::boolean OR (COALESCE($3::int, max_daily_tx) <= max_daily_tx AND (COALESCE($2::boolean, true) OR NOT daily_limit_enabled)))
       RETURNING daily_limit_enabled, max_daily_tx, wallet_access, daily_spend_limit_wei`,
      [device.id, enabled, cap, access, body.dailySpendLimit !== undefined, spend, isOwnerSession(req)]
    );
    const now = rows[0];
    if (!now) {
      requireOwner(req, "raise the limit of a board");
      throw new HttpError(404, "Device not found");
    }
    return {
      ok: true,
      dailyLimitEnabled: now.daily_limit_enabled,
      maxDailyTx: now.max_daily_tx,
      walletAccess: now.wallet_access,
      dailySpendLimit: now.daily_spend_limit_wei === null ? null : formatEther(BigInt(now.daily_spend_limit_wei)),
    };
  });

  app.post("/v1/devices/:id/rotate-secret", auth, async (req) => {
    requireOwner(req, "rotate device secrets");
    const device = await loadDevice(req, (req.params as { id: string }).id);
    const deviceSecret = randomToken("sec_live", 18);
    await db.query("UPDATE devices SET device_secret_hash = $2, encrypted_device_secret = $3 WHERE id = $1", [
      device.id,
      sha256Hex(deviceSecret),
      encryptText(deviceSecret, config.masterKey),
    ]);
    deps.ws.disconnect(device.route);
    return { deviceSecret };
  });

  app.post("/v1/devices/:id/commands", auth, async (req, reply) => {
    const device = await loadDevice(req, (req.params as { id: string }).id);
    if (!device.is_active) throw new HttpError(409, "The device is paused (Kill Switch).");
    const cmd = await createCommand(db, device, (req.body ?? {}) as Record<string, unknown>);
    const deliveredSockets = deps.ws.send(device.route, commandFrame(cmd));
    return reply.code(201).send({
      command: { ...commandToApi(cmd), expiresAt: cmd.expires_at, deliveredSockets },
    });
  });

  /** Lets the owner see the whole path work before the board is ready (docs/04-platform-api.md). */
  app.post("/v1/devices/:id/test-event", auth, async (req, reply) => {
    requireOwner(req, "send test events");
    const { route, chain: deviceChain, signing_mode } = await loadDevice(req, (req.params as { id: string }).id);
    if (!CHAIN_CONFIGS[parseChainKey(deviceChain)].isTestnet) throw new HttpError(400, "Test events are only available on testnets.");
    if (signing_mode === "EDGE_ECDSA") throw new HttpError(400, "This device signs its own events, so only the board can send one.");
    const device = await loadDeviceByRoute(db, route);
    if (!device) throw new HttpError(404, "Device not found");
    assertDeviceUsable(device);
    const result = await ingestDeviceEvent({
      db,
      chain,
      device,
      action: "RECORD_DATA",
      body: { subject: "test-event", value: "1", unit: "TEST", data: { test: true, source: "dashboard" } },
      fromDevice: false,
      onQueued: () => deps.worker.kick(),
    });
    return reply.code(202).send(ingestResponse(result));
  });

  /** The wallet as seen by its owner: same actions as the board, without the board's limits. */
  app.get("/v1/devices/:id/wallet", auth, async (req) => {
    const { route } = await loadDevice(req, (req.params as { id: string }).id);
    const device = (await loadDeviceByRoute(db, route))!;
    const [wallet, tokens] = await Promise.all([walletView(db, chain, device), knownTokenBalances(chain, device)]);
    return { ...wallet, explorer_url: chain.explorerAddressUrl(wallet.chain, wallet.address), tokens };
  });

  for (const action of ["send", "send-nft", "call"] satisfies WalletAction[]) {
    app.post(`/v1/devices/:id/wallet/${action}`, auth, async (req, reply) => {
      requireOwner(req, "use a device wallet");
      const { route } = await loadDevice(req, (req.params as { id: string }).id);
      const device = await loadDeviceByRoute(db, route);
      if (!device) throw new HttpError(404, "Device not found");
      assertDeviceUsable(device);
      const result = await performWalletAction({
        db,
        chain,
        device,
        action,
        body: (req.body ?? {}) as Record<string, unknown>,
        byOwner: true,
        onQueued: () => deps.worker.kick(),
      });
      return reply.code(result.cached ? 200 : 202).send(ingestResponse(result));
    });
  }

  app.post("/v1/devices/:id/withdraw", auth, async (req) => {
    requireOwner(req, "withdraw funds");
    const device = await loadDevice(req, (req.params as { id: string }).id);
    if (!device.encrypted_private_key) throw new HttpError(400, "Edge devices hold their own key; withdraw from the device.");
    const body = (req.body ?? {}) as { destination?: unknown; amountWei?: unknown };
    // Without an amount it takes everything out, so a misspelled field must not pass unnoticed.
    const unknown = Object.keys(body).filter((k) => k !== "destination" && k !== "amountWei");
    if (unknown.length) throw new HttpError(400, `Unknown field: ${unknown.join(", ")}. Use destination and amountWei.`);
    if (typeof body.destination !== "string" || !isAddress(body.destination)) {
      throw new HttpError(400, "destination must be an EVM address.");
    }
    let amount: bigint | undefined;
    if (body.amountWei !== undefined) {
      if (typeof body.amountWei !== "string" || !/^\d+$/.test(body.amountWei)) throw new HttpError(400, "amountWei must be a decimal string.");
      amount = BigInt(body.amountWei);
    }
    const wd = await chain
      .withdrawNative({
        chain: parseChainKey(device.chain),
        encryptedPrivateKey: device.encrypted_private_key,
        destination: body.destination as Address,
        amountWei: amount,
      })
      .catch((err) => {
        // "The wallet has no ETH" is for the person to read, not a failure of ours.
        throw err instanceof PermanentChainError ? new HttpError(400, err.message) : err;
      });
    return { ok: true, txHash: wd.txHash, amountWei: wd.amountWei.toString(), ethFormatted: (Number(wd.amountWei) / 1e18).toString(), explorerUrl: wd.explorerUrl };
  });

  // -------------------------------------------------------------------------
  // Events
  // -------------------------------------------------------------------------

  app.get("/v1/servers/:slug/events", auth, async (req) => {
    const server = await loadServer(req, (req.params as { slug: string }).slug);
    const q = req.query as Record<string, string | undefined>;
    const where = ["server_id = $1"];
    const params: unknown[] = [server.id];
    if (q.device) {
      params.push(q.device);
      where.push(`device_slug = $${params.length}`);
    }
    return { server: server.slug, chain: parseChainKey(server.chain), events: await queryEvents(where, params, listQuery(q)) };
  });

  app.get("/v1/events", auth, async (req) => {
    const q = req.query as Record<string, string | undefined>;
    const where = ["user_id = $1"];
    const params: unknown[] = [req.auth!.userId];
    if (req.auth!.scopedServerId) {
      if (q.server && q.server !== req.auth!.scopedServerSlug) {
        throw new HttpError(403, `This API key only has access to server '${req.auth!.scopedServerSlug}'.`);
      }
      params.push(req.auth!.scopedServerId);
      where.push(`server_id = $${params.length}`);
    } else if (q.server) {
      params.push(q.server);
      where.push(`server_slug = $${params.length}`);
    }
    if (q.route) {
      params.push(q.route);
      where.push(`route = $${params.length}`);
    }
    return { events: await queryEvents(where, params, listQuery(q)) };
  });

  // -------------------------------------------------------------------------
  // Client contracts
  // -------------------------------------------------------------------------

  app.get("/v1/servers/:slug/contracts", auth, async (req) => {
    const server = await loadServer(req, (req.params as { slug: string }).slug);
    const { rows } = await db.query(
      `SELECT id, name, chain, contract_address, abi_json, allowed_functions, is_active, created_at
       FROM server_contracts WHERE server_id = $1 ORDER BY created_at DESC`,
      [server.id]
    );
    return { contracts: rows };
  });

  app.post("/v1/servers/:slug/contracts", auth, async (req, reply) => {
    requireOwner(req, "link contracts");
    const server = await loadServer(req, (req.params as { slug: string }).slug);
    const body = (req.body ?? {}) as { name?: unknown; contractAddress?: unknown; abi?: unknown; functions?: unknown; allowedFunctions?: unknown };
    const name = typeof body.name === "string" ? body.name.trim().slice(0, 64) : "";
    if (!name || typeof body.contractAddress !== "string" || !isAddress(body.contractAddress)) {
      throw new HttpError(400, "A name and a valid contract address are required.");
    }
    // Whoever has no ABI can write the functions: "buy(uint256)".
    if (body.abi === undefined && Array.isArray(body.functions)) body.abi = body.functions.map((f) => parseFunctionSignature(f, "write"));
    if (!Array.isArray(body.abi) || body.abi.length === 0) throw new HttpError(400, "abi must be the contract's JSON ABI array.");
    const writeFns = new Set(
      (body.abi as Abi)
        .filter((i) => i.type === "function" && i.stateMutability !== "view" && i.stateMutability !== "pure")
        .map((i) => (i as { name: string }).name)
    );
    if (writeFns.size === 0) throw new HttpError(400, "The ABI has no state-changing functions a device could call.");
    const allowed = Array.isArray(body.allowedFunctions) ? body.allowedFunctions.map((f) => String(f).trim()).filter(Boolean) : [];
    const unknown = allowed.filter((f) => !writeFns.has(f));
    if (unknown.length) throw new HttpError(400, `Not state-changing functions of this ABI: ${unknown.join(", ")}`);

    const { rows } = await db.query(
      `INSERT INTO server_contracts (user_id, server_id, name, chain, contract_address, abi_json, allowed_functions)
       VALUES ($1,$2,$3,$4,$5,$6,$7)
       ON CONFLICT (server_id, contract_address) DO UPDATE
         SET name = EXCLUDED.name, abi_json = EXCLUDED.abi_json, allowed_functions = EXCLUDED.allowed_functions, is_active = true
       RETURNING id, name, chain, contract_address, allowed_functions, is_active, created_at`,
      // One spelling for each address, so approving it again replaces the earlier approval instead of adding another.
      [req.auth!.userId, server.id, name, server.chain, String(body.contractAddress).toLowerCase(), JSON.stringify(body.abi), allowed]
    );
    return reply.code(201).send({ contract: rows[0] });
  });

  app.delete("/v1/servers/:slug/contracts/:id", auth, async (req) => {
    requireOwner(req, "unlink contracts");
    const { slug, id } = req.params as { slug: string; id: string };
    const server = await loadServer(req, slug);
    await db.query("DELETE FROM server_contracts WHERE id = $1 AND server_id = $2", [id, server.id]);
    return { ok: true };
  });

  // -------------------------------------------------------------------------
  // API keys
  // -------------------------------------------------------------------------

  app.get("/v1/servers/:slug/api-keys", auth, async (req) => {
    const server = await loadServer(req, (req.params as { slug: string }).slug);
    const { rows } = await db.query(
      "SELECT id, name, key_prefix, last_used_at, revoked_at, created_at FROM api_keys WHERE server_id = $1 ORDER BY created_at DESC",
      [server.id]
    );
    return { apiKeys: rows };
  });

  app.post("/v1/servers/:slug/api-keys", auth, async (req, reply) => {
    requireOwner(req, "create API keys");
    const server = await loadServer(req, (req.params as { slug: string }).slug);
    const name = typeof (req.body as { name?: unknown })?.name === "string" ? (req.body as { name: string }).name.trim().slice(0, 64) : "";
    if (!name) throw new HttpError(400, "API key name is required.");
    const apiKey = randomToken("erx_live", 20);
    const { rows } = await db.query(
      `INSERT INTO api_keys (user_id, server_id, name, key_prefix, key_hash) VALUES ($1,$2,$3,$4,$5)
       RETURNING id, name, key_prefix, created_at`,
      [req.auth!.userId, server.id, name, `${apiKey.slice(0, 13)}…${apiKey.slice(-4)}`, sha256Hex(apiKey)]
    );
    return reply.code(201).send({ apiKey, serverSlug: server.slug, record: rows[0] });
  });

  app.delete("/v1/servers/:slug/api-keys/:id", auth, async (req) => {
    requireOwner(req, "revoke API keys");
    const { slug, id } = req.params as { slug: string; id: string };
    const server = await loadServer(req, slug);
    const { rowCount } = await db.query(
      "UPDATE api_keys SET revoked_at = now() WHERE id = $1 AND server_id = $2 AND revoked_at IS NULL",
      [id, server.id]
    );
    if (!rowCount) throw new HttpError(404, "API key not found");
    return { ok: true };
  });

  // -------------------------------------------------------------------------
  // Webhooks
  // -------------------------------------------------------------------------

  app.get("/v1/servers/:slug/webhooks", auth, async (req) => {
    const server = await loadServer(req, (req.params as { slug: string }).slug);
    const [hooks, logs] = await Promise.all([
      db.query("SELECT id, url, is_active, created_at FROM webhooks WHERE server_id = $1 ORDER BY created_at DESC", [server.id]),
      db.query(
        `SELECT id, webhook_id, delivery_id, route, event_type, attempt, status_code, ok, error, created_at
         FROM webhook_logs WHERE server_id = $1 ORDER BY created_at DESC LIMIT 50`,
        [server.id]
      ),
    ]);
    return { webhooks: hooks.rows, logs: logs.rows };
  });

  app.post("/v1/servers/:slug/webhooks", auth, async (req, reply) => {
    const server = await loadServer(req, (req.params as { slug: string }).slug);
    const url = typeof (req.body as { url?: unknown })?.url === "string" ? (req.body as { url: string }).url.trim() : "";
    const invalid = await validateWebhookUrl(url);
    if (invalid) throw new HttpError(400, invalid);
    const secret = randomToken("whsec", 24);
    const { rows } = await db.query<{ id: string; url: string; is_active: boolean; created_at: Date }>(
      `INSERT INTO webhooks (user_id, server_id, url, encrypted_secret) VALUES ($1,$2,$3,$4)
       RETURNING id, url, is_active, created_at`,
      [req.auth!.userId, server.id, url, encryptText(secret, config.masterKey)]
    );
    return reply.code(201).send({ webhook: { ...rows[0], secret } });
  });

  app.delete("/v1/servers/:slug/webhooks/:id", auth, async (req) => {
    const { slug, id } = req.params as { slug: string; id: string };
    const server = await loadServer(req, slug);
    await db.query("DELETE FROM webhooks WHERE id = $1 AND server_id = $2", [id, server.id]);
    return { ok: true };
  });
}
