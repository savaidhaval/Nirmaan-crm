// tests/tidy.mjs: Owner-only "Clear audit log", "Clear recent emails" and "Delete project" with the typed name (Dec 2026).
// Clearing hides older rows from the screen only: the rows stay (audit_log is append-only), and every clear is audited.
const BASE = process.env.BASE || 'http://localhost:8787';
let pass = 0, fail = 0;
const ok = (n, c, x = '') => { c ? pass++ : fail++; console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${c ? '' : '  ' + x}`); };
class C { constructor() { this.cookie = ''; }
  async call(m, p, b) { const h = { 'X-NirmaanCRM': '1' }; if (this.cookie) h.cookie = this.cookie; let body = b; if (b) { h['Content-Type'] = 'application/json'; body = JSON.stringify(b); }
    const r = await fetch(BASE + p, { method: m, headers: h, body, redirect: 'manual' }); const sc = r.headers.get('set-cookie'); if (sc) this.cookie = sc.split(';')[0]; let d = null; try { d = await r.json(); } catch (e) { /* */ }
    return { status: r.status, data: d && d.data, err: d && d.error, n: Number(r.headers.get('X-Query-Count') || 0) }; } }
const run = Date.now().toString(36);
const o = new C(); await o.call('POST', '/api/auth/login', { email: process.env.OWNER_EMAIL, password: process.env.OWNER_PASSWORD });

// a PM (not the Owner) may not clear anything
const em = `td-pm-${run}@test.local`;
const nu = await o.call('POST', '/api/users', { name: 'td pm', email: em, role: 'pm', projects: [] });
const pm = new C(); await pm.call('POST', '/api/auth/login', { email: em, password: nu.data && nu.data.temporaryPassword });
await pm.call('POST', '/api/auth/change-password', { currentPassword: nu.data && nu.data.temporaryPassword, newPassword: 'TdStrongPass-' + run });
await pm.call('POST', '/api/auth/login', { email: em, password: 'TdStrongPass-' + run });
ok('a PM cannot clear the audit log', (await pm.call('POST', '/api/audit/clear', { keep_days: 0 })).status === 403);
ok('a PM cannot clear recent emails', (await pm.call('POST', '/api/email/log/clear', { keep_days: 0 })).status === 403);
ok('a request without the CRM header is refused', (await fetch(BASE + '/api/audit/clear', { method: 'POST', headers: { cookie: o.cookie, 'Content-Type': 'application/json' }, body: '{"keep_days":0}' })).status === 403);
ok('an odd "keep" value is refused', (await o.call('POST', '/api/audit/clear', { keep_days: 3 })).status === 400);

// ---------- audit log ----------
const before = (await o.call('GET', '/api/audit?limit=200')).data.audit;
ok('there are audit entries to clear', before.length > 1, String(before.length));
const keep30 = await o.call('POST', '/api/audit/clear', { keep_days: 30 });
ok('keeping 30 days clears nothing new (all entries are from this run)', keep30.status === 200 && keep30.data.cleared === 0, JSON.stringify(keep30));
const cl = await o.call('POST', '/api/audit/clear', { keep_days: 0 });
ok('the Owner clears the audit log', cl.status === 200 && cl.data.cleared >= before.length - 1, JSON.stringify(cl));
ok('clearing uses at most 4 database statements', cl.n > 0 && cl.n <= 4, String(cl.n));
const after = (await o.call('GET', '/api/audit')).data.audit;
ok('the list now starts at the clear itself', after.length >= 1 && after.length < before.length && after.some((a) => a.action === 'clear' && /Cleared \d+ audit entries/.test(a.summary)), JSON.stringify(after.slice(0, 3)));
ok('older entries are no longer listed', !after.some((a) => a.id === before[before.length - 1].id));
const shown = (await o.call('GET', '/api/audit?show_cleared=1&limit=200')).data.audit;
ok('"Show cleared" brings them back for the Owner (nothing was deleted)', shown.some((a) => a.id === before[0].id) && !after.some((a) => a.id === before[0].id));
ok('the audit list still uses at most 3 statements', (await o.call('GET', '/api/audit')).n <= 3);

// ---------- recent emails ----------
await o.call('POST', '/api/email/test');
const eb = (await o.call('GET', '/api/email/log')).data.emails;
const ec = await o.call('POST', '/api/email/log/clear', { keep_days: 0 });
ok('the Owner clears recent emails', ec.status === 200 && ec.data.cleared === eb.length, `${JSON.stringify(ec)} had ${eb.length}`);
const ea = (await o.call('GET', '/api/email/log')).data.emails;
ok('recent emails is empty after clearing', ea.length === 0, String(ea.length));
ok('"Show cleared" lists them again', (await o.call('GET', '/api/email/log?show_cleared=1')).data.emails.length >= Math.min(eb.length, 50) && eb.length > 0);
ok('a PM\'s "Show cleared" is ignored', ((await pm.call('GET', '/api/email/log?show_cleared=1')).data?.emails || []).length === 0);
ok('the email clear is in the audit log', (await o.call('GET', '/api/audit?action=clear&entity=email_log')).data.audit.length >= 1);

// ---------- delete project ----------
const name = 'Tidy Delete ' + run;
const pid = (await o.call('POST', '/api/projects', { name, code: ('TD' + run).toUpperCase().slice(0, 12), type: 'new_build' })).data.id;
ok('a PM cannot delete a project', (await pm.call('DELETE', `/api/projects/${pid}`, { confirm_name: name })).status === 403);
ok('no typed name, no delete', (await o.call('DELETE', `/api/projects/${pid}`)).status === 400);
ok('wrong typed name, no delete', (await o.call('DELETE', `/api/projects/${pid}`, { confirm_name: 'Tidy' })).status === 400);
const dd = await o.call('DELETE', `/api/projects/${pid}`, { confirm_name: name.toLowerCase() });
ok('the Owner deletes an empty project with its name typed', dd.status === 200, `${dd.status} ${dd.err}`);
ok('the deleted project is gone from the list', !((await o.call('GET', '/api/projects')).data.projects || []).some((p) => p.id === pid));
ok('the delete is audited with the project name', (await o.call('GET', '/api/audit?action=delete&entity=projects')).data.audit.some((a) => a.entity_id === pid && a.summary.includes(name)));
// an archived project can be deleted from the Archived list
const name2 = 'Tidy Archived ' + run;
const pid2 = (await o.call('POST', '/api/projects', { name: name2, code: ('TA' + run).toUpperCase().slice(0, 12), type: 'new_build' })).data.id;
await o.call('POST', `/api/projects/${pid2}/archive`);
const d2 = await o.call('DELETE', `/api/projects/${pid2}`, { confirm_name: name2 });
ok('an archived project can be deleted', d2.status === 200, `${d2.status} ${d2.err}`);
// a project with a booking must be archived instead, with a plain reason
const name3 = 'Tidy Booked ' + run;
const pid3 = (await o.call('POST', '/api/projects', { name: name3, code: ('TB' + run).toUpperCase().slice(0, 12), type: 'new_build', rera_no: 'P518000TEST' })).data.id;
const unit = (await o.call('POST', '/api/sales/inventory', { project_id: pid3, wing: 'A', floor: 1, unit_no: '1' + run.slice(-3), price_paise: 10000000, rera_carpet_sqft: 500 })).data?.id;
const lead = (await o.call('POST', '/api/sales/leads', { project_id: pid3, name: 'Td Buyer', phone: '+9198' + String(Date.now()).slice(-8), source: 'walk_in' })).data?.id;
const bk = await o.call('POST', '/api/sales/bookings', { unit_id: unit, lead_id: lead, customer_name: 'Td Buyer', phone: '93' + String(Date.now()).slice(-8), token_paise: 100000 });
if (bk.status === 200) {
  const d3 = await o.call('DELETE', `/api/projects/${pid3}`, { confirm_name: name3 });
  ok('a project with a booking cannot be deleted and the reason says Archive', d3.status === 409 && /Archive/.test(d3.err), `${d3.status} ${d3.err}`);
} else console.log(`SKIP  booking not created in this setup (${bk.status} ${bk.err})`);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
