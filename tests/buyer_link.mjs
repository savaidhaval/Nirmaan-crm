// tests/buyer_link.mjs - Phase 3K: an expiring, revocable buyer file link.
// It shows the payment schedule, receipts, AFS status and possession steps, and never the PAN, Aadhaar or address.
import { execSync } from 'node:child_process';
const BASE = process.env.BASE || 'http://localhost:8787';
const persist = process.env.D1_PERSIST_TO ? `--persist-to ${process.env.D1_PERSIST_TO}` : '';
const sql = (cmd) => execSync(`npx wrangler d1 execute nirmaan-db --local ${persist} --command "${cmd}"`, { stdio: 'pipe' }).toString();
let pass = 0, fail = 0;
const ok = (n, c, x = '') => { c ? pass++ : fail++; console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${c ? '' : '  ' + x}`); };
class C { constructor() { this.cookie = ''; }
  async call(m, p, b) { const h = { 'X-NirmaanCRM': '1' }; if (this.cookie) h.cookie = this.cookie; let body = b; if (b) { h['Content-Type'] = 'application/json'; body = JSON.stringify(b); }
    const r = await fetch(BASE + p, { method: m, headers: h, body, redirect: 'manual' }); const sc = r.headers.get('set-cookie'); if (sc) this.cookie = sc.split(';')[0];
    const ct = r.headers.get('content-type') || ''; const text = await r.text(); let d = null; try { d = JSON.parse(text); } catch (e) { /* html */ } return { status: r.status, data: d && d.data, err: d && d.error, ct, text }; } }
const run = Date.now().toString(36); const digits = String(Date.now()).slice(-8);
const o = new C(); await o.call('POST', '/api/auth/login', { email: process.env.OWNER_EMAIL, password: process.env.OWNER_PASSWORD });
await o.call('POST', '/api/settings/sales.receipt_approval_limit_paise', { value: 0 });
let seq = 0;
const mkUser = async (role, projects) => { const email = `zb-${role}-${++seq}-${run}@test.local`; const r = await o.call('POST', '/api/users', { name: 'zb ' + role, email, role, projects }); const pw = 'ZbStrongPass-' + run; const c = new C(); await c.call('POST', '/api/auth/login', { email, password: r.data.temporaryPassword }); await c.call('POST', '/api/auth/change-password', { currentPassword: r.data.temporaryPassword, newPassword: pw }); return c; };
const tokOf = (url) => String(url).split('/b/')[1];

const pid = (await o.call('POST', '/api/projects', { rera_no: 'P518000TEST', name: 'zz-wp3k ' + run, code: 'W3K' + run.toUpperCase().slice(-5) })).data.id;
const sales = await mkUser('sales', [pid]); const acc = await mkUser('accounts', [pid]); const viewer = await mkUser('viewer', [pid]);
await o.call('POST', '/api/sales/plan-stages', { project_id: pid, stages: [{ stage_name: 'On booking', pct_bp: 10000, milestone_key: 'w3k' + run }] });
const unit = (await o.call('POST', '/api/sales/inventory', { project_id: pid, wing: 'B', floor: 4, unit_no: 'K' + run.slice(-3), type: '2BHK', price_paise: 10000000, rera_carpet_sqft: 500 })).data.id;
const bk = (await o.call('POST', '/api/sales/bookings', { unit_id: unit, customer_name: 'Rohan Desai', phone: '96' + digits, email: 'rohan@example.com', address: '5 Hill Rd, Mumbai', pan: 'ABCDE1234F', token_paise: 100000 })).data.id;
const full = (await o.call('GET', `/api/sales/bookings/${bk}`)).data;
const dem = full.demands[0];
ok('the booking has a demand to show', !!dem, JSON.stringify(full.demands));
const rc = await acc.call('POST', `/api/sales/bookings/${bk}/receipts`, { amount_paise: 500000, demand_id: dem.id, ref_no: 'W3K' + run });
ok('a receipt is recorded', rc.status === 200, JSON.stringify(rc));

// ---------- staff create the link ----------
ok('a viewer cannot make a buyer file link', (await viewer.call('POST', `/api/sales/bookings/${bk}/buyer-link`, { days: 14 })).status === 403);
const made = await sales.call('POST', `/api/sales/bookings/${bk}/buyer-link`, { days: 14 });
ok('Sales can make a buyer file link', made.status === 200 && /^\/b\//.test(made.data.url), JSON.stringify(made));
const token = tokOf(made.data.url);
const list = (await sales.call('GET', `/api/sales/bookings/${bk}/buyer-links`)).data.links;
ok('the link is listed as active', list.some((l) => l.id === made.data.id && l.state === 'active'));

// ---------- the buyer's view ----------
const pub = await new C().call('GET', `/api/public/buyer/${token}`);
ok('the buyer opens the file without a login', pub.status === 200 && pub.data.state === 'open', JSON.stringify(pub));
ok('it names the project and the flat', pub.data.project === 'zz-wp3k ' + run && pub.data.flat === 'B-K' + run.slice(-3), JSON.stringify([pub.data.project, pub.data.flat]));
ok('it shows the payment schedule', pub.data.demands.length >= 1 && pub.data.demands[0].amount_paise === dem.amount_paise + (dem.gst_paise || 0), JSON.stringify(pub.data.demands));
ok('it shows the receipt', pub.data.receipts.some((r) => r.amount_paise === 500000 && r.received_on), JSON.stringify(pub.data.receipts));
ok('it totals demanded, paid, outstanding and overdue', typeof pub.data.totals.demanded_paise === 'number' && pub.data.totals.received_paise === 500000, JSON.stringify(pub.data.totals));
ok('it states the Agreement for Sale status', pub.data.afs && ['not_signed', 'signed', 'registered'].includes(pub.data.afs.state), JSON.stringify(pub.data.afs));
ok('it shows the possession section', pub.data.possession && Array.isArray(pub.data.possession.steps));

// ---------- nothing private leaks ----------
const body = JSON.stringify(pub.data);
ok('the PAN is never sent', !/ABCDE1234F/.test(body) && !/"pan"/i.test(body), body.slice(0, 300));
ok('the Aadhaar is never sent', !/aadhaar/i.test(body));
ok('the address is never sent', !/Hill Rd/.test(body) && !/"address"/i.test(body));
ok('the phone and email are never sent', !/96\d{8}/.test(body) && !/rohan@example\.com/.test(body));
ok('only the first name of the buyer is shown', pub.data.customer === 'Rohan', pub.data.customer);

// ---------- views are counted ----------
const v1 = pub.data; // no view count in public payload
const list2 = (await sales.call('GET', `/api/sales/bookings/${bk}/buyer-links`)).data.links.find((l) => l.id === made.data.id);
ok('opening the link is counted', list2.view_count >= 1 && list2.last_viewed_at, JSON.stringify(list2));

// ---------- revoke ----------
ok('a viewer cannot turn the link off', (await viewer.call('POST', `/api/sales/buyer-links/${made.data.id}/revoke`, {})).status === 403);
ok('Sales can turn the link off', (await sales.call('POST', `/api/sales/buyer-links/${made.data.id}/revoke`, {})).status === 200);
const after = await new C().call('GET', `/api/public/buyer/${token}`);
ok('a turned-off link shows revoked', after.data.state === 'revoked', JSON.stringify(after.data));
ok('turning it off twice is refused', (await sales.call('POST', `/api/sales/buyer-links/${made.data.id}/revoke`, {})).status === 409);

// ---------- expiry and invalid tokens ----------
const made2 = await sales.call('POST', `/api/sales/bookings/${bk}/buyer-link`, { days: 7 });
sql(`UPDATE sal_buyer_links SET expires_at = '2000-01-01 00:00:00' WHERE id = ${made2.data.id}`);
const old = await new C().call('GET', `/api/public/buyer/${tokOf(made2.data.url)}`);
ok('an expired link shows expired', old.data.state === 'expired', JSON.stringify(old.data));
const bad = await new C().call('GET', '/api/public/buyer/not-a-real-token');
ok('an unknown token is invalid', bad.data && bad.data.state === 'invalid', JSON.stringify(bad.data));

// ---------- the page and the audit trail ----------
const page = await new C().call('GET', `/b/${token}`);
ok('the /b page is served', page.status === 200 && /Payment schedule|Your flat/.test(page.text), page.status + ' ' + page.ct);
const audit = (await o.call('GET', '/api/audit?entity=sal_buyer_links')).data.audit || [];
ok('sharing and turning off are audited', audit.some((a) => a.action === 'share') && audit.some((a) => a.action === 'revoke'));

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
