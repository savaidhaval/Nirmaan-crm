// Prints the database_name of every production D1 database in wrangler.toml (one per company), one per line.
// Used by the deploy workflow to apply migrations to every company's database:
//   for db in $(node scripts/tenant-dbs.mjs); do npx wrangler d1 migrations apply "$db" --remote; done
// Only top-level [[d1_databases]] blocks count; anything under [env.*] (staging) is ignored.
import { readFileSync } from 'node:fs';

const text = readFileSync(new URL('../wrangler.toml', import.meta.url), 'utf8');
const names = [];
let inBlock = false;
for (const line of text.split('\n')) {
  const l = line.trim();
  if (l.startsWith('[')) {
    if (/^\[env\./.test(l) || /^\[\[env\./.test(l)) break;   // staging and other environments come after production
    inBlock = l === '[[d1_databases]]';
    continue;
  }
  const m = inBlock && l.match(/^database_name\s*=\s*"([^"]+)"/);
  if (m) names.push(m[1]);
}
if (!names.length) { console.error('No production D1 databases found in wrangler.toml'); process.exit(1); }
console.log(names.join('\n'));
