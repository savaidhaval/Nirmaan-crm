// tests/apple_ui.mjs — Verifies the Apple-style theme (Nirman navy + orange) and the Canva-style
// Brand studio are wired in, keep the accessibility fallbacks, and only use the existing branding APIs.
const BASE = process.env.BASE || 'http://localhost:8787';
let pass = 0, fail = 0;
const ok = (n, c, x = '') => { c ? pass++ : fail++; console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${c ? '' : '  ' + x}`); };
const text = async (p, o) => { const r = await fetch(BASE + p, o); return { status: r.status, body: await r.text() }; };

const idx = (await text('/')).body;
ok('index.html loads apple.css after limestone.css', idx.includes('/apple.css') && idx.indexOf('/apple.css') > idx.indexOf('/limestone.css'));
ok('index.html no longer loads the old Aurora theme', !idx.includes('/genz.css') && !idx.includes('pages52.js'));
ok('index.html loads brandstudio.js after pages2.js and apple.js last', idx.indexOf('brandstudio.js') > idx.indexOf('pages2.js') && idx.indexOf('apple.js"') > idx.indexOf('pages51.js'));
for (const page of ['/login.html', '/signup-review.html']) {
  const h = (await text(page)).body;
  ok(`${page} loads apple.css after limestone.css`, h.includes('/apple.css') && h.indexOf('/apple.css') > h.indexOf('/limestone.css'));
}

const css = await text('/apple.css');
const tokens = await text('/tokens.css');
ok('tokens.css serves the Nirman navy / orange tokens', css.status === 200 && tokens.status === 200 && ['#0F2537', '#B8501A', '#E86F2C'].every((c) => tokens.body.includes(c)));
ok('apple.css stops motion for reduced motion', /prefers-reduced-motion: reduce/.test(css.body));
ok('apple.css has a reduced-transparency fallback', /prefers-reduced-transparency: reduce/.test(css.body));
ok('apple.css keeps the high-contrast (sunlight) mode', css.body.includes('body.hc'));
ok('apple.css never targets [class*="ai-fab"] (body has class has-ai-fab)', !css.body.includes('[class*="ai-fab"]'));
ok('apple.css has no external font or image host', !/url\(\s*['"]?https?:/i.test(css.body));
ok('apple.css styles the Brand studio editor', ['.cv-rail', '.cv-panel', '.cv-stage', '.cv-page'].every((c) => css.body.includes(c)));

const js = await text('/apple.js');
ok('apple.js makes no network calls', js.status === 200 && !/fetch\(|XMLHttpRequest|api\(/.test(js.body));
ok('apple.js respects reduced motion', js.body.includes('prefers-reduced-motion'));

const bs = await text('/brandstudio.js');
const calls = [...bs.body.matchAll(/api\(\s*[`'"]([^`'"?$]+)/g)].map((m) => m[1]);
ok('brandstudio.js replaces the Branding page', bs.status === 200 && /renderBranding = PAGES\.branding =/.test(bs.body));
ok('brandstudio.js only uses the existing branding APIs', calls.length > 0 && calls.every((c) => /^\/api\/(brands|branding|files\/upload)/.test(c)), calls.join(','));
ok('brandstudio.js keeps every saved field', ['legal_name', 'trade_name', 'gstin', 'pan', 'bank_account', 'signatory_name', 'colour_primary', 'letterhead_mode', 'margin_side_mm'].every((k) => bs.body.includes(`'${k}'`)));

// Letterhead pictures in the live preview stay private: never served without signing in.
const anon = await text('/api/print/asset/signature');
ok('signature picture is not served to visitors', anon.status === 401 || anon.status === 403, String(anon.status));

const sw = (await text('/sw.js')).body;
ok('service worker caches apple.css, apple.js and brandstudio.js', ["'/apple.css'", "'/apple.js'", "'/brandstudio.js'"].every((f) => sw.includes(f)) && !sw.includes("'/genz.css'"));

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
