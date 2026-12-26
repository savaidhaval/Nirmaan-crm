// tests/access.mjs — readable colours (measured), one colour file, and the Back / Try again / dialog / keyboard layer is wired.
// Reads the served files only. The real-browser walk is tests/ui-walkthrough-access.mjs.txt.
const BASE = process.env.BASE || 'http://localhost:8787';
let pass = 0, fail = 0;
const ok = (n, c, x = '') => { c ? pass++ : fail++; console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${c ? '' : '  ' + x}`); };
const get = async (p) => (await fetch(BASE + p)).text();
const [tokens, app, glass, lime, apple, idx, sw, js, ui] = await Promise.all(['/tokens.css', '/app.css', '/glass.css', '/limestone.css', '/apple.css', '/', '/sw.js', '/access.js', '/pages.js'].map(get));

const T = {}; for (const m of tokens.split('@media')[0].matchAll(/(--[\w-]+):\s*([^;]+);/g)) T[m[1]] = m[2].trim();
const hex = (n) => { let v = T[n]; while (v && v.startsWith('var(')) v = T[v.slice(4, -1)]; return v; };
const lum = (h) => { const c = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((x) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4)); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
const pair = (fg, bg, min) => { const r = ratio(hex(fg) || fg, hex(bg) || bg); ok(`${fg} on ${bg} is ${r.toFixed(1)}:1`, r >= min, `needs ${min}`); };
for (const fg of ['--text', '--text-2', '--muted', '--danger', '--success', '--warning', '--info']) for (const bg of ['--surface', '--bg', '--fill']) pair(fg, bg, 4.5);
for (const k of ['success', 'warning', 'danger', 'info', 'neutral']) pair('--' + k, `--${k}-bg`, 4.5);
pair('#FFFFFF', '--brand', 4.5); pair('--brand', '--surface', 4.5); pair('#FFFFFF', '--badge', 4.5); pair('#FFFFFF', '--ap-navy', 4.5);
for (const bg of ['--surface', '--bg', '--fill']) pair('--focus', bg, 3);
pair('--field-line', '--surface', 3);

const roots = [['app', app], ['glass', glass], ['limestone', lime], ['apple', apple]].flatMap(([n, s]) => [...s.matchAll(/:root\s*\{([^}]*)\}/g)].flatMap((m) => [...m[1].matchAll(/(--[\w-]+):/g)].map((v) => v[1])).filter((v) => !/^--font/.test(v)).map((v) => `${n} ${v}`));
ok('colours and sizes are set only in tokens.css', roots.length === 0, roots.join(', '));
const used = new Set([app, glass, lime, apple].flatMap((s) => [...s.matchAll(/var\((--[\w-]+)\)/g)].map((m) => m[1])));
const local = [app, glass, lime, apple].join('\n');
const unknown = [...used].filter((v) => !T[v] && !local.includes(v + ':') && !/^--nirman|^--cv/.test(v));
ok('every name used in the style sheets exists', unknown.length === 0, unknown.join(', '));
ok('tokens.css loads before the sheets that use it', idx.indexOf('/tokens.css') > 0 && idx.indexOf('/tokens.css') < idx.indexOf('/glass.css'));
for (const p of ['/enquiry.html', '/complaint.html', '/trial.html', '/c.html', '/b.html', '/s.html', '/hv.html', '/login.html', '/signup-review.html']) ok(`${p} uses the same colours`, (await get(p)).includes('/tokens.css'));
ok('one keyboard ring for everything', /^:focus-visible \{ outline: 3px solid var\(--focus\)/m.test(apple));
ok('motion stops for people who turn it off', /prefers-reduced-motion: reduce/.test(app) && /prefers-reduced-motion: reduce/.test(apple) && /prefers-reduced-motion: reduce/.test(glass));
ok('access.js is on the page and in the offline copy', idx.includes('src="access.js"') && sw.includes("'/access.js'") && sw.includes("'/tokens.css'"));
ok('Back, Try again and dialogs are handled', ['popstate', 'Try again', "'aria-modal'", "e.key === 'Escape'", 'returnTo'].every((x) => js.includes(x)));
ok('the menu can be skipped, and the account menu is made of buttons', idx.includes('class="skip-link"') && /<button type="button" class="menu-item/.test(idx));
ok('status chips use the shared colours', ui.includes("good: 'var(--success-bg);color:var(--success)'"));
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
