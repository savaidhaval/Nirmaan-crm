// tests/projpicker.mjs: multi-company phase 3, figures on the Welcome page's project cards (GET /api/projects/cards).
const BASE = process.env.BASE || 'http://localhost:8787';
let pass = 0, fail = 0;
const ok = (n, c, x = '') => { c ? pass++ : fail++; console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${c ? '' : '  ' + x}`); };
class C { constructor() { this.cookie = ''; }
  async call(m, p, b) { const h = { 'X-NirmaanCRM': '1' }; if (this.cookie) h.cookie = this.cookie; let body = b; if (b) { h['Content-Type'] = 'application/json'; body = JSON.stringify(b); }
    const r = await fetch(BASE + p, { method: m, headers: h, body, redirect: 'manual' }); const sc = r.headers.get('set-cookie'); if (sc) this.cookie = sc.split(';')[0]; let d = null; try { d = await r.json(); } catch (e) { /* */ }
    return { status: r.status, data: d && d.data, err: d && d.error, n: Number(r.headers.get('X-Query-Count') || 0) }; } }
const run = Date.now().toString(36);
const o = new C(); await o.call('POST', '/api/auth/login', { email: process.env.OWNER_EMAIL, password: process.env.OWNER_PASSWORD });
const pid = (await o.call('POST', '/api/projects', { name: 'Picker ' + run, code: ('PK' + run).toUpperCase().slice(0, 12), type: 'new_build' })).data.id;
ok('a test project is created', !!pid);
for (let i = 1; i <= 3; i++) await o.call('POST', '/api/sales/inventory', { project_id: pid, wing: 'A', floor: 1, unit_no: `${i}${run.slice(-3)}`, price_paise: 10000000, rera_carpet_sqft: 500 });
const c = await o.call('GET', '/api/projects/cards');
ok('the Owner gets project figures', c.status === 200 && c.data && typeof c.data.cards === 'object', `${c.status} ${c.err}`);
ok('"cards" is not read as a project number', c.status !== 404 && !(c.data && c.data.project));
const mine = c.data && c.data.cards && c.data.cards[pid];
ok('the new project shows 3 units, 0 sold', mine && mine.units === 3 && mine.sold === 0, JSON.stringify(mine));
ok('figures use at most 6 database statements', c.n > 0 && c.n <= 6, String(c.n));
// flats and shops are counted apart (Dhaval, 30 Dec 2026: "6 of 9 flats sold, 3 shops unsold")
ok('a project without shops counts none', mine && mine.shops === 0 && mine.shops_sold === 0, JSON.stringify(mine));
for (let i = 1; i <= 2; i++) await o.call('POST', '/api/sales/inventory', { project_id: pid, wing: 'A', floor: 0, unit_no: `S${i}${run.slice(-3)}`, type: 'Shop', price_paise: 10000000, rera_carpet_sqft: 200 });
const c2 = await o.call('GET', '/api/projects/cards'), two = c2.data.cards[pid];
ok('two shops are counted as shops', two.units === 5 && two.shops === 2 && two.shops_sold === 0, JSON.stringify(two));
const ov = await o.call('GET', `/api/projects/${pid}/overview`), sales = ov.data && ov.data.sales;
ok('the project page has the same counts', sales && sales.units === 5 && sales.shops === 2 && sales.shops_sold === 0, JSON.stringify(sales));
// a role without Sales sees no sales figures
const em = `pk-hr-${run}@test.local`;
const nu = await o.call('POST', '/api/users', { name: 'pk hr', email: em, role: 'hr', projects: [pid] });
const hr = new C(); await hr.call('POST', '/api/auth/login', { email: em, password: nu.data && nu.data.temporaryPassword });
await hr.call('POST', '/api/auth/change-password', { currentPassword: nu.data && nu.data.temporaryPassword, newPassword: 'PkStrongPass-' + run });
await hr.call('POST', '/api/auth/login', { email: em, password: 'PkStrongPass-' + run });
const h = await hr.call('GET', '/api/projects/cards');
ok('HR may open the figures', h.status === 200, `${h.status} ${h.err}`);
ok('HR sees no unit or dues figures', !h.data || !h.data.cards || !Object.values(h.data.cards).some((x) => x.units != null || x.overdue_count != null), JSON.stringify(h.data));
const anon = await new C().call('GET', '/api/projects/cards');
ok('no sign-in, no figures (401)', anon.status === 401, String(anon.status));
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
