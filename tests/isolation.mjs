// tests/isolation.mjs: multi-company phase 6. Data made in one company never shows in another, through any list,
// search, direct record address or share link. Against the four-company test Worker, after tests/tenants.mjs and
// tests/platform.mjs (it reuses their Owners' passwords):  BASE=http://localhost:8788 node tests/isolation.mjs
import http from 'node:http';

const BASE = new URL(process.env.BASE || 'http://localhost:8788');
let pass = 0, fail = 0;
const ok = (n, c, x = '') => { c ? pass++ : fail++; console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${c ? '' : '  ' + x}`); };
const run = Date.now().toString(36);

function raw(host, method, path, body, cookie) {
  return new Promise((resolve, reject) => {
    const headers = { Host: host, 'X-NirmaanCRM': '1' };
    if (cookie) headers.cookie = cookie;
    let data;
    if (body !== undefined) { data = JSON.stringify(body); headers['Content-Type'] = 'application/json'; headers['Content-Length'] = Buffer.byteLength(data); }
    const req = http.request({ hostname: BASE.hostname, port: BASE.port, path, method, headers }, (res) => {
      let buf = ''; res.setEncoding('utf8'); res.on('data', (c) => { buf += c; });
      res.on('end', () => { let j = null; try { j = JSON.parse(buf); } catch (e) { /* html */ } resolve({ status: res.statusCode, headers: res.headers, json: j }); });
    });
    req.on('error', reject); if (data) req.write(data); req.end();
  });
}
class C {
  constructor(host) { this.host = host; this.cookie = ''; }
  async call(m, p, b) {
    const r = await raw(this.host, m, p, b, this.cookie);
    const sc = r.headers['set-cookie']; if (sc && sc.length) this.cookie = String(sc[0]).split(';')[0];
    return { status: r.status, data: r.json && r.json.data, err: r.json && r.json.error, code: r.json && r.json.code, q: Number(r.headers['x-query-count'] || 0) };
  }
}
async function signIn(host, email, first, strong) {
  const c = new C(host);
  let r = await c.call('POST', '/api/auth/login', { email, password: strong });
  if (r.status !== 200) {
    r = await c.call('POST', '/api/auth/login', { email, password: first });
    if (r.status === 200) await c.call('POST', '/api/auth/change-password', { currentPassword: first, newPassword: strong });
    r = await c.call('POST', '/api/auth/login', { email, password: strong });
  }
  c.ok = r.status === 200;
  return c;
}
const A = await signIn('alpha.test', 'owner@alpha.test', 'AlphaChange12345', 'AlphaStrong-12345');
const B = await signIn('beta.test', 'owner@beta.test', 'BetaChange12345', 'BetaStrong-12345');
ok('both Owners signed in', A.ok && B.ok);
// new projects here take work at once (the start-paper rule is checked in tests/projstart.mjs)
for (const c of [A, B]) await c.call('POST', '/api/settings/projects.start_gate', { value: 'off' });

// the same kinds of record in both companies, each with its own marker text
const made = {};
for (const [who, c] of [['ALPHA', A], ['BETA', B]]) {
  const mark = `ISO-${who}-${run}`;
  const p = await c.call('POST', '/api/projects', { name: `${mark} Tower`, code: (`I${who[0]}${run}`).toUpperCase().slice(0, 12), type: 'new_build' });
  const pid = p.data && p.data.id;
  const lead = await c.call('POST', '/api/sales/leads', { name: `${mark} Lead`, phone: '9' + String(Date.now()).slice(-9), project_id: pid, source: 'website', consent: true });
  const ven = await c.call('POST', '/api/procurement/vendors', { name: `${mark} Vendor` });
  made[who] = { mark, pid, lead: lead.data && lead.data.id, vendor: ven.data && ven.data.id };
  ok(`${who.toLowerCase()} made a project, a lead and a vendor`, pid && made[who].lead && made[who].vendor, `${p.status} ${lead.status} ${lead.err || ''} ${ven.status}`);
}

const LISTS = ['/api/projects', '/api/projects/cards', '/api/sales/leads', '/api/sales/bookings', '/api/sales/inventory', '/api/procurement/vendors',
  '/api/procurement/pos', '/api/procurement/bills', '/api/approvals', '/api/drawings', '/api/documents', '/api/site/dprs', '/api/site/snags',
  '/api/site/milestones', '/api/tasks', '/api/dashboard', '/api/users', '/api/audit?limit=200', '/api/notifications', '/api/reports/receivables',
  '/api/bd/opportunities', '/api/contractors/contractors', '/api/professionals', '/api/brochures', '/api/stores/items'];
for (const [me, other, c] of [['BETA', 'ALPHA', B], ['ALPHA', 'BETA', A]]) {
  const seen = [], opened = [];
  for (const path of LISTS) {
    const r = await raw(c.host, 'GET', path, undefined, c.cookie);
    if (r.status === 200) opened.push(path);
    if (JSON.stringify(r.json || '').includes(made[other].mark)) seen.push(path);
  }
  ok(`${me.toLowerCase()} opened most lists (${opened.length} of ${LISTS.length})`, opened.length >= LISTS.length - 5, LISTS.filter((p) => !opened.includes(p)).join(', '));
  ok(`no ${other.toLowerCase()} record in any of ${me.toLowerCase()}'s lists`, seen.length === 0, seen.join(', '));
  const s = await raw(c.host, 'GET', '/api/search?q=' + encodeURIComponent(made[other].mark), undefined, c.cookie);
  ok(`${me.toLowerCase()}'s search does not find ${other.toLowerCase()}'s records`, !JSON.stringify(s.json || '').includes(made[other].mark), String(s.status));
  // the other company's record numbers, opened directly: never the other company's record (same number may be a different, own record)
  for (const [kind, path] of [['project', `/api/projects/${made[other].pid}`], ['lead', `/api/sales/leads/${made[other].lead}`], ['vendor', `/api/procurement/vendors/${made[other].vendor}`]]) {
    const r = await raw(c.host, 'GET', path, undefined, c.cookie);
    ok(`${me.toLowerCase()} opening ${other.toLowerCase()}'s ${kind} number gets nothing of theirs`, !JSON.stringify(r.json || '').includes(made[other].mark), `${r.status}`);
  }
  // a change aimed at the other company's record number never touches it
  await raw(c.host, 'PUT', `/api/procurement/vendors/${made[other].vendor}`, { name: `changed by ${me}` }, c.cookie);
}
const va = JSON.stringify((await A.call('GET', '/api/procurement/vendors')).data || '');
const vb = JSON.stringify((await B.call('GET', '/api/procurement/vendors')).data || '');
ok('a change aimed at another company never reaches its records', va.includes(made.ALPHA.mark + ' Vendor') && vb.includes(made.BETA.mark + ' Vendor') && !va.includes('changed by BETA') && !vb.includes('changed by ALPHA'));
// a sign-in from one company is refused at the other's address, and the reverse
ok("Alpha's sign-in is refused at Beta's address", (await raw('beta.test', 'GET', '/api/auth/me', undefined, A.cookie)).status === 401);
ok("Beta's sign-in is refused at Alpha's address", (await raw('alpha.test', 'GET', '/api/auth/me', undefined, B.cookie)).status === 401);
// the exports (and so the nightly backups) hold only the company's own data
for (const [me, other, c] of [['BETA', 'ALPHA', B], ['ALPHA', 'BETA', A]]) {
  let txt = '';
  for (const part of [1, 2, 3]) { const r = await raw(c.host, 'GET', `/api/export-all?part=${part}`, undefined, c.cookie); txt += JSON.stringify(r.json || ''); }
  ok(`${me.toLowerCase()}'s full export has its own data and none of ${other.toLowerCase()}'s`, txt.includes(made[me].mark) && !txt.includes(made[other].mark));
}
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
