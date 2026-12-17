// tests/pwreset.mjs — "Forgot password?": same answer for known and unknown emails, rate limits, the link works once
// for 30 minutes, a new password signs the person out everywhere, and the link's secret is never stored or logged.
// Needs BASE/OWNER_EMAIL/OWNER_PASSWORD like the other suites, and MAIL_MOCK on the Worker.
import { execSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
const BASE = process.env.BASE || 'http://localhost:8787';
const persist = process.env.D1_PERSIST_TO ? `--persist-to ${process.env.D1_PERSIST_TO}` : '';
const sql = (cmd) => execSync(`npx wrangler d1 execute nirmaan-db --local ${persist} --json --command "${cmd}"`, { stdio: 'pipe' }).toString();
const rows = (cmd) => { const j = JSON.parse(sql(cmd)); return (Array.isArray(j) ? j[0] : j).results || []; };
let pass = 0, fail = 0;
const ok = (n, c, x = '') => { c ? pass++ : fail++; console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${c ? '' : '  ' + x}`); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

class C {
  constructor(ip) { this.cookie = ''; this.ip = ip; }
  async call(m, p, b, { csrf = true } = {}) {
    const h = {};
    if (csrf) h['X-NirmaanCRM'] = '1';
    if (this.cookie) h.cookie = this.cookie;
    if (this.ip) h['CF-Connecting-IP'] = this.ip;
    if (b) h['Content-Type'] = 'application/json';
    const res = await fetch(BASE + p, { method: m, headers: h, body: b ? JSON.stringify(b) : undefined, redirect: 'manual' });
    const sc = res.headers.get('set-cookie');
    if (sc) this.cookie = sc.split(';')[0];
    let data = {}; try { data = await res.json(); } catch (e) { /* not JSON */ }
    return { status: res.status, ...data };
  }
}
const run = Date.now().toString(36);
const o = new C();
await o.call('POST', '/api/auth/login', { email: process.env.OWNER_EMAIL, password: process.env.OWNER_PASSWORD });
const add = await o.call('POST', '/api/users', { name: 'Reset Tester', email: `pwr-${run}@test.local`, role: 'pm', projects: [] });
const email = `pwr-${run}@test.local`;
const u = new C();
await u.call('POST', '/api/auth/login', { email, password: add.data.temporaryPassword });
await u.call('POST', '/api/auth/change-password', { currentPassword: add.data.temporaryPassword, newPassword: 'FirstPass-12345' });
const relogin = new C(); await relogin.call('POST', '/api/auth/login', { email, password: 'FirstPass-12345' });
ok('the test person can sign in before the reset', (await relogin.call('GET', '/api/auth/me')).status === 200);

// 1. Asking for a link
const anon = new C('10.9.0.1');
ok('the request needs the app header', (await anon.call('POST', '/api/auth/password/forgot', { email }, { csrf: false })).status === 403);
ok('a missing email gets a plain message', (await anon.call('POST', '/api/auth/password/forgot', { email: 'nope' })).status === 400);
const t0 = Date.now(); const unknown = await anon.call('POST', '/api/auth/password/forgot', { email: `nobody-${run}@test.local` }); const tUnknown = Date.now() - t0;
const t1 = Date.now(); const known = await anon.call('POST', '/api/auth/password/forgot', { email: email.toUpperCase() }); const tKnown = Date.now() - t1;
ok('known and unknown emails get exactly the same answer', unknown.status === 200 && known.status === 200 && unknown.data.message === known.data.message, JSON.stringify([unknown, known]));
console.log(`      reply time: unknown ${tUnknown} ms, known ${tKnown} ms (email is sent after the reply)`);
await sleep(800);
const userId = rows(`SELECT id FROM users WHERE email = '${email}'`)[0].id;
let links = rows(`SELECT * FROM password_resets WHERE user_id = ${userId}`);
ok('one link is stored for the known person, as a hash only', links.length === 1 && links[0].token_hash.length === 44 && !links[0].used_at, JSON.stringify(links));
const mins = (Date.parse(links[0].expires_at + 'Z') - Date.parse(links[0].created_at + 'Z')) / 60000;
ok('the link lasts 30 minutes', mins === 30, String(mins));
const log = (await o.call('GET', '/api/email/log')).data.emails.find((x) => x.to_email === email && /reset/i.test(x.subject));
ok('the email is sent and logged, but the link itself is not stored in the log', log && ['sent', 'failed'].includes(log.status) && /not stored/.test(log.body_html) && !/#reset=/.test(log.body_html), JSON.stringify(log));

// 2. Rate limits
await anon.call('POST', '/api/auth/password/forgot', { email });
await anon.call('POST', '/api/auth/password/forgot', { email });
ok('a fourth request for the same email within an hour is refused', (await new C('10.9.0.2').call('POST', '/api/auth/password/forgot', { email })).status === 429);
let blocked = 0; const ipc = new C('10.9.0.3');
for (let i = 0; i < 12; i++) if ((await ipc.call('POST', '/api/auth/password/forgot', { email: `x${i}-${run}@test.local` })).status === 429) blocked++;
ok('one network may ask for at most 10 links an hour', blocked === 2, String(blocked));
await sleep(500);
links = rows(`SELECT * FROM password_resets WHERE user_id = ${userId}`);
ok('asking again leaves only the newest link', links.length === 1, String(links.length));

// 3. Using a link (the test plants a link whose secret it knows, the way the email would deliver it)
const plant = (minutesLeft) => {
  const bytes = randomBytes(32); const tok = bytes.toString('base64url'); const hash = createHash('sha256').update(bytes).digest('base64');
  sql(`DELETE FROM password_resets WHERE user_id = ${userId}; INSERT INTO password_resets (user_id, token_hash, expires_at, created_at) VALUES (${userId}, '${hash}', datetime('now', '${minutesLeft} minutes'), datetime('now'))`);
  return tok;
};
const r = new C('10.9.0.4');
const tok = plant(30);
ok('a short password is refused', (await r.call('POST', '/api/auth/password/reset', { token: tok, newPassword: 'short' })).status === 400);
ok('a made-up link is refused', (await r.call('POST', '/api/auth/password/reset', { token: randomBytes(32).toString('base64url'), newPassword: 'SecondPass-12345' })).code === 'reset_link_invalid');
// lock the login first: a reset should let the person straight back in
for (let i = 0; i < 6; i++) await new C('10.9.0.5').call('POST', '/api/auth/login', { email, password: 'wrong-password-' + i });
const good = await r.call('POST', '/api/auth/password/reset', { token: tok, newPassword: 'SecondPass-12345' });
ok('the link sets the new password', good.status === 200, JSON.stringify(good));
ok('the old signed-in browser is signed out', (await relogin.call('GET', '/api/auth/me')).status === 401);
ok('the old password no longer works', (await new C('10.9.0.6').call('POST', '/api/auth/login', { email, password: 'FirstPass-12345' })).status === 401);
const fresh = new C('10.9.0.6');
ok('the new password works at once, even after wrong tries', (await fresh.call('POST', '/api/auth/login', { email, password: 'SecondPass-12345' })).status === 200);
ok('the same link cannot be used twice', (await r.call('POST', '/api/auth/password/reset', { token: tok, newPassword: 'ThirdPass-12345' })).code === 'reset_link_invalid');
const expired = plant(-1);
ok('an expired link is refused', (await r.call('POST', '/api/auth/password/reset', { token: expired, newPassword: 'ThirdPass-12345' })).code === 'reset_link_invalid');
const off = plant(30);
await o.call('POST', `/api/users/${userId}/deactivate`, {});
ok('a deactivated person cannot use a link', (await r.call('POST', '/api/auth/password/reset', { token: off, newPassword: 'ThirdPass-12345' })).code === 'reset_link_invalid');
const audit = rows(`SELECT action FROM audit_log WHERE entity = 'users' AND entity_id = ${userId} AND action LIKE 'password_reset%'`).map((x) => x.action);
ok('the request and the change are in the audit log', audit.includes('password_reset_requested') && audit.includes('password_reset'), JSON.stringify(audit));
const ex = rows("SELECT name FROM sqlite_master WHERE name = 'password_resets'");
ok('the reset table exists', ex.length === 1);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
