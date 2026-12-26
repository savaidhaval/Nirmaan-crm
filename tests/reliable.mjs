// tests/reliable.mjs — one failing job never stops the others and is kept for the Owner; /health tells the truth; crashed screens are
// reported without private text; given-up emails can be sent again; the Tally bridge stops cleanly; releases and alarms are wired.
// Needs BASE/OWNER_EMAIL/OWNER_PASSWORD like the other suites; the first part needs no server.
import { DatabaseSync } from 'node:sqlite';
import { createServer } from 'node:http';
import { spawn, execSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { runSteps, health } from '../src/core/jobs.js';
const BASE = process.env.BASE || 'http://localhost:8787';
const persist = process.env.D1_PERSIST_TO ? `--persist-to ${process.env.D1_PERSIST_TO}` : '';
const sql = (cmd) => { const j = JSON.parse(execSync(`npx wrangler d1 execute nirmaan-db --local ${persist} --json --command "${cmd}"`, { stdio: 'pipe' }).toString()); return (Array.isArray(j) ? j[0] : j).results || []; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let pass = 0, fail = 0;
const ok = (n, c, x = '') => { c ? pass++ : fail++; console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${c ? '' : '  ' + x}`); };
console.error = () => {};   // the failures below are on purpose

// 1. Jobs, on a database made from the real migrations
const db = new DatabaseSync(':memory:');
for (const f of readdirSync('migrations').sort()) db.exec(readFileSync('migrations/' + f, 'utf8'));
let count = 0;
const stmt = (q, a = []) => ({ bind: (...b) => stmt(q, b), first: async () => { count++; return db.prepare(q).get(...a) || null; }, all: async () => { count++; return { results: db.prepare(q).all(...a) }; }, run: async () => { count++; const r = db.prepare(q).run(...a); return { meta: { changes: Number(r.changes) } }; } });
const env = { DB: { prepare: (q) => stmt(q), batch: async (l) => { const out = []; for (const s of l) out.push(await s.run()); return out; } } };
db.exec("INSERT INTO users (id, name, email, role, active) VALUES (91, 'O', 'o@x', 'owner', 1), (92, 'S', 's@x', 'sales', 1)");
const ran = []; let broken = true;
const steps = { a: { label: 'Job A', run: async () => { ran.push('a'); } }, b: { label: 'Job B', run: async () => { ran.push('b'); if (broken) throw new Error('no such column: x'); } }, c: { label: 'Job C', run: async () => { ran.push('c'); } } };
const faults = () => db.prepare('SELECT name, times, status, solved_by, error FROM system_faults').all();
const told = () => db.prepare("SELECT user_id, title FROM notifications WHERE title LIKE 'A background job failed%'").all();
await runSteps(env, 'hourly', steps, { tellAt: 2 });
ok('a failing job does not stop the next ones', ran.join('') === 'abc', ran.join(''));
ok('it is written down with its reason; one bad hour disturbs nobody', faults().length === 1 && faults()[0].name === 'b' && /no such column/.test(faults()[0].error) && told().length === 0, JSON.stringify([faults(), told()]));
await runSteps(env, 'hourly', steps, { tellAt: 2 }); await runSteps(env, 'hourly', steps, { tellAt: 2 });
ok('the Owner is told once, at the second failure', faults()[0].times === 3 && told().length === 1 && told()[0].user_id === 91 && /Job B/.test(told()[0].title), JSON.stringify(told()));
broken = false; count = 0; await runSteps(env, 'hourly', steps, { tellAt: 2 });
ok('when it works again the fault closes by itself', faults()[0].status === 'solved' && faults()[0].solved_by === null);
ok('a good run costs 2 statements', count === 2, String(count));
broken = true; await runSteps(env, 'nightly', steps);
ok('a new failure opens it again and counts from one', faults()[0].status === 'open' && faults()[0].times === 1 && told().length === 2, JSON.stringify([faults(), told()]));

// 2. Health
const now = Date.now(); const beat = (h) => db.prepare("UPDATE counters SET value = ? WHERE key = 'job.hourly'").run(Math.floor(now / 1000 - h * 3600));
let h = await health(env, 't1', now); ok('all well', h.ok && h.checks.hourly_jobs === 'ok' && h.checks.nightly_backup === 'not started', JSON.stringify(h));
beat(4); ok('the answer is reused for half a minute', (await health(env, 't1', now + 20000)).ok);
h = await health(env, 't1', now + 31000); ok('jobs that stopped hours ago raise the alarm', !h.ok && h.status === 'jobs stopped', JSON.stringify(h));
beat(0); db.prepare("INSERT INTO backup_log (kind, status, started_at, finished_at) VALUES ('nightly', 'ok', datetime('now','-3 days'), datetime('now','-3 days'))").run();
h = await health(env, 't2', now); ok('an old backup is shown but is not an outage', h.ok && h.status === 'backup late', JSON.stringify(h));
h = await health({ DB: { prepare: () => { throw new Error('secret detail'); } } }, 't3', now); ok('a dead database is an outage, without inside details', !h.ok && h.checks.database === 'failed' && !/secret/.test(JSON.stringify(h)));

// 3. The Tally bridge stops cleanly: a voucher already in Tally is always reported
const vouchers = [1, 2, 3].map((i) => ({ key: 'v' + i, vtype: 'Receipt', number: String(i), date: '2026-12-01', narration: 'n', entries: [], lines: [], ledgers: [] }));
let posted = 0, reported = null, child, out = '';
const crm = createServer((q, r) => { let b = ''; q.on('data', (c) => { b += c; }); q.on('end', () => { r.setHeader('Content-Type', 'application/json'); if (/result/.test(q.url)) { reported = JSON.parse(b).results; r.end('{"ok":true}'); } else r.end(JSON.stringify({ data: { vouchers, company: 'X', blocked: 0 } })); }); });
const tally = createServer((q, r) => { q.resume(); q.on('end', () => { posted++; if (posted === 1) child.kill('SIGTERM'); setTimeout(() => r.end('<RESPONSE><CREATED>1</CREATED><ALTERED>0</ALTERED><ERRORS>0</ERRORS></RESPONSE>'), 300); }); });
await new Promise((r) => crm.listen(0, r)); await new Promise((r) => tally.listen(0, r));
child = spawn(process.execPath, ['scripts/tally-bridge.mjs', '--url', `http://localhost:${crm.address().port}`, '--token', 't', '--tally', `http://localhost:${tally.address().port}`], { env: { ...process.env, NO_PROXY: '*' } });
child.stdout.on('data', (d) => { out += d; }); child.stderr.on('data', (d) => { out += d; });
const code = await new Promise((r) => { child.on('exit', r); setTimeout(() => { child.kill('SIGKILL'); }, 8000); });
ok('stopped half-way: the voucher being sent is finished and reported, the rest wait', code === 0 && posted === 1 && reported && reported.length === 1 && reported[0].key === 'v1', `${code} ${posted} ${JSON.stringify(reported)} ${out.slice(0, 400)}`);
crm.close(); tally.close();

// 4. Releases, alarms and the load test are wired
const read = (f) => readFileSync(f, 'utf8'); const dep = read('.github/workflows/deploy.yml');
ok('a release notes a restore point before changing the database, and checks the live CRM after', dep.indexOf('time-travel info') < dep.indexOf('migrations apply "$db"') && dep.indexOf('time-travel') > 0 && dep.indexOf('live-check.mjs') > dep.indexOf('wrangler deploy --env'));
ok('the alarm asks /health from outside', /cron: '7,22,37,52/.test(read('.github/workflows/uptime.yml')) && /live-check\.mjs/.test(read('.github/workflows/uptime.yml')) && /ssavai\.com\/health/.test(read('scripts/live-check.mjs')));
ok('the load test refuses the live site', /ssavai\\\.com/.test(read('scripts/load/k6.js')));
const idx = read('public/index.html');
ok('the crash guard is loaded after every screen and kept offline', idx.indexOf('src="guard.js"') > idx.indexOf('src="access.js"') && idx.indexOf('src="guard.js"') > idx.lastIndexOf('src="pages') && read('public/sw.js').includes("'/guard.js'"));

// The outside check: well, down, and "Cloudflare shows GitHub a robot check" (then it asks the database directly)
let mode = 'well', heart = Date.now() / 1000, asked = 0;
const live = createServer((q, r) => {
  q.resume();
  if (q.url.startsWith('/api')) { asked++; r.setHeader('Content-Type', 'application/json'); return mode === 'db down' ? r.writeHead(500).end('{}') : r.end(JSON.stringify({ success: true, result: [{ results: heart ? [{ value: heart }] : [] }] })); }
  if (mode === 'well') return r.end('{"ok":true,"status":"ok"}');
  if (mode === 'down') return r.writeHead(503).end('{"ok":false,"status":"database not answering"}');
  r.writeHead(403, { 'cf-mitigated': 'challenge', 'Content-Type': 'text/html' }).end('<title>Just a moment...</title>');
});
await new Promise((r) => live.listen(0, r)); const L = `http://localhost:${live.address().port}`;
const check = (extra = {}) => new Promise((done) => { let o = ''; const c = spawn(process.execPath, ['scripts/live-check.mjs'], { env: { ...process.env, NO_PROXY: '*', LIVE_URL: L + '/health', CF_API: L + '/api', TRIES: '1', CLOUDFLARE_API_TOKEN: 'tok-secret', CLOUDFLARE_ACCOUNT_ID: 'acc', ...extra } }); c.stdout.on('data', (d) => { o += d; }); c.stderr.on('data', (d) => { o += d; }); c.on('exit', (x) => done(x + ' ' + o.trim())); });
const seen = [await check()]; mode = 'down'; seen.push(await check()); const direct = asked;
mode = 'challenge'; seen.push(await check()); heart = 0; seen.push(await check()); heart = Date.now() / 1000 - 4 * 3600; seen.push(await check()); mode = 'db down'; seen.push(await check()); seen.push(await check({ CLOUDFLARE_API_TOKEN: '' })); live.close();
ok('the outside check: a real fault raises the alarm, a robot check does not', /^0 well/.test(seen[0]) && /^1 .*database not answering/s.test(seen[1]) && direct === 0 && /^0 well/.test(seen[2]) && /^0 well/.test(seen[3]), JSON.stringify(seen));
ok('behind the robot check it still sees stopped jobs, a dead database and missing secrets', /^1 .*jobs stopped/s.test(seen[4]) && /^1 .*database not answering/s.test(seen[5]) && /^1 .*missing/s.test(seen[6]) && !/tok-secret/.test(seen.join()), JSON.stringify(seen));

// 5. Against the running CRM
class C {
  constructor() { this.cookie = ''; }
  async call(m, path, b) { const res = await fetch(BASE + path, { method: m, headers: { 'X-NirmaanCRM': '1', ...(this.cookie ? { cookie: this.cookie } : {}), ...(b ? { 'Content-Type': 'application/json' } : {}) }, body: b ? JSON.stringify(b) : undefined }); const j = await res.json().catch(() => ({})); return { status: res.status, h: res.headers, ...j }; }
  async login(email, password) { const r = await this.call('POST', '/api/auth/login', { email, password }); this.cookie = r.h.get('set-cookie').split(';')[0]; return this; }
}
const o = await new C().login(process.env.OWNER_EMAIL, process.env.OWNER_PASSWORD); const run = Date.now().toString(36);
await fetch(BASE + '/__scheduled?cron=30+*+*+*+*'); await sleep(2500);
const hb = sql("SELECT value FROM counters WHERE key = 'job.hourly'");
ok('the hourly run leaves its time stamp', hb.length === 1 && Date.now() / 1000 - hb[0].value < 60, JSON.stringify(hb));
const pub = await fetch(BASE + '/health'); const pj = await pub.json();
ok('/health answers without signing in, and only with states', pub.status === 200 && pj.ok && Object.values(pj.checks).every((v) => /^(ok|late|not started)$/.test(v)) && pub.headers.get('cache-control') === 'no-store', JSON.stringify(pj));
sql(`INSERT OR REPLACE INTO system_faults (kind, name, error, times, status, first_at, last_at) VALUES ('job', 'holds', 'test fault ${run}', 2, 'open', datetime('now'), datetime('now'))`);
let d = (await o.call('GET', '/api/system/check')).data; let f = d.faults.find((x) => x.name === 'holds');
ok('System check shows the fault in plain words with "Run again"', f && f.label === 'Ending expired flat holds' && f.can_run && !!d.hourly_at, JSON.stringify(d).slice(0, 300));
const again = await o.call('POST', `/api/system/faults/${f.id}/run`);
ok('"Run again" runs the job and closes the fault', again.ok && sql(`SELECT status, solved_by FROM system_faults WHERE id = ${f.id}`)[0].solved_by > 0 && sql(`SELECT 1 FROM audit_log WHERE entity = 'system_faults' AND entity_id = ${f.id}`).length === 1, JSON.stringify(again));
const rep = await o.call('POST', '/api/system/screen-error', { screen: 'stores', message: `Cannot read 'Ramesh Patil' of 9876543210 for ramesh@example.com ${run}`, where: 'pages9.js:120' });
const kept = sql("SELECT * FROM system_faults WHERE kind = 'screen' AND name LIKE 'stores%' ORDER BY last_at DESC LIMIT 1")[0];
ok('a crashed screen is kept without names, numbers or emails', rep.ok && kept && !/Ramesh|98765|example/i.test(JSON.stringify(kept)) && /pages9.js:120/.test(kept.error), JSON.stringify(kept));
await o.call('POST', '/api/system/screen-error', { screen: 'stores', message: `Cannot read 'Ramesh Patil' of 9876543210 for ramesh@example.com ${run}`, where: 'pages9.js:120' });
ok('the same crash again only raises the counter', sql(`SELECT times FROM system_faults WHERE id = ${kept.id}`)[0].times === 2);
ok('it can be closed', (await o.call('POST', `/api/system/faults/${kept.id}/solve`)).ok);
sql(`INSERT INTO email_log (to_email, subject, body_html, status, attempts, error, template) VALUES ('ok-${run}@example.com', 'Letter ${run}', '<p>x</p>', 'failed', 3, 'down', 'demand'), ('otp-${run}@example.com', 'Code ${run}', '(login code not stored)', 'failed', 3, 'down', 'otp')`);
sql(`INSERT INTO email_log (to_email, subject, body_html, status, attempts, created_at) VALUES ('cut-${run}@example.com', 'Cut ${run}', '<p>x</p>', 'queued', 0, datetime('now', '-2 hours')), ('old-${run}@example.com', 'Old ${run}', '<p>x</p>', 'queued', 0, datetime('now', '-9 days'))`);
d = (await o.call('GET', '/api/system/check')).data; const m = d.emails.find((x) => x.subject === 'Letter ' + run), c = d.emails.find((x) => x.subject === 'Code ' + run);
ok('given-up emails are listed; a login code cannot be sent again', m && m.can_send && c && !c.can_send && !('body_html' in m) && (await o.call('POST', `/api/system/emails/${c.id}/send`)).status === 400);
ok('"Send again" sends it', (await o.call('POST', `/api/system/emails/${m.id}/send`)).ok && sql(`SELECT status FROM email_log WHERE id = ${m.id}`)[0].status === 'sent');
await fetch(BASE + '/__scheduled?cron=30+*+*+*+*'); await sleep(2500);
ok('an email whose sending was cut off is sent by the next hourly run; an ancient one is left alone', sql(`SELECT status FROM email_log WHERE subject = 'Cut ${run}'`)[0].status === 'sent' && sql(`SELECT status FROM email_log WHERE subject = 'Old ${run}'`)[0].status === 'queued');
const u = await o.call('POST', '/api/users', { name: 'Rel Tester', email: `rel-${run}@test.local`, role: 'pm' });
const s = await new C().login(`rel-${run}@test.local`, u.data.temporaryPassword); await s.call('POST', '/api/auth/change-password', { currentPassword: u.data.temporaryPassword, newPassword: 'RelStrong-12345' }); await s.login(`rel-${run}@test.local`, 'RelStrong-12345');
ok('only the Owner sees System check', (await s.call('GET', '/api/system/check')).status === 403 && (await s.call('POST', `/api/system/faults/${f.id}/run`)).status === 403 && (await new C().call('GET', '/api/system/check')).status === 401);
ok('a visitor cannot file crash reports', (await new C().call('POST', '/api/system/screen-error', { screen: 'x', message: 'y' })).status === 401);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
