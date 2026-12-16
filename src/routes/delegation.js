// routes/delegation.js - Phase 3J: cover for approvals ("out of office").
// Anyone may arrange cover for their own approvals; the Owner may arrange anyone's. A cover is dated,
// module-scoped and audited, and it never reaches a PIN-gated or Owner-only action (core/delegation.js).
import { audit } from '../core/audit.js';
import { DELEGATION_MODULES, activeDelegation, moduleCheck, todayIST, windowProblem } from '../core/delegation.js';
import { userCan } from '../core/permissions.js';

const statusOf = (d, today) => (!d.active || d.revoked_at ? 'revoked' : d.ends_on < today ? 'ended' : d.starts_on > today ? 'upcoming' : 'active');

export function registerDelegation(router, { withAuth, json, serverError, nowStr }) {
  // ---------- list ----------
  router.get('/api/delegates', async (req, env) => withAuth(req, env, 'delegation', 'V', async (req, env) => {
    try {
      const owner = req.user.role === 'owner';
      const today = todayIST();
      const rows = (await env.DB.prepare(`SELECT d.*, f.name AS from_name, f.role AS from_role, t.name AS to_name, t.role AS to_role
        FROM approval_delegates d JOIN users f ON f.id = d.from_user JOIN users t ON t.id = d.to_user
        ${owner ? '' : 'WHERE d.from_user = ? OR d.to_user = ?'}
        ORDER BY d.active DESC, d.ends_on DESC, d.id DESC LIMIT 200`)
        .bind(...(owner ? [] : [req.user.user_id, req.user.user_id])).all()).results;
      return json({ ok: true, data: { delegates: rows.map((d) => ({ ...d, status: statusOf(d, today) })), modules: DELEGATION_MODULES } });
    } catch (e) { return serverError(e, 'delegates-list'); }
  }));

  // ---------- what applies to me today ----------
  router.get('/api/delegates/active', async (req, env) => withAuth(req, env, 'delegation', 'V', async (req, env) => {
    try {
      const today = todayIST();
      const base = `SELECT d.id, d.module, d.starts_on, d.ends_on, f.name AS from_name, t.name AS to_name
        FROM approval_delegates d JOIN users f ON f.id = d.from_user JOIN users t ON t.id = d.to_user
        WHERE d.active = 1 AND d.revoked_at IS NULL AND d.starts_on <= ? AND d.ends_on >= ?`;
      const acting = (await env.DB.prepare(`${base} AND d.to_user = ? ORDER BY d.ends_on`).bind(today, today, req.user.user_id).all()).results;
      const covering = (await env.DB.prepare(`${base} AND d.from_user = ? ORDER BY d.ends_on`).bind(today, today, req.user.user_id).all()).results;
      return json({ ok: true, data: { acting_for: acting, covering_for: covering, today } });
    } catch (e) { return serverError(e, 'delegates-active'); }
  }));

  // ---------- create ----------
  router.post('/api/delegates', async (req, env) => withAuth(req, env, 'delegation', 'C', async (req, env) => {
    try {
      const b = await req.json().catch(() => ({}));
      const owner = req.user.role === 'owner';
      if (!owner && b.from_user && Number(b.from_user) !== req.user.user_id) return json({ ok: false, error: 'You can only arrange cover for yourself.' }, 403);
      const fromId = owner && b.from_user ? Number(b.from_user) : req.user.user_id;
      const toId = Number(b.to_user);
      if (!owner && fromId !== req.user.user_id) return json({ ok: false, error: 'You can only arrange cover for yourself.' }, 403);
      if (!toId) return json({ ok: false, error: 'Choose who is covering.' }, 400);
      if (toId === fromId) return json({ ok: false, error: 'Pick someone other than yourself.' }, 400);
      const module = String(b.module || 'all');
      const modErr = moduleCheck(module); if (modErr) return json({ ok: false, error: modErr }, 400);
      const startsOn = String(b.starts_on || ''), endsOn = String(b.ends_on || '');
      const winErr = windowProblem(startsOn, endsOn); if (winErr) return json({ ok: false, error: winErr }, 400);
      const reason = String(b.reason || '').trim();
      if (reason.length < 5) return json({ ok: false, error: 'Say why the cover is needed (at least 5 characters).' }, 400);
      const people = (await env.DB.prepare('SELECT id, name, role, active FROM users WHERE id IN (?, ?)').bind(fromId, toId).all()).results;
      const from = people.find((p) => Number(p.id) === fromId), to = people.find((p) => Number(p.id) === toId);
      if (!from || !to || !from.active || !to.active) return json({ ok: false, error: 'Both people must be active users.' }, 400);
      const clash = await env.DB.prepare(`SELECT id FROM approval_delegates
        WHERE from_user = ? AND to_user = ? AND module = ? AND active = 1 AND revoked_at IS NULL
          AND starts_on <= ? AND ends_on >= ? LIMIT 1`).bind(fromId, toId, module, endsOn, startsOn).first();
      if (clash) return json({ ok: false, error: 'That cover already exists for these dates.' }, 409);
      const r = await env.DB.prepare(`INSERT INTO approval_delegates (from_user, to_user, module, starts_on, ends_on, reason, created_by, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)`).bind(fromId, toId, module, startsOn, endsOn, reason.slice(0, 300), req.user.user_id, nowStr()).run();
      const label = (DELEGATION_MODULES.find((m) => m[0] === module) || ['', module])[1];
      await audit(env, req.user.user_id, 'create', 'approval_delegates', r.meta.last_row_id,
        `${to.name} covers ${from.name} for ${label.toLowerCase()} from ${startsOn} to ${endsOn}. Reason: ${reason.slice(0, 160)}`);
      return json({ ok: true, data: { id: r.meta.last_row_id } });
    } catch (e) { return serverError(e, 'delegates-create'); }
  }));

  // ---------- revoke (owner, the person covered, or the stand-in declining) ----------
  router.post('/api/delegates/:id/revoke', async (req, env) => withAuth(req, env, 'delegation', 'E', async (req, env) => {
    try {
      const id = Number(req.params.id);
      const d = await env.DB.prepare('SELECT * FROM approval_delegates WHERE id = ?').bind(id).first();
      if (!d) return json({ ok: false, error: 'That cover was not found.' }, 404);
      if (req.user.role !== 'owner' && req.user.user_id !== d.from_user && req.user.user_id !== d.to_user) {
        return json({ ok: false, error: 'Only the Owner, the person covered or the stand-in can end this cover.' }, 403);
      }
      if (!d.active || d.revoked_at) return json({ ok: false, error: 'That cover has already ended.' }, 400);
      await env.DB.prepare('UPDATE approval_delegates SET active = 0, revoked_at = ?, revoked_by = ? WHERE id = ? AND active = 1').bind(nowStr(), req.user.user_id, id).run();
      await audit(env, req.user.user_id, 'revoke', 'approval_delegates', id, `Cover #${id} ended.`);
      return json({ ok: true });
    } catch (e) { return serverError(e, 'delegates-revoke'); }
  }));

  // ---------- a plain check used by the Tasks banner ----------
  router.get('/api/delegates/check', async (req, env) => withAuth(req, env, 'delegation', 'V', async (req, env) => {
    try {
      const module = String(new URL(req.url).searchParams.get('module') || 'all');
      if (!userCan(req.user, 'delegation', 'V')) return json({ ok: false, error: 'Not allowed.' }, 403);
      const row = await activeDelegation(env, req.user.user_id, module);
      return json({ ok: true, data: { acting_for: row ? { name: row.from_name, module: row.module, starts_on: row.starts_on, ends_on: row.ends_on, id: row.id } : null } });
    } catch (e) { return serverError(e, 'delegates-check'); }
  }));
}
