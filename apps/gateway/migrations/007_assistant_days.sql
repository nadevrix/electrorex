-- Questions to the assistant in each day: of a person (their id), and of everyone together ('all').
-- One is taken before asking the model, so a question that fails, or that is not saved, has been counted too.
CREATE TABLE assistant_days (
  day DATE NOT NULL,
  who TEXT NOT NULL,
  n   INTEGER NOT NULL,
  PRIMARY KEY (day, who)
);
DROP INDEX idx_assistant_messages_day;
