// tests/limestone_ui.mjs — Verifies Limestone & Brass stylesheets, module imagery script,
// HTML wiring, and that every screen's photo in /img/photos is its own (no repeats) and serves as WebP.
const BASE = process.env.BASE || 'http://localhost:8787';
let pass = 0, fail = 0;
const ok = (n, c, x = '') => { c ? pass++ : fail++; console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${c ? '' : '  ' + x}`); };

const get = async (p) => fetch(BASE + p);

const idx = await (await get('/')).text();
ok('index.html loads limestone.css and pages46.js', idx.includes('/limestone.css') && idx.includes('pages46.js'));

const lgn = await (await get('/login.html')).text();
ok('login.html loads limestone.css and architectural banner', lgn.includes('/limestone.css') && lgn.includes('/img/photos/login-800.webp'));

const rev = await (await get('/signup-review.html')).text();
ok('signup-review.html loads limestone.css', rev.includes('/limestone.css'));

const cssRes = await get('/limestone.css');
const cssTxt = await cssRes.text();
ok('limestone.css serves Limestone & Brass tokens', cssRes.status === 200 && cssTxt.includes('#FAF8F4') && cssTxt.includes('#B48232'));

const jsRes = await get('/pages46.js');
const jsTxt = await jsRes.text();
ok('pages46.js serves route visual map for all 5 modules', jsRes.status === 200 && ['bd', 'sales', 'site', 'rera', 'possession', 'people'].every((k) => jsTxt.includes(k + ':')));

// Every photo named in pages46.js: no photo is used by two screens or cards, and both sizes serve as WebP.
const named = [...jsTxt.matchAll(/'\/img\/photos\/([a-z0-9-]+)\.webp'/g)].map((m) => m[1]).filter((n) => !n.endsWith('-800'));
const projects = Array.from({ length: 8 }, (_, i) => `project-${i + 1}`);
const all = [...named, ...projects, 'login'];
ok(`${named.length} screen/card photos named, none repeated`, named.length >= 60 && new Set(named).size === named.length, `named=${named.length} unique=${new Set(named).size}`);
ok('project cards rotate through 8 photos', jsTxt.includes('/img/photos/project-${(projIdx++ % 8) + 1}.webp'));
for (const name of all) {
  for (const f of [`${name}.webp`, `${name}-800.webp`]) {
    const r = await get('/img/photos/' + f);
    const buf = new Uint8Array(await r.arrayBuffer());
    const webp = buf[0] === 0x52 && buf[1] === 0x49 && buf[8] === 0x57 && buf[9] === 0x45;
    if (!(r.status === 200 && buf.length > 5000 && webp)) ok(`image /img/photos/${f} serves valid WebP`, false, `status=${r.status} bytes=${buf.length}`);
    else pass++;
  }
}

const swTxt = await (await get('/sw.js')).text();
ok('sw.js caches limestone.css, pages46.js, and seen photos', swTxt.includes('/limestone.css') && swTxt.includes('/pages46.js') && swTxt.includes("startsWith('/img/photos/')") && !swTxt.includes('/img/modules/'));

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
