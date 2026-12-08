-- 0063_approval_delegates.sql - Phase 3J: time-boxed, audited cover for approvals.
-- A delegate can act for one named person, for one module (or all), between two dates.
-- PIN-gated actions and Owner-only actions stay with the Owner: the delegate path is refused there.
CREATE TABLE IF NOT EXISTS approval_delegates (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  from_user INTEGER NOT NULL REFERENCES users(id),
  to_user INTEGER NOT NULL REFERENCES users(id),
  module TEXT NOT NULL DEFAULT 'all',              -- all | approvals | procurement | contractors | petty | stores | site | sales
  starts_on TEXT NOT NULL,                          -- YYYY-MM-DD, IST
  ends_on TEXT NOT NULL,                            -- inclusive
  reason TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1,
  revoked_at TEXT,
  revoked_by INTEGER REFERENCES users(id),
  created_by INTEGER NOT NULL REFERENCES users(id),
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_delegates_to ON approval_delegates(to_user, starts_on, ends_on);
CREATE INDEX IF NOT EXISTS idx_delegates_from ON approval_delegates(from_user, starts_on, ends_on);
