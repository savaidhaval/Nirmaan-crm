// scripts/shell-version.mjs — writes the fingerprint of the page files into public/sw.js, so phones download a new version
// exactly when a file changed. Run it after changing anything in public/:   node scripts/shell-version.mjs
// The tests run it with --check, which changes nothing and fails when the fingerprint is out of date.
import fs from 'node:fs';
import { createHash } from 'node:crypto';

const root = new URL('../public/', import.meta.url);
const read = (f) => fs.readFileSync(new URL(f, root));
const sw = read('sw.js').toString();
const line = sw.match(/const SHELL_URLS = \[(.*)\];/);
if (!line) { console.error('sw.js: SHELL_URLS not found.'); process.exit(1); }
const files = [...line[1].matchAll(/'([^']+)'/g)].map((m) => (m[1] === '/' ? 'index.html' : m[1].slice(1)));
let bad = 0;
const gone = files.filter((f) => !fs.existsSync(new URL(f, root)));
if (gone.length) { bad++; console.error('Listed in sw.js but not in public/:', gone.join(', ')); }
// Every script and style the app page loads must be in the list, or an old copy of one file could run beside new copies of the others.
const used = [...read('index.html').toString().matchAll(/(?:src|href)="\/?([^":]+\.(?:js|css))"/g)].map((m) => m[1]);
const missing = used.filter((f) => !files.includes(f));
if (missing.length) { bad++; console.error('Loaded by index.html but not listed in sw.js SHELL_URLS:', missing.join(', ')); }
if (bad) process.exit(1);

const h = createHash('sha256');
h.update(sw.replace(/const VERSION = '[^']*';/, ''));   // a change to sw.js itself is a new version too
for (const f of files) { h.update('\0' + f + '\0'); h.update(read(f)); }
const version = h.digest('hex').slice(0, 12);
const now = (sw.match(/const VERSION = '([^']*)';/) || [])[1];
if (process.argv.includes('--check')) {
  if (now !== version) { console.error('A file in public/ changed but the app version did not. Run: node scripts/shell-version.mjs'); process.exit(1); }
  console.log(`App version ${version} matches ${files.length} page files.`);
} else if (now !== version) {
  fs.writeFileSync(new URL('sw.js', root), sw.replace(/const VERSION = '[^']*';/, `const VERSION = '${version}';`));
  console.log(`App version is now ${version}.`);
} else console.log(`App version ${version} is already up to date.`);
