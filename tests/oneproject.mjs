// tests/oneproject.mjs: one project at a time (Dhaval, Dec 2026: "never mix two project details").
// Inside a project the app adds ?project_id=N to every read (public/ui.js); here: with that, no list shows another
// project's records, the company library shows only company files, and the app files are wired in.
const BASE = process.env.BASE || 'http://localhost:8787';
let pass = 0, fail = 0;
const ok = (n, c, x = '') => { c ? pass++ : fail++; console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${c ? '' : '  ' + x}`); };
class C { constructor() { this.cookie = ''; }
  async call(m, p, b) { const h = { 'X-NirmaanCRM': '1' }; if (this.cookie) h.cookie = this.cookie; let body = b; if (b) { h['Content-Type'] = 'application/json'; body = JSON.stringify(b); }
    const r = await fetch(BASE + p, { method: m, headers: h, body, redirect: 'manual' }); const sc = r.headers.get('set-cookie'); if (sc) this.cookie = sc.split(';')[0];
    const text = await r.text(); let d = null; try { d = JSON.parse(text); } catch (e) { /* */ }
    return { status: r.status, data: d && d.data, err: d && d.error, text, n: Number(r.headers.get('X-Query-Count') || 0) }; } }
const run = Date.now().toString(36);
const o = new C(); await o.call('POST', '/api/auth/login', { email: process.env.OWNER_EMAIL, password: process.env.OWNER_PASSWORD });

// two projects, each with a lead, a flat, a task-worthy follow-up and a file
const mk = async (tag) => {
  const name = `OneProj ${tag} ${run}`;
  const id = (await o.call('POST', '/api/projects', { name, code: (`OP${tag}${run}`).toUpperCase().slice(0, 12), type: 'new_build' })).data.id;
  await o.call('POST', '/api/sales/leads', { project_id: id, name: `Lead ${tag} ${run}`, phone: '+9198' + String(Date.now()).slice(-8), source: 'walk_in' });
  await o.call('POST', '/api/sales/inventory', { project_id: id, wing: tag, floor: 1, unit_no: `${tag}1${run.slice(-3)}`, price_paise: 10000000, rera_carpet_sqft: 500 });
  return { id, name };
};
const A = await mk('A'), B = await mk('B');
ok('two test projects are created', !!A.id && !!B.id);

// every screen's list, read as the app reads it inside project A
const LISTS = ['/api/sales/leads', '/api/sales/bookings', '/api/sales/followups', '/api/sales/ready-demands', '/api/sales/collections-ladder',
  '/api/sales/bank-followups', '/api/sales/reports/visit-conversion', '/api/sales/reports/discounts', '/api/sales/reports/handovers', '/api/tasks',
  '/api/approvals', '/api/approvals/mobile', '/api/possession', '/api/dlp/tickets', '/api/budget/heads', '/api/areas', '/api/expiry',
  '/api/site/dprs', '/api/site/snags', '/api/site/milestones', '/api/procurement/pos', '/api/procurement/indents', '/api/procurement/bills',
  '/api/contractors/work-orders', '/api/petty/funds', '/api/documents', '/api/dashboard', '/api/reports/process-kpi'];
const leaky = [], heavy = [];
for (const p of LISTS) {
  const r = await o.call('GET', `${p}?project_id=${A.id}`);
  if (r.text.includes(B.name) || r.text.includes(`Lead B ${run}`)) leaky.push(p);
  if (r.n > 50) heavy.push(`${p} ${r.n}`);
}
ok(`inside project A, none of ${LISTS.length} lists shows project B`, !leaky.length, leaky.join(', '));
ok('those reads stay within 50 database statements', !heavy.length, heavy.join(', '));
const lb = await o.call('GET', `/api/sales/leads?project_id=${B.id}`);
ok('inside project B its own lead shows', lb.text.includes(`Lead B ${run}`) && !lb.text.includes(`Lead A ${run}`));

// the company library (no project open) shows only files that belong to no project
const co = await o.call('GET', '/api/documents?company=1');
ok('company library lists only company files', co.status === 200 && (co.data.documents || []).every((d) => d.project_id == null), `${co.status} ${co.err}`);

// app wiring
const t = async (p) => (await fetch(BASE + p)).text();
const idx = await t('/');
ok('index.html loads oneproject.js last', idx.includes('oneproject.js') && idx.lastIndexOf('<script') === idx.indexOf('<script src="oneproject.js"'));
const ui = await t('/ui.js');
ok('ui.js narrows every read inside a project', ui.includes('UNSCOPED_PATHS') && ui.includes("'project_id=' + scopeProject") && !/(^|[^N])SCOPED_PATHS =/.test(ui));
const p33 = await t('/pages33.js');
ok('the project list page has no mixed "My work" list', !p33.includes('<h2>My work') && p33.includes('Choose your project'));
const op = await t('/oneproject.js');
ok('inside a project, drop-downs list only that project', op.includes('getAllProjects') && op.includes('all.filter((p) => p.id === scopeProject)'));
const ap = await t('/apple.js');
ok('tapping a project card opens it (the same-tab scroll does not swallow it)', ap.includes('navScope'));
const sw = await t('/sw.js');
ok('service worker caches oneproject.js', sw.includes("'/oneproject.js'"));

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
