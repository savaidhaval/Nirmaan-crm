// tests/kpi.mjs - Phase 3I: read-only process health (cycle times from dates already on records).
// No table, no cron, no change to money or approval rules.
const BASE = process.env.BASE || 'http://localhost:8787';
let pass = 0, fail = 0;
const ok = (n, c, x = '') => { c ? pass++ : fail++; console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${c ? '' : '  ' + x}`); };
class C { constructor() { this.cookie = ''; }
  async call(m, p, b) { const h = { 'X-NirmaanCRM': '1' }; if (this.cookie) h.cookie = this.cookie; let body = b; if (b) { h['Content-Type'] = 'application/json'; body = JSON.stringify(b); }
    const r = await fetch(BASE + p, { method: m, headers: h, body, redirect: 'manual' }); const sc = r.headers.get('set-cookie'); if (sc) this.cookie = sc.split(';')[0];
    const ct = r.headers.get('content-type') || ''; const text = await r.text(); let d = null; try { d = JSON.parse(text); } catch (e) { /* csv */ }
    return { status: r.status, data: d && d.data, err: d && d.error, ct, text }; } }
const run = Date.now().toString(36);
const o = new C(); await o.call('POST', '/api/auth/login', { email: process.env.OWNER_EMAIL, password: process.env.OWNER_PASSWORD });
let seq = 0;
const mkUser = async (role) => { const email = `zk-${role}-${++seq}-${run}@test.local`; const r = await o.call('POST', '/api/users', { name: 'zk ' + role, email, role, projects: [] }); const pw = 'ZkStrongPass-' + run; const c = new C(); await c.call('POST', '/api/auth/login', { email, password: r.data.temporaryPassword }); await c.call('POST', '/api/auth/change-password', { currentPassword: r.data.temporaryPassword, newPassword: pw }); return c; };

const projects = (await o.call('GET', '/api/projects')).data.projects || [];
ok('there is a project to report on', projects.length > 0);
const pid = projects[0].id;
const me = (await o.call('GET', '/api/auth/me')).data.user;
const DAY = 86400000;
const iso = (ms) => new Date(ms).toISOString().slice(0, 10);
const offset = 400 + Number(String(Date.now()).slice(-2));          // an old, unlikely-to-collide day
const approvedOn = iso(Date.now() - offset * DAY);
const appliedOn = iso(Date.now() - (offset + 3) * DAY);

// ---------- a real approval cycle of three days ----------
const ap = await o.call('POST', '/api/approvals', { project_id: pid, name: 'zz kpi approval ' + run, owner_user_id: me.id });
ok('an approval is created for the measurement', ap.status === 200 && ap.data.id > 0, JSON.stringify(ap));
const apId = ap.data.id;
const e1 = await o.call('POST', `/api/approvals/${apId}/event`, { event: 'applied', applied_on: appliedOn });
const e2 = await o.call('POST', `/api/approvals/${apId}/event`, { event: 'approved', approved_on: approvedOn, letter_date: approvedOn, letter_no: 'ZZ/KPI/' + run });
ok('the approval is applied for and then approved on the chosen dates', e1.status === 200 && e2.status === 200, JSON.stringify([e1, e2]));

// ---------- the report ----------
const q = `/api/reports/process-kpi?from=${approvedOn}&to=${approvedOn}&project_id=${pid}`;
const rep = await o.call('GET', q);
ok('the process health report opens for the Owner', rep.status === 200 && Array.isArray(rep.data.metrics));
ok('it reports every step in the document', rep.data.metrics.length === 16, JSON.stringify(rep.data && rep.data.metrics.map((m) => m.key)));
ok('each step carries a count, median, 90th percentile and unit', rep.data.metrics.every((m) => typeof m.count === 'number' && m.unit && 'median' in m && 'p90' in m));
ok('per-project and per-person views are returned', Array.isArray(rep.data.by_project) && rep.data.by_project.length === 16 && Array.isArray(rep.data.by_person) && rep.data.by_person.length === 16);
const cycle = rep.data.metrics.find((m) => m.key === 'approval_cycle');
ok('the measured approval took three days', cycle && cycle.count >= 1 && cycle.median === 3 && cycle.p90 >= 3, JSON.stringify(cycle));
const byProj = (rep.data.by_project.find((g) => g.key === 'approval_cycle') || { rows: [] }).rows;
ok('the project breakdown names this project', byProj.some((r) => r.project_id === pid && r.count >= 1), JSON.stringify(byProj));
const byPerson = (rep.data.by_person.find((g) => g.key === 'approval_cycle') || { rows: [] }).rows;
ok('the person breakdown attributes the step to its owner', byPerson.some((r) => r.person && r.count >= 1), JSON.stringify(byPerson));
ok('a target is shown for the approval step and the default is seven days', cycle && cycle.target === 7, JSON.stringify(cycle && cycle.target));

// ---------- guard rails ----------
const backwards = await o.call('GET', '/api/reports/process-kpi?from=2026-02-01&to=2026-01-01');
ok('a start date after the end date is refused', backwards.status === 400, JSON.stringify(backwards));
const hidden = await o.call('GET', '/api/reports/process-kpi?project_id=99999999');
ok('a project the user cannot see is refused rather than widened to all', hidden.status === 403, JSON.stringify(hidden));
const site = await mkUser('site');
ok('a site user can read the report', (await site.call('GET', '/api/reports/process-kpi')).status === 200);
const siteCsv = await site.call('GET', '/api/reports/process-kpi?format=csv');
ok('a site user cannot export the report', siteCsv.status === 403, JSON.stringify(siteCsv));
const csv = await o.call('GET', `/api/reports/process-kpi?format=csv&from=${approvedOn}&to=${approvedOn}`);
ok('the Owner can download the report as CSV', csv.status === 200 && /text\/csv/.test(csv.ct), csv.ct);
ok('the CSV has a header and the approval row', /Metric,Unit,Count,Median/.test(csv.text) && /Approval applied to approved/.test(csv.text), csv.text.slice(0, 200));

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
