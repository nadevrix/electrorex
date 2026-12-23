-- Electrorex gateway schema (v2). Applied by src/infra/migrate.ts inside a transaction.

CREATE TABLE users (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  username      TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- A server isolates one client/project: its Server Key, API keys, webhooks, contracts and devices.
CREATE TABLE servers (
  id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id              UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  slug                 TEXT NOT NULL,
  name                 TEXT NOT NULL,
  chain                TEXT NOT NULL,
  chain_id             INTEGER NOT NULL,
  server_key_hash      TEXT NOT NULL UNIQUE,
  encrypted_server_key TEXT NOT NULL,
  is_active            BOOLEAN NOT NULL DEFAULT true,
  created_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, slug)
);

CREATE TABLE api_keys (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  server_id    UUID NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
  name         TEXT NOT NULL,
  key_prefix   TEXT NOT NULL,
  key_hash     TEXT NOT NULL UNIQUE,
  last_used_at TIMESTAMPTZ,
  revoked_at   TIMESTAMPTZ,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_api_keys_server ON api_keys(server_id);

-- One row per physical device (SP). device_id is the on-chain id keccak256(abi.encode(owner, keccak256(route))).
CREATE TABLE devices (
  id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id                 UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  server_id               UUID NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
  slug                    TEXT NOT NULL,
  name                    TEXT NOT NULL,
  route                   TEXT NOT NULL UNIQUE,
  chip_type               TEXT NOT NULL,
  chain                   TEXT NOT NULL,
  signing_mode            TEXT NOT NULL CHECK (signing_mode IN ('CUSTODIAL_HMAC', 'EDGE_ECDSA')),
  device_wallet           TEXT NOT NULL,
  encrypted_private_key   TEXT,
  device_secret_hash      TEXT NOT NULL UNIQUE,
  encrypted_device_secret TEXT NOT NULL,
  owner_address           TEXT NOT NULL,
  device_id               TEXT NOT NULL,
  registered_on           TEXT,
  edge_authorization      JSONB,
  is_active               BOOLEAN NOT NULL DEFAULT true,
  is_online               BOOLEAN NOT NULL DEFAULT false,
  last_seen_at            TIMESTAMPTZ,
  last_nonce              BIGINT NOT NULL DEFAULT 0,
  daily_limit_enabled     BOOLEAN NOT NULL DEFAULT true,
  max_daily_tx            INTEGER NOT NULL DEFAULT 1000,
  created_at              TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (server_id, slug)
);
CREATE INDEX idx_devices_server ON devices(server_id);

-- Client contracts that devices of a server may call (CALL_CONTRACT).
CREATE TABLE server_contracts (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id           UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  server_id         UUID NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
  name              TEXT NOT NULL,
  chain             TEXT NOT NULL,
  contract_address  TEXT NOT NULL,
  abi_json          JSONB NOT NULL,
  allowed_functions TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  is_active         BOOLEAN NOT NULL DEFAULT true,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (server_id, contract_address)
);

-- Device events and contract intents; also the transaction queue.
CREATE TABLE events (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id         UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  server_id       UUID NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
  device_ref      UUID NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
  event_id        TEXT NOT NULL,
  route           TEXT NOT NULL,
  server_slug     TEXT NOT NULL,
  device_slug     TEXT NOT NULL,
  device_wallet   TEXT NOT NULL,
  device_id       TEXT NOT NULL,
  chain           TEXT NOT NULL,
  action          TEXT NOT NULL CHECK (action IN ('RECORD_DATA', 'CALL_CONTRACT')),
  kind            TEXT NOT NULL,
  subject         TEXT NOT NULL,
  value           TEXT NOT NULL,
  value_scaled    NUMERIC(78, 0) NOT NULL,
  decimals        SMALLINT NOT NULL,
  unit            TEXT NOT NULL,
  data            JSONB NOT NULL DEFAULT '{}'::jsonb,
  data_json       TEXT NOT NULL,
  payload_hash    TEXT NOT NULL,
  contract_target TEXT,
  function_name   TEXT,
  args            JSONB,
  call_data       TEXT,
  edge_signature  TEXT,
  edge_deadline   BIGINT,
  edge_authorization JSONB,
  nonce           BIGINT NOT NULL,
  signature       TEXT,
  status          TEXT NOT NULL DEFAULT 'QUEUED'
                  CHECK (status IN ('QUEUED', 'SUBMITTED', 'TX_CONFIRMED', 'OFFCHAIN_SIGNED', 'FAILED')),
  attempts        INTEGER NOT NULL DEFAULT 0,
  next_retry_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  locked_until    TIMESTAMPTZ,
  tx_hash         TEXT,
  explorer_url    TEXT,
  error_message   TEXT,
  submitted_at    TIMESTAMPTZ,
  confirmed_at    TIMESTAMPTZ,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (route, event_id)
);
CREATE INDEX idx_events_server_created ON events(server_id, created_at DESC);
CREATE INDEX idx_events_user_created ON events(user_id, created_at DESC);
CREATE INDEX idx_events_device_created ON events(device_ref, created_at DESC);
CREATE INDEX idx_events_queue ON events(next_retry_at) WHERE status IN ('QUEUED', 'SUBMITTED');

-- Remote commands (CMD -> ACK) with a short TTL.
CREATE TABLE commands (
  id         TEXT PRIMARY KEY,
  user_id    UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  server_id  UUID NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
  device_ref UUID NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
  route      TEXT NOT NULL,
  action     TEXT NOT NULL,
  params     JSONB NOT NULL DEFAULT '{}'::jsonb,
  status     TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'ACK_OK', 'FAILED', 'EXPIRED')),
  ack_data   JSONB,
  expires_at TIMESTAMPTZ NOT NULL,
  acked_at   TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_commands_route_pending ON commands(route, created_at) WHERE status = 'PENDING';
CREATE INDEX idx_commands_device ON commands(device_ref, created_at DESC);

CREATE TABLE webhooks (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id          UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  server_id        UUID NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
  url              TEXT NOT NULL,
  encrypted_secret TEXT NOT NULL,
  is_active        BOOLEAN NOT NULL DEFAULT true,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_webhooks_server ON webhooks(server_id);

CREATE TABLE webhook_logs (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  server_id   UUID NOT NULL REFERENCES servers(id) ON DELETE CASCADE,
  webhook_id  UUID NOT NULL REFERENCES webhooks(id) ON DELETE CASCADE,
  delivery_id TEXT NOT NULL,
  route       TEXT,
  event_type  TEXT NOT NULL,
  attempt     INTEGER NOT NULL,
  status_code INTEGER,
  ok          BOOLEAN NOT NULL,
  error       TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_webhook_logs_server ON webhook_logs(server_id, created_at DESC);
