-- 0069: "Forgot password?" on the sign-in screen (Dhaval, Dec 2026). A person types their email; if it belongs to an
-- active account, the CRM emails a one-time link that works for 30 minutes. Only the SHA-256 of the link's secret is
-- stored, so a database copy cannot be turned into a working link. Each company has its own database, so a link made
-- on one company's address can never reset a password in another company.
CREATE TABLE IF NOT EXISTS password_resets (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TEXT NOT NULL,          -- UTC 'YYYY-MM-DD HH:MM:SS'
  used_at TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_password_resets_user ON password_resets (user_id);
CREATE INDEX IF NOT EXISTS idx_password_resets_expires ON password_resets (expires_at);
