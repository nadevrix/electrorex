-- What a board does, as data: its parts and its rules. The wiring and the program come out of it (src/machine).
ALTER TABLE devices ADD COLUMN machine JSONB;

-- The conversation with the assistant. A proposal is something it suggests doing; only the person can do it.
CREATE TABLE assistant_messages (
  id         BIGSERIAL PRIMARY KEY,
  user_id    UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role       TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
  content    TEXT NOT NULL,
  proposal   JSONB,
  outcome    TEXT CHECK (outcome IN ('done', 'dismissed')),
  -- Cleared by the person. It still counts for the daily limit.
  hidden     BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_assistant_messages_user ON assistant_messages(user_id, id DESC);
