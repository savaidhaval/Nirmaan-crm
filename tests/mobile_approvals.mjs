// tests/mobile_approvals.mjs - Phase 3L: one phone-sized list of everything waiting on a decision.
// The list is read-only; every decision still goes through the existing endpoint, so limits, maker checks,
// delegation and PIN gates are unchanged. Also checks that approval notifications deep-link to the item.
const BASE = process.env.BASE || 'http://localhost:8787';
let pass = 0, fail = 0;
const ok = (n, c, x = '') => { c ? pass++ : fail++; console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${c ? '' : '  ' + x}`); };
class C { constructor() { this.cookie = ''; }
  async call(m, p, b, raw) { const h = { 'X-NirmaanCRM': '1' }; if (this.cookie) h.cookie = this.cookie; let body = b; if (b) { h['Content-Type'] = 'application/json'; body = JSON.stringify(b); }
    const r = await fetch(BASE + p, { method: m, headers: h, body, redirect: 'manual' }); const sc = r.headers.get('set-cookie'); if (sc) this.cookie = sc.split(';')[0]; if (raw) return r; let d = null; try { d = await r.json(); } catch (e) { /* */ } return { status: r.status, data: d && d.data, err: d && d.error, code: d && d.code }; } }
const run = Date.now().toString(36); const digits = String(Date.now()).slice(-8);
const o = new C(); await o.call('POST', '/api/auth/login', { email: process.env.OWNER_EMAIL, password: process.env.OWNER_PASSWORD });
await o.call('POST', '/api/settings/con.compliance_gate', { value: 'off' });
await o.call('POST', '/api/settings/con.enabled', { value: 'on' });
await o.call('POST', '/api/settings/sales.receipt_approval_limit_paise', { value: 1000 });
const ownerId = (await o.call('GET', '/api/auth/me')).data.user.id;
let seq = 0;
const mkUser = async (role, projects) => { const email = `za-${role}-${++seq}-${run}@test.local`; const r = await o.call('POST', '/api/users', { name: 'za ' + role, email, role, projects }); const pw = 'ZaStrongPass-' + run; const c = new C(); await c.call('POST', '/api/auth/login', { email, password: r.data.temporaryPassword }); await c.call('POST', '/api/auth/change-password', { currentPassword: r.data.temporaryPassword, newPassword: pw }); c.id = r.data.id; c.email = email; return c; };
const pid = (await o.call('POST', '/api/projects', { rera_no: 'P518000TEST', name: 'zz-wp3l ' + run, code: 'W3L' + run.toUpperCase().slice(-5), budget_paise: 50000000 })).data.id;
const pm = await mkUser('pm', [pid]); const pm2 = await mkUser('pm', [pid]); const sales = await mkUser('sales', [pid]);
const acc = await mkUser('accounts', [pid]); const site = await mkUser('site', [pid]); const viewer = await mkUser('viewer', [pid]);
const L = 100000; // Rs 1,000
const mobile = async (c) => (await c.call('GET', '/api/approvals/mobile')).data;
const has = (d, kind, id) => d.items.some((i) => i.kind === kind && i.id === id);
const find = (d, kind, id) => d.items.find((i) => i.kind === kind && i.id === id);

// ---------- the empty state and who sees what ----------
const none = await mobile(viewer);
ok('a viewer opens the screen and sees nothing', none && none.total === 0 && Array.isArray(none.items), JSON.stringify(none));
const accNone = await mobile(acc); ok('Accounts has no decision in this suite, so the list is empty', accNone.total === 0, JSON.stringify(accNone.counts));
const siteNone = await mobile(site); ok('Site can raise work but not approve it', siteNone.total === 0, JSON.stringify(siteNone.counts));

// ---------- an indent, and its notification ----------
const ind = (await site.call('POST', '/api/procurement/indents', { project_id: pid, note: 'Cement for slab', needed_by: '2026-12-20', items: [{ description: 'OPC 53 grade', qty: 100, unit: 'bag' }] })).data;
const own1 = await mobile(o);
ok('the Owner sees the submitted indent', has(own1, 'indent', ind.id), JSON.stringify(own1.counts));
const indItem = find(own1, 'indent', ind.id);
ok('the indent card shows the item count and the maker', indItem.item_count === 1 && /za site/.test(indItem.maker || ''), JSON.stringify(indItem));
ok('the indent is first in line with an approve action', indItem.action === 'approve' && indItem.may === true);
const pm1 = await mobile(pm);
ok('the PM sees the same indent', has(pm1, 'indent', ind.id));
ok('the PM may decide it', find(pm1, 'indent', ind.id).may === true);
ok('the PM approves through the existing endpoint', (await pm.call('POST', `/api/procurement/indents/${ind.id}/approve`, {})).status === 200);
ok('it leaves the list after the decision', !has(await mobile(pm), 'indent', ind.id));

// ---------- petty cash, and the maker rule ----------
const fund = (await o.call('POST', '/api/petty/funds', { project_id: pid, custodian_user_id: pm.id, opening_paise: 100 * L })).data;
const pe = (await pm.call('POST', '/api/petty/entries', { fund_id: fund.id, kind: 'expense', category: 'site', amount_paise: 2 * L, narration: 'Auto fare for site visit' })).data;
const own2 = await mobile(o);
ok('petty cash waiting is on the Owner list', has(own2, 'petty', pe.id), JSON.stringify(own2.counts));
const pmP = find(await mobile(pm), 'petty', pe.id);
ok('the PM is told it is their own entry', pmP && pmP.may === false && /raised this/.test(pmP.why), JSON.stringify(pmP));
const ownNotes = (await o.call('GET', '/api/notifications')).data.notifications;
ok('the petty notification deep-links to the entry', ownNotes.some((n) => n.link === `approve/petty/${pe.id}`), JSON.stringify(ownNotes.slice(0, 3).map((n) => n.link)));
ok('the Owner approves it', (await o.call('POST', `/api/petty/entries/${pe.id}/approve`, {})).status === 200);
ok('a second tap is refused by the same rule', (await o.call('POST', `/api/petty/entries/${pe.id}/approve`, {})).status === 409);

// ---------- work order, variation, RA bill ----------
const con = (await pm.call('POST', '/api/contractors/contractors', { name: 'zz civil ' + run, trade: 'civil', pan: 'ABCDE1234F' })).data.id;
const wo = (await pm.call('POST', '/api/contractors/work-orders', { project_id: pid, contractor_id: con, scope: 'RCC work', basis: 'lump_sum', value_paise: 100 * L, retention_bp: 500 })).data;
await pm.call('POST', `/api/contractors/work-orders/${wo.id}/submit`, {});
const ownWo = find(await mobile(o), 'wo', wo.id);
ok('the work order is on the Owner list with its value', ownWo && ownWo.amount_paise === 100 * L && ownWo.may === true, JSON.stringify(ownWo));
ok('the Owner approves the work order', (await o.call('POST', `/api/contractors/work-orders/${wo.id}/approve`, {})).status === 200);

const var1 = (await pm.call('POST', `/api/contractors/work-orders/${wo.id}/variations`, { description: 'Extra column', amount_paise: 5 * L, reason: 'Site instruction' })).data;
const ownVar = find(await mobile(o), 'variation', var1.id);
ok('the variation is on the Owner list', ownVar && ownVar.amount_paise === 5 * L, JSON.stringify(ownVar));
ok('the Owner approves the variation', (await o.call('POST', `/api/contractors/variations/${var1.id}/approve`, {})).status === 200);

const ra = (await pm.call('POST', `/api/contractors/work-orders/${wo.id}/ra-bills`, { gross_paise: 10 * L })).data;
const ownRaDraft = find(await mobile(o), 'ra', ra.id);
ok('a draft RA bill shows a Check action', ownRaDraft && ownRaDraft.action === 'check', JSON.stringify(ownRaDraft));
ok('the Owner checks it', (await o.call('POST', `/api/contractors/ra-bills/${ra.id}/check`, {})).status === 200);
const pm2Ra = find(await mobile(pm2), 'ra', ra.id);
ok('after the check the next person sees Approve', pm2Ra && pm2Ra.action === 'approve' && pm2Ra.may === true, JSON.stringify(pm2Ra));
const ownRaChecked = find(await mobile(o), 'ra', ra.id);
ok('the Owner who checked is still offered Approve (the endpoint exempts the Owner), and hands it to a PM', ownRaChecked && ownRaChecked.action === 'approve' && ownRaChecked.may === true, JSON.stringify(ownRaChecked));
ok('a second PM approves the bill', (await pm2.call('POST', `/api/contractors/ra-bills/${ra.id}/approve`, {})).status === 200);

// the checker hint matters for a PM, who is not exempt
const ra2 = (await pm.call('POST', `/api/contractors/work-orders/${wo.id}/ra-bills`, { gross_paise: 8 * L })).data;
ok('a second PM checks the new draft', (await pm2.call('POST', `/api/contractors/ra-bills/${ra2.id}/check`, {})).status === 200);
const pm2Ra2 = find(await mobile(pm2), 'ra', ra2.id);
ok('the PM who checked is told someone else must approve', pm2Ra2 && pm2Ra2.may === false && /checked this bill/.test(pm2Ra2.why), JSON.stringify(pm2Ra2));
const pmRa2 = find(await mobile(pm), 'ra', ra2.id);
ok('the PM who raised it is told the same', pmRa2 && pmRa2.may === false && /raised this/.test(pmRa2.why), JSON.stringify(pmRa2));
ok('the Owner can approve the bill the PM checked', (await o.call('POST', `/api/contractors/ra-bills/${ra2.id}/approve`, {})).status === 200);

// ---------- receipt waiting for a second person ----------
const unit = (await o.call('POST', '/api/sales/inventory', { project_id: pid, wing: 'A', floor: 3, unit_no: 'L' + run.slice(-3), type: '2BHK', price_paise: 10000000, rera_carpet_sqft: 500 })).data.id;
await o.call('POST', '/api/sales/plan-stages', { project_id: pid, stages: [{ stage_name: 'On booking', pct_bp: 10000, milestone_key: 'l3' + run }] });const bk = (await sales.call('POST', '/api/sales/bookings', { unit_id: unit, customer_name: 'Anita Rao', phone: '97' + digits, token_paise: 100000 })).data.id;
const dem = (await sales.call('GET', `/api/sales/bookings/${bk}`)).data.demands[0];
const rc = await acc.call('POST', `/api/sales/bookings/${bk}/receipts`, { amount_paise: 5 * L, demand_id: dem ? dem.id : undefined, ref_no: 'L' + run });
ok('a receipt above the limit waits for approval', rc.status === 200 && rc.data.pending === true && rc.data.request_id, JSON.stringify(rc));
const ownRc = find(await mobile(o), 'receipt_request', rc.data.request_id);
ok('the Owner sees the receipt with the buyer name', ownRc && /Anita Rao/.test(ownRc.title) && ownRc.amount_paise === 5 * L, JSON.stringify(ownRc));
ok('the receipt notification deep-links to the request', (await o.call('GET', '/api/notifications')).data.notifications.some((n) => n.link === `approve/receipt_request/${rc.data.request_id}`));
ok('the Owner approves it', (await o.call('POST', `/api/sales/receipt-requests/${rc.data.request_id}/approve`, {})).status === 200);

// ---------- an authority approval needs a letter, not a blind tap ----------
const ap = (await o.call('POST', '/api/approvals', { project_id: pid, name: 'FIRE NOC ' + run.toUpperCase(), authority: 'Fire', target_date: '2026-12-31' })).data;
await o.call('POST', `/api/approvals/${ap.id}/event`, { event: 'applied' });
const ownAp = find(await mobile(o), 'approval', ap.id);
ok('the authority approval is on the list and asks for the letter', ownAp && ownAp.needs === 'letter', JSON.stringify(ownAp));
ok('it can be rejected with a reason at once', (await o.call('POST', `/api/approvals/${ap.id}/event`, { event: 'rejected', note: 'Wrong authority name' })).status === 200);
ok('a decided approval leaves the list', !has(await mobile(o), 'approval', ap.id));

// ---------- delegation widens the list exactly as it widens the endpoint (3J) ----------
const pe2 = (await pm.call('POST', '/api/petty/entries', { fund_id: fund.id, kind: 'expense', category: 'site', amount_paise: 3 * L, narration: 'Water for curing' })).data;
const cover = await o.call('POST', '/api/delegates', { from_user: ownerId, to_user: acc.id, module: 'petty', starts_on: new Date().toISOString().slice(0, 10), ends_on: new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10), reason: 'Owner travelling for three days' });
ok('the Owner can give Accounts cover for petty cash', cover.status === 200, JSON.stringify(cover));
const accCovered = find(await mobile(acc), 'petty', pe2.id);
ok('the person covering now sees the petty queue', !!accCovered, JSON.stringify(await mobile(acc)));
ok('and the existing endpoint lets them approve', (await acc.call('POST', `/api/petty/entries/${pe2.id}/approve`, {})).status === 200);
await o.call('POST', `/api/delegates/${cover.data.id}/revoke`, {});

// ---------- the header count matches the list ----------
const ownFinal = await mobile(o);
const cnt = (await o.call('GET', '/api/approvals/mobile/count')).data.total;
ok('the badge count equals the list total', cnt === ownFinal.total, JSON.stringify({ cnt, total: ownFinal.total }));
const page = await new C().call('GET', '/pages48.js', null, true);
ok('the phone screen is served', page.status === 200 && /appr-card/.test(await page.text()), page.status);
const html = await new C().call('GET', '/', null, true);
ok('the screen is loaded by the app', /pages48\.js/.test(await html.text()));

// put the receipt setting back
await o.call('POST', '/api/settings/sales.receipt_approval_limit_paise', { value: 0 });

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
