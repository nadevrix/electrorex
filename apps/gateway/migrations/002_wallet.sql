-- The device wallet: payments, tokens, NFTs and calls to any contract (docs/02-hardware-protocol.md §3.6).

-- Native coin (wei) sent with the call.
ALTER TABLE events ADD COLUMN call_value NUMERIC(78, 0) NOT NULL DEFAULT 0;

-- Devices created before this migration keep acting only on linked contracts until their owner opens them.
ALTER TABLE devices ADD COLUMN wallet_access TEXT NOT NULL DEFAULT 'LINKED_ONLY'
  CHECK (wallet_access IN ('OPEN', 'LINKED_ONLY'));
ALTER TABLE devices ALTER COLUMN wallet_access SET DEFAULT 'OPEN';

-- Native coin (wei) a device may spend in 24 hours; NULL means no limit.
ALTER TABLE devices ADD COLUMN daily_spend_limit_wei NUMERIC(78, 0) DEFAULT 50000000000000000;

-- Actions the owner starts from the dashboard do not count against the limits of the device.
ALTER TABLE events ADD COLUMN by_owner BOOLEAN NOT NULL DEFAULT false;
