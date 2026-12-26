-- 0071: the sign-in cookie is replaced with a fresh one once a day; the old one stops working (src/core/auth.js, rotateSession).
-- All three hold only a SHA-256 of a cookie, never the cookie itself. Sessions stay out of the backup (temporary).
ALTER TABLE sessions ADD COLUMN next_id TEXT;      -- the replacement that was sent out and has not been used yet
ALTER TABLE sessions ADD COLUMN next_at TEXT;      -- when it was sent out
ALTER TABLE sessions ADD COLUMN prev_id TEXT;      -- the cookie it replaced: seen again later, the session is ended
ALTER TABLE sessions ADD COLUMN rotated_at TEXT;   -- when the replacement was first used
CREATE INDEX IF NOT EXISTS idx_sessions_next ON sessions(next_id);
CREATE INDEX IF NOT EXISTS idx_sessions_prev ON sessions(prev_id);
