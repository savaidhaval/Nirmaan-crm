// tests/tenants_unit.mjs — the company directory (src/core/tenants.js) without a Worker: config checks, address lookup,
// and that each company gets its own database, keys and Owner login. Run: node tests/tenants_unit.mjs
import { loadTenants, resolveTenant, tenantEnv, cronTenants, secretName } from '../src/core/tenants.js';

let pass = 0, fail = 0;
const ok = (n, c, x = '') => { c ? pass++ : fail++; console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${c ? '' : '  ' + x}`); };
const throws = (fn) => { try { fn(); return false; } catch (e) { return e.message; } };
const fakeDb = (name) => ({ name, prepare() { return null; } });
const T = (list) => ({ TENANTS: JSON.stringify(list) });
const good = [
  { slug: 'st', name: 'S&T', hosts: ['crm.example.in'], db: 'DB', primary: true },
  { slug: 'acme-homes', name: 'Acme Homes', hosts: ['acme.example.in'], db: 'DB_ACME_HOMES', owner_email: 'Boss@Acme.in' },
  { slug: 'old', name: 'Old Co', hosts: ['old.example.in'], db: 'DB_OLD', status: 'suspended' },
];
const base = { ...T(good), DB: fakeDb('st'), DB_ACME_HOMES: fakeDb('acme'), DB_OLD: fakeDb('old'), APP_KEY: 'k-main', SESSION_SECRET: 's-main',
  OWNER_EMAIL: 'owner@st.in', OWNER_PASSWORD: 'p-main', WEBHOOK_SECRET: 'w-main', OWNER_PASSWORD_ACME_HOMES: 'p-acme', EXTERNAL_URL: 'https://crm.example.in' };

ok('no TENANTS means the old single-company mode', resolveTenant({}, 'x.y').mode === 'single' && cronTenants({})[0] === null);
ok('bad JSON is refused', /not valid JSON/.test(throws(() => loadTenants({ TENANTS: '[{' }))));
ok('two primaries are refused', /exactly one/.test(throws(() => loadTenants(T([{ ...good[0] }, { ...good[1], primary: true }])))));
ok('no primary is refused', /exactly one/.test(throws(() => loadTenants(T([good[1]])))));
ok('one address for two companies is refused', /two companies/.test(throws(() => loadTenants(T([good[0], { ...good[1], hosts: ['crm.example.in'] }])))));
ok('one database for two companies is refused', /two companies/.test(throws(() => loadTenants(T([good[0], { ...good[1], db: 'DB' }])))));
ok('a bad slug is refused', /slug/.test(throws(() => loadTenants(T([{ ...good[0], slug: 'Bad Slug' }])))));
ok('a company without an address is refused', /hosts/.test(throws(() => loadTenants(T([{ ...good[0], hosts: [] }])))));
ok('an unknown status is refused', /status/.test(throws(() => loadTenants(T([{ ...good[0], status: 'paused' }])))));

ok('an address finds its company (any case)', resolveTenant(base, 'ACME.example.in').tenant.slug === 'acme-homes');
ok('an unknown address redirects to the primary company', resolveTenant(base, 'evil.example').mode === 'redirect' && resolveTenant(base, 'evil.example').tenant.slug === 'st');
ok('localhost opens the primary company', resolveTenant(base, 'localhost').tenant.slug === 'st');
ok('nightly jobs list only active companies', cronTenants(base).map((t) => t.slug).join() === 'st,acme-homes');
ok('per-company secret names', secretName('acme-homes', 'APP_KEY') === 'APP_KEY_ACME_HOMES');

const cfg = loadTenants(base);
const st = tenantEnv(base, cfg.bySlug.get('st'));
const acme = tenantEnv(base, cfg.bySlug.get('acme-homes'));
ok('the primary company keeps its database', st.DB.name === 'st');
ok('the primary company keeps every original key and login', st.APP_KEY === 'k-main' && st.SESSION_SECRET === 's-main' && st.OWNER_PASSWORD === 'p-main' && st.WEBHOOK_SECRET === 'w-main');
ok('another company opens only its own database', acme.DB.name === 'acme');
ok("another company's links use its own address", acme.EXTERNAL_URL === 'https://acme.example.in');
ok('another company gets its own encryption key', acme.APP_KEY && acme.APP_KEY !== st.APP_KEY);
ok('another company gets its own signing key', acme.SESSION_SECRET && acme.SESSION_SECRET !== st.SESSION_SECRET);
ok('a company-specific key wins when set', tenantEnv({ ...base, APP_KEY_ACME_HOMES: 'k-acme' }, cfg.bySlug.get('acme-homes')).APP_KEY === 'k-acme');
ok("another company never inherits the original Owner's login", acme.OWNER_EMAIL === 'boss@acme.in' && acme.OWNER_PASSWORD === 'p-acme');
ok("another company never inherits the original webhook secret", acme.WEBHOOK_SECRET === undefined);
ok('a company with no first-login password set has no Owner bootstrap', tenantEnv(base, cfg.bySlug.get('old')).OWNER_PASSWORD === undefined);
ok('a missing database binding is a clear error', /no database binding/.test(throws(() => tenantEnv({ ...base, DB_OLD: undefined }, cfg.bySlug.get('old')))));
ok('the original env object is untouched', base.APP_KEY === 'k-main' && base.DB.name === 'st');

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
