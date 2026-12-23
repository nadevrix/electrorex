-- A transaction is written down, signed, before it is broadcast: a gateway that stops halfway sends the
-- same one again instead of paying twice.
ALTER TABLE events ADD COLUMN raw_tx TEXT;

-- Whose turn it is to check the limits of a device and queue an action. It lives here, not in memory, so
-- it also holds between two gateways.
ALTER TABLE devices ADD COLUMN turn_token TEXT;
ALTER TABLE devices ADD COLUMN turn_until TIMESTAMPTZ;
