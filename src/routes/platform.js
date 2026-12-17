// platform.js routes — the operator's control panel (multi-company phase 2).
// Only the primary Owner of the primary company (the operator) may use these routes, and only on the primary
// company's address. They read every company's database: one statement per company (ten companies = 11 statements).
import { loadTenants } from '../core/tenants.js';
import { companyControls, forgetControls, platformDb } from '../core/platform.js';
import { hashPassword, makeSalt, bytesToBase64 } from '../core/auth.js';
import { audit } from '../core/audit.js';

const LIMIT_MAX = 100000;
// whole days from today (India time) to a YYYY-MM-DD date; negative once it has passed
function daysUntil(d) {
  const today = new Date(Date.now() + 19800000).toISOString().slice(0, 10);
  return Math.round((Date.parse(d + 'T00:00:00Z') - Date.parse(today + 'T00:00:00Z')) / 86400000);
}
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


// ---------- adding a company from inside the CRM (Dec 2026) ----------
// The same checks as scripts/new-company.mjs (the GitHub workflow checks again before it changes anything).
const SLUG_RE = /^[a-z0-9](?:[a-z0-9-]{0,30}[a-z0-9])?$/;
const HOST_RE = /^(?=.{4,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$/;
const EMAIL_RE = /^[^\s@"']+@[^\s@"']+\.[^\s@"']+$/;
const GH_API = 'https://api.github.com';
const ghRepo = (env) => (env.RAW_ENV || env).GITHUB_REPO || 'savaidhaval/Nirmaan-crm';
const ghMock = (env) => !!(env.RAW_ENV || env).GITHUB_MOCK;   // tests: GitHub is not called
const ghToken = (env) => (env.RAW_ENV || env).GITHUB_DISPATCH_TOKEN || (ghMock(env) ? 'mock' : '');
const ghHeaders = (env) => ({ Authorization: `Bearer ${ghToken(env)}`, Accept: 'application/vnd.github+json', 'User-Agent': 'NirmaanCRM', 'X-GitHub-Api-Version': '2022-11-28' });
export function checkNewCompany(b, list) {
  const slug = String(b.slug || '').trim().toLowerCase();
  const name = String(b.name || '').trim();
  const host = String(b.address || '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/+$/, '');
  const email = String(b.owner_email || '').trim().toLowerCase();
  const city = String(b.city || '').trim();
  if (!name || name.length > 100 || /['"\\]/.test(name)) return { error: 'Type the company name (no quote marks, up to 100 letters).' };
  if (!SLUG_RE.test(slug)) return { error: 'Short name: lowercase letters, digits or dashes, like acme-homes.' };
  if (!HOST_RE.test(host)) return { error: 'Web address must look like acme.ssavai.com.' };
  if (email && !EMAIL_RE.test(email)) return { error: "The Owner's email does not look right." };
  if (city.length > 60 || /['"\\]/.test(city)) return { error: 'City: up to 60 letters, no quote marks.' };
  if (list.some((t) => t.slug === slug)) return { error: `A company with the short name "${slug}" already exists.` };
  if (list.some((t) => (t.hosts || []).includes(host))) return { error: `The address ${host} is already used by another company.` };
  return { slug, name, host, email, city };
}

export function registerPlatform(router, { withAuth, json, clientIp, checkRateLimit, sendMail }) {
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
        plan: c.plan || '', trial_ends_on: c.trial_ends_on || null, trial_days_left: c.trial_ends_on ? daysUntil(c.trial_ends_on) : null,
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
    if (body.plan !== undefined && (typeof body.plan !== 'string' || body.plan.length > 40)) return json({ ok: false, error: 'Plan name: up to 40 letters.' }, 400);
    if (body.trial_ends_on !== undefined && body.trial_ends_on !== null && body.trial_ends_on !== '' && !/^\d{4}-\d{2}-\d{2}$/.test(String(body.trial_ends_on))) return json({ ok: false, error: 'Trial end date must be a date.' }, 400);
    const next = { status: status === undefined ? (cur.status || null) : status, max_users: body.max_users === undefined ? (cur.max_users || null) : mu.v, max_projects: body.max_projects === undefined ? (cur.max_projects || null) : mp.v, note: body.note === undefined ? (cur.note || '') : note, shared_mail: body.shared_mail === undefined ? curShared : (body.shared_mail ? 1 : 0),
      plan: body.plan === undefined ? (cur.plan || null) : (String(body.plan).trim() || null),
      trial_ends_on: body.trial_ends_on === undefined ? (cur.trial_ends_on || null) : (body.trial_ends_on || null) };
    const db = platformDb(env);
    await db.prepare(`INSERT INTO platform_companies (slug, status, max_users, max_projects, note, shared_mail, plan, trial_ends_on, updated_by, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(slug) DO UPDATE SET status = excluded.status, max_users = excluded.max_users, max_projects = excluded.max_projects, note = excluded.note, shared_mail = excluded.shared_mail, plan = excluded.plan, trial_ends_on = excluded.trial_ends_on, updated_by = excluded.updated_by, updated_at = excluded.updated_at`)
      .bind(slug, next.status, next.max_users, next.max_projects, next.note, next.shared_mail, next.plan, next.trial_ends_on, req.user.user_id, now19()).run();
    forgetControls();
    const parts = [];
    if (next.status !== (cur.status || null)) parts.push(next.status === 'suspended' ? 'paused' : 'resumed');
    if (next.max_users !== (cur.max_users || null)) parts.push(`user limit ${next.max_users || 'none'}`);
    if (next.max_projects !== (cur.max_projects || null)) parts.push(`project limit ${next.max_projects || 'none'}`);
    if (next.note !== (cur.note || '')) parts.push('note changed');
    if (next.plan !== (cur.plan || null)) parts.push(`plan ${next.plan || 'none'}`);
    if (next.trial_ends_on !== (cur.trial_ends_on || null)) parts.push(`trial ends ${next.trial_ends_on || 'not set'}`);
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

  // ---------- Requests for a trial (phase 5). The public page /trial.html posts here; only the main address takes them. ----------
  const trialsOpen = (env) => !env.TENANT || env.TENANT.primary;
  const turnstileLive = (env) => !!(env.TURNSTILE_MOCK || (env.TURNSTILE_SECRET && env.TURNSTILE_SITE_KEY));
  router.get('/api/public/trial-config', async (req, env) => json({ ok: true, data: trialsOpen(env) && turnstileLive(env) ? { enabled: true, site_key: env.TURNSTILE_MOCK ? 'mock' : env.TURNSTILE_SITE_KEY } : { enabled: false } }));

  router.post('/api/public/trial-request', async (req, env) => {
    const bad = (m, st = 400) => json({ ok: false, error: m }, st);
    if (!trialsOpen(env) || !turnstileLive(env)) return bad('This form is not switched on.', 503);
    const raw = await req.text(); if (raw.length > 6000) return bad('That is too long.', 413);
    let b; try { b = JSON.parse(raw); } catch (e) { return bad('Something went wrong. Please try again.'); }
    const ip = clientIp(req);
    const rl = await checkRateLimit(env, `trial-ip:${ip}`, 3, 60); if (!rl.allowed) return bad('Too many requests from this connection. Please try again in an hour.', 429);
    const day = await checkRateLimit(env, 'trial-day', 50, 1440); if (!day.allowed) return bad('We are receiving many requests today. Please try again tomorrow.', 429);
    if (String(b.website || '').trim()) return json({ ok: true, data: { received: true } });   // trap field for bots
    if (b.consent !== true) return bad('Please tick the box to say we may contact you.');
    const company = String(b.company_name || '').trim().slice(0, 120), contact = String(b.contact_name || '').trim().slice(0, 120);
    const digits = String(b.phone || '').replace(/\D/g, '').replace(/^(91|0)(?=\d{10}$)/, '');
    const email = String(b.email || '').trim().toLowerCase().slice(0, 160);
    if (company.length < 2) return bad('Please enter your company name.');
    if (contact.length < 2) return bad('Please enter your name.');
    if (!/^[6-9]\d{9}$/.test(digits)) return bad('Please enter a 10-digit mobile number.');
    if (!/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]{2,}$/.test(email)) return bad('Please enter a proper email address.');
    const pc = b.project_count === undefined || b.project_count === null || b.project_count === '' ? null : Number(b.project_count);
    if (pc !== null && (!Number.isInteger(pc) || pc < 0 || pc > 1000)) return bad('Number of projects: a whole number.');
    const token = String(b.token || '');
    let human = false;
    if (env.TURNSTILE_MOCK) human = token === 'ok-token';
    else if (token) {
      const r = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ secret: env.TURNSTILE_SECRET, response: token, remoteip: ip }) });
      human = !!((await r.json().catch(() => ({}))).success);
    }
    if (!human) return bad('We could not confirm you are a person. Please tick the check box and try again.', 403);
    const db = platformDb(env) || env.DB, at = now19();
    const city = String(b.city || '').trim().slice(0, 60), message = String(b.message || '').trim().slice(0, 1000);
    await db.prepare('INSERT INTO platform_trial_requests (company_name, contact_name, phone, email, city, project_count, message, consent_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(company, contact, '+91' + digits, email, city || null, pc, message || null, at, at).run();
    // tell the operator: a bell notification, and an email when the main company's email works
    const ops = (await db.prepare("SELECT id, email FROM users WHERE role = 'owner' AND is_primary_owner = 1 AND active = 1 AND deleted_at IS NULL").all()).results || [];
    if (ops.length) {
      await db.batch(ops.map((o) => db.prepare('INSERT INTO notifications (user_id, title, body, link, created_at) VALUES (?, ?, ?, ?, ?)').bind(o.id, `Trial request: ${company.slice(0, 60)}`, `${contact} wants to try NirmaanCRM. Open Companies to reply.`, 'platform', at)));
      const esc = (v) => String(v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
      try { await sendMail(env, ops.map((o) => o.email), `NirmaanCRM trial request: ${company}`, `<p><b>${esc(company)}</b>${city ? ' (' + esc(city) + ')' : ''} would like to try NirmaanCRM.</p><p>${esc(contact)} · +91${digits} · ${esc(email)}${pc !== null ? ' · ' + pc + ' projects' : ''}</p>${message ? `<p>${esc(message)}</p>` : ''}<p>Open Admin &gt; Companies to mark it handled.</p>`, { template: 'trial_request' }); } catch (e) { /* the bell notification is enough */ }
    }
    return json({ ok: true, data: { received: true } });
  });

  router.get('/api/platform/trials', (req, env) => guard(req, env, 'V', async (req, env) => {
    const db = platformDb(env) || env.DB;
    const r = await db.prepare("SELECT id, company_name, contact_name, phone, email, city, project_count, message, status, handled_at, created_at FROM platform_trial_requests ORDER BY CASE status WHEN 'new' THEN 0 WHEN 'contacted' THEN 1 ELSE 2 END, created_at DESC LIMIT 50").all();
    return json({ ok: true, data: { requests: r.results || [] } });
  }));

  router.post('/api/platform/trials/:id', (req, env) => guard(req, env, 'E', async (req, env) => {
    const db = platformDb(env) || env.DB;
    const body = await req.json().catch(() => ({}));
    const status = String(body.status || '');
    if (!['new', 'contacted', 'added', 'declined'].includes(status)) return json({ ok: false, error: 'Choose contacted, added or declined.' }, 400);
    const row = await db.prepare('SELECT id, company_name FROM platform_trial_requests WHERE id = ?').bind(Number(req.params.id) || 0).first();
    if (!row) return json({ ok: false, error: 'No such request.' }, 404);
    await db.prepare('UPDATE platform_trial_requests SET status = ?, handled_by = ?, handled_at = ? WHERE id = ?').bind(status, req.user.user_id, now19(), row.id).run();
    await audit(env, req.user.user_id, 'platform_trial', 'platform_trial_requests', row.id, `Trial request from ${row.company_name}: ${status}`);
    return json({ ok: true, data: { id: row.id, status } });
  }));

  // Add a company: the operator fills in the form; GitHub creates the database, adds the company to the settings
  // file, runs the checks, merges and deploys (.github/workflows/add-company.yml). Takes about 15 minutes.
  router.get('/api/platform/company-requests', (req, env) => guard(req, env, 'V', async (req, env) => {
    const db = platformDb(env);
    if (!db) return json({ ok: true, data: { requests: [], can_add: false, key_set: !!ghToken(env) } });
    const live = new Set(companies(env).map((t) => t.slug));
    let rows = (await db.prepare('SELECT id, slug, name, host, city, owner_email, status, error, created_at, updated_at FROM platform_company_requests ORDER BY id DESC LIMIT 20').all()).results || [];
    // a company now in the company list is live; a request GitHub gave up on is failed (one look at GitHub, only while one is waiting)
    const waiting = rows.filter((r) => r.status === 'sent');
    const done = waiting.filter((r) => live.has(r.slug));
    let failed = [];
    if (waiting.length > done.length && ghToken(env) && !ghMock(env)) {
      try {
        const res = await fetch(`${GH_API}/repos/${ghRepo(env)}/actions/workflows/add-company.yml/runs?per_page=20`, { headers: ghHeaders(env) });
        if (res.ok) {
          const runs = (await res.json()).workflow_runs || [];
          failed = waiting.filter((r) => !live.has(r.slug) && runs.some((x) => x.display_title === `Add company ${r.slug}` && x.status === 'completed' && x.conclusion !== 'success'));
        }
      } catch (e) { /* GitHub unreachable: look again next time */ }
    }
    const at = now19(); const ups = [];
    for (const r of done) { r.status = 'live'; ups.push(db.prepare("UPDATE platform_company_requests SET status = 'live', updated_at = ? WHERE id = ?").bind(at, r.id)); }
    for (const r of failed) { r.status = 'failed'; r.error = 'GitHub could not finish. Open the progress page to see why.'; ups.push(db.prepare("UPDATE platform_company_requests SET status = 'failed', error = ?, updated_at = ? WHERE id = ?").bind(r.error, at, r.id)); }
    if (ups.length) await db.batch(ups);
    const progress = `https://github.com/${ghRepo(env)}/actions/workflows/add-company.yml`;
    return json({ ok: true, data: { requests: rows, can_add: true, key_set: !!ghToken(env), progress_url: progress } });
  }));

  router.post('/api/platform/companies', (req, env) => guard(req, env, 'C', async (req, env) => {
    const db = platformDb(env);
    if (!db) return json({ ok: false, error: 'Adding companies works only on the main address.' }, 400);
    if (!ghToken(env)) return json({ ok: false, error: 'The GitHub key is not set yet (GITHUB_DISPATCH_TOKEN). See docs/MULTI_COMPANY.md, "Adding a company from the CRM".', code: 'no_key' }, 503);
    const b = await req.json().catch(() => ({}));
    if (b.paid_plan !== true) return json({ ok: false, error: 'Tick "Cloudflare is on Workers Paid" first: the free plan cannot run a second real company.' }, 400);
    const c = checkNewCompany(b, companies(env));
    if (c.error) return json({ ok: false, error: c.error }, 400);
    const busy = await db.prepare("SELECT id FROM platform_company_requests WHERE (slug = ? OR host = ?) AND status = 'sent'").bind(c.slug, c.host).first();
    if (busy) return json({ ok: false, error: 'This company is already being added. Wait for it to finish.' }, 409);
    const res = ghMock(env) ? { status: 204 } : await fetch(`${GH_API}/repos/${ghRepo(env)}/actions/workflows/add-company.yml/dispatches`, {
      method: 'POST', headers: { ...ghHeaders(env), 'Content-Type': 'application/json' },
      body: JSON.stringify({ ref: 'main', inputs: { slug: c.slug, name: c.name, address: c.host, owner_email: c.email, city: c.city, paid_plan: true } }),
    }).catch(() => null);
    if (!res || res.status !== 204) {
      const why = !res ? 'GitHub could not be reached' : res.status === 401 || res.status === 403 ? 'GitHub refused the key (it may have expired or lack Actions permission)' : `GitHub answered ${res.status}`;
      return json({ ok: false, error: `${why}. Nothing was changed. Try again later.` }, 502);
    }
    const at = now19();
    const ins = await db.prepare("INSERT INTO platform_company_requests (slug, name, host, city, owner_email, status, requested_by, created_at) VALUES (?, ?, ?, ?, ?, 'sent', ?, ?)")
      .bind(c.slug, c.name, c.host, c.city || null, c.email || null, req.user.user_id, at).run();
    await audit(env, req.user.user_id, 'platform_add_company', 'platform_company_requests', ins.meta && ins.meta.last_row_id, `${c.name} (${c.host}) sent to GitHub to be added`);
    return json({ ok: true, data: { id: ins.meta && ins.meta.last_row_id, slug: c.slug, host: c.host, status: 'sent' } });
  }));
}
