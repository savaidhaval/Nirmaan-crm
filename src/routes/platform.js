// platform.js routes — the operator's control panel (multi-company phase 2).
// Only the primary Owner of the primary company (the operator) may use these routes, and only on the primary
// company's address. They read every company's database: one statement per company (ten companies = 11 statements).
import { loadTenants } from '../core/tenants.js';
import { companyControls, forgetControls, platformDb } from '../core/platform.js';
import { hashPassword, makeSalt, bytesToBase64 } from '../core/auth.js';
import { audit } from '../core/audit.js';

const LIMIT_MAX = 100000;
const now19 = () => new Date().toISOString().replace('T', ' ').substring(0, 19);

function tempPassword() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  return Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => chars[b % chars.length]).join('');
}

export function isOperator(env, user) {
  return !!(user && user.role === 'owner' && user.is_primary_owner && (!env.TENANT || env.TENANT.primary));
}

// Every company the Worker knows. One company (TENANTS unset, local tests, staging) is listed as itself.
function companies(env) {
  const raw = env.RAW_ENV || env;
  const cfg = loadTenants(raw);
  if (!cfg) return [{ slug: 'this', name: 'This company', hosts: [], primary: true, status: 'active', db: null, city: 'Mumbai', owner_email: null, _db: env.DB }];
  return cfg.list.map((t) => ({ ...t, _db: t.primary ? (raw[t.db] || env.DB) : raw[t.db] }));
}

async function stats(db) {
  if (!db || typeof db.prepare !== 'function') return { error: 'Database not connected.' };
  try {
    // one statement per company, so even ten companies stay far below the 50-statement cap
    const x = (await db.prepare(`SELECT
        (SELECT COUNT(*) FROM users WHERE deleted_at IS NULL AND active = 1 AND deactivated_at IS NULL) AS users,
        (SELECT COUNT(*) FROM users WHERE deleted_at IS NULL AND active = 1 AND deactivated_at IS NULL AND role = 'owner') AS owners,
        (SELECT COUNT(*) FROM projects WHERE deleted_at IS NULL) AS projects,
        (SELECT MAX(last_login_at) FROM users WHERE deleted_at IS NULL) AS last_login_at,
        (SELECT status FROM backup_log ORDER BY id DESC LIMIT 1) AS backup_status,
        (SELECT COALESCE(finished_at, started_at) FROM backup_log ORDER BY id DESC LIMIT 1) AS backup_at,
        (SELECT value_json FROM settings WHERE key = 'storage.gdrive.status') AS drive_status,
        (SELECT value_json FROM settings WHERE key = 'storage.gdrive.account_email') AS drive_email,
        (SELECT COUNT(*) FROM settings WHERE key IN ('smtp.host', 'brevo.api_key') AND value_json NOT IN ('', '""', 'null')) AS mail_set`).first()) || {};
    const plain = (v) => { try { const j = JSON.parse(v); return typeof j === 'string' ? j : ''; } catch (e) { return String(v || ''); } };
    const drive = plain(x.drive_status) === 'connected' ? (plain(x.drive_email) || 'connected') : null;
    return { drive, own_mail: Number(x.mail_set || 0) > 0, users: Number(x.users || 0), owners: Number(x.owners || 0), projects: Number(x.projects || 0), last_login_at: x.last_login_at || null, last_backup: x.backup_at ? { status: x.backup_status, at: x.backup_at } : null };
  } catch (e) {
    console.error('platform stats', e.message);
    return { error: 'Could not read this company\'s database (it may need its migrations).' };
  }
}

function limitValue(v) {
  if (v === null || v === undefined || v === '' || v === 0 || v === '0') return { ok: true, v: null };
  const n = Number(v);
  if (!Number.isInteger(n) || n < 1 || n > LIMIT_MAX) return { ok: false };
  return { ok: true, v: n };
}

export function registerPlatform(router, { withAuth, json }) {
  const guard = (req, env, action, fn) => withAuth(req, env, 'users_settings', action, async (req, env) => {
    if (!isOperator(env, req.user)) return json({ ok: false, error: 'Only the NirmaanCRM operator can open the company control panel.' }, 403);
    return fn(req, env);
  });

  router.get('/api/platform/companies', (req, env) => guard(req, env, 'V', async (req, env) => {
    const list = companies(env);
    const controls = await companyControls(env, true);
    const out = [];
    for (const t of list) {   // one batch per company; the free plan allows 10 databases, so at most 10 batches
      const c = controls.get(t.slug) || {};
      const paused = t.status === 'suspended' || (!t.primary && c.status === 'suspended');
      out.push({
        slug: t.slug, name: t.name, city: t.city || '', address: t.hosts[0] || null, primary: !!t.primary,
        status: paused ? 'paused' : 'active', paused_in: t.status === 'suspended' ? 'settings_file' : (paused ? 'panel' : null),
        max_users: c.max_users || null, max_projects: c.max_projects || null, note: c.note || '', updated_at: c.updated_at || null,
        shared_mail: !t.primary && (c.shared_mail == null || Number(c.shared_mail) !== 0),
        owner_email: t.owner_email || null,
        ...(await stats(t._db)),
      });
    }
    return json({ ok: true, data: { companies: out, multi: !!loadTenants(env.RAW_ENV || env), can_change: !!platformDb(env) } });
  }));

  router.post('/api/platform/companies/:slug', (req, env) => guard(req, env, 'E', async (req, env) => {
    const slug = String(req.params.slug || '');
    const t = companies(env).find((x) => x.slug === slug);
    if (!t || !platformDb(env)) return json({ ok: false, error: 'No such company.' }, 404);
    const body = await req.json().catch(() => ({}));
    const status = body.status === undefined ? undefined : String(body.status);
    if (status !== undefined && !['active', 'suspended'].includes(status)) return json({ ok: false, error: 'Choose active or paused.' }, 400);
    if (status === 'suspended' && t.primary) return json({ ok: false, error: 'Your own company cannot be paused from here.' }, 400);
    const mu = limitValue(body.max_users), mp = limitValue(body.max_projects);
    if (!mu.ok || !mp.ok) return json({ ok: false, error: `Limits must be whole numbers from 1 to ${LIMIT_MAX}, or empty for no limit.` }, 400);
    const note = String(body.note || '').slice(0, 500);
    if (body.shared_mail !== undefined && typeof body.shared_mail !== 'boolean') return json({ ok: false, error: 'Choose yes or no for the shared email sender.' }, 400);
    const cur = (await companyControls(env, true)).get(slug) || {};
    const curShared = cur.shared_mail == null ? null : Number(cur.shared_mail);
    const next = { status: status === undefined ? (cur.status || null) : status, max_users: body.max_users === undefined ? (cur.max_users || null) : mu.v, max_projects: body.max_projects === undefined ? (cur.max_projects || null) : mp.v, note: body.note === undefined ? (cur.note || '') : note, shared_mail: body.shared_mail === undefined ? curShared : (body.shared_mail ? 1 : 0) };
    const db = platformDb(env);
    await db.prepare(`INSERT INTO platform_companies (slug, status, max_users, max_projects, note, shared_mail, updated_by, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(slug) DO UPDATE SET status = excluded.status, max_users = excluded.max_users, max_projects = excluded.max_projects, note = excluded.note, shared_mail = excluded.shared_mail, updated_by = excluded.updated_by, updated_at = excluded.updated_at`)
      .bind(slug, next.status, next.max_users, next.max_projects, next.note, next.shared_mail, req.user.user_id, now19()).run();
    forgetControls();
    const parts = [];
    if (next.status !== (cur.status || null)) parts.push(next.status === 'suspended' ? 'paused' : 'resumed');
    if (next.max_users !== (cur.max_users || null)) parts.push(`user limit ${next.max_users || 'none'}`);
    if (next.max_projects !== (cur.max_projects || null)) parts.push(`project limit ${next.max_projects || 'none'}`);
    if (next.note !== (cur.note || '')) parts.push('note changed');
    if (next.shared_mail !== curShared) parts.push(next.shared_mail === 0 ? 'shared email sender off' : 'shared email sender on');
    await audit(env, req.user.user_id, 'platform_update', 'platform_companies', null, `${t.name} (${slug}): ${parts.join(', ') || 'no change'}`);
    return json({ ok: true, data: { slug, ...next } });
  }));

  // The first Owner of a new company. Shown once; they must choose their own password at first sign-in.
  router.post('/api/platform/companies/:slug/owner', (req, env) => guard(req, env, 'C', async (req, env) => {
    const slug = String(req.params.slug || '');
    const t = companies(env).find((x) => x.slug === slug);
    if (!t) return json({ ok: false, error: 'No such company.' }, 404);
    if (t.primary) return json({ ok: false, error: 'Your own company already has its Owner.' }, 400);
    const db = t._db;
    if (!db) return json({ ok: false, error: 'This company has no database connected yet.' }, 400);
    const body = await req.json().catch(() => ({}));
    const name = String(body.name || '').trim().slice(0, 100);
    const email = String(body.email || '').trim().toLowerCase();
    if (!name || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return json({ ok: false, error: 'Give the Owner\'s name and a valid email.' }, 400);
    const has = await db.prepare("SELECT id FROM users WHERE role = 'owner' AND deleted_at IS NULL AND active = 1 LIMIT 1").first();
    if (has) return json({ ok: false, error: 'This company already has an Owner. They add their own team under Users.' }, 409);
    const dup = await db.prepare('SELECT id FROM users WHERE lower(email) = ? AND deleted_at IS NULL').bind(email).first();
    if (dup) return json({ ok: false, error: 'Someone with this email already exists in that company.' }, 409);
    const temp = tempPassword();
    const salt = makeSalt();
    const hash = await hashPassword(temp, salt);
    const at = now19();
    const ins = await db.prepare(`INSERT INTO users (name, email, phone, role, password_hash, password_salt, lang, active, must_change_password, is_primary_owner, created_at)
      VALUES (?, ?, '', 'owner', ?, ?, 'en', 1, 1, 1, ?)`).bind(name, email, hash, bytesToBase64(salt), at).run();
    const uid = ins.meta.last_row_id;
    await db.prepare(`INSERT INTO audit_log (user_id, action, entity, entity_id, summary, created_at) VALUES (NULL, 'create', 'users', ?, ?, ?)`).bind(uid, `First Owner ${name} added by NirmaanCRM support`, at).run();
    await audit(env, req.user.user_id, 'platform_owner', 'platform_companies', null, `${t.name} (${slug}): first Owner ${name} <${email}> added`);
    return json({ ok: true, data: { email, address: t.hosts[0] ? `https://${t.hosts[0]}` : null, temporaryPassword: temp } });
  }));
}
