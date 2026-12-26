// growth.js — keeps the database small and warns before it is full. Runs once a night (02:00 IST cron).
//
// tidyUp removes only rows that have done their job: used-up codes, old sign-in states, read messages over a year old.
// Business records, money and the audit log are never touched here; the yearly plan for those is in docs/OPERATIONS.md.
// Each statement removes at most ROWS rows, so one night's work stays small and what is left goes the next night.

const ROWS = 2000;

export async function tidyUp(env) {
  const old = (table, key, where) => env.DB.prepare(`DELETE FROM ${table} WHERE ${key} IN (SELECT ${key} FROM ${table} WHERE ${where} LIMIT ${ROWS})`);
  const done = await env.DB.batch([
    old('sessions', 'id', "expires_at < datetime('now')"),
    old('otp_codes', 'id', "expires_at < datetime('now')"),
    old('password_resets', 'id', "expires_at < datetime('now')"),
    old('rate_limits', 'key', "window_start < datetime('now', '-2 days')"),   // longer than the longest limit (one day)
    old('idempotency_keys', 'rowid', "created_at < datetime('now', '-1 day')"),
    old('signup_requests', 'id', "status = 'verifying' AND created_at < datetime('now', '-7 days')"),
    old('mfa_challenges', 'token_hash', "expires_at < datetime('now')"),
    old('oauth_states', 'state_hash', "expires_at < datetime('now', '-1 day')"),
    old('webhook_seen', 'id', "seen_at < datetime('now', '-90 days')"),        // the ad platforms repeat a lead for a few days at most
    old('notifications', 'id', "read_at IS NOT NULL AND created_at < datetime('now', '-365 days')"),
  ]);
  return { removed: done.reduce((n, r) => n + ((r.meta && r.meta.changes) || 0), 0), bytes: Math.max(0, ...done.map((r) => (r.meta && r.meta.size_after) || 0)) };
}

// The free plan allows 500 MB per database. Tells every Owner once at 80% and once at 90%.
export async function warnWhenBig(env, bytes, now) {
  const limitMb = Number(env.DB_LIMIT_MB) || 500;
  const mb = Math.round(bytes / 1048576);
  const step = mb >= limitMb * 0.9 ? 90 : (mb >= limitMb * 0.8 ? 80 : 0);
  if (!step) return 0;
  const r = await env.DB.prepare(`INSERT INTO notifications (user_id, title, body, link, created_at)
    SELECT u.id, ?1, ?2, ?3, ?4 FROM users u WHERE u.role = 'owner' AND u.active = 1 AND u.deleted_at IS NULL
      AND NOT EXISTS (SELECT 1 FROM notifications n WHERE n.user_id = u.id AND n.link = ?3)`)
    .bind(`The database is ${step}% full`, `It holds ${mb} MB of the ${limitMb} MB allowed. Nothing is wrong today. When it is full, new entries cannot be saved, so old years need to be moved out first.`, `storage#dbsize${step}`, now).run();
  return (r.meta && r.meta.changes) || 0;
}
