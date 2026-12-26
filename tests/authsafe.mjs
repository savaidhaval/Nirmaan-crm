// tests/authsafe.mjs — sign-in, sessions, uploads and browser protections (production readiness, section 3).
// Needs BASE/OWNER_EMAIL/OWNER_PASSWORD like the other suites, and the local database (D1_PERSIST_TO when it is not the default).
import { execSync } from 'node:child_process';
import { toHttps } from '../src/core/shield.js';
const BASE = process.env.BASE || 'http://localhost:8787';
const persist = process.env.D1_PERSIST_TO ? `--persist-to ${process.env.D1_PERSIST_TO}` : '';
const sql = (cmd) => { const j = JSON.parse(execSync(`npx wrangler d1 execute nirmaan-db --local ${persist} --json --command "${cmd}"`, { stdio: 'pipe' }).toString()); return (Array.isArray(j) ? j[0] : j).results || []; };
let pass = 0, fail = 0;
const ok = (n, c, x = '') => { c ? pass++ : fail++; console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${c ? '' : '  ' + x}`); };
class C {
  constructor() { this.cookie = ''; }
  async call(m, p, b, extra = {}, keep = true) {
    const h = { 'X-NirmaanCRM': '1', ...extra }; if (h['X-NirmaanCRM'] === '') delete h['X-NirmaanCRM'];
    if (this.cookie) h.cookie = this.cookie;
    const form = b instanceof FormData; if (b && !form) h['Content-Type'] = 'application/json';
    const res = await fetch(BASE + p, { method: m, headers: h, body: b ? (form ? b : JSON.stringify(b)) : undefined, redirect: 'manual' });
    const sc = res.headers.get('set-cookie'); const set = sc ? sc.split(';')[0] : ''; if (set && keep) this.cookie = set;
    const text = await res.text(); let j = {}; try { j = JSON.parse(text); } catch (e) { /* not JSON */ }
    return { status: res.status, h: res.headers, set, sc, text, ...j };
  }
}
const run = Date.now().toString(36);
const o = new C();
const login = (c, email, password, extra) => c.call('POST', '/api/auth/login', { email, password }, extra);
const first = await login(o, process.env.OWNER_EMAIL, process.env.OWNER_PASSWORD);
ok('the Owner signs in', first.status === 200, first.text.slice(0, 120));
ok('the cookie is locked to this address, hidden from scripts, https only, not sent with other sites\' forms', /^__Host-nirmaan_session=/.test(first.sc) && /HttpOnly/.test(first.sc) && /Secure/.test(first.sc) && /SameSite=Lax/.test(first.sc) && !/Domain=/i.test(first.sc), 'attributes differ');
const mk = async (tag, role = 'site') => { const email = `${tag}-${run}@test.local`; const r = await o.call('POST', '/api/users', { name: tag + ' ' + run, email, role, projects: [] }); return { email, id: r.data.id, temp: r.data.temporaryPassword }; };

// ---------- the sign-in fault: many people at the same moment ----------
const a = await mk('safea');
const many = await Promise.all(Array.from({ length: 5 }, () => login(new C(), a.email, a.temp)));
ok('five sign-ins at the same moment all work', many.every((r) => r.status === 200), many.map((r) => r.status).join());
const wrong = await Promise.all(Array.from({ length: 12 }, () => login(new C(), `nobody-${run}@test.local`, 'wrong-password')));
ok('twelve wrong tries at once: exactly five are checked, the rest are told to wait', wrong.filter((r) => r.status === 401).length === 5 && wrong.filter((r) => r.status === 429).length === 7, wrong.map((r) => r.status).join());
ok('no answer shows a database message', ![...many, ...wrong].some((r) => /UNIQUE|SQLITE|D1_|constraint/i.test(r.text)));
sql(`INSERT INTO rate_limits (key, window_start, hits) VALUES ('day-${run}', datetime('now','-20 hours'), 7)`);
await login(new C(), `nobody2-${run}@test.local`, 'x');
ok('a short limit does not wipe the counter of a one-day limit', sql(`SELECT hits FROM rate_limits WHERE key='day-${run}'`).length === 1);

// ---------- what a stranger can learn ----------
const off = await mk('safeoff'); await o.call('POST', `/api/users/${off.id}/deactivate`);
const w1 = await login(new C(), off.email, 'wrong-password'), w2 = await login(new C(), `ghost-${run}@test.local`, 'wrong-password');
ok('a switched-off account and an unknown email get the same answer', w1.status === w2.status && w1.error === w2.error, `${w1.error} / ${w2.error}`);
ok('capital letters and spaces in the email do not matter', (await login(new C(), '  ' + a.email.toUpperCase() + ' ', a.temp)).status === 200);
ok('an email that is not text is refused, not a crash', [400, 401].includes((await login(new C(), { x: 1 }, ['y'])).status));

// ---------- calls from another website ----------
const u = new C(); await login(u, a.email, a.temp);
ok('signing in without the CRM header is refused', (await login(new C(), a.email, a.temp, { 'X-NirmaanCRM': '' })).status === 403);
ok('signing out without the CRM header is refused', (await u.call('POST', '/api/auth/logout', null, { 'X-NirmaanCRM': '' })).status === 403 && (await u.call('GET', '/api/auth/me')).status === 200);
ok('a call the browser marks as coming from another site is refused', (await u.call('POST', '/api/auth/logout', null, { 'Sec-Fetch-Site': 'cross-site' })).status === 403);
ok('also from another address under the same domain', (await u.call('POST', '/api/auth/logout', null, { 'Sec-Fetch-Site': 'same-site' })).status === 403);
ok('the CRM\'s own pages work', (await u.call('POST', '/api/auth/change-password', { currentPassword: 'no', newPassword: 'LongEnough-1' }, { 'Sec-Fetch-Site': 'same-origin' })).status === 400);
ok('the public forms are not blocked by the header rule', (await new C().call('POST', '/api/public/enquiry', { name: '' }, { 'X-NirmaanCRM': '' })).error !== 'Invalid request.');

// ---------- changing the password ----------
const other = new C(); await login(other, a.email, a.temp);
ok('the same password again is refused', (await u.call('POST', '/api/auth/change-password', { currentPassword: a.temp, newPassword: a.temp })).status === 400);
const before = u.cookie; const strong = 'SafePass-' + run;
ok('the password is changed', (await u.call('POST', '/api/auth/change-password', { currentPassword: a.temp, newPassword: strong })).status === 200);
ok('this device gets a new cookie and stays signed in', u.cookie !== before && (await u.call('GET', '/api/auth/me')).status === 200);
ok('the other device is signed out', (await other.call('GET', '/api/auth/me')).status === 401);
const stale = new C(); stale.cookie = before;
ok('the cookie from before the change no longer works', (await stale.call('GET', '/api/auth/me')).status === 401);
ok('the change is in the audit log', sql(`SELECT 1 AS x FROM audit_log WHERE action='password_change' AND entity_id=${a.id}`).length === 1);
const guess = await Promise.all(Array.from({ length: 12 }, () => u.call('POST', '/api/auth/change-password', { currentPassword: 'guess', newPassword: 'LongEnough-1' })));
ok('guessing the current password is stopped after ten tries', guess.filter((r) => r.status === 429).length === 2, guess.map((r) => r.status).join());

// ---------- a fresh cookie once a day ----------
const age = (h) => sql(`UPDATE sessions SET created_at=datetime('now','-${h} hours'), rotated_at=NULL WHERE user_id=${a.id}`);
const back = (s) => sql(`UPDATE sessions SET rotated_at=datetime('now','-${s} seconds') WHERE user_id=${a.id}`);
ok('a young cookie is left alone', !(await u.call('GET', '/api/auth/me')).set);
age(30);
const oldCookie = u.cookie;
const two = await Promise.all([u.call('GET', '/api/auth/me', null, {}, false), u.call('GET', '/api/auth/me', null, {}, false)]);
const fresh = two.map((r) => r.set).filter(Boolean);
ok('a day-old cookie is replaced, once, even with two tabs opening together', fresh.length === 1 && two.every((r) => r.status === 200), String(fresh.length));
ok('if that answer was lost on the way, the old cookie still works', (await u.call('GET', '/api/auth/me', null, {}, false)).status === 200);
const n = new C(); n.cookie = fresh[0];
const burst = await Promise.all(Array.from({ length: 6 }, () => n.call('GET', '/api/notifications')));
ok('six requests at once with the new cookie all work', burst.every((r) => r.status === 200), burst.map((r) => r.status).join());
const held = new C(); held.cookie = oldCookie;
ok('a request already on its way with the old cookie is still answered', (await held.call('GET', '/api/auth/me')).status === 200);
back(60);
ok('later the old cookie is dead', (await held.call('GET', '/api/auth/me')).status === 401);
ok('using it ends the session, so a stolen copy cannot live on', (await n.call('GET', '/api/auth/me')).status === 401);
ok('and it is noted in the audit log', sql(`SELECT 1 AS x FROM audit_log WHERE action='session_ended' AND user_id=${a.id}`).length === 1);
await login(u, a.email, strong);
const legacy = new C(); legacy.cookie = u.cookie.replace('__Host-', '');
const up = await legacy.call('GET', '/api/auth/me');
ok('people signed in before this change stay signed in and get the new cookie', up.status === 200 && /^__Host-/.test(up.set), up.set.slice(0, 22));
ok('no cookie value is stored in the database', !JSON.stringify(sql('SELECT id, next_id, prev_id FROM sessions')).includes(legacy.cookie.split('=')[1]));

// ---------- uploads ----------
const pid = (await o.call('POST', '/api/projects', { name: 'zz-safe ' + run, code: 'SF' + run.toUpperCase().slice(-6) })).data.id;
const send = (bytes, type, name) => { const fd = new FormData(); fd.append('file', new Blob([bytes], { type }), name); fd.append('title', 't ' + run); fd.append('project_id', String(pid)); return o.call('POST', '/api/files/upload', fd); };
const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const zip = (parts) => Buffer.concat([Buffer.from([0x50, 0x4b, 3, 4]), Buffer.from(parts.join('\n'))]);
ok('a real PDF is accepted', (await send('%PDF-1.4 ok', 'application/pdf', 'plan.pdf')).status === 200);
ok('a program renamed to PDF is refused', (await send(new Uint8Array([0x4d, 0x5a, 0x90, 0]), 'application/pdf', 'plan.pdf')).status === 400);
ok('a file named .pdf.exe is refused', (await send('%PDF-1.4', 'application/pdf', 'plan.pdf.exe')).status === 400);
ok('a web page sent as text is refused', (await send('<script>1</script>', 'text/plain', 'x.html')).status === 400);
ok('an ordinary zip sent as a Word file is refused', (await send(zip(['photo.jpg']), DOCX, 'a.docx')).status === 400);
ok('a normal Word file is accepted', (await send(zip(['[Content_Types].xml', 'word/document.xml']), DOCX, 'a.docx')).status === 200);
const macro = await send(zip(['[Content_Types].xml', 'word/vbaProject.bin']), DOCX, 'a.docx');
ok('a Word file with macros is refused with a plain reason', macro.status === 400 && /macros/.test(macro.error), macro.error);
ok('an empty file is refused', (await send('', 'text/plain', 'a.txt')).status === 400);

// ---------- typed text and rows ----------
const st = await o.call('POST', '/api/people/staff', { name: 'zz\u0000 safe\u202e ' + run, phone: '9820012345' });
const row = sql(`SELECT name FROM ppl_staff WHERE name LIKE 'zz safe%${run}' LIMIT 1`);
ok('hidden characters are taken out of names', st.status === 200 && row.length === 1, JSON.stringify(row));
const line = await o.call('POST', '/api/budget/heads', { project_id: pid, code: 'X', name: 'X', items: [{ rate_paise: 100 }, { rate_paise: 'abc' }] });
ok('a wrong amount inside a row is refused and the line is named', line.status === 400 && /^Line 2: /.test(line.error), line.error);

// ---------- headers and https ----------
const api = await new C().call('GET', '/api/health');
ok('Worker answers carry the browser protections', api.h.get('x-content-type-options') === 'nosniff' && /max-age=31536000/.test(api.h.get('strict-transport-security') || '') && /default-src 'none'/.test(api.h.get('content-security-policy') || '') && api.h.get('x-frame-options') === 'DENY');
const page = await new C().call('GET', '/'); const csp = page.h.get('content-security-policy') || '';
ok('pages allow scripts only from the CRM itself', page.status === 200 && /script-src 'self';/.test(csp) && !/script-src[^;]*unsafe/.test(csp) && /object-src 'none'/.test(csp) && /base-uri 'self'/.test(csp), csp);
ok('pages cannot be framed by other sites', /frame-ancestors 'none'/.test(csp) && page.h.get('x-frame-options') === 'DENY');
const enq = await new C().call('GET', '/enquiry');
ok('the enquiry form can still sit inside your own website', /frame-ancestors \*/.test(enq.h.get('content-security-policy') || '') && !enq.h.get('x-frame-options'));
for (const p of ['/', '/enquiry', '/api/health']) {
  const r = await new C().call('GET', p + '?a=1', null, { 'cf-ray': 'test' });
  ok(`plain http is sent on: ${p}`, r.status === 308, String(r.status));   // the local test server rewrites the address back to http
}
const to = (u, h) => toHttps(new Request(u, { headers: h }), new URL(u));
ok('to the same address on https', to('http://crm.example/enquiry?a=1', { 'cf-ray': 'x' }).headers.get('location') === 'https://crm.example/enquiry?a=1');
ok('and https itself is not redirected', to('https://crm.example/', { 'cf-ray': 'x' }) === null);
for (const [link, js] of [['/s/abc', '/s.js'], ['/c/abc', '/c.js'], ['/h/abc', '/hv.js'], ['/b/abc', '/b.js']]) {
  const html = (await new C().call('GET', link)).text, src = [...html.matchAll(/<script[^>]*src="([^"]+)"/g)].map((m) => m[1]);
  const got = await new C().call('GET', js);
  ok(`the page behind a customer link can load its script: ${link}`, src.length > 0 && src.every((x) => x.startsWith('/')) && src.includes(js) && /javascript/.test(got.h.get('content-type') || '') && !/\son[a-z]+=/i.test(html), src.join());
}
await o.call('POST', '/api/auth/logout');
ok('after signing out the session is gone', (await o.call('GET', '/api/auth/me')).status === 401);
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
