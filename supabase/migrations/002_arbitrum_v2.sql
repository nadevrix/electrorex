-- Electrorex v2 Migration: Arbitrum Multi-Chain, Contract Intents & Async TX Queue
-- Mirrors runtime migrations in apps/gateway/src/infra/db.ts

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

CREATE INDEX IF NOT EXISTS idx_events_queue ON events(status, next_retry_at) WHERE status = 'QUEUED';
CREATE INDEX IF NOT EXISTS idx_contracts_server ON server_contracts(server_id);
