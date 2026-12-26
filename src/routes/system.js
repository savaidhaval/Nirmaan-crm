// routes/system.js — "System check" on the Storage screen (Owner): are the jobs running, what failed, and a button to run it again.
// Also takes reports of crashed screens from the browser (public/guard.js).

const RETRY_EMAIL_NOT = ['otp', 'pwreset'];   // login codes and reset links: their text is not kept, so a new one must be asked for

export function registerSystem(router, h) {
  const { withAuth, json, serverError, nowStr, audit, sendMail, getCurrentUser, authFailure, checkRateLimit } = h;
  const bad = (msg, status = 400) => json({ ok: false, error: msg }, status);
  const owner = (action, work) => (req, env) => withAuth(req, env, 'users_settings', action, async (req, env) => {
    if (req.user.role !== 'owner') return bad('Owner only.', 403);
    try { return await work(req, env); } catch (e) { return serverError(e, 'system'); }
  });

  router.get('/api/system/check', owner('V', async (req, env) => {
    const [beat, backup, faults, mails] = (await env.DB.batch([
      env.DB.prepare("SELECT key, value FROM counters WHERE key IN ('job.hourly', 'job.nightly')"),
      env.DB.prepare('SELECT status, note, COALESCE(finished_at, started_at) AS at FROM backup_log ORDER BY id DESC LIMIT 1'),
      env.DB.prepare("SELECT id, kind, name, error, times, first_at, last_at FROM system_faults WHERE status = 'open' ORDER BY last_at DESC LIMIT 20"),
      env.DB.prepare("SELECT id, to_email, subject, error, template, created_at FROM email_log WHERE status = 'failed' AND attempts >= 3 AND created_at > datetime('now', '-30 days') AND id >= COALESCE((SELECT value FROM counters WHERE key = 'email.cleared_before_id'), 0) ORDER BY id DESC LIMIT 20"),
    ])).map((r) => r.results);
    const at = (key) => { const r = beat.find((b) => b.key === key); return r ? new Date(r.value * 1000).toISOString() : null; };
    return json({ ok: true, data: {
      hourly_at: at('job.hourly'), nightly_at: at('job.nightly'), backup: backup[0] || null,
      faults: faults.map((f) => ({ ...f, label: f.kind === 'job' && h.jobs[f.name] ? h.jobs[f.name].label : f.name, can_run: f.kind === 'job' && !!h.jobs[f.name] })),
      emails: mails.map(({ template, ...m }) => ({ ...m, can_send: !RETRY_EMAIL_NOT.includes(template) })),
    } });
  }));

  router.post('/api/system/faults/:id/run', owner('E', async (req, env) => {
    const f = await env.DB.prepare("SELECT id, name FROM system_faults WHERE id = ? AND kind = 'job'").bind(Number(req.params.id)).first();
    if (!f || !h.jobs[f.name]) return bad('This job was not found.', 404);
    try { await h.jobs[f.name].run(env); } catch (e) {
      await env.DB.prepare('UPDATE system_faults SET error = ?, last_at = ?, times = times + 1 WHERE id = ?').bind(String(e.message || e).slice(0, 300), nowStr(), f.id).run();
      return bad(`It failed again: ${String(e.message || e).slice(0, 200)}`, 409);
    }
    await env.DB.prepare("UPDATE system_faults SET status = 'solved', solved_at = ?, solved_by = ? WHERE id = ?").bind(nowStr(), req.user.user_id, f.id).run();
    await audit(env, req.user.user_id, 'run_again', 'system_faults', f.id, `Ran the job "${h.jobs[f.name].label}" again: it worked`);
    return json({ ok: true, data: { solved: true } });
  }));

  router.post('/api/system/faults/:id/solve', owner('E', async (req, env) => {
    const r = await env.DB.prepare("UPDATE system_faults SET status = 'solved', solved_at = ?, solved_by = ? WHERE id = ? AND status = 'open'").bind(nowStr(), req.user.user_id, Number(req.params.id)).run();
    if (!r.meta.changes) return bad('This was not found, or is already closed.', 404);
    await audit(env, req.user.user_id, 'close', 'system_faults', Number(req.params.id), 'Closed a fault on System check');
    return json({ ok: true, data: { solved: true } });
  }));

  router.post('/api/system/emails/:id/send', owner('E', async (req, env) => {
    const m = await env.DB.prepare("SELECT id, to_email, subject, body_html, template FROM email_log WHERE id = ? AND status = 'failed'").bind(Number(req.params.id)).first();
    if (!m) return bad('This email was not found, or has been sent.', 404);
    if (RETRY_EMAIL_NOT.includes(m.template)) return bad('A login code or reset link cannot be sent again. Ask for a new one.');
    const r = await sendMail(env, m.to_email, m.subject, m.body_html || '', { logId: m.id });
    if (!r.sent) return bad(`It could not be sent: ${r.error}`, 409);
    await audit(env, req.user.user_id, 'send_again', 'email_log', m.id, `Sent an email again: ${m.subject}`);
    return json({ ok: true, data: { sent: true } });
  }));

  // A screen crashed in someone's browser. Kept without anything typed or shown: quoted text and numbers are blanked.
  router.post('/api/system/screen-error', async (req, env) => {
    try {
      const u = await getCurrentUser(env, req.headers.get('cookie'));
      const no = authFailure(u, true); if (no) return no;
      const b = await req.json().catch(() => ({}));
      const clean = (v, n) => String(v || '').replace(/(["'`“‘]).*?(["'`”’])/g, '…').replace(/\d{3,}/g, '#').replace(/\S+@\S+/g, '…').slice(0, n);
      const screen = String(b.screen || '').replace(/[^a-z0-9_-]/gi, '').slice(0, 40) || 'unknown';
      const error = clean(b.message, 200); if (!error) return bad('Nothing to report.');
      if (!(await checkRateLimit(env, `screen-error:${u.user_id}`, 20, 60)).allowed) return json({ ok: true, data: { kept: false } });
      const now = nowStr();
      await env.DB.prepare(`INSERT INTO system_faults (kind, name, error, first_at, last_at) SELECT 'screen', ?1, ?2, ?3, ?3 WHERE (SELECT COUNT(*) FROM system_faults WHERE kind = 'screen') < 500
        ON CONFLICT(kind, name) DO UPDATE SET error = excluded.error, last_at = excluded.last_at, solved_at = NULL, solved_by = NULL,
          times = CASE WHEN status = 'open' THEN times + 1 ELSE 1 END, first_at = CASE WHEN status = 'open' THEN first_at ELSE excluded.first_at END, status = 'open'`)
        .bind(`${screen}: ${error.slice(0, 120)}`, `${error}${b.where ? ` (${String(b.where).replace(/[^a-z0-9_.:-]/gi, '').slice(0, 60)})` : ''}`, now).run();
      return json({ ok: true, data: { kept: true } });
    } catch (e) { return serverError(e, 'screen-error'); }
  });
}
