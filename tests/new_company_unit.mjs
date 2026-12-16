// tests/new_company_unit.mjs — scripts/new-company.mjs adds a company to wrangler.toml correctly and refuses bad input.
import { readFileSync } from 'node:fs';
import { addCompany, bindingFor } from '../scripts/new-company.mjs';

let pass = 0, fail = 0;
const ok = (n, c, x = '') => { c ? pass++ : fail++; console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${c ? '' : '  ' + x}`); };
const throws = (n, f, re) => { try { f(); ok(n, false, 'did not refuse'); } catch (e) { ok(n, re.test(e.message), e.message); } };

const toml = readFileSync(new URL('../wrangler.toml', import.meta.url), 'utf8');
const ID = '12345678-90ab-cdef-1234-567890abcdef';
const good = { slug: 'acme-homes', name: 'Acme Homes Pvt Ltd', host: 'acme.ssavai.com', email: 'Owner@Acme.in', city: 'Pune', dbId: ID };
const out = addCompany(toml, good);

ok('binding name from the short name', bindingFor('acme-homes') === 'DB_ACME_HOMES');
const t = JSON.parse(out.match(/^TENANTS = '(.*)'$/m)[1]);
const a = t.find((x) => x.slug === 'acme-homes');
ok('TENANTS gets the new company', !!a && a.name === 'Acme Homes Pvt Ltd' && a.hosts[0] === 'acme.ssavai.com' && a.db === 'DB_ACME_HOMES' && a.status === 'active');
ok('owner email stored in lowercase, city kept', a && a.owner_email === 'owner@acme.in' && a.city === 'Pune');
ok('the existing company is unchanged', JSON.stringify(t[0]) === JSON.stringify(JSON.parse(toml.match(/^TENANTS = '(.*)'$/m)[1])[0]));
ok('the address is added as a custom domain', /routes = \[.*\{ pattern = "acme\.ssavai\.com", custom_domain = true \}\]/.test(out));
ok('the old address is still there', /pattern = "crm\.ssavai\.com"/.test(out));
const blk = out.indexOf('binding = "DB_ACME_HOMES"');
ok('the database block is added before [assets] and before staging', blk > 0 && blk < out.indexOf('[assets]') && blk < out.indexOf('[env.staging]'));
ok('the database block names the new database and id', out.includes(`database_name = "nirmaan-db-acme-homes"\ndatabase_id = "${ID}"`));
ok('nothing else changes', out.replace(/^TENANTS = .*$/m, '').replace(/^routes = .*$/m, '').replace(/\[\[d1_databases\]\]\nbinding = "DB_ACME_HOMES"[\s\S]*?\n\n/, '') === toml.replace(/^TENANTS = .*$/m, '').replace(/^routes = .*$/m, ''));

// what the deploy script would migrate: every production database, staging excluded
const dbs = [...out.split('[env.')[0].matchAll(/^database_name = "([^"]+)"/gm)].map((m) => m[1]);
ok('deploy would migrate both companies\' databases', dbs.includes('nirmaan-db') && dbs.includes('nirmaan-db-acme-homes') && !dbs.includes('nirmaan-db-staging'), dbs.join(','));

throws('the same short name twice is refused', () => addCompany(out, { ...good, host: 'other.ssavai.com' }), /already exists/);
throws('the same address twice is refused', () => addCompany(out, { ...good, slug: 'other' }), /already used/);
throws('a bad short name is refused', () => addCompany(toml, { ...good, slug: 'Acme Homes' }), /lowercase/);
throws('an address with https:// is refused', () => addCompany(toml, { ...good, host: 'https://acme.ssavai.com' }), /look like/);
throws('a name with quote marks is refused (it would break the settings file)', () => addCompany(toml, { ...good, name: "Acme's" }), /quote/);
throws('a missing database id is refused', () => addCompany(toml, { ...good, dbId: '' }), /database id/);
throws('a bad email is refused', () => addCompany(toml, { ...good, email: 'nope' }), /email/);
ok('check mode changes nothing', addCompany(toml, { ...good, dbId: '' }, { check: true }) === toml);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
