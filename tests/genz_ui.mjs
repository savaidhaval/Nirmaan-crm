// tests/genz_ui.mjs — Verifies the "Aurora Blocks" (Gen Z) theme is wired in and keeps the
// accessibility fallbacks: reduced motion, high contrast, and one 3D graphic per section.
const BASE = process.env.BASE || 'http://localhost:8787';
let pass = 0, fail = 0;
const ok = (n, c, x = '') => { c ? pass++ : fail++; console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${c ? '' : '  ' + x}`); };
const text = async (p) => { const r = await fetch(BASE + p); return { status: r.status, body: await r.text() }; };

const idx = (await text('/')).body;
ok('index.html loads genz.css after limestone.css', idx.indexOf('/genz.css') > idx.indexOf('/limestone.css') && idx.includes('/genz.css'));
ok('index.html loads pages50.js after pages49.js', idx.indexOf('pages50.js') > idx.indexOf('pages49.js') && idx.includes('pages50.js'));
for (const page of ['/login.html', '/signup-review.html']) {
  const h = (await text(page)).body;
  ok(`${page} loads genz.css after limestone.css`, h.includes('/genz.css') && h.indexOf('/genz.css') > h.indexOf('/limestone.css'));
}

const css = await text('/genz.css');
ok('genz.css serves the violet / lime / ink tokens', css.status === 200 && ['#6D28FF', '#C6F432', '#140F2E'].every((c) => css.body.includes(c)));
ok('genz.css stops animation for reduced motion', /prefers-reduced-motion: reduce/.test(css.body));
ok('genz.css keeps the high-contrast (sunlight) mode', css.body.includes('body.hc'));
ok('genz.css never targets [class*="ai-fab"] (body has class has-ai-fab)', !css.body.includes('[class*="ai-fab"]'));
ok('genz.css has no external font or image host', !/url\(\s*['"]?https?:/i.test(css.body));

const js = await text('/pages50.js');
const arts = ['towers', 'land', 'house', 'site', 'coins', 'key', 'shield', 'radar', 'people', 'books', 'spark', 'chart', 'cloud', 'phone', 'case', 'palette', 'admin'];
ok('pages50.js has a 3D graphic for every section', js.status === 200 && arts.every((a) => new RegExp(`\\b${a}: \\(\\) =>`).test(js.body)), arts.filter((a) => !new RegExp(`\\b${a}: \\(\\) =>`).test(js.body)).join(','));
ok('pages50.js makes no network calls', !/fetch\(|XMLHttpRequest|api\(/.test(js.body));
ok('pages50.js respects reduced motion', js.body.includes('prefers-reduced-motion'));

const sw = (await text('/sw.js')).body;
ok('service worker caches genz.css and pages50.js', sw.includes("'/genz.css'") && sw.includes("'/pages50.js'"));

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
