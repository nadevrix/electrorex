-- The messages of the last day are counted before each question.
CREATE INDEX idx_assistant_messages_day ON assistant_messages(created_at) WHERE role = 'user';
