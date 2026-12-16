// scripts/new-company.mjs — add a company to wrangler.toml (multi-company phase 2).
// Used by the "Add a company" GitHub Action (.github/workflows/add-company.yml) after it has created the company's
// database; can also be run by hand:
//   node scripts/new-company.mjs --slug acme --name "Acme Homes" --host acme.ssavai.com --email owner@acme.in \
//        --city Pune --db-id <database_id from: npx wrangler d1 create nirmaan-db-acme>
//   node scripts/new-company.mjs --check --slug acme --name "Acme Homes" --host acme.ssavai.com   (checks only, changes nothing)
// It adds three things: the database binding DB_<SLUG>, the address as a custom domain, and the TENANTS entry.
// The deploy that follows applies every migration to the new database and publishes the address.
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const SLUG_RE = /^[a-z0-9](?:[a-z0-9-]{0,30}[a-z0-9])?$/;
const HOST_RE = /^(?=.{4,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$/;
const EMAIL_RE = /^[^\s@"']+@[^\s@"']+\.[^\s@"']+$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export function bindingFor(slug) { return `DB_${slug.toUpperCase().replace(/-/g, '_')}`; }

// Returns the new wrangler.toml text, or throws a plain-language error. Pure: easy to test.
export function addCompany(toml, o, { check = false } = {}) {
  const slug = String(o.slug || '').trim().toLowerCase();
  const name = String(o.name || '').trim();
  const host = String(o.host || '').trim().toLowerCase();
  const email = String(o.email || '').trim().toLowerCase();
  const city = String(o.city || '').trim();
  const dbId = String(o.dbId || '').trim();
  if (!SLUG_RE.test(slug)) throw new Error('Short name (slug) must be lowercase letters, digits or dashes, e.g. acme-homes.');
  if (!name || name.length > 100 || /['"\\]/.test(name)) throw new Error('Company name is needed (no quote marks, up to 100 letters).');
  if (!HOST_RE.test(host)) throw new Error('Web address must look like acme.ssavai.com (no https://, no slash).');
  if (email && !EMAIL_RE.test(email)) throw new Error('Owner email does not look right.');
  if (city.length > 60 || /['"\\]/.test(city)) throw new Error('City: up to 60 letters, no quote marks.');
  if (!check && !UUID_RE.test(dbId)) throw new Error('database id missing: create the database first (npx wrangler d1 create nirmaan-db-' + slug + ').');

  const m = toml.match(/^TENANTS = '(.*)'$/m);
  if (!m) throw new Error('wrangler.toml has no TENANTS line.');
  const list = JSON.parse(m[1]);
  if (list.some((t) => t.slug === slug)) throw new Error(`A company with the short name "${slug}" already exists.`);
  if (list.some((t) => (t.hosts || []).includes(host))) throw new Error(`The address ${host} is already used by another company.`);
  const binding = bindingFor(slug);
  if (new RegExp(`binding = "${binding}"`).test(toml)) throw new Error(`The database binding ${binding} already exists.`);
  if (check) return toml;

  const entry = { slug, name, hosts: [host], db: binding, status: 'active' };
  if (email) entry.owner_email = email;
  if (city) entry.city = city;
  list.push(entry);
  let out = toml.replace(m[0], `TENANTS = '${JSON.stringify(list)}'`);

  // routes: add the address as a custom domain (Cloudflare makes the DNS record on deploy when the domain is in this account)
  const r = out.match(/^routes = \[(.*)\]$/m);
  if (!r) throw new Error('wrangler.toml has no routes line.');
  out = out.replace(r[0], `routes = [${r[1]}, { pattern = "${host}", custom_domain = true }]`);

  // the database block goes right after the last production [[d1_databases]] block (before [assets])
  const block = `[[d1_databases]]\nbinding = "${binding}"\ndatabase_name = "nirmaan-db-${slug}"\ndatabase_id = "${dbId}"\n\n`;
  const at = out.indexOf('[assets]');
  if (at < 0) throw new Error('wrangler.toml has no [assets] section.');
  out = out.slice(0, at) + block + out.slice(at);
  return out;
}

function args(argv) {
  const o = {}; let check = false;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--check') { check = true; continue; }
    const k = { '--slug': 'slug', '--name': 'name', '--host': 'host', '--email': 'email', '--city': 'city', '--db-id': 'dbId' }[a];
    if (k) o[k] = argv[++i];
  }
  return { o, check };
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const file = new URL('../wrangler.toml', import.meta.url);
  const { o, check } = args(process.argv.slice(2));
  try {
    const before = readFileSync(file, 'utf8');
    const after = addCompany(before, o, { check });
    if (!check) writeFileSync(file, after);
    console.log(check ? 'OK: the company can be added.' : `Added ${o.slug} to wrangler.toml.`);
  } catch (e) {
    console.error(e.message);
    process.exit(1);
  }
}
