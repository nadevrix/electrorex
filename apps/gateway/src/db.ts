import pg from "pg";
import { config } from "./config.js";

const { Pool } = pg;

const isRemote =
  !config.databaseUrl.includes("127.0.0.1") &&
  !config.databaseUrl.includes("localhost");

export const pool = new Pool({
  connectionString: config.databaseUrl,
  ssl:
    config.databaseSsl || isRemote
      ? { rejectUnauthorized: false }
      : false,
});

export async function migrateDatabase(): Promise<void> {
  await pool.query(`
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
      device_wallet TEXT NOT NULL UNIQUE,
      encrypted_secret_key TEXT NOT NULL,
      device_secret_hash TEXT NOT NULL,
      encrypted_device_secret TEXT NOT NULL,
      device_pda TEXT NOT NULL,
      owner_authority TEXT NOT NULL,
      payout_destination TEXT NOT NULL,
      is_active BOOLEAN NOT NULL DEFAULT true,
      is_online BOOLEAN NOT NULL DEFAULT false,
      last_seen_at TIMESTAMPTZ,
      last_nonce BIGINT NOT NULL DEFAULT 0,
      daily_limit_enabled BOOLEAN NOT NULL DEFAULT false,
      max_daily_tx INTEGER NOT NULL DEFAULT 100,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      UNIQUE (server_id, slug)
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
      event_type TEXT NOT NULL,
      sku TEXT,
      amount BIGINT NOT NULL DEFAULT 0,
      amount_text TEXT NOT NULL DEFAULT '0',
      currency TEXT NOT NULL DEFAULT 'Bs',
      tx_hash TEXT,
      explorer_url TEXT,
      payload JSONB NOT NULL DEFAULT '{}'::jsonb,
      status TEXT NOT NULL DEFAULT 'TX_CONFIRMED',
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      UNIQUE (route, event_id)
    );

    CREATE TABLE IF NOT EXISTS pending_commands (
      id TEXT PRIMARY KEY,
      user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      device_id UUID NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
      route TEXT NOT NULL,
      action TEXT NOT NULL,
      sku TEXT NOT NULL,
      slot INTEGER NOT NULL DEFAULT 1,
      paid_amount TEXT NOT NULL,
      currency TEXT NOT NULL,
      tx_hash TEXT,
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

    -- Remove test devices from prior server-wallet draft lacking per-device PDA
    DELETE FROM devices WHERE device_pda IS NULL OR encrypted_secret_key IS NULL;

    -- Restore strict per-device Solana identity columns cleanly
    ALTER TABLE devices ADD COLUMN IF NOT EXISTS daily_limit_enabled BOOLEAN NOT NULL DEFAULT false;
    ALTER TABLE devices ALTER COLUMN device_wallet SET NOT NULL;
    ALTER TABLE devices ALTER COLUMN encrypted_secret_key SET NOT NULL;
    ALTER TABLE devices ALTER COLUMN device_pda SET NOT NULL;
    ALTER TABLE devices ALTER COLUMN owner_authority SET NOT NULL;
    ALTER TABLE devices ALTER COLUMN payout_destination SET NOT NULL;

    ALTER TABLE api_keys ADD COLUMN IF NOT EXISTS server_id UUID REFERENCES servers(id) ON DELETE CASCADE;
    ALTER TABLE webhooks ADD COLUMN IF NOT EXISTS server_id UUID REFERENCES servers(id) ON DELETE CASCADE;
    ALTER TABLE webhook_logs ADD COLUMN IF NOT EXISTS server_id UUID REFERENCES servers(id) ON DELETE CASCADE;

    ALTER TABLE events ADD COLUMN IF NOT EXISTS amount_text TEXT NOT NULL DEFAULT '0';
    ALTER TABLE events ALTER COLUMN currency SET DEFAULT 'Bs';

    CREATE INDEX IF NOT EXISTS idx_events_server_created ON events(server_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_events_device_created ON events(device_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_api_keys_server ON api_keys(server_id);
    CREATE INDEX IF NOT EXISTS idx_webhooks_server ON webhooks(server_id);
    CREATE INDEX IF NOT EXISTS idx_commands_route_status ON pending_commands(route, status);
  `);
}
