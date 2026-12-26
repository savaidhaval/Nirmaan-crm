// core/mail.js — mail provider switch: smtp | brevo_api with queue + retry (§7.8)

import { sendSmtp } from './smtp.js';
import { fetchRetry } from './retry.js';
import { getSetting } from './settings.js';
import { loadTenants, tenantEnv } from './tenants.js';
import { companyControls } from './platform.js';
import { buildWorkQueue, escalationMap } from './workqueue.js';
import { collectExpiry } from '../routes/expiry.js';

// Emails that carry a secret (login code, reset link): the log keeps this note instead of the body, and a failed one is never retried (its body is gone).
const SECRET_TEMPLATES = { otp: '(login code not stored)', pwreset: '(password reset link not stored)' };

const nowStr = () => new Date().toISOString().replace('T', ' ').substring(0, 19);
export const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// opts.own: only this company's own settings (the Email settings screen); never another company's sender details.
export async function getEmailConfig(env, opts = {}) {
  const g = (k, d) => getSetting(env, k).then((v) => (v === null || v === undefined || v === '' ? d : v));
  const cfg = {
    provider: await g('email.provider', 'smtp'),
    host: await g('smtp.host', ''), port: Number(await g('smtp.port', 465)), security: await g('smtp.security', 'ssl'),
    username: await g('smtp.username', ''), password: await g('smtp.password', ''),
    fromName: await g('smtp.from_name', 'NirmaanCRM'), fromEmail: await g('smtp.from_email', ''),
    brevoKey: await g('brevo.api_key', ''),
  };
  // Multi-company phase 4: a company that has not set up its own email sends through the main company's sender,
  // under its own name, unless the operator switched that off on Admin > Companies (platform_companies.shared_mail = 0).
  if (!opts.own && !emailReady(cfg) && env.TENANT && !env.TENANT.primary && env.RAW_ENV) {
    try {
      const row = (await companyControls(env)).get(env.TENANT.slug);
      if (!row || row.shared_mail == null || Number(row.shared_mail) !== 0) {
        const all = loadTenants(env.RAW_ENV);
        const main = all ? await getEmailConfig(tenantEnv(env.RAW_ENV, all.primary)) : null;
        if (main && emailReady(main)) return { ...main, fromName: env.TENANT.name, shared: true };
      }
    } catch (e) { /* keep the company's own (empty) settings: the send fails with the plain "not set up" message */ }
  }
  return cfg;
}

// Can this configuration send at all? (the same checks sendViaSmtp / sendViaBrevo make)
export function emailReady(cfg) {
  if (!cfg) return false;
  if (cfg.provider === 'brevo_api') return !!(cfg.brevoKey && cfg.fromEmail);
  return !!(cfg.host && cfg.username && cfg.password && cfg.fromEmail);
}

// Queue + send. Pass { logId } to retry an existing log row instead of creating a new one.
// `to` may be one address or a list: a list goes out as one message with several recipients, so a daily
// report to the whole management team stays at two database statements however many people receive it.
export async function sendMail(env, to, subject, html, opts = {}) {
  const tos = (Array.isArray(to) ? to : String(to || '').split(',')).map((a) => String(a || '').trim()).filter(Boolean);
  if (!tos.length) return { sent: false, error: 'No recipient.', logId: null };
  const toEmail = tos.join(', ');
  const cfg = opts.cfg || await getEmailConfig(env); // callers sending many mails read the settings once and pass them in
  let logId = opts.logId;
  if (!logId) {
    const r = await env.DB.prepare(`INSERT INTO email_log (to_email, subject, body_html, status, provider, template, created_at) VALUES (?, ?, ?, 'queued', ?, ?, ?)`)
      .bind(toEmail, subject, SECRET_TEMPLATES[opts.template] || html, cfg.provider, opts.template || null, nowStr()).run();
    logId = r.meta.last_row_id;
  }
  try {
    // Test mode (MAIL_MOCK is set only in .dev.vars / CI, never in production): nothing is sent; an address containing "fail" is refused.
    if (env.MAIL_MOCK) { if (tos.some((a) => /fail/i.test(a))) throw new Error('Mock mail server refused this address.'); }
    else if (cfg.provider === 'brevo_api') await sendViaBrevo(cfg, tos, subject, html);
    else await sendViaSmtp(cfg, tos, subject, html, opts.attachments || []);
    await env.DB.prepare(`UPDATE email_log SET status = 'sent', error = NULL, sent_at = ?, attempts = attempts + 1 WHERE id = ?`).bind(nowStr(), logId).run();
    return { sent: true, error: null, logId };
  } catch (e) {
    const msg = String(e.message || e).slice(0, 400);
    await env.DB.prepare(`UPDATE email_log SET status = 'failed', error = ?, attempts = attempts + ?, next_attempt_at = datetime('now', '+' || (CASE WHEN attempts = 0 THEN 40 ELSE 170 END + ?) || ' minutes') WHERE id = ?`).bind(msg, SECRET_TEMPLATES[opts.template] ? 3 : 1, Math.floor(Math.random() * 15), logId).run();
    return { sent: false, error: msg, logId };
  }
}

async function sendViaSmtp(cfg, to, subject, html, attachments) {
  if (!cfg.host || !cfg.username || !cfg.password || !cfg.fromEmail) throw new Error('Email is not set up yet. Go to More → Email settings.');
  return sendSmtp(cfg, { fromName: cfg.fromName, fromEmail: cfg.fromEmail, to, subject, html, attachments });
}

async function sendViaBrevo(cfg, to, subject, html) {
  if (!cfg.brevoKey || !cfg.fromEmail) throw new Error('Brevo API key and sender address are not set. Go to More → Email settings.');
  const res = await fetchRetry('https://api.brevo.com/v3/smtp/email', {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json', 'api-key': cfg.brevoKey },
    body: JSON.stringify({ sender: { name: cfg.fromName || 'NirmaanCRM', email: cfg.fromEmail }, to: to.map((email) => ({ email })), subject, htmlContent: html }),
  }, { tries: 2 });   // repeated only when Brevo says it did not take the message (429 or 503), so nobody gets it twice
  if (!res.ok) throw new Error(`Brevo rejected the message (${res.status}).`);
}

// Hourly: retry failed emails (max 3 attempts). The first retry comes about an hour later, the second about three hours after
// that, so a mail server that is down for the morning is not knocked on every hour. dueOnly false: a manual retry (POST /api/email/retry).
export async function retryFailedEmails(env, { dueOnly = false } = {}) {
  // An email whose send was cut off half-way (the Worker was stopped) stays "queued" for ever: after an hour it counts as failed.
  if (dueOnly) await env.DB.prepare("UPDATE email_log SET status = 'failed', attempts = attempts + 1, error = 'The sending was cut off.' WHERE status = 'queued' AND created_at BETWEEN datetime('now', '-1 day') AND datetime('now', '-1 hour') AND COALESCE(template, '') NOT IN ('otp', 'pwreset')").run();
  const rows = await env.DB.prepare(`SELECT id, to_email, subject, body_html FROM email_log WHERE status = 'failed' AND attempts < 3${dueOnly ? " AND (next_attempt_at IS NULL OR next_attempt_at <= datetime('now'))" : ''} ORDER BY created_at ASC LIMIT 20`).all();
  for (const row of rows.results) {
    await sendMail(env, row.to_email, row.subject, row.body_html || '', { logId: row.id });
  }
}

// Build the morning report once for every recipient: the per-project summary plus the oldest ten open items.
export async function buildDigest(env, projects, queue) {
  const ist = new Date(Date.now() + 19800000);
  const dateStr = `${String(ist.getUTCDate()).padStart(2, '0')}/${String(ist.getUTCMonth() + 1).padStart(2, '0')}/${ist.getUTCFullYear()}`;
  const yStr = new Date(ist.getTime() - 86400000).toISOString().substring(0, 10);
  let html = `<h1 style="font-size:20px">NirmaanCRM — Morning report, ${dateStr}</h1>`;
  if (!projects.length) html += '<p>No active projects yet.</p>';
  // One grouped statement per kind of fact (not five per project), so the morning run stays far inside the 50-statement cap however many projects there are.
  const [dprR, msR, aprR, snagR, poR] = projects.length ? await env.DB.batch([
    env.DB.prepare('SELECT project_id, work_summary, labour_count FROM site_dprs WHERE report_date = ? AND deleted_at IS NULL ORDER BY id').bind(yStr),
    env.DB.prepare("SELECT project_id, name FROM site_milestones WHERE status = 'done' AND date(actual_date) >= date('now', '-7 days') AND deleted_at IS NULL ORDER BY id"),
    env.DB.prepare("SELECT project_id, COUNT(*) AS n FROM apr_items WHERE deleted_at IS NULL AND valid_till IS NOT NULL AND date(valid_till) <= date('now', '+30 days') GROUP BY project_id"),
    env.DB.prepare("SELECT project_id, COUNT(*) AS n FROM site_snags WHERE deleted_at IS NULL AND severity = 'high' AND status != 'verified' GROUP BY project_id"),
    env.DB.prepare("SELECT project_id, COUNT(*) AS n FROM pro_pos WHERE deleted_at IS NULL AND status = 'pending_approval' GROUP BY project_id"),
  ]) : [{ results: [] }, { results: [] }, { results: [] }, { results: [] }, { results: [] }];
  const firstBy = (rows) => { const m = new Map(); for (const r of rows) if (!m.has(r.project_id)) m.set(r.project_id, r); return m; };
  const dprBy = firstBy(dprR.results), aprBy = firstBy(aprR.results), snagBy = firstBy(snagR.results), poBy = firstBy(poR.results);
  const msBy = new Map(); for (const r of msR.results) { if (!msBy.has(r.project_id)) msBy.set(r.project_id, []); msBy.get(r.project_id).push(r); }
  const oldest = (queue || []).slice(0, 10);
  if (oldest.length) {
    const nameBy = new Map(projects.map((p) => [p.id, p.name]));
    const escMap = await escalationMap(env);
    html += `<h2 style="font-size:17px;margin-top:18px">Oldest open work</h2><ol>`;
    for (const t of oldest) {
      const e = t.age_days != null && t.age_days >= escMap.after_days ? escMap.by_group[t.group_key] : null;
      html += `<li>${esc(nameBy.get(t.project_id) || '')} — ${esc(t.group)}: ${esc(t.title)}${t.age_days != null ? ` (${t.age_days} day${t.age_days === 1 ? '' : 's'})` : ''}${t.due ? ` · due ${esc(t.due)}` : ''}${e ? ` · escalate to ${esc(e.name)}` : ''}</li>`;
    }
    html += '</ol>';
  }
  // Expiry calendar: licences, registrations and warranties due in the month ahead. Approval items are
  // already counted per project below, so they are left out here to avoid saying it twice.
  const expiring = (await collectExpiry(env, { ids: projects.map((p) => p.id), horizon: 30, can: () => true }))
    .filter((x) => x.type !== 'approval').slice(0, 8);
  if (expiring.length) {
    html += `<h2 style="font-size:17px;margin-top:18px">Expiring in the next 30 days</h2><ul>`;
    for (const x of expiring) {
      const when = x.days < 0 ? `expired ${-x.days} day${x.days === -1 ? '' : 's'} ago` : `in ${x.days} day${x.days === 1 ? '' : 's'}`;
      html += `<li>${esc(x.title)}${x.party ? ` — ${esc(x.party)}` : ''}${x.project ? ` · ${esc(x.project)}` : ''} · ${when}</li>`;
    }
    html += '</ul>';
  }
  for (const p of projects) {
    html += `<h2 style="font-size:17px;margin-top:18px">${esc(p.name)}</h2><ul>`;
    const dpr = dprBy.get(p.id);
    html += dpr ? `<li>Yesterday: ${esc(dpr.work_summary)} (labour: ${esc(dpr.labour_count ?? '—')})</li>` : '<li style="color:#b91c1c"><b>No site report was filed yesterday.</b></li>';
    const ms = msBy.get(p.id) || [];
    if (ms.length) html += `<li>Milestones done this week: ${ms.map((m) => esc(m.name)).join(', ')}</li>`;
    const apr = aprBy.get(p.id); if (apr && Number(apr.n)) html += `<li>Approvals expiring within 30 days: <b>${apr.n}</b></li>`;
    const snag = snagBy.get(p.id); if (snag && Number(snag.n)) html += `<li>Open high-severity snags: <b>${snag.n}</b></li>`;
    const po = poBy.get(p.id); if (po && Number(po.n)) html += `<li>Purchase orders waiting for approval: <b>${po.n}</b></li>`;
    html += '</ul>';
  }
  const od = await env.DB.prepare("SELECT COUNT(*) AS n, COALESCE(SUM(amount_paise + COALESCE(gst_paise,0) - settled_paise), 0) AS t FROM sal_demands WHERE status NOT IN ('paid','cancelled','scheduled') AND due_date < date('now')").first();
  if (Number(od.n)) html += `<p><b>Overdue customer payments:</b> ${od.n} demand(s), ₹${(Number(od.t) / 100).toLocaleString('en-IN')}</p>`;
  const base = env.EXTERNAL_URL || '';
  if (base) html += `<p><a href="${esc(base)}">Open NirmaanCRM</a></p>`;
  return { subject: `NirmaanCRM — Morning report, ${dateStr}`, html };
}

export async function sendDigest(env, recipientEmail) {
  const projects = (await env.DB.prepare('SELECT * FROM projects WHERE deleted_at IS NULL AND status != \'completed\' ORDER BY name').all()).results;
  const queue = await buildWorkQueue(env, { role: 'owner', user_id: 0 }, projects.map((p) => p.id), 0, 0);
  const { subject, html } = await buildDigest(env, projects, queue);
  return sendMail(env, recipientEmail, subject, html, { template: 'digest' });
}

// 19:00 IST: tell PMs/Owners which active projects have no report today.
export async function notifyMissingDprs(env) {
  const today = new Date(Date.now() + 19800000).toISOString().substring(0, 10);
  const missing = await env.DB.prepare(`SELECT p.id, p.name FROM projects p WHERE p.deleted_at IS NULL AND p.status NOT IN ('completed', 'on_hold')
    AND NOT EXISTS (SELECT 1 FROM site_dprs d WHERE d.project_id = p.id AND d.report_date = ? AND d.deleted_at IS NULL)`).bind(today).all();
  if (!missing.results.length) return 0;
  // One statement for every project and every Owner / PM (it was one per project per person: 112 at 110 projects, over the free-plan 50).
  const list = JSON.stringify(missing.results.map((m) => ({ name: m.name })));
  await env.DB.prepare(`INSERT INTO notifications (user_id, title, body, link, created_at)
    SELECT u.id, 'No site report yet: ' || json_extract(m.value, '$.name'), 'Nobody has filed today''s work report.', 'site', ?2
    FROM json_each(?1) m CROSS JOIN users u WHERE u.active = 1 AND u.deleted_at IS NULL AND u.role IN ('owner', 'pm')
    ORDER BY m.key, u.id`).bind(list, nowStr()).run();
  return missing.results.length;
}
