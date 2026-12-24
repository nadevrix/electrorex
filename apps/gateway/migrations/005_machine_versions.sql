-- Every machine that a board has had, to be able to go back to one. The current one is among them.
CREATE TABLE machine_versions (
  id         BIGSERIAL PRIMARY KEY,
  device_ref UUID NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
  machine    JSONB NOT NULL,
  -- When the board started doing this, the last time.
  since      TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_machine_versions_device ON machine_versions(device_ref, id DESC);

INSERT INTO machine_versions (device_ref, machine) SELECT id, machine FROM devices WHERE machine IS NOT NULL;
