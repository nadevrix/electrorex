import pg from "pg";
import { config } from "../config/env.js";

const { Pool } = pg;

export interface DbClient {
  query<T extends pg.QueryResultRow = pg.QueryResultRow>(
    text: string,
    params?: unknown[]
  ): Promise<{ rows: T[]; rowCount: number | null }>;
}

export function createPool(): pg.Pool {
  const isRemote =
    !config.databaseUrl.includes("127.0.0.1") &&
    !config.databaseUrl.includes("localhost");

  return new Pool({
    connectionString: config.databaseUrl,
    ssl:
      config.databaseSsl || isRemote
        ? { rejectUnauthorized: false }
        : false,
  });
}

/**
 * Idempotent v2 PostgreSQL migration compatible with existing Neon tables and fresh databases.
 */
export async function migrateDatabase(db: DbClient): Promise<void> {
  await db.query(`
    CREATE EXTENSION IF NOT EXISTS pgcrypto;

    CREATE TABLE IF NOT EXISTS users (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      username TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );

    CREATE TABLE IF NOT EXISTS platform_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS servers (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      slug TEXT NOT NULL,
      name TEXT NOT NULL,
      chain TEXT NOT NULL DEFAULT 'arbitrum-sepolia',
      chain_id INTEGER NOT NULL DEFAULT 421614,
      server_key_hash TEXT NOT NULL,
      encrypted_server_key TEXT NOT NULL,
      is_active BOOLEAN NOT NULL DEFAULT true,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      UNIQUE (user_id, slug)
    );

    CREATE TABLE IF NOT EXISTS api_keys (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      server_id UUID NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      key_prefix TEXT NOT NULL,
      key_hash TEXT NOT NULL UNIQUE,
      last_used_at TIMESTAMPTZ,
      revoked_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );

    CREATE TABLE IF NOT EXISTS devices (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      server_id UUID NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
      slug TEXT NOT NULL,
      name TEXT NOT NULL,
      route TEXT NOT NULL UNIQUE,
      chip_type TEXT NOT NULL DEFAULT 'ESP8266',
      chip_id TEXT NOT NULL DEFAULT '',
      chain TEXT NOT NULL DEFAULT 'arbitrum-sepolia',
      signing_mode TEXT NOT NULL DEFAULT 'CUSTODIAL_HMAC',
      device_wallet TEXT NOT NULL UNIQUE,
      encrypted_secret_key TEXT NOT NULL DEFAULT '',
      device_secret_hash TEXT NOT NULL,
      encrypted_device_secret TEXT NOT NULL,
      device_pda TEXT NOT NULL DEFAULT '',
      owner_authority TEXT NOT NULL DEFAULT '',
      payout_destination TEXT NOT NULL DEFAULT '',
      owner_address TEXT NOT NULL DEFAULT '',
      onchain_registered BOOLEAN NOT NULL DEFAULT false,
      is_active BOOLEAN NOT NULL DEFAULT true,
      is_online BOOLEAN NOT NULL DEFAULT false,
      last_seen_at TIMESTAMPTZ,
      last_nonce BIGINT NOT NULL DEFAULT 0,
      daily_limit_enabled BOOLEAN NOT NULL DEFAULT false,
      max_daily_tx INTEGER NOT NULL DEFAULT 100,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      UNIQUE (server_id, slug)
    );

    CREATE TABLE IF NOT EXISTS server_contracts (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      server_id UUID NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      chain TEXT NOT NULL DEFAULT 'arbitrum-sepolia',
      contract_address TEXT NOT NULL,
      abi_json JSONB NOT NULL DEFAULT '[]'::jsonb,
      allowed_functions TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
      is_active BOOLEAN NOT NULL DEFAULT true,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      UNIQUE (server_id, contract_address)
    );

    CREATE TABLE IF NOT EXISTS events (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      server_id UUID NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
      device_id UUID NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
      event_id TEXT NOT NULL,
      route TEXT NOT NULL,
      server_slug TEXT NOT NULL,
      device_slug TEXT NOT NULL,
      device_wallet TEXT NOT NULL,
      chain TEXT NOT NULL DEFAULT 'arbitrum-sepolia',
      action TEXT NOT NULL DEFAULT 'RECORD_DATA',
      event_type TEXT NOT NULL,
      sku TEXT,
      amount BIGINT NOT NULL DEFAULT 0,
      amount_text TEXT NOT NULL DEFAULT '0',
      currency TEXT NOT NULL DEFAULT 'UNIT',
      contract_target TEXT,
      function_name TEXT,
      tx_hash TEXT,
      explorer_url TEXT,
      eip712_signature TEXT,
      payload_hash TEXT,
      nonce BIGINT NOT NULL DEFAULT 0,
      payload JSONB NOT NULL DEFAULT '{}'::jsonb,
      status TEXT NOT NULL DEFAULT 'QUEUED',
      attempts INTEGER NOT NULL DEFAULT 0,
      next_retry_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      error_message TEXT,
      confirmed_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      UNIQUE (route, event_id)
    );

    CREATE TABLE IF NOT EXISTS pending_commands (
      id TEXT PRIMARY KEY,
      user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      server_id UUID REFERENCES servers(id) ON DELETE CASCADE,
      device_id UUID NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
      route TEXT NOT NULL,
      action TEXT NOT NULL,
      sku TEXT NOT NULL DEFAULT '',
      slot INTEGER NOT NULL DEFAULT 1,
      paid_amount TEXT NOT NULL DEFAULT '0',
      currency TEXT NOT NULL DEFAULT 'UNIT',
      tx_hash TEXT,
      metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
      ack_payload JSONB,
      status TEXT NOT NULL DEFAULT 'PENDING',
      expires_at TIMESTAMPTZ NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );

    CREATE TABLE IF NOT EXISTS webhooks (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      server_id UUID NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
      url TEXT NOT NULL,
      secret TEXT NOT NULL,
      is_active BOOLEAN NOT NULL DEFAULT true,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );

    CREATE TABLE IF NOT EXISTS webhook_logs (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      server_id UUID NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
      webhook_id UUID NOT NULL REFERENCES webhooks(id) ON DELETE CASCADE,
      route TEXT NOT NULL,
      event_type TEXT NOT NULL,
      status_code INTEGER,
      ok BOOLEAN NOT NULL DEFAULT false,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );

    -- Non-destructive v2 extensions for existing Neon databases
    ALTER TABLE servers ADD COLUMN IF NOT EXISTS chain TEXT NOT NULL DEFAULT 'arbitrum-sepolia';
    ALTER TABLE servers ADD COLUMN IF NOT EXISTS chain_id INTEGER NOT NULL DEFAULT 421614;

    ALTER TABLE devices ADD COLUMN IF NOT EXISTS chain TEXT NOT NULL DEFAULT 'arbitrum-sepolia';
    ALTER TABLE devices ADD COLUMN IF NOT EXISTS signing_mode TEXT NOT NULL DEFAULT 'CUSTODIAL_HMAC';
    ALTER TABLE devices ADD COLUMN IF NOT EXISTS owner_address TEXT NOT NULL DEFAULT '';
    ALTER TABLE devices ADD COLUMN IF NOT EXISTS onchain_registered BOOLEAN NOT NULL DEFAULT false;
    ALTER TABLE devices ALTER COLUMN device_pda SET DEFAULT '';
    ALTER TABLE devices ALTER COLUMN owner_authority SET DEFAULT '';
    ALTER TABLE devices ALTER COLUMN payout_destination SET DEFAULT '';
    ALTER TABLE devices ALTER COLUMN encrypted_secret_key SET DEFAULT '';

    ALTER TABLE events ADD COLUMN IF NOT EXISTS chain TEXT NOT NULL DEFAULT 'arbitrum-sepolia';
    ALTER TABLE events ADD COLUMN IF NOT EXISTS action TEXT NOT NULL DEFAULT 'RECORD_DATA';
    ALTER TABLE events ADD COLUMN IF NOT EXISTS contract_target TEXT;
    ALTER TABLE events ADD COLUMN IF NOT EXISTS function_name TEXT;
    ALTER TABLE events ADD COLUMN IF NOT EXISTS eip712_signature TEXT;
    ALTER TABLE events ADD COLUMN IF NOT EXISTS payload_hash TEXT;
    ALTER TABLE events ADD COLUMN IF NOT EXISTS nonce BIGINT NOT NULL DEFAULT 0;
    ALTER TABLE events ADD COLUMN IF NOT EXISTS attempts INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE events ADD COLUMN IF NOT EXISTS next_retry_at TIMESTAMPTZ NOT NULL DEFAULT now();
    ALTER TABLE events ADD COLUMN IF NOT EXISTS error_message TEXT;
    ALTER TABLE events ADD COLUMN IF NOT EXISTS confirmed_at TIMESTAMPTZ;

    ALTER TABLE pending_commands ADD COLUMN IF NOT EXISTS server_id UUID REFERENCES servers(id) ON DELETE CASCADE;
    ALTER TABLE pending_commands ADD COLUMN IF NOT EXISTS metadata JSONB NOT NULL DEFAULT '{}'::jsonb;
    ALTER TABLE pending_commands ADD COLUMN IF NOT EXISTS ack_payload JSONB;

    CREATE INDEX IF NOT EXISTS idx_events_server_created ON events(server_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_events_device_created ON events(device_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_events_queue ON events(status, next_retry_at) WHERE status = 'QUEUED';
    CREATE INDEX IF NOT EXISTS idx_api_keys_server ON api_keys(server_id);
    CREATE INDEX IF NOT EXISTS idx_webhooks_server ON webhooks(server_id);
    CREATE INDEX IF NOT EXISTS idx_contracts_server ON server_contracts(server_id);
    CREATE INDEX IF NOT EXISTS idx_commands_route_status ON pending_commands(route, status);
  `);
}
