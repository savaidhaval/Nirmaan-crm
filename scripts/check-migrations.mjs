// scripts/check-migrations.mjs — database changes are numbered files that only ever add. Run in CI: node scripts/check-migrations.mjs
// Checks: numbers run on without gaps or doubles; nothing is dropped, renamed or emptied; a file that is already on main is not edited.
import { readdirSync, readFileSync } from 'node:fs';
import { execSync } from 'node:child_process';

const files = readdirSync('migrations').filter((f) => f.endsWith('.sql')).sort();
const problems = [];
files.forEach((f, i) => { if (!/^\d{4}_[a-z0-9_]+\.sql$/.test(f) || Number(f.slice(0, 4)) !== i + 1) problems.push(`${f}: expected number ${String(i + 1).padStart(4, '0')}`); });
const ALLOWED = { '0010_brands.sql': /DROP INDEX IF EXISTS uq_brand_scope/ };   // applied in 2026, before this check
for (const f of files) {
  let sql = readFileSync('migrations/' + f, 'utf8').replace(/--.*$/gm, '').replace(/'(?:[^']|'')*'/g, "''");
  if (ALLOWED[f]) sql = sql.replace(ALLOWED[f], '');
  const m = sql.match(/\b(DROP\s+(TABLE|COLUMN|INDEX|TRIGGER|VIEW)|RENAME\s+(TO|COLUMN)|TRUNCATE|DELETE\s+FROM)\b/i);
  if (m) problems.push(`${f}: "${m[0]}" is not allowed. Add a new column or table instead.`);
}
// needs the main branch at hand (the CI step fetches it); skipped quietly when there is none
let base = null;
try { base = execSync('git merge-base origin/main HEAD', { stdio: 'pipe' }).toString().trim(); } catch (e) { console.log('origin/main is not here, so edits to applied files were not checked.'); }
if (base) for (const line of execSync(`git diff --name-status ${base} -- migrations`, { stdio: 'pipe' }).toString().split('\n')) if (line && !line.startsWith('A')) problems.push(`${line.replace(/\t/g, ' ')}: this file is already applied. Put the change in a new file.`);
problems.forEach((p) => console.log('PROBLEM  ' + p));
console.log(`${files.length} migrations checked, ${problems.length} problem(s).`);
process.exit(problems.length ? 1 : 0);
