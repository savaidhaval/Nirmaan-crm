// tenants.js — one CRM, many companies, one database each (multi-company phase 1).
//
// The company list lives in the TENANTS variable (wrangler.toml [vars], JSON). Each entry:
//   { "slug": "st", "name": "S&T Corporation", "hosts": ["crm.ssavai.com"], "db": "DB",
//     "status": "active", "primary": true, "owner_email": "owner@company.in", "city": "Mumbai" }
// - slug: short lowercase id (a-z, 0-9, -). Used to name per-company secrets: OWNER_PASSWORD_<SLUG>, APP_KEY_<SLUG>, ...
// - hosts: the web addresses that open this company. The first one is its public address (links in emails).
// - db: the name of this company's D1 binding in wrangler.toml. Every company has its own database, so one
//   company's queries can never reach another company's rows.
// - status: "active" or "suspended" (suspended companies get a "paused" page and no nightly jobs).
// - city: the company's home city (optional). New projects start with it and the assistant mentions it.
// - The operator's control panel (core/platform.js) can pause a company or set its limits without a deploy;
//   those choices live in the primary company's database and are checked on every request.
// - primary: the original company. It keeps the Worker-wide secrets exactly as before, so nothing already
//   encrypted or signed changes. Addresses that match no company (old links, bare IPs) are sent to it.
//
// With TENANTS unset the CRM runs as a single company on env.DB, exactly as it always has (local tests, staging).

const SLUG_RE = /^[a-z0-9](?:[a-z0-9-]{0,30}[a-z0-9])?$/;
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

let parsedFor = null;   // the TENANTS string the cache below was built from
let parsed = null;

// Parse and check TENANTS once per isolate. Throws a plain-language error when the list is malformed,
// because guessing which database to open is never safe.
export function loadTenants(env) {
  const raw = env.TENANTS;
  if (raw === undefined || raw === null || String(raw).trim() === '') return null;
  const str = typeof raw === 'string' ? raw : JSON.stringify(raw);
  if (parsedFor === str) return parsed;
  let list;
  try { list = JSON.parse(str); } catch (e) { throw new Error('TENANTS is not valid JSON.'); }
  if (!Array.isArray(list) || !list.length) throw new Error('TENANTS must be a non-empty list of companies.');
  const slugs = new Set(), hosts = new Map(), dbs = new Set();
  let primaries = 0;
  const out = list.map((t, i) => {
    if (!t || typeof t !== 'object') throw new Error(`TENANTS entry ${i + 1} is not an object.`);
    const slug = String(t.slug || '');
    if (!SLUG_RE.test(slug)) throw new Error(`TENANTS entry ${i + 1}: slug "${slug}" must be lowercase letters, digits or dashes.`);
    if (slugs.has(slug)) throw new Error(`TENANTS: slug "${slug}" is used twice.`);
    slugs.add(slug);
    const db = String(t.db || '');
    if (!/^[A-Z][A-Z0-9_]*$/.test(db)) throw new Error(`TENANTS "${slug}": db must be a D1 binding name such as DB_${slug.toUpperCase().replace(/-/g, '_')}.`);
    if (dbs.has(db)) throw new Error(`TENANTS: database ${db} is given to two companies.`);
    dbs.add(db);
    const hs = (Array.isArray(t.hosts) ? t.hosts : []).map((h) => String(h).trim().toLowerCase()).filter(Boolean);
    if (!hs.length) throw new Error(`TENANTS "${slug}": give at least one web address in hosts.`);
    for (const h of hs) {
      if (hosts.has(h)) throw new Error(`TENANTS: address ${h} is given to two companies.`);
      hosts.set(h, slug);
    }
    const status = t.status === 'suspended' ? 'suspended' : 'active';
    if (t.status && !['active', 'suspended'].includes(t.status)) throw new Error(`TENANTS "${slug}": status must be active or suspended.`);
    if (t.primary) primaries++;
    return {
      slug, db, hosts: hs, status,
      name: String(t.name || slug),
      primary: !!t.primary,
      owner_email: t.owner_email ? String(t.owner_email).trim().toLowerCase() : null,
      city: t.city ? String(t.city).trim().slice(0, 60) : '',
    };
  });
  if (primaries !== 1) throw new Error('TENANTS: exactly one company must be marked "primary": true.');
  parsed = { list: out, byHost: hosts, bySlug: new Map(out.map((t) => [t.slug, t])), primary: out.find((t) => t.primary) };
  parsedFor = str;
  return parsed;
}

// Which company does this address belong to?
//   { mode: 'single' }                       TENANTS unset: the old single-company behaviour
//   { mode: 'tenant', tenant }               a known address
//   { mode: 'redirect', tenant }             an unknown address: send it to the primary company's address
// Local addresses (wrangler dev, tests) open the primary company.
export function resolveTenant(env, hostname) {
  const cfg = loadTenants(env);
  if (!cfg) return { mode: 'single' };
  const host = String(hostname || '').toLowerCase();
  const slug = cfg.byHost.get(host);
  if (slug) return { mode: 'tenant', tenant: cfg.bySlug.get(slug) };
  if (LOCAL_HOSTS.has(host)) return { mode: 'tenant', tenant: cfg.primary };
  return { mode: 'redirect', tenant: cfg.primary };
}

// Name of a per-company secret, e.g. secretName('acme-homes', 'APP_KEY') -> 'APP_KEY_ACME_HOMES'.
export function secretName(slug, base) {
  return `${base}_${String(slug).toUpperCase().replace(/-/g, '_')}`;
}

// Build the env one company's request or nightly job sees. Everything below the entry point keeps using
// env.DB, env.APP_KEY, env.EXTERNAL_URL ... and so only ever touches that company's database and keys.
export function tenantEnv(env, tenant) {
  if (!tenant) return env;
  const db = env[tenant.db];
  if (!db || typeof db.prepare !== 'function') throw new Error(`Company "${tenant.slug}" has no database binding ${tenant.db}.`);
  const over = {
    DB: db,
    TENANT: { slug: tenant.slug, name: tenant.name, primary: tenant.primary, status: tenant.status, city: tenant.city || '' },
    RAW_ENV: env,   // the Worker's own env: only the operator's control panel (core/platform.js) reads other companies' databases
    EXTERNAL_URL: `https://${tenant.hosts[0]}`,
  };
  if (!tenant.primary) {
    // Other companies never inherit the original company's owner login or webhook secret: each sets its own
    // (wrangler secret put OWNER_PASSWORD_<SLUG>, WEBHOOK_SECRET_<SLUG>). Without them, that feature stays off.
    over.OWNER_EMAIL = tenant.owner_email || undefined;
    over.OWNER_PASSWORD = env[secretName(tenant.slug, 'OWNER_PASSWORD')] || undefined;
    over.WEBHOOK_SECRET = env[secretName(tenant.slug, 'WEBHOOK_SECRET')] || undefined;
    // Encryption and signing keys: a company's own secret when set, else one derived from the Worker key and
    // the company's slug, so no two companies share a key and the original company's data is untouched.
    over.APP_KEY = env[secretName(tenant.slug, 'APP_KEY')] || (env.APP_KEY ? `${env.APP_KEY}|tenant:${tenant.slug}` : undefined);
    over.SESSION_SECRET = env[secretName(tenant.slug, 'SESSION_SECRET')] || (env.SESSION_SECRET ? `${env.SESSION_SECRET}|tenant:${tenant.slug}` : undefined);
  }
  return Object.assign(Object.create(env), over);
}

// Companies whose nightly and hourly jobs should run. Single-company mode returns [null] (use env as is).
export function cronTenants(env) {
  const cfg = loadTenants(env);
  if (!cfg) return [null];
  return cfg.list.filter((t) => t.status === 'active');
}

// Key for per-company caches inside one Worker isolate.
export function tenantKey(env) {
  return (env && env.TENANT && env.TENANT.slug) || '_';
}

// The page a suspended company sees. No company data is read.
export function suspendedResponse(tenant, path) {
  const msg = 'This company account is paused. Please contact NirmaanCRM support.';
  if (path.startsWith('/api/')) return Response.json({ ok: false, error: msg, code: 'tenant_suspended' }, { status: 403 });
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Account paused</title>
<style>body{font:18px/1.5 system-ui,sans-serif;margin:0;display:grid;place-items:center;min-height:100vh;background:#f5f5f7;color:#1d1d1f}main{max-width:28rem;padding:2rem;text-align:center}h1{font-size:24px}</style></head>
<body><main><h1>${esc(tenant.name)}</h1><p>${msg}</p></main></body></html>`;
  return new Response(html, { status: 403, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } });
}

// Google sends every company's Drive sign-in back to ONE address (the primary company's), so the Google OAuth client
// needs only that one redirect URI however many companies there are (multi-company phase 4).
// googleCallbackBase: where the callback goes; googleStatePrefix: '<slug>.' for other companies, '' otherwise.
export function googleCallbackBase(env) {
  const cfg = env && env.TENANT && env.RAW_ENV ? loadTenants(env.RAW_ENV) : null;
  return cfg ? `https://${cfg.primary.hosts[0]}` : null;
}
export function googleStatePrefix(env) {
  return env && env.TENANT && !env.TENANT.primary ? `${env.TENANT.slug}.` : '';
}
// On the primary address, a callback whose state starts with another company's slug belongs to that company.
export function tenantForGoogleCallback(env, tenant, state) {
  const cfg = loadTenants(env);
  if (!cfg || !tenant || !tenant.primary) return tenant;
  const m = /^([a-z0-9-]+)\./.exec(String(state || ''));
  const other = m && cfg.bySlug.get(m[1]);
  return other && !other.primary ? other : tenant;
}
