// tests/platform.mjs — the operator's control panel (multi-company phase 2), against the four-company test Worker
// (tests/tenants/wrangler.toml: alpha = primary, beta = active in Pune, gamma = suspended, delta = new, no Owner yet).
// Run once on fresh test databases, after tests/tenants.mjs (it signs the Owners in and sets their own passwords):
//   BASE=http://localhost:8788 node tests/platform.mjs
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

// 1. Company identity comes from the company list, not the code
const cb = await raw('beta.test', 'GET', '/api/public/company');
ok("Beta's sign-in page names Beta and its city", cb.json?.data?.name === 'Beta Homes' && cb.json?.data?.city === 'Pune', JSON.stringify(cb.json));
const ca = await raw('alpha.test', 'GET', '/api/public/company');
ok('a company without a city has none (no Mumbai default)', ca.json?.data?.name === 'Alpha Builders' && ca.json?.data?.city === '', JSON.stringify(ca.json));
const meB = await B.call('GET', '/api/auth/me');
ok("Beta's Owner sees Beta as their company, and is not the operator", meB.data?.company?.name === 'Beta Homes' && meB.data?.operator === false);
const meA = await A.call('GET', '/api/auth/me');
ok("Alpha's primary Owner is the operator", meA.data?.operator === true);
const pB = await B.call('POST', '/api/projects', { name: 'Pune Heights ' + run, code: ('PU' + run).slice(0, 10).toUpperCase() });
const pBrow = pB.data && (await B.call('GET', '/api/projects/' + pB.data.id)).data;
const pRow = pBrow && (pBrow.project || pBrow);
ok("a new Beta project starts in Beta's city", pB.status === 200 && pRow && pRow.city === 'Pune', `${pB.status} ${pB.err} ${pRow && pRow.city}`);

// 2. Only the operator opens the panel
ok("Beta's Owner cannot open the control panel", (await B.call('GET', '/api/platform/companies')).status === 403);
const L = await A.call('GET', '/api/platform/companies');
const list = (L.data && L.data.companies) || [];
const by = (s) => list.find((c) => c.slug === s) || {};
ok('the panel lists all four companies', list.length === 4, String(list.length));
ok('Gamma shows as paused (settings file), the others active', by('gamma').status === 'paused' && by('gamma').paused_in === 'settings_file' && by('beta').status === 'active' && by('alpha').status === 'active');
ok("each company's counts come from its own database", by('beta').users >= 1 && by('beta').projects >= 1 && by('delta').users === 0 && by('delta').owners === 0, JSON.stringify([by('beta'), by('delta')]));
ok('the panel stays under 50 database statements', L.q > 0 && L.q <= 50, String(L.q));
console.log(`  panel list: ${L.q} statements for ${list.length} companies`);

// 3. Limits: no deploy needed, plain-language refusal
const set = (slug, body) => A.call('POST', '/api/platform/companies/' + slug, body);
ok('a bad limit is refused', (await set('beta', { max_projects: -3 })).status === 400);
ok('your own company cannot be paused', (await set('alpha', { status: 'suspended' })).status === 400);
ok('Beta cannot change its own limits', (await B.call('POST', '/api/platform/companies/beta', { max_projects: 999 })).status === 403);
const nProj = by('beta').projects + 0;
await set('beta', { max_projects: nProj, max_users: by('beta').users, note: 'Trial till March' });
const over = await B.call('POST', '/api/projects', { name: 'One too many ' + run, code: ('OV' + run).slice(0, 10).toUpperCase() });
ok('a project over the limit is refused with a plain message', over.status === 403 && over.code === 'plan_limit' && /plan allows/.test(over.err || ''), `${over.status} ${over.err}`);
const overU = await B.call('POST', '/api/users', { name: 'Extra', email: `extra-${run}@beta.test`, role: 'viewer' });
ok('a user over the limit is refused', overU.status === 403 && overU.code === 'plan_limit', `${overU.status} ${overU.err}`);
const after = (((await A.call('GET', '/api/platform/companies')).data || {}).companies || []).find((c) => c.slug === 'beta') || {};
ok('the panel shows the limits and the note', after.max_projects === nProj && after.note === 'Trial till March');
await set('beta', { max_projects: null, max_users: null });
const fine = await B.call('POST', '/api/projects', { name: 'Back under ' + run, code: ('BU' + run).slice(0, 10).toUpperCase() });
ok('with the limit cleared, projects can be added again', fine.status === 200, `${fine.status} ${fine.err}`);
const okA = await A.call('POST', '/api/projects', { name: 'Alpha free ' + run, code: ('AF' + run).slice(0, 10).toUpperCase() });
ok('the primary company has no limits', okA.status === 200, `${okA.status} ${okA.err}`);

// 4. Pause and resume Beta from the panel
await set('beta', { status: 'suspended' });
const bl = await raw('beta.test', 'POST', '/api/auth/login', { email: 'owner@beta.test', password: 'BetaStrong-12345' });
ok('a paused company cannot sign in', bl.status === 403 && bl.json?.code === 'tenant_suspended', String(bl.status));
ok("a paused company's open session is refused too", (await B.call('GET', '/api/projects')).status === 403);
ok('the health check still answers for a paused company', (await raw('beta.test', 'GET', '/api/health')).status === 200);
await set('beta', { status: 'active' });
const B2 = await signIn('beta.test', 'owner@beta.test', 'BetaChange12345', 'BetaStrong-12345');
ok('after Resume, Beta signs in again', B2.ok);

// 5. A new company's first Owner
const bad = await A.call('POST', '/api/platform/companies/delta/owner', { name: 'D', email: 'not-an-email' });
ok('a bad email is refused', bad.status === 400);
const nw = await A.call('POST', '/api/platform/companies/delta/owner', { name: 'Delta Owner', email: 'owner@delta.test' });
ok('the first Owner is created with a one-time password', nw.status === 200 && /^[A-Z2-9]{12}$/.test(nw.data?.temporaryPassword || '') && nw.data?.address === 'https://delta.test', `${nw.status} ${nw.err}`);
const again = await A.call('POST', '/api/platform/companies/delta/owner', { name: 'Second', email: 'second@delta.test' });
ok('a second first-Owner is refused', again.status === 409);
ok('the primary company cannot get one from here', (await A.call('POST', '/api/platform/companies/alpha/owner', { name: 'X', email: 'x@alpha.test' })).status === 400);
const D = new C('delta.test');
const dl = await D.call('POST', '/api/auth/login', { email: 'owner@delta.test', password: nw.data?.temporaryPassword || 'x' });
ok("the new Owner signs in at their company's address", dl.status === 200, `${dl.status} ${dl.err}`);
const dme = await D.call('GET', '/api/auth/me');
ok('and must choose their own password first', dme.data?.must_change_password === true);
ok("Delta's Owner is not in Alpha's people list", !JSON.stringify((await A.call('GET', '/api/users')).data || []).includes('owner@delta.test'));
const adl = await raw('alpha.test', 'POST', '/api/auth/login', { email: 'owner@delta.test', password: nw.data?.temporaryPassword || 'x' });
ok("Delta's Owner cannot sign in at Alpha's address", adl.status !== 200);

// 6. Everything the operator did is in Alpha's audit log
const au = JSON.stringify((await A.call('GET', '/api/audit?limit=50')).data || '');
ok('pauses, limits and the new Owner are audited', /platform_update|Beta Homes \(beta\)/.test(au) && /first Owner Delta Owner/.test(au), au.slice(0, 200));

// 7. Phase 4: each company's own Drive and email
const lst = (await A.call('GET', '/api/platform/companies')).data;
const bc = lst && lst.companies.find((c) => c.slug === 'beta');
ok('the panel shows Drive and email for each company', bc && 'drive' in bc && 'own_mail' in bc && bc.shared_mail === true, JSON.stringify(bc));
const sm = await A.call('POST', '/api/platform/companies/beta', { shared_mail: false });
ok('the shared email sender can be switched off for a company', sm.status === 200 && sm.data.shared_mail === 0, `${sm.status} ${sm.err}`);
const bc2 = (await A.call('GET', '/api/platform/companies')).data.companies.find((c) => c.slug === 'beta');
ok('and the panel shows it off', bc2.shared_mail === false);
ok('a wrong value is refused', (await A.call('POST', '/api/platform/companies/beta', { shared_mail: 'maybe' })).status === 400);
await A.call('POST', '/api/platform/companies/beta', { shared_mail: true });
const gs = await B.call('POST', '/api/storage/google/start', {});
const au8 = gs.data && gs.data.authUrl ? new URL(gs.data.authUrl) : null;
ok("Beta's Drive sign-in returns to the main company's address", au8 && au8.searchParams.get('redirect_uri') === 'https://alpha.test/api/storage/google/callback', au8 ? au8.searchParams.get('redirect_uri') : `${gs.status} ${gs.err}`);
ok("and carries Beta's name in its state", au8 && /^beta\./.test(au8.searchParams.get('state') || ''));
const ga = await A.call('POST', '/api/storage/google/start', {});
const aa8 = ga.data && ga.data.authUrl ? new URL(ga.data.authUrl) : null;
ok("the main company's own Drive sign-in is unchanged", aa8 && !/\./.test(aa8.searchParams.get('state') || '') && aa8.searchParams.get('redirect_uri') === 'https://alpha.test/api/storage/google/callback');
// the callback on Alpha's address with Beta's state is answered from Beta's database: a made-up Beta state is "no longer valid", with a link back to Beta
const gcb = await new Promise((resolve) => { http.get({ hostname: BASE.hostname, port: BASE.port, path: '/api/storage/google/callback?code=x&state=beta.madeup', headers: { Host: 'alpha.test' } }, (res) => { let b = ''; res.on('data', (c) => { b += c; }); res.on('end', () => resolve({ status: res.statusCode, body: b })); }); });
ok("a Drive sign-in for Beta is looked up in Beta's database and links back to Beta", gcb.status === 410 && gcb.body.includes('https://beta.test/#storage'), `${gcb.status} ${gcb.body.slice(0, 120)}`);

// a company without its own email uses the main sender, but never sees the main company's sender details
await A.call('POST', '/api/email/settings', { provider: 'smtp', host: 'smtp.alpha-mail.test', port: 465, security: 'ssl', username: 'alpha-sender', from_name: 'Alpha', from_email: 'crm@alpha.test', password: 'AlphaSmtpPass-1' });
const be = await B.call('GET', '/api/email/settings');
ok("Beta's email screen shows the shared sender is in use", be.status === 200 && be.data.shared_sender === true, JSON.stringify(be.data));
ok("and none of Alpha's sender details", be.data && !be.data.host && !be.data.username && !be.data.from_email && !be.data.password_set, JSON.stringify(be.data));
await A.call('POST', '/api/platform/companies/beta', { shared_mail: false });
await new Promise((r) => setTimeout(r, 100));
const be2 = await B.call('GET', '/api/email/settings');
ok('switched off, Beta has no sender until it sets its own', be2.data && be2.data.shared_sender === false, JSON.stringify(be2.data));
await A.call('POST', '/api/platform/companies/beta', { shared_mail: true });


// 8. Phase 5: plan, trial date and requests for a trial
const pt = await A.call('POST', '/api/platform/companies/beta', { plan: 'Trial', trial_ends_on: '2020-01-31' });
ok('a plan and trial end date can be set', pt.status === 200 && pt.data.plan === 'Trial' && pt.data.trial_ends_on === '2020-01-31', `${pt.status} ${pt.err}`);
const bt = (await A.call('GET', '/api/platform/companies')).data.companies.find((c) => c.slug === 'beta');
ok('the panel shows the trial has ended', bt.plan === 'Trial' && bt.trial_days_left < 0, JSON.stringify({ plan: bt.plan, d: bt.trial_days_left }));
ok('a wrong trial date is refused', (await A.call('POST', '/api/platform/companies/beta', { trial_ends_on: 'soon' })).status === 400);
const tcfg = await raw('alpha.test', 'GET', '/api/public/trial-config');
ok('the trial page is on at the main address', tcfg.json && tcfg.json.data.enabled === true);
const tcfgB = await raw('beta.test', 'GET', '/api/public/trial-config');
ok("and off at a customer company's address", tcfgB.json && tcfgB.json.data.enabled === false);
const treq = { company_name: 'Gamma Builders ' + run, contact_name: 'Ravi Test', phone: '9876543210', email: `ravi-${run}@example.com`, city: 'Thane', project_count: 3, message: 'Two towers', consent: true, token: 'ok-token' };
ok('a trial request without the person check is refused', (await raw('alpha.test', 'POST', '/api/public/trial-request', { ...treq, token: 'bad' })).status === 403);
ok('a trial request with a wrong mobile number is refused', (await raw('alpha.test', 'POST', '/api/public/trial-request', { ...treq, phone: '12345' })).status === 400);
ok("a trial request at a customer company's address is refused", (await raw('beta.test', 'POST', '/api/public/trial-request', treq)).status === 503);
const tr = await raw('alpha.test', 'POST', '/api/public/trial-request', treq);
ok('a proper trial request is received', tr.status === 200 && tr.json.data.received === true, `${tr.status} ${JSON.stringify(tr.json)}`);
const tl = await A.call('GET', '/api/platform/trials');
const mine = tl.data && tl.data.requests.find((r) => r.company_name === treq.company_name);
ok('the operator sees it, new, with +91 number', mine && mine.status === 'new' && mine.phone === '+919876543210', JSON.stringify(mine));
ok("a customer company's Owner cannot list trial requests", (await B.call('GET', '/api/platform/trials')).status === 403);
const notes = JSON.stringify((await A.call('GET', '/api/notifications')).data || '');
ok('the operator gets a notification', notes.includes('Trial request: ' + treq.company_name));
const tu = await A.call('POST', '/api/platform/trials/' + (mine && mine.id), { status: 'added' });
ok('a request can be marked added', tu.status === 200 && tu.data.status === 'added', `${tu.status} ${tu.err}`);
ok('a wrong status is refused', (await A.call('POST', '/api/platform/trials/' + (mine && mine.id), { status: 'maybe' })).status === 400);

// 9. Adding a company from inside the CRM (GITHUB_MOCK=1: GitHub is not called)
const nc = { name: 'Epsilon Homes', slug: 'epsilon', address: 'epsilon.test', city: 'Nashik', owner_email: 'owner@epsilon.test', paid_plan: true };
ok("a customer company's Owner cannot add companies", (await B.call('POST', '/api/platform/companies', nc)).status === 403);
ok('without the Workers Paid tick it is refused', (await A.call('POST', '/api/platform/companies', { ...nc, paid_plan: false })).status === 400);
ok('a bad short name is refused', (await A.call('POST', '/api/platform/companies', { ...nc, slug: 'Bad Name!' })).status === 400);
ok('a short name already in use is refused', (await A.call('POST', '/api/platform/companies', { ...nc, slug: 'beta' })).status === 400);
ok('an address already in use is refused', (await A.call('POST', '/api/platform/companies', { ...nc, address: 'beta.test' })).status === 400);
const ncr = await A.call('POST', '/api/platform/companies', nc);
ok('a proper company is sent to GitHub', ncr.status === 200 && ncr.data.status === 'sent' && ncr.data.host === 'epsilon.test', `${ncr.status} ${ncr.err}`);
ok('the same company twice is refused while it is being added', (await A.call('POST', '/api/platform/companies', nc)).status === 409);
const ncl = await A.call('GET', '/api/platform/company-requests');
const ncm = ncl.data && ncl.data.requests.find((r) => r.slug === 'epsilon');
ok('the operator sees it as being added', ncm && ncm.status === 'sent' && ncl.data.key_set === true, JSON.stringify(ncl.data));
ok("a customer company's Owner cannot see the requests", (await B.call('GET', '/api/platform/company-requests')).status === 403);
const nca = JSON.stringify((await A.call('GET', '/api/audit?limit=20')).data || '');
ok('adding a company is in the audit log', nca.includes('Epsilon Homes (epsilon.test) sent to GitHub'));

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
