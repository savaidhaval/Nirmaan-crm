// tests/limestone_ui.mjs — Verifies Limestone & Brass stylesheets, module imagery script,
// HTML wiring, and all 10 copyright-free /img/modules/*.jpg assets serve cleanly.
const BASE = process.env.BASE || 'http://localhost:8787';
let pass = 0, fail = 0;
const ok = (n, c, x = '') => { c ? pass++ : fail++; console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${c ? '' : '  ' + x}`); };

const get = async (p) => fetch(BASE + p);

const idx = await (await get('/')).text();
ok('index.html loads limestone.css and pages46.js', idx.includes('/limestone.css') && idx.includes('pages46.js'));

const lgn = await (await get('/login.html')).text();
ok('login.html loads limestone.css and architectural banner', lgn.includes('/limestone.css') && lgn.includes('/img/modules/hero.jpg'));

const rev = await (await get('/signup-review.html')).text();
ok('signup-review.html loads limestone.css', rev.includes('/limestone.css'));

const cssRes = await get('/limestone.css');
const cssTxt = await cssRes.text();
ok('limestone.css serves Limestone & Brass tokens', cssRes.status === 200 && cssTxt.includes('#FAF8F4') && cssTxt.includes('#B48232'));

const jsRes = await get('/pages46.js');
const jsTxt = await jsRes.text();
ok('pages46.js serves route visual map for all 5 modules', jsRes.status === 200 && ['bd', 'sales', 'site', 'rera', 'possession', 'people'].every((k) => jsTxt.includes(k + ':')));

const imgs = ['hero.jpg', 'm1-land.jpg', 'm2-presales.jpg', 'm3-site.jpg', 'm3-stores.jpg', 'm3-drawings.jpg', 'm4-finance.jpg', 'm5-possession.jpg', 'm5-snags.jpg', 'people-team.jpg'];
for (const name of imgs) {
  const r = await get('/img/modules/' + name);
  const buf = new Uint8Array(await r.arrayBuffer());
  ok(`image /img/modules/${name} serves valid JPEG`, r.status === 200 && buf.length > 10000 && buf[0] === 0xff && buf[1] === 0xd8, `status=${r.status} bytes=${buf.length}`);
}

const swTxt = await (await get('/sw.js')).text();
ok('sw.js caches limestone.css, pages46.js, and images', swTxt.includes('/limestone.css') && swTxt.includes('/pages46.js') && swTxt.includes('/img/modules/hero.jpg'));

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
