// routes/clearlogs.js — Owner-only "Clear" for the Audit log and Recent emails screens (Dec 2026, Dhaval's request).
//
// Nothing is removed from the database:
//   - audit_log is append-only (database triggers from migration 0011 refuse UPDATE and DELETE), so its history can always be checked;
//   - email_log rows are still counted by the daily demand-email cap and linked from bulk demand runs.
// "Clear" stores a cut-off id in the counters table; the two list screens show only rows at or after it.
// The Owner can still look at cleared rows with "Show cleared", the nightly backup keeps them, and every clear
// writes its own audit entry (who, when, how many) that is newer than the cut-off, so it always stays visible.

const KEEP_DAYS = [0, 7, 30, 90, 365];

export function registerClearLogs(router, h) {
  const { withAuth, json, serverError } = h;
  const bad = (msg, status = 400) => json({ ok: false, error: msg }, status);

  function clearRoute(path, { table, counterKey, entity, label }) {
    router.post(path, (req, env) => withAuth(req, env, 'users_settings', 'E', async (req, env) => {
      if (req.user.role !== 'owner') return bad(`Only the Owner can clear ${label}.`, 403);
      try {
        const body = await req.json().catch(() => ({}));
        const keep = Number(body.keep_days ?? 0);
        if (!KEEP_DAYS.includes(keep)) return bad('Choose how much to keep: nothing, 7, 30, 90 or 365 days.');
        // One read: the current cut-off, and the newest row older than the chosen window plus how many rows that hides now.
        const r = await env.DB.prepare(`SELECT COALESCE((SELECT value FROM counters WHERE key = ?1), 0) AS prev,
            MAX(id) AS last_id, COUNT(*) AS n FROM ${table}
          WHERE id >= COALESCE((SELECT value FROM counters WHERE key = ?1), 0) AND created_at <= datetime('now', ?2)`)
          .bind(counterKey, `-${keep} days`).first();
        if (!r || !r.last_id) return json({ ok: true, data: { cleared: 0 } });
        const now = new Date().toISOString().replace('T', ' ').substring(0, 19);
        const kept = keep ? `kept the last ${keep} days` : 'kept nothing';
        await env.DB.batch([
          env.DB.prepare('INSERT INTO counters (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = MAX(value, excluded.value)').bind(counterKey, r.last_id + 1),
          env.DB.prepare('INSERT INTO audit_log (user_id, action, entity, entity_id, summary, created_at) VALUES (?, ?, ?, 0, ?, ?)')
            .bind(req.user.user_id, 'clear', entity, `Cleared ${r.n} ${label} from the screen (${kept}). They stay in the backup.`, now),
        ]);
        return json({ ok: true, data: { cleared: r.n } });
      } catch (e) {
        return serverError(e, `clear-${entity}`);
      }
    }));
  }

  clearRoute('/api/audit/clear', { table: 'audit_log', counterKey: 'audit.cleared_before_id', entity: 'audit_log', label: 'audit entries' });
  clearRoute('/api/email/log/clear', { table: 'email_log', counterKey: 'email.cleared_before_id', entity: 'email_log', label: 'emails' });
}
