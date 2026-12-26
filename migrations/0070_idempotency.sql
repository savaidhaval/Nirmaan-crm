-- 0070: remembers entries already saved, so the same press sent twice on a weak signal is saved once (src/core/idempotency.js).
-- Temporary rows: cleared after a day by the 02:00 IST housekeeping run. Not a business record, so not in the backup.
CREATE TABLE IF NOT EXISTS idempotency_keys (
  user_id INTEGER NOT NULL,
  key TEXT NOT NULL,
  route TEXT NOT NULL,
  status INTEGER NOT NULL DEFAULT 0,   -- 0 while the first try is still being saved, then its HTTP status
  response TEXT,                       -- the first answer (never one that holds a password or a secret link)
  created_at TEXT NOT NULL,
  PRIMARY KEY (user_id, key)
);
CREATE INDEX IF NOT EXISTS idx_idempotency_created ON idempotency_keys(created_at);
