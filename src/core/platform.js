// platform.js — the operator's controls over the companies that rent the CRM (multi-company phase 2).
//
// The company list itself is wrangler.toml TENANTS (core/tenants.js): adding a company needs a database and an address,
// which only a deploy can give. What the operator changes day to day lives in the primary company's database,
// table platform_companies, so it takes effect without a deploy:
//   - pause / resume a company (a paused company cannot sign in, its nightly jobs stop, its data is kept)
//   - limits: most active users, most projects
// Read at most once a minute per Worker isolate, so a request pays nothing extra most of the time.
import { loadTenants } from './tenants.js';

const TTL_MS = 60000;
let cache = { at: 0, rows: new Map() };

function rawEnv(env) { return (env && env.RAW_ENV) || env; }

// The database that holds the operator's controls: the primary company's. Null when TENANTS is unset (one company).
export function platformDb(env) {
  const raw = rawEnv(env);
  const cfg = loadTenants(raw);
  return cfg ? raw[cfg.primary.db] || null : null;
}

export async function companyControls(env, fresh = false) {
  const db = platformDb(env);
  if (!db) return new Map();
  if (!fresh && Date.now() - cache.at < TTL_MS) return cache.rows;
  try {
    const r = await db.prepare('SELECT * FROM platform_companies').all();   // * so a newer column never breaks pausing before its migration runs
    cache = { at: Date.now(), rows: new Map((r.results || []).map((x) => [x.slug, x])) };
  } catch (e) {
    cache = { at: Date.now(), rows: new Map() };   // before migration 0065 runs there is no table: nothing is paused or limited
  }
  return cache.rows;
}

export function forgetControls() { cache = { at: 0, rows: new Map() }; }

// Is this company paused? The primary company can never be paused from the panel (that would lock the operator out).
export async function isPaused(env, tenant) {
  if (!tenant) return false;
  if (tenant.status === 'suspended') return true;
  if (tenant.primary) return false;
  const row = (await companyControls(env)).get(tenant.slug);
  return !!(row && row.status === 'suspended');
}

// The company's name and home city, for screens and the assistant. One company (TENANTS unset) keeps the old Mumbai default.
export function companyInfo(env) {
  const t = env && env.TENANT;
  if (!t) return { slug: null, name: 'NirmaanCRM', city: 'Mumbai', primary: true };
  return { slug: t.slug, name: t.name, city: t.city || '', primary: !!t.primary };
}
export function companyCity(env) { return companyInfo(env).city; }

// A plain-language refusal when adding one more user or project would pass the company's limit; null when it is fine.
// The primary company has no limits. Two small statements at most, only when a limit is set.
export async function limitRefusal(env, kind) {
  const t = env && env.TENANT;
  if (!t || t.primary) return null;
  const row = (await companyControls(env)).get(t.slug);
  const max = row && Number(kind === 'users' ? row.max_users : row.max_projects);
  if (!max) return null;
  const sql = kind === 'users'
    ? 'SELECT COUNT(*) AS n FROM users WHERE deleted_at IS NULL AND active = 1 AND deactivated_at IS NULL'
    : 'SELECT COUNT(*) AS n FROM projects WHERE deleted_at IS NULL';
  const n = Number(((await env.DB.prepare(sql).first()) || {}).n || 0);
  if (n < max) return null;
  return kind === 'users'
    ? `Your plan allows ${max} active users and all are in use. Deactivate someone, or ask NirmaanCRM support to raise the limit.`
    : `Your plan allows ${max} projects and all are in use. Ask NirmaanCRM support to raise the limit.`;
}
