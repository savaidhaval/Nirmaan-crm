// tests/tenants.mjs — one CRM, many companies: each company's web address opens only its own database.
// Runs against the three-company test Worker in tests/tenants/wrangler.toml (alpha = primary, beta = active, gamma = suspended).
// Start it first (see the comment at the top of that file), then: BASE=http://localhost:8788 LOG=<dev log> node tests/tenants.mjs
import http from 'node:http';
import { readFileSync } from 'node:fs';

const BASE = new URL(process.env.BASE || 'http://localhost:8788');
let pass = 0, fail = 0;
const ok = (n, c, x = '') => { c ? pass++ : fail++; console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${c ? '' : '  ' + x}`); };
const run = Date.now().toString(36);

// Plain node:http so the Host header (the company's web address) can be set freely.
function raw(host, method, path, body, cookie) {
  return new Promise((resolve, reject) => {
    const headers = { Host: host, 'X-NirmaanCRM': '1' };
    if (cookie) headers.cookie = cookie;
    let data;
    if (body !== undefined) { data = JSON.stringify(body); headers['Content-Type'] = 'application/json'; headers['Content-Length'] = Buffer.byteLength(data); }
    const req = http.request({ hostname: BASE.hostname, port: BASE.port, path, method, headers }, (res) => {
      let buf = ''; res.setEncoding('utf8'); res.on('data', (c) => { buf += c; });
      res.on('end', () => { let j = null; try { j = JSON.parse(buf); } catch (e) { /* html */ } resolve({ status: res.statusCode, headers: res.headers, text: buf, json: j }); });
    });
    req.on('error', reject);
    if (data) req.write(data);
    req.end();
  });
}
class C {
  constructor(host) { this.host = host; this.cookie = ''; }
  async call(m, p, b) {
    const r = await raw(this.host, m, p, b, this.cookie);
    const sc = r.headers['set-cookie']; if (sc && sc.length) this.cookie = String(sc[0]).split(';')[0];
    return { status: r.status, data: r.json && r.json.data, err: r.json && r.json.error, code: r.json && r.json.code };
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
const listOf = (d) => (Array.isArray(d) ? d : (d && d.projects) || []);

// 1. Each address opens its own company
const h = async (host) => (await raw(host, 'GET', '/api/health')).json;
ok('alpha.test opens Alpha', (await h('alpha.test'))?.company === 'alpha');
ok('beta.test opens Beta', (await h('beta.test'))?.company === 'beta');
ok("Beta's second address opens Beta too", (await h('www.beta.test'))?.company === 'beta');
ok('localhost opens the primary company', (await h(`localhost:${BASE.port}`))?.company === 'alpha');
const unk = await raw('unknown.test', 'GET', '/api/health?x=1');
ok('an unknown address is sent to the primary company', unk.status === 308 && unk.headers.location === 'https://alpha.test/api/health?x=1', `${unk.status} ${unk.headers.location}`);

// 2. A suspended company is paused: no login, a plain "paused" page, no company data
const gl = await raw('gamma.test', 'POST', '/api/auth/login', { email: 'owner@gamma.test', password: 'GammaChange12345' });
ok('a suspended company cannot sign in', gl.status === 403 && gl.json && gl.json.code === 'tenant_suspended', `${gl.status}`);
ok('the sign-in error says the account is paused', /paused/i.test((gl.json && gl.json.error) || ''));
// Static screens (the login page) are served without the Worker; every page the Worker serves is paused, e.g. a share link.
const gp = await raw('gamma.test', 'GET', '/s/some-share-token');
ok('a suspended company\'s share links show the paused page', gp.status === 403 && /paused/i.test(gp.text) && gp.text.includes('Gamma Realty'), String(gp.status));

// 3. Each company has its own Owner; logins do not cross over
const A = await signIn('alpha.test', 'owner@alpha.test', 'AlphaChange12345', 'AlphaStrong-12345');
const B = await signIn('beta.test', 'owner@beta.test', 'BetaChange12345', 'BetaStrong-12345');
ok("Alpha's Owner signs in on Alpha", A.ok);
ok("Beta's Owner signs in on Beta with Beta's own first password", B.ok);
ok("Alpha's Owner cannot sign in on Beta", (await new C('beta.test').call('POST', '/api/auth/login', { email: 'owner@alpha.test', password: 'AlphaStrong-12345' })).status !== 200);
ok("Beta's Owner cannot sign in on Alpha", (await new C('alpha.test').call('POST', '/api/auth/login', { email: 'owner@beta.test', password: 'BetaStrong-12345' })).status !== 200);
ok("Beta does not accept Alpha's original Owner password", (await new C('beta.test').call('POST', '/api/auth/login', { email: 'owner@alpha.test', password: 'AlphaChange12345' })).status !== 200);

// 4. A session from one company is worthless on another
const stolen = new C('beta.test'); stolen.cookie = A.cookie;
const sr = await stolen.call('GET', '/api/projects');
ok("Alpha's session cookie is refused on Beta", sr.status === 401, String(sr.status));
const back = await A.call('GET', '/api/projects');
ok("Alpha's session still works on Alpha", back.status === 200, String(back.status));

// 5. Data stays inside its company, even with the same project code
const code = ('TN' + run).toUpperCase().slice(0, 12);
const pa = await A.call('POST', '/api/projects', { name: `Alpha Tower ${run}`, code, type: 'new_build' });
ok('Alpha creates a project', pa.status === 200 && pa.data && pa.data.id, `${pa.status} ${pa.err}`);
const pb = await B.call('POST', '/api/projects', { name: `Beta Heights ${run}`, code, type: 'new_build' });
ok('Beta can use the same project code (separate databases)', pb.status === 200 && pb.data && pb.data.id, `${pb.status} ${pb.err}`);
const la = listOf((await A.call('GET', '/api/projects')).data).map((p) => p.name);
const lb = listOf((await B.call('GET', '/api/projects')).data).map((p) => p.name);
ok("Alpha's list has Alpha's project only", la.includes(`Alpha Tower ${run}`) && !la.includes(`Beta Heights ${run}`), la.join(', '));
ok("Beta's list has Beta's project only", lb.includes(`Beta Heights ${run}`) && !lb.includes(`Alpha Tower ${run}`), lb.join(', '));
if (pa.data && pa.data.id) {
  const peek = await B.call('GET', `/api/projects/${pa.data.id}`);
  const leaked = peek.status === 200 && JSON.stringify(peek.data || {}).includes(`Alpha Tower ${run}`);
  ok("Beta cannot open Alpha's project by its number", !leaked, String(peek.status));
}
const ua = JSON.stringify((await A.call('GET', '/api/users')).data || []);
const ub = JSON.stringify((await B.call('GET', '/api/users')).data || []);
ok("Alpha's people list has no one from Beta", ua.includes('owner@alpha.test') && !ua.includes('owner@beta.test'));
ok("Beta's people list has no one from Alpha", ub.includes('owner@beta.test') && !ub.includes('owner@alpha.test'));

// 6. Nightly jobs run once per active company, each on its own database, and never for a suspended one
if (process.env.LOG) {
  await raw(`localhost:${BASE.port}`, 'GET', '/__scheduled?cron=30+20+*+*+*');
  await new Promise((r) => setTimeout(r, 2500));
  const log = readFileSync(process.env.LOG, 'utf8');
  const lines = log.split('\n').filter((l) => l.includes('QCRON 30 20 * * *'));
  ok('the nightly job ran for Alpha', lines.some((l) => l.includes('[alpha]')), lines.join(' | '));
  ok('the nightly job ran for Beta', lines.some((l) => l.includes('[beta]')), lines.join(' | '));
  ok('the nightly job skipped suspended Gamma', !lines.some((l) => l.includes('[gamma]')), lines.join(' | '));
  const q = lines.map((l) => Number((l.match(/\] (\d+)/) || [])[1] || 0));
  ok('each company run stays under 50 database statements', q.length > 0 && q.every((n) => n <= 50), q.join(', '));
  console.log('  nightly statements per company:', lines.map((l) => l.replace(/.*QCRON /, '')).join(' | '));
}

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
