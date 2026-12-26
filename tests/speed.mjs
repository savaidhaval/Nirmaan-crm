// tests/speed.mjs — speed and "never save twice": cache rules on API answers, unchanged lists are not sent again,
// a repeated save is recognised, settings are read in one go and a changed setting works at once, long lists and the
// offline shell are wired. Needs BASE/OWNER_EMAIL/OWNER_PASSWORD like the other suites.
import { execSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
const BASE = process.env.BASE || 'http://localhost:8787';
const persist = process.env.D1_PERSIST_TO ? `--persist-to ${process.env.D1_PERSIST_TO}` : '';
const rows = (cmd) => { const j = JSON.parse(execSync(`npx wrangler d1 execute nirmaan-db --local ${persist} --json --command "${cmd}"`, { stdio: 'pipe' }).toString()); return (Array.isArray(j) ? j[0] : j).results || []; };
let pass = 0, fail = 0;
const ok = (n, c, x = '') => { c ? pass++ : fail++; console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${c ? '' : '  ' + x}`); };
class C {
  constructor() { this.cookie = ''; }
  async call(m, p, b, extra = {}) {
    const h = { 'X-NirmaanCRM': '1', ...extra };
    if (this.cookie) h.cookie = this.cookie;
    if (b) h['Content-Type'] = 'application/json';
    const res = await fetch(BASE + p, { method: m, headers: h, body: b ? JSON.stringify(b) : undefined, redirect: 'manual' });
    const sc = res.headers.get('set-cookie'); if (sc) this.cookie = sc.split(';')[0];
    const text = await res.text(); let j = {}; try { j = JSON.parse(text); } catch (e) { /* not JSON */ }
    return { status: res.status, h: res.headers, size: text.length, text, ...j };
  }
}
const run = Date.now().toString(36);
const phone = () => '9' + String(Math.floor(Math.random() * 1e9)).padStart(9, '0');
const o = new C();
await o.call('POST', '/api/auth/login', { email: process.env.OWNER_EMAIL, password: process.env.OWNER_PASSWORD });
const pid = (await o.call('POST', '/api/projects', { name: 'Speed ' + run, code: 'SPD' + run.slice(-5).toUpperCase() })).data.id;

// 1. Cache rules
const a = await o.call('GET', '/api/projects');
ok('answers are private and never stored by anything in between', /private/.test(a.h.get('cache-control')) && /no-store/.test(a.h.get('cache-control')), a.h.get('cache-control'));
ok('a list carries a fingerprint', /^W\/"[0-9a-f]{24}"$/.test(a.h.get('etag') || ''), a.h.get('etag'));
const b = await o.call('GET', '/api/projects', null, { 'If-None-Match': a.h.get('etag') });
ok('an unchanged list is answered with "unchanged" and no body', b.status === 304 && b.size === 0, `${b.status} ${b.size}`);
await o.call('POST', '/api/projects', { name: 'Speed B ' + run, code: 'SPE' + run.slice(-5).toUpperCase() });
const c = await o.call('GET', '/api/projects', null, { 'If-None-Match': a.h.get('etag') });
ok('a changed list is sent again in full', c.status === 200 && c.h.get('etag') !== a.h.get('etag') && c.text.includes('Speed B ' + run));
const out = await new C().call('GET', '/api/projects', null, { 'If-None-Match': a.h.get('etag') });
ok('someone not signed in gets 401, never "unchanged"', out.status === 401 && !out.h.get('etag'), String(out.status));

// 2. The same save sent twice
const leadBody = { name: 'Twice ' + run, phone: phone(), project_id: pid, source: 'website' };
const key = randomUUID(); const K = { 'Idempotency-Key': key };
const first = await o.call('POST', '/api/sales/leads', leadBody, K);
const second = await o.call('POST', '/api/sales/leads', leadBody, K);
ok('the first try saves', first.status === 200 && first.ok, first.text.slice(0, 200));
ok('the second try gets the first answer back', second.status === first.status && second.text === first.text && second.h.get('idempotent-replay') === '1', second.text.slice(0, 200));
const countLeads = async (name) => (await o.call('GET', `/api/sales/leads?project_id=${pid}`)).text.split(`"${name}"`).length - 1;
ok('only one lead exists', rows(`SELECT COUNT(*) n FROM sal_leads WHERE name = '${leadBody.name}'`)[0].n === 1 && await countLeads(leadBody.name) >= 1);
const both = { name: 'Race ' + run, phone: phone(), project_id: pid, source: 'website' }; const K2 = { 'Idempotency-Key': randomUUID() };
const race = await Promise.all([1, 2, 3, 4].map(() => o.call('POST', '/api/sales/leads', both, K2)));
ok('four at the same moment save one lead', rows(`SELECT COUNT(*) n FROM sal_leads WHERE name = '${both.name}'`)[0].n === 1, race.map((r) => r.status).join());
ok('the others are told it was already sent, in plain words', race.every((r) => r.status === 200 || (r.status === 409 && /already sent/.test(r.error))), race.map((r) => r.status + ' ' + r.error).join(' | '));
const K3 = { 'Idempotency-Key': randomUUID() };
const bad = await o.call('POST', '/api/sales/leads', { name: '', phone: '12', project_id: pid }, K3);
const fixed = await o.call('POST', '/api/sales/leads', { name: 'Fixed ' + run, phone: phone(), project_id: pid, source: 'website' }, K3);
ok('a refused entry can be corrected and sent again', bad.status === 400 && fixed.status === 200, `${bad.status} ${fixed.status}`);
const u = await o.call('POST', '/api/users', { name: 'Speed Tester', email: `spd-${run}@test.local`, role: 'sales', projects: [pid] }, { 'Idempotency-Key': randomUUID() });
ok('an answer holding a password is never remembered', u.ok && rows("SELECT COUNT(*) n FROM idempotency_keys WHERE route LIKE '/api/users%' OR response LIKE '%assword%'")[0].n === 0);
const s = new C(); await s.call('POST', '/api/auth/login', { email: `spd-${run}@test.local`, password: u.data.temporaryPassword });
await s.call('POST', '/api/auth/change-password', { currentPassword: u.data.temporaryPassword, newPassword: 'SpeedPass-12345' });
await s.call('POST', '/api/auth/login', { email: `spd-${run}@test.local`, password: 'SpeedPass-12345' });
const other = await s.call('POST', '/api/sales/leads', { name: 'Other ' + run, phone: phone(), project_id: pid, source: 'website' }, K);
ok("one person's key never returns another person's entry", other.status === 200 && other.text !== first.text && !other.h.get('idempotent-replay'), other.text.slice(0, 150));

// 3. Settings
const set = async (v) => o.call('POST', '/api/settings/' + SETTING, { value: v });
const SETTING = 'projects.start_gate';
const was = (await o.call('GET', '/api/settings')).data.settings;
ok('the settings screen still lists the settings', JSON.stringify(was || '').includes(SETTING));
await set('on'); const on = JSON.stringify((await o.call('GET', '/api/settings')).data); await set('off'); const off = JSON.stringify((await o.call('GET', '/api/settings')).data);
ok('a changed setting shows at once', on !== off);

// 4. What the browser is given
const file = async (p) => { const r = await fetch(BASE + p); return { h: r.headers, t: await r.text() }; };
const page = await file('/'); const css = await file('/app.css'); const ui = await file('/ui.js'); const sw = await file('/sw.js');
ok('speed.js is on the page and in the offline copy', page.t.includes('src="speed.js"') && sw.t.includes('/speed.js'));
ok('long lists draw only what is on the screen', /content-visibility:\s*auto/.test(css.t));
ok('screens share requests, and saves carry a key', ui.t.includes('readsInFlight') && ui.t.includes("'Idempotency-Key'") && ui.t.includes('aria-busy'));
ok('fonts and photos are kept by the browser', /max-age=(\d{6,})/.test((await fetch(BASE + '/img/photos/bank.webp')).headers.get('cache-control') || ''), (await fetch(BASE + '/img/photos/bank.webp')).headers.get('cache-control'));
let fp = ''; try { fp = execSync('node scripts/shell-version.mjs --check', { stdio: 'pipe' }).toString(); } catch (e) { fp = 'FAILED ' + e.stderr + e.stdout; }
ok('the app version matches the files', !fp.startsWith('FAILED'), fp);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
