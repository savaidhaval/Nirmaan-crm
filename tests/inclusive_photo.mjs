// tests/inclusive_photo.mjs: all-inclusive flat prices (cost sheet, calculator, booking) and the project's own picture. Same env vars as security.mjs.
import { splitInclusive, sheetTaxes } from '../src/core/inclusive.js';
const BASE = process.env.BASE || 'http://localhost:8787';
let pass = 0, fail = 0;
const ok = (n, c, x = '') => { c ? pass++ : fail++; console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${c ? '' : '  ' + JSON.stringify(x)}`); };
class C { constructor() { this.cookie = ''; }
  async call(m, p, b, raw) { const h = { 'X-NirmaanCRM': '1' }; if (this.cookie) h.cookie = this.cookie; let body = b; if (b && !(b instanceof FormData)) { h['Content-Type'] = 'application/json'; body = JSON.stringify(b); }
    const r = await fetch(BASE + p, { method: m, headers: h, body, redirect: 'manual' }); const sc = r.headers.get('set-cookie'); if (sc) this.cookie = sc.split(';')[0]; if (raw) return r; const d = await r.json().catch(() => null); return { status: r.status, data: d && d.data, error: d && d.error }; } }
import { execSync } from 'node:child_process';
const run = Date.now().toString(36);

// ---- the arithmetic
const t1 = sheetTaxes({ gstBp: 500, stampBp: 600, regBp: 100, regCap: 3000000 });
let exact = true;
for (let i = 0; i < 2000; i++) { const total = 100000 + Math.floor(Math.random() * 9e9); const s = splitInclusive(total, t1); if (s.agreement + s.taxes.gst + s.taxes.stamp + s.taxes.reg !== total || s.agreement <= 0) exact = false; }
ok('agreement value and taxes always add back to the total, to the paisa', exact);
const s45 = splitInclusive(450000000, t1);
ok('Rs 45 lakh at 5% + 6% + capped registration: agreement near Rs 40.27 lakh', Math.abs(s45.agreement - (450000000 - 3000000) / 1.11) < 5, s45);
ok('no taxes: the agreement value is the price', splitInclusive(260000000, sheetTaxes({ gstBp: 0, stampBp: 0, regBp: 0, regCap: 0 })).agreement === 260000000);

const o = new C(); await o.call('POST', '/api/auth/login', { email: process.env.OWNER_EMAIL, password: process.env.OWNER_PASSWORD });
const mkUser = async (role, projects) => { const email = `zi-${role}-${run}@test.local`; const r = await o.call('POST', '/api/users', { name: 'zi ' + role, email, role, projects }); const c = new C(); await c.call('POST', '/api/auth/login', { email, password: r.data.temporaryPassword }); await c.call('POST', '/api/auth/change-password', { currentPassword: r.data.temporaryPassword, newPassword: 'ZiStrongPass-' + run }); await c.call('POST', '/api/auth/login', { email, password: 'ZiStrongPass-' + run }); return c; };
const RATES = { 'tax.gst_bp': 500, 'tax.stamp_duty_bp': 600, 'tax.registration_bp': 100, 'tax.registration_cap_paise': 3000000 };
for (const [k, v] of Object.entries(RATES)) await o.call('POST', '/api/settings/' + k, { value: v });
const mkProject = async (c) => (await o.call('POST', '/api/projects', { rera_no: 'P518000TEST', name: `zz-inc ${c} ${run}`, code: c + run.toUpperCase().slice(-6) })).data.id;
const pid = await mkProject('IA'), pid2 = await mkProject('IB');
const sales = await mkUser('sales', [pid, pid2]), pm = await mkUser('pm', [pid, pid2]), site = await mkUser('site', [pid]);
await o.call('POST', '/api/sales/plan-stages', { project_id: pid, stages: [{ stage_name: 'On booking', pct_bp: 1000 }, { stage_name: 'Slab', pct_bp: 9000, milestone_key: 'k' + run }] });
let n = 0; const T = 450000000;
const mkUnit = async (extra = {}) => (await o.call('POST', '/api/sales/inventory', { project_id: pid, floor: 2, unit_no: `I${++n}${run.slice(-3)}`, type: '1BHK', rera_carpet_sqft: 433, price_paise: T, ...extra })).data.id;
const sheetSum = (s) => s.agreement_value_paise + s.gst_paise + s.stamp_duty_paise + s.registration_paise;

// ---- the switch
const u0 = await mkUnit();
const before = (await sales.call('POST', '/api/sales/cost-sheets', { unit_id: u0, base_rate_paise_per_sqft: 1000000 })).data;
ok('a project starts as before: taxes on top', before.agreement_value_paise === 433000000 && before.total_paise > before.agreement_value_paise && !before.all_inclusive, before);
ok('PM cannot change how prices are read', (await pm.call('PUT', `/api/projects/${pid}/price-basis`, { all_inclusive: 1 })).status === 403);
ok('a missing choice is refused', (await o.call('PUT', `/api/projects/${pid}/price-basis`, {})).status === 400);
ok('Owner switches the project to all inclusive', (await o.call('PUT', `/api/projects/${pid}/price-basis`, { all_inclusive: 1 })).status === 200);
const stack = (await o.call('GET', `/api/reports/stacking?project_id=${pid}`)).data;
ok('the building chart knows', stack && stack.units.every((u) => u.all_inclusive === 1), stack && stack.units[0]);

// ---- cost sheet
const u1 = await mkUnit();
const s1 = (await sales.call('POST', '/api/sales/cost-sheets', { unit_id: u1 })).data;
ok('cost sheet total stays at Rs 45 lakh', s1.total_paise === T && sheetSum(s1) === T && s1.agreement_value_paise < T && s1.below_list_paise === 0, s1);
const s2 = (await sales.call('POST', '/api/sales/cost-sheets', { unit_id: u1, price_paise: T, lines: [{ label: 'Offer', kind: 'discount', amount_paise: 10000000 }], gst_bp: 0 })).data;
ok('a discount lowers the all-inclusive total and is measured against the all-inclusive price', s2.total_paise === T - 10000000 && s2.below_list_paise === 10000000 && s2.gst_paise === 0, s2);
const calc = (await sales.call('POST', '/api/sales/cost-sheet', { agreed_price_paise: T, all_inclusive: 1 })).data;
ok('the calculator total stays at Rs 45 lakh', calc.total_buyer_outflow_paise === T && calc.agreement_value_paise < T, calc);
ok('the calculator without the switch adds taxes as before', (await sales.call('POST', '/api/sales/cost-sheet', { agreed_price_paise: T })).data.agreement_value_paise === T);

// ---- bookings
const bk = async (who, unit, body = {}) => who.call('POST', '/api/sales/bookings', { unit_id: unit, customer_name: `Cust ${++n} ${run}`, phone: '9' + String(Date.now() + n).slice(-9), token_paise: 1000000, ...body });
const u2 = await mkUnit({ msp_paise: 0 }); const b2 = await bk(sales, u2, { agreed_price_paise: T });
const d2 = (await o.call('GET', `/api/sales/bookings/${b2.data.id}`)).data; const bkRow = d2.booking || d2;
ok('booking at the all-inclusive price: no discount, agreement value kept', b2.status === 200 && b2.data.discount_bp === 0 && b2.data.agreed_price_paise === s1.agreement_value_paise, b2);
const dem = d2.demands.reduce((t, x) => t + x.amount_paise, 0), gst = d2.demands.reduce((t, x) => t + (x.gst_paise || 0), 0);
ok('demands total the agreement value plus its GST, not more than the all-inclusive price', dem === b2.data.agreed_price_paise && Math.abs(gst - s1.gst_paise) <= 2 && dem + gst < T, { dem, gst });
ok('the booking records the agreement value as its rate card too', bkRow.list_price_paise === undefined || bkRow.list_price_paise === b2.data.agreed_price_paise, bkRow.list_price_paise);
ok('a big discount on the all-inclusive price is still stopped for Sales', (await bk(sales, await mkUnit(), { agreed_price_paise: T - 20000000, discount_reason: 'family friend' })).status === 403);
const u3 = await mkUnit(); const s3 = (await sales.call('POST', '/api/sales/cost-sheets', { unit_id: u3, gst_bp: 100 })).data;
await sales.call('POST', `/api/sales/cost-sheets/${s3.id}/submit`); await o.call('POST', `/api/sales/cost-sheets/${s3.id}/approve`, {});
const b3 = await bk(sales, u3, { cost_sheet_id: s3.id });
const d3 = (await o.call('GET', `/api/sales/bookings/${b3.data.id}`)).data;
ok('booking from an all-inclusive sheet uses its agreement value and its GST rate', b3.data.agreed_price_paise === s3.agreement_value_paise && b3.data.discount_bp === 0 && Math.abs(d3.demands.reduce((t, x) => t + (x.gst_paise || 0), 0) - s3.gst_paise) <= 2, { b3, s3 });
ok('the other project is untouched', (await o.call('GET', `/api/projects/${pid2}`)).data.price_all_inclusive === 0);

// ---- the project picture
const png = Uint8Array.from(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64'));
const up = async (who, project, category = 'project_photo', type = 'image/png', name = 'e.png', bytes = png) => { const fd = new FormData(); fd.append('file', new Blob([bytes], { type }), name); fd.append('title', 'Elevation'); fd.append('category', category); fd.append('project_id', String(project)); return who.call('POST', '/api/files/upload', fd); };
const f1 = await up(pm, pid), other = await up(o, pid2), wrong = await up(o, pid, 'other'), txt = await up(o, pid, 'project_photo', 'text/plain', 'a.txt', new TextEncoder().encode('hello'));
ok('PM sets the project picture', f1.status === 200 && (await pm.call('PUT', `/api/projects/${pid}/photo`, { doc_id: f1.data.id })).status === 200, f1);
ok('the project list carries it', (await site.call('GET', '/api/projects')).data.projects.find((p) => p.id === pid).photo_doc_id === f1.data.id);
const img = await site.call('GET', `/api/files/download/${f1.data.id}?inline=1`, null, true);
ok('people on the project see it, and the phone keeps it', img.status === 200 && img.headers.get('content-type') === 'image/png' && /max-age=604800/.test(img.headers.get('cache-control')) && /private/.test(img.headers.get('cache-control')), img.status);
ok('other files are never kept', /no-store/.test((await o.call('GET', `/api/files/download/${wrong.data.id}?inline=1`, null, true)).headers.get('cache-control')));
ok('people outside the project do not see it', (await site.call('GET', `/api/files/download/${other.data.id}?inline=1`, null, true)).status === 403);
ok('nobody without a login sees it', (await new C().call('GET', `/api/files/download/${f1.data.id}?inline=1`, null, true)).status === 401);
ok("another project's file is refused", (await o.call('PUT', `/api/projects/${pid}/photo`, { doc_id: other.data.id })).status === 400);
ok('a file that is not a project picture is refused', (await o.call('PUT', `/api/projects/${pid}/photo`, { doc_id: wrong.data.id })).status === 400);
ok('a file that is not a picture is refused', txt.status !== 200 || (await o.call('PUT', `/api/projects/${pid}/photo`, { doc_id: txt.data.id })).status === 400, txt);
ok('Site and Sales cannot change it', (await site.call('PUT', `/api/projects/${pid}/photo`, { doc_id: f1.data.id })).status === 403 && (await sales.call('PUT', `/api/projects/${pid}/photo`, { doc_id: null })).status === 403);
ok('Owner removes it', (await o.call('PUT', `/api/projects/${pid}/photo`, { doc_id: null })).status === 200 && (await o.call('GET', `/api/projects/${pid}`)).data.photo_doc_id === null);
// settings are shared with the other suites: leave the defaults
execSync(`npx wrangler d1 execute nirmaan-db --local --command "DELETE FROM settings WHERE key IN ('tax.gst_bp', 'tax.stamp_duty_bp', 'tax.registration_bp', 'tax.registration_cap_paise')"`, { stdio: 'pipe' });
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
