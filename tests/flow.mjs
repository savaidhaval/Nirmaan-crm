// tests/flow.mjs: the simpler navigation (public/flow.js + flow.css). Checks that it is loaded in the right order, that every
// screen of the menu has a place in an area, that no other script takes over the permissions screen, and the comfort settings.
import { readFileSync, readdirSync } from 'node:fs';
const BASE = process.env.BASE || 'http://localhost:8787';
let pass = 0, fail = 0;
const ok = (n, c, x = '') => { c ? pass++ : fail++; console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${c ? '' : '  ' + x}`); };
const text = async (p) => { const r = await fetch(BASE + p); return { status: r.status, body: await r.text() }; };

const idx = (await text('/')).body, js = await text('/flow.js'), css = await text('/flow.css'), sw = (await text('/sw.js')).body;
ok('flow.js and flow.css are served', js.status === 200 && css.status === 200);
ok('flow.css loads after apple.css', idx.indexOf('/flow.css') > idx.indexOf('/apple.css') && idx.includes('/apple.css'));
ok('flow.js loads after the screens and access.js, before guard.js and oneproject.js', idx.indexOf('flow.js"') > idx.indexOf('access.js"') && idx.indexOf('flow.js"') < idx.indexOf('guard.js"') && idx.indexOf('flow.js"') < idx.indexOf('oneproject.js"'));
ok('the app keeps both files for bad signal', sw.includes("'/flow.js'") && sw.includes("'/flow.css'"));
ok('flow.js makes no network calls', !/fetch\(|XMLHttpRequest|\bapi\(/.test(js.body));

// Every screen of the menu has its line in AREAS, so it gets a plain name and a place
const areas = js.body.slice(js.body.indexOf('const AREAS'), js.body.indexOf('const areaRoute'));
const placed = new Set([...areas.matchAll(/S\('([a-z0-9-]+)'/g)].map((m) => m[1]));
const rows = [...(js.body.match(/const ABOUT = \{(.*?)\};/) || ['', ''])[1].matchAll(/(\w+): \[/g)].map((m) => m[1]);
const files = readdirSync('public').filter((f) => /^(pages\d*|platform|brandstudio)\.js$/.test(f)).map((f) => [f, readFileSync('public/' + f, 'utf8')]);
const screens = new Set(files.flatMap(([, s]) => [...s.matchAll(/\broute: '([a-z0-9-]+)'/g)].map((m) => m[1])));
const free = new Set(['home', 'more', 'help', 'notifications', 'password', 'welcome', 'assistant', 'ai', ...rows]);
const lost = [...screens].filter((r) => !placed.has(r) && !free.has(r));
ok('every menu screen has a place in an area', screens.size > 30 && !lost.length, lost.join(', '));

// Two scripts once shared one function name, and the permissions screen (IOD, CC, NOC) could not be opened
const owners = files.filter(([, s]) => /^(async )?function renderApprovals\(/m.test(s)).map(([f]) => f);
ok('one script only owns the permissions screen', owners.length === 1, owners.join(', '));

// Each "New" job presses a button that exists on a screen
const all = files.map(([, s]) => s).join('\n');
const presses = [...js.body.matchAll(/press: '#([\w-]+)'/g)].map((m) => m[1]);
const gone = presses.filter((id) => !all.includes(`id="${id}"`));
ok('every "New" job has its button', presses.length > 8 && !gone.length, gone.join(', '));

ok('flow.css stops motion for reduced motion', /prefers-reduced-motion: reduce/.test(css.body));
ok('flow.css has a reduced-transparency fallback', /prefers-reduced-transparency: reduce/.test(css.body));
ok('flow.css keeps the sunlight (high contrast) mode', css.body.includes('body.hc'));
ok('flow.css has no outside font or picture', !/url\(\s*['"]?https?:/i.test(css.body));

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
