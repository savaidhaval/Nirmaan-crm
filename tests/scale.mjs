// tests/scale.mjs — behaviour when much arrives at once or another server is busy: polite retries, request brakes, big reports
// taking turns, database faults in plain words, read copies, set-based nightly work, numbers that never repeat, the phone's queue.
// Needs BASE/OWNER_EMAIL/OWNER_PASSWORD like the other suites; the first half needs no server.
import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { backoffMs, retryAfterMs, fetchRetry } from '../src/core/retry.js';
import { tooMany, heavyTurn, databaseBusy } from '../src/core/overload.js';
import { openSession, wantsReadCopies } from '../src/core/readcopies.js';
import { warnWhenBig } from '../src/core/growth.js';
const BASE = process.env.BASE || 'http://localhost:8787';
const persist = process.env.D1_PERSIST_TO ? `--persist-to ${process.env.D1_PERSIST_TO}` : '';
const sql = (cmd) => { const j = JSON.parse(execSync(`npx wrangler d1 execute nirmaan-db --local ${persist} --json --command "${cmd}"`, { stdio: 'pipe' }).toString()); return (Array.isArray(j) ? j[0] : j).results || []; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let pass = 0, fail = 0;
const ok = (n, c, x = '') => { c ? pass++ : fail++; console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${c ? '' : '  ' + x}`); };

// 1. Retries
const waits = (r) => [0, 1, 2, 3, 9].map((n) => backoffMs(n, 400, 4000, () => r)).join();
ok('the wait doubles and stops growing', waits(1) === '400,800,1600,3200,4000', waits(1));
ok('the wait is partly random and never zero', waits(0) === '80,160,320,640,800', waits(0));
ok('Retry-After is read as seconds or as a date', retryAfterMs('2') === 2000 && retryAfterMs('Sat, 26 Dec 2026 10:00:05 GMT', Date.parse('2026-12-26T10:00:00Z')) === 5000 && retryAfterMs(null) === null && retryAfterMs('soon') === null);
const realFetch = globalThis.fetch;
const play = async (answers, init, opts) => {
  let n = 0;
  globalThis.fetch = async () => { const a = answers[Math.min(n++, answers.length - 1)]; if (a instanceof Error) throw a; return new Response(a.body === undefined ? 'x' : a.body, { status: a.status, headers: a.headers || {} }); };
  try { const r = await fetchRetry('https://other.test/', init, { base: 2, cap: 40, ...opts }); return `${n}:${r.status}`; } catch (e) { return `${n}:${e.message}`; } finally { globalThis.fetch = realFetch; }
};
const lost = new Error('lost');
ok('a read is tried three times at most', await play([{ status: 500 }]) === '3:500');
ok('a read recovers after a lost connection', await play([lost, { status: 200 }]) === '2:200');
ok('a refusal is not repeated', await play([{ status: 404 }]) === '1:404');
ok('a POST is not repeated after a fault that may have done the work', await play([{ status: 500 }], { method: 'POST' }) === '1:500' && await play([lost], { method: 'POST' }) === '1:lost');
ok('a POST is repeated when the server says it was too busy', await play([{ status: 429 }, { status: 503 }, { status: 200 }], { method: 'POST' }) === '3:200');
ok('a very long Retry-After is not waited for', await play([{ status: 429, headers: { 'Retry-After': '3600' } }]) === '1:429');
ok('a streamed file is never sent half', await play([{ status: 503 }], { method: 'PUT', body: new ReadableStream({ start(c) { c.close(); } }), duplex: 'half' }) === '1:503');
const busy = async (r) => r.status === 403 && /rateLimitExceeded/i.test(await r.clone().text());
ok('Google saying "too busy" with a 403 is repeated; a real 403 is not', await play([{ status: 403, body: 'userRateLimitExceeded' }, { status: 200 }], {}, { busy }) === '2:200' && await play([{ status: 403, body: 'insufficientPermissions' }], {}, { busy }) === '1:403');

// 2. Brakes
const req = (who, ip) => new Request('https://x.test/api/a', { headers: { ...(who ? { cookie: `__Host-nirmaan_session=${who.padEnd(43, 'x')}` } : {}), ...(ip ? { 'cf-connecting-ip': ip } : {}) } });
const t0 = 1e12; const lim = { API_PER_MINUTE: '10' };
let r = null; for (let i = 0; i < 10; i++) r = tooMany(req('ann', '1.1.1.1'), lim, t0);
ok('normal use is not braked', r === null);
r = tooMany(req('ann', '1.1.1.1'), lim, t0 + 20000);
const rj = r && await r.clone().json();
ok('a runaway page is told to wait, with the time', r && r.status === 429 && r.headers.get('Retry-After') === '40' && /wait 40 seconds/.test(rj.error) && rj.code === 'busy');
ok('a colleague on the same network goes on', tooMany(req('bob', '1.1.1.1'), lim, t0 + 20000) === null);
ok('it is over after a minute', tooMany(req('ann', '1.1.1.1'), lim, t0 + 60001) === null);
for (let i = 0; i < 50; i++) r = tooMany(req(null, '2.2.2.2'), lim, t0);
ok('one network has five times the room', r === null && tooMany(req(null, '2.2.2.2'), lim, t0).status === 429);
for (let i = 0; i < 6000; i++) tooMany(req(null, 'n' + i), lim, t0);
ok('the counters do not grow without end', tooMany(req(null, '2.2.2.2'), lim, t0) === null);   // forgotten, so counted afresh

let open = 0, most = 0; const job = async () => { open++; most = Math.max(most, open); await sleep(60); open--; return new Response('ok'); };
const many = await Promise.all(Array.from({ length: 10 }, () => heavyTurn('/api/export-all', 'a', job, { patience: 3000, step: 10 })));
ok('ten big exports together: four at a time, all served', most === 4 && many.every((x) => x.status === 200), String(most));
const stuck = Array.from({ length: 4 }, () => heavyTurn('/api/reports/pack', 'b', () => sleep(400).then(() => new Response('ok')), {}));
const full = await heavyTurn('/api/reports/pack', 'b', job, { patience: 50, step: 10 });
ok('a full queue asks to come back in a few seconds', full.status === 503 && full.headers.get('Retry-After') === '3');
ok('other screens and other companies are not held up', (await heavyTurn('/api/projects', 'b', job)).status === 200 && (await heavyTurn('/api/reports/pack', 'c', job, { patience: 0 })).status === 200);
await Promise.all(stuck);
await heavyTurn('/api/reports/pack', 'b', async () => { throw new Error('x'); }).catch(() => {});
ok('a report that fails gives its turn back', (await heavyTurn('/api/reports/pack', 'b', job, { patience: 0 })).status === 200);

const say = async (m) => { const x = databaseBusy(new Error(m)); return x ? `${x.status} ${x.headers.get('Retry-After')} ${(await x.json()).error}` : null; };
ok('a busy database is a 503 in plain words', /^503 3 The CRM is very busy/.test(await say('D1_ERROR: D1 DB is overloaded. Requests queued for too long.')));
ok('the daily allowance is explained', /^503 3600 .*allowance.*5:30/.test(await say("Your account has exceeded D1's free tier daily row read limit. Upgrade to a paid plan or wait until tomorrow (midnight UTC) to continue.")));
ok('any other fault stays a fault', await say('no such column: x') === null);

// 3. Read copies: which session each call opens, and the marker after a save
const mark = '00000001-00000002-00004e2f-0a83ea2fceebc654de0640c422be4653';
const fakeDb = () => { const d = { opened: null, withSession(s) { d.opened = s; return { prepare: (q) => ({ q }), batch: async (x) => x, getBookmark: () => mark }; } }; return d; };
const go = (method, cookie, q) => { const d = fakeDb(); const s = openSession(d, new Request('https://x.test/api/a', { method, headers: cookie ? { cookie } : {} })); if (q) s.db.prepare(q); return { opened: d.opened, cookie: s.finish(new Response('x')).headers.get('set-cookie') }; };
ok('a list may come from any copy', go('GET').opened === 'first-unconstrained');
ok('a save goes to the main database', go('POST').opened === 'first-primary');
const saved = go('POST', '', 'INSERT INTO a VALUES (1)').cookie || '';
ok('after a save the browser holds a marker for five minutes', saved.startsWith(`__Host-nirmaan_seen=${mark};`) && /HttpOnly; Secure; SameSite=Lax/.test(saved) && /Max-Age=300/.test(saved), saved);
ok('a read leaves no marker', go('GET', '', 'SELECT 1').cookie === null && go('GET', '', ' WITH x AS (SELECT 1) SELECT * FROM x').cookie === null);
ok('the next list waits for that marker', go('GET', `a=b; __Host-nirmaan_seen=${mark}`).opened === mark);
ok('a made-up marker is ignored', go('GET', '__Host-nirmaan_seen=hello').opened === 'first-unconstrained');
const plain = new Request('https://x.test/api/a');
ok('off by default; customer links always read the main database', !wantsReadCopies({}, plain, '/api/a') && wantsReadCopies({ DB_READ_COPIES: 'on' }, plain, '/api/a') && !wantsReadCopies({ DB_READ_COPIES: 'on' }, plain, '/api/public/x') && !wantsReadCopies({ DB_READ_COPIES: 'on' }, plain, '/s/x'));
ok('the test header does nothing in production', !wantsReadCopies({}, new Request('https://x.test/api/a', { headers: { 'X-Read-Copies': 'on' } }), '/api/a'));

// 4. Database size warning
const asked = []; const bigEnv = { DB: { prepare: (q) => ({ bind: (...a) => ({ run: async () => { asked.push(a); return { meta: { changes: 1 } }; } }) }) } };
await warnWhenBig(bigEnv, 300 * 1048576, 'now'); const quiet = asked.length; await warnWhenBig(bigEnv, 410 * 1048576, 'now'); await warnWhenBig(bigEnv, 460 * 1048576, 'now');
ok('Owners are warned at 80% and 90% of the space, not before', quiet === 0 && asked.length === 2 && /80%/.test(asked[0][0]) && /90%/.test(asked[1][0]), JSON.stringify(asked));

// 5. The phone's waiting list, run as the page runs it with a pretend server
const phoneApp = (answer, start = []) => {
  const store = { 'nirmaan.q2': JSON.stringify(start) }; const photos = []; const dropped = []; const said = []; const timers = [];
  const el = { hidden: true, classList: { toggle() {} }, textContent: '' };
  const ctx = {
    window: { addEventListener() {}, indexedDB: null }, navigator: { onLine: true }, document: { querySelector: () => null, createElement: () => el }, crypto, console, JSON, Math, Date, Map, Set, Promise, TypeError, FormData, Error, Infinity,
    localStorage: { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = v; }, removeItem: (k) => { delete store[k]; } },
    setTimeout: (f, ms) => { timers.push(ms); return timers.length; }, clearTimeout() {}, indexedDB: { open: () => ({}) }, $: () => el, esc: String, toast: (m) => said.push(m), renderApp() {}, loadUser: async () => {}, logout: async () => {}, postOrQueue: null, syncQueue: null, loadBrandChrome: async () => {},
    currentUser: { id: 7 }, currentPage: null, api: answer, readMap: () => ({ u1: 5 }), saveMapEntry() {}, allPhotos: async () => photos, uploadPhoto: (rec, id) => answer('/api/files/upload', { rec, id }), dropPhoto: async (id) => { dropped.push(id); }, renderNotifications() {}, readQueue: () => [], writeQueue() {},
  };
  ctx.globalThis = ctx; vm.createContext(ctx); vm.runInContext(readFileSync(new URL('../public/pages22.js', import.meta.url), 'utf8') + '\n;globalThis.__send = sendWaiting; globalThis.__api = api;', ctx);
  return { ctx, store, photos, dropped, said, timers, list: () => JSON.parse(store['nirmaan.q2']), bad: () => JSON.parse(store['nirmaan.q2.failed'] || '[]') };
};
const err = (status) => Object.assign(new Error('answer ' + status), { status });
const item = (id) => ({ id, uid: 7, url: '/api/site/dprs', body: { client_uuid: id }, tries: 0 });
let p = phoneApp(async () => { throw err(503); }, [item('a'), item('b')]); p.photos.push({ id: 1, uuid: 'u1' });
await p.ctx.__send(false); await p.ctx.__send(false); await p.ctx.__send(false);
ok('a busy server: nothing is lost and nothing is marked as failed', p.list().length === 2 && p.bad().length === 0 && p.dropped.length === 0, JSON.stringify([p.list().length, p.bad(), p.dropped]));
const long = p.timers.filter((x) => x > 20000);
ok('and the phone waits longer each time', long.length >= 4 && long.at(-1) > long[0] * 2, long.map(Math.round).join());
p = phoneApp(async (path) => { if (path === '/api/files/upload') throw err(400); return { data: { id: 5 } }; }, [item('a')]); p.photos.push({ id: 1, uuid: 'u1' });
await p.ctx.__send(false);
ok('a photo the server refuses for good is let go, and the person is told', p.dropped.join() === '1' && p.said.some((m) => /photo was not accepted/.test(m)), JSON.stringify(p.said));
p = phoneApp(async () => { const q = p.list(); q.push(item('late')); p.store['nirmaan.q2'] = JSON.stringify(q); return { data: { id: 5 } }; }, [item('a')]);
await p.ctx.__send(false);
ok('an entry made while others are being sent stays in the list', p.list().map((i) => i.id).join() === 'late', JSON.stringify(p.list()));
p = phoneApp(async () => { throw err(503); });
const q1 = await p.ctx.__api('/api/site/dprs', { method: 'POST', body: { note: 'x' } });
ok('a new site report during a busy spell is kept on the phone', q1.data.queued === true && p.list().length === 1 && /busy/.test(p.said.join()), JSON.stringify(p.said));
p = phoneApp(async () => { throw err(400); }, [item('a')]); await p.ctx.__send(false);
ok('a wrong entry still goes to "could not be sent"', p.bad().length === 1 && p.list().length === 0);

// 6. Against the running CRM
class C {
  constructor() { this.cookie = ''; }
  async call(m, path, b, extra = {}) {
    const res = await fetch(BASE + path, { method: m, headers: { 'X-NirmaanCRM': '1', ...(this.cookie ? { cookie: this.cookie } : {}), ...(b ? { 'Content-Type': 'application/json' } : {}), ...extra }, body: b ? JSON.stringify(b) : undefined });
    const text = await res.text(); let j = {}; try { j = JSON.parse(text); } catch (e) { /* not JSON */ }
    return { status: res.status, h: res.headers, q: Number(res.headers.get('x-query-count')), ...j };
  }
}
const o = new C();
const si = await o.call('POST', '/api/auth/login', { email: process.env.OWNER_EMAIL, password: process.env.OWNER_PASSWORD });
o.cookie = si.h.get('set-cookie').split(';')[0];
const run = Date.now().toString(36);
const pid = (await o.call('POST', '/api/projects', { name: 'Scale ' + run, code: 'SCL' + run.slice(-5).toUpperCase() })).data.id;

const copyOn = { 'X-Read-Copies': 'on' };
const made = await o.call('POST', '/api/projects', { name: 'Copy ' + run, code: 'SCC' + run.slice(-5).toUpperCase() }, copyOn);
const seen = (made.h.get('set-cookie') || '').match(/__Host-nirmaan_seen=([^;]+)/);
ok('with read copies on, a save works and leaves the marker', made.ok && !!seen, JSON.stringify(made).slice(0, 200));
const listed = await o.call('GET', '/api/projects', null, { ...copyOn, cookie: `${o.cookie}; __Host-nirmaan_seen=${seen ? seen[1] : ''}` });
ok('and the next list shows the new project', listed.ok && JSON.stringify(listed.data).includes('Copy ' + run));
let same = 0; const reads = ['/api/dashboard', `/api/reports/project-financials?project_id=${pid}`, '/api/reports/cashflow', '/api/sales/leads', '/api/procurement/pos', '/api/settings', '/api/team', '/api/export-all?part=1'];
for (const u of reads) { const a = await o.call('GET', u), b = await o.call('GET', u, null, copyOn); if (a.status === 200 && b.status === 200 && b.q <= a.q) same++; else console.log(u, a.status, b.status, a.q, b.q); }
ok('big screens answer the same through a copy, with no extra statements', same === reads.length, `${same} of ${reads.length}`);
ok('signing out works at once with read copies on', (await (async () => { const x = new C(); const l = await x.call('POST', '/api/auth/login', { email: process.env.OWNER_EMAIL, password: process.env.OWNER_PASSWORD }); x.cookie = l.h.get('set-cookie').split(';')[0]; await x.call('POST', '/api/auth/logout', null, copyOn); return x.call('GET', '/api/projects', null, copyOn); })()).status === 401);

const vendor = (await o.call('POST', '/api/procurement/vendors', { name: 'Scale Vendor ' + run, category: 'cement', phone: '9' + String(Date.now()).slice(-9) })).data;
const vid = vendor && (vendor.id || (vendor.vendor && vendor.vendor.id));
const lines = Array.from({ length: 70 }, (_, i) => ({ description: 'Item ' + i, qty: 1, unit: 'nos', rate_paise: 1000 }));
const po = (items) => o.call('POST', '/api/procurement/pos', { project_id: pid, vendor_id: vid, items });
const bigPo = await po(lines);
ok('a purchase order with 70 lines is saved whole, in under 15 statements', bigPo.ok && bigPo.q < 15 && sql(`SELECT COUNT(*) n FROM pro_po_items WHERE po_id = ${bigPo.data && bigPo.data.id}`)[0].n === 70, JSON.stringify(bigPo).slice(0, 200));
const together = await Promise.all(Array.from({ length: 8 }, () => po(lines.slice(0, 2))));
ok('eight purchase orders at the same moment get eight numbers', together.every((x) => x.ok) && new Set(together.map((x) => x.data.po_no)).size === 8, together.map((x) => x.data && x.data.po_no).join());

// nightly clean-up and lead reminders (one statement each, however many rows)
const me = sql(`SELECT id FROM users WHERE email = '${process.env.OWNER_EMAIL}'`)[0].id;
sql(`INSERT INTO notifications (user_id, title, read_at, created_at) VALUES (${me}, 'old read ${run}', datetime('now','-400 days'), datetime('now','-400 days')), (${me}, 'old unread ${run}', NULL, datetime('now','-400 days')), (${me}, 'new read ${run}', datetime('now'), datetime('now'))`);
sql(`INSERT INTO webhook_seen (id, source, seen_at) VALUES ('old-${run}', 't', datetime('now','-100 days')), ('new-${run}', 't', datetime('now'))`);
sql(`INSERT INTO mfa_challenges (token_hash, user_id, expires_at) VALUES ('old-${run}', ${me}, datetime('now','-1 day'))`);
sql(`INSERT INTO sal_leads (project_id, name, phone, status, assigned_to, created_at) WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 60) SELECT ${pid}, 'Wait ${run} ' || i, '+9198' || printf('%08d', i), 'new', ${me}, datetime('now', '-5 hours') FROM n`);
const tick = async (cron) => { await fetch(`${BASE}/__scheduled?cron=${cron.replace(/ /g, '+')}`); await sleep(2500); };
await tick('30 20 * * *');
ok('old read messages go; unread and recent ones stay', sql(`SELECT title FROM notifications WHERE title LIKE '%read ${run}' ORDER BY title`).map((x) => x.title.split(' ')[0] + x.title.split(' ')[1]).join() === 'newread,oldunread');
ok('used-up sign-in and webhook marks go', sql(`SELECT id FROM webhook_seen WHERE id LIKE '%-${run}'`).map((x) => x.id).join() === `new-${run}` && sql(`SELECT 1 FROM mfa_challenges WHERE token_hash = 'old-${run}'`).length === 0);
const hour = new Date(Date.now() + 19800000).getUTCHours();
if (hour >= 9 && hour < 19) {
  await tick('30 * * * *'); await tick('30 * * * *');
  ok('60 waiting leads: each manager is told once about each', sql(`SELECT COUNT(*) n FROM notifications WHERE user_id = ${me} AND title LIKE 'Lead waiting 4+ hours: Wait ${run} %'`)[0].n === 60);
} else console.log('SKIP  lead reminders (they go out from 9:00 to 19:00 IST only)');
sql(`UPDATE sal_leads SET deleted_at = datetime('now') WHERE name LIKE 'Wait ${run} %'`);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
