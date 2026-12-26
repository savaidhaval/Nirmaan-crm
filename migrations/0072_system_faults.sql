-- 0072: things that went wrong and wait for a person (the "dead letter" list): a nightly or hourly job that failed, or a screen that crashed.
-- One row per job or per screen fault; a repeat only raises the counter, so the table cannot fill up. Additive only.
CREATE TABLE IF NOT EXISTS system_faults (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL,                        -- job | screen
  name TEXT NOT NULL,                        -- the job, or the screen and its fault
  error TEXT,
  times INTEGER NOT NULL DEFAULT 1,          -- times in a row since it was last solved
  status TEXT NOT NULL DEFAULT 'open',       -- open | solved
  first_at TEXT NOT NULL,
  last_at TEXT NOT NULL,
  solved_at TEXT,
  solved_by INTEGER                          -- empty when it solved itself (the next run worked)
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_system_faults ON system_faults(kind, name);
CREATE INDEX IF NOT EXISTS idx_system_faults_open ON system_faults(status, last_at);
