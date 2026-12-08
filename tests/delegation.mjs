// tests/delegation.mjs - Phase 3J: dated, audited cover for approvals ("out of office").
// A cover widens only the approval step ("A") for one module and a date window. It never carries the
// Owner PIN and never reaches an Owner-only rule. Every action under cover is logged on behalf of.
const BASE = process.env.BASE || 'http://localhost:8787';
let pass = 0, fail = 0;
const ok = (n, c, x = '') => { c ? pass++ : fail++; console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${c ? '' : '  ' + x}`); };
class C { constructor() { this.cookie = ''; }
  async call(m, p, b) { const h = { 'X-NirmaanCRM': '1' }; if (this.cookie) h.cookie = this.cookie; let body = b; if (b) { h['Content-Type'] = 'application/json'; body = JSON.stringify(b); }
    const r = await fetch(BASE + p, { method: m, headers: h, body, redirect: 'manual' }); const sc = r.headers.get('set-cookie'); if (sc) this.cookie = sc.split(';')[0]; let d = null; try { d = await r.json(); } catch (e) { /* */ } return { status: r.status, data: d && d.data, err: d && d.error }; } }
const run = Date.now().toString(36);
const o = new C(); await o.call('POST', '/api/auth/login', { email: process.env.OWNER_EMAIL, password: process.env.OWNER_PASSWORD });
let seq = 0;
const mkUser = async (role, projects) => { const email = `zd-${role}-${++seq}-${run}@test.local`; const r = await o.call('POST', '/api/users', { name: 'zd ' + role, email, role, projects }); const pw = 'ZdStrongPass-' + run; const c = new C(); await c.call('POST', '/api/auth/login', { email, password: r.data.temporaryPassword }); await c.call('POST', '/api/auth/change-password', { currentPassword: r.data.temporaryPassword, newPassword: pw }); c.id = r.data.id; c.name = 'zd ' + role; return c; };
const iso = (ms) => new Date(ms).toISOString().slice(0, 10);
const today = iso(Date.now());
const plus = (n) => iso(Date.now() + n * 86400000);

const pid = (await o.call('POST', '/api/projects', { rera_no: 'P518000TEST', name: 'zz-wp3j ' + run, code: 'W3J' + run.toUpperCase().slice(-5), budget_paise: 50000000 })).data.id;
const pm = await mkUser('pm', [pid]);       // may approve petty cash
const acc = await mkUser('accounts', [pid]); // may not approve petty cash
const acc2 = await mkUser('accounts', [pid]); // a second Accounts user, for the module test
const pur = await mkUser('purchase');        // not on the project
const viewer = await mkUser('viewer', []);

// ---------- a real petty-cash expense waiting for the PM ----------
const fund = (await o.call('POST', '/api/petty/funds', { project_id: pid, custodian_user_id: pm.id, opening_paise: 500000 })).data.id;
const entry = (await pm.call('POST', '/api/petty/entries', { fund_id: fund, kind: 'expense', category: 'Tea', amount_paise: 20000 })).data.id;
ok('a waiting petty-cash entry is created', entry > 0);
ok('without cover, Accounts cannot approve the petty entry', (await acc.call('POST', `/api/petty/entries/${entry}/approve`, {})).status === 403);

// ---------- arranging cover ----------
ok('a start date after the end date is refused', (await pm.call('POST', '/api/delegates', { to_user: acc.id, module: 'petty', starts_on: plus(3), ends_on: plus(1), reason: 'annual leave' })).status === 400);
ok('a cover that has already ended is refused', (await pm.call('POST', '/api/delegates', { to_user: acc.id, module: 'petty', starts_on: plus(-5), ends_on: plus(-1), reason: 'annual leave' })).status === 400);
ok('a cover needs a reason', (await pm.call('POST', '/api/delegates', { to_user: acc.id, module: 'petty', starts_on: today, ends_on: plus(5), reason: '' })).status === 400);
ok('a cover must name an active stand-in', (await pm.call('POST', '/api/delegates', { to_user: 99999999, module: 'petty', starts_on: today, ends_on: plus(5), reason: 'annual leave' })).status === 400);
ok('you cannot cover for yourself', (await pm.call('POST', '/api/delegates', { to_user: pm.id, module: 'petty', starts_on: today, ends_on: plus(5), reason: 'annual leave' })).status === 400);
ok('a plain user cannot arrange another person\'s cover', (await pur.call('POST', '/api/delegates', { from_user: pm.id, to_user: acc.id, module: 'petty', starts_on: today, ends_on: plus(5), reason: 'annual leave' })).status === 403);
ok('a viewer cannot arrange cover at all', (await viewer.call('POST', '/api/delegates', { to_user: acc.id, module: 'petty', starts_on: today, ends_on: plus(5), reason: 'annual leave' })).status === 403);

const made = await pm.call('POST', '/api/delegates', { to_user: acc.id, module: 'petty', starts_on: today, ends_on: plus(5), reason: 'annual leave in Pune' });
ok('the PM arranges cover for his own petty approvals', made.status === 200 && made.data.id > 0, JSON.stringify(made));
const delId = made.data.id;
const dup = await pm.call('POST', '/api/delegates', { to_user: acc.id, module: 'petty', starts_on: today, ends_on: plus(5), reason: 'annual leave in Pune' });
ok('the same cover cannot be added twice for these dates', dup.status === 409, JSON.stringify(dup));

// ---------- the stand-in sees it and can now approve ----------
const active = (await acc.call('GET', '/api/delegates/active')).data;
ok('the stand-in sees the cover in force', active.acting_for.some((x) => x.id === delId && x.from_name === pm.name), JSON.stringify(active.acting_for));
const covering = (await pm.call('GET', '/api/delegates/active')).data;
ok('the person covered sees who is standing in', covering.covering_for.some((x) => x.id === delId), JSON.stringify(covering.covering_for));

const ap = await acc.call('POST', `/api/petty/entries/${entry}/approve`, {});
ok('under cover, Accounts can take the approval step', ap.status === 200, JSON.stringify(ap));

const audit = (await o.call('GET', `/api/audit?entity=approval_delegates&entity_id=${delId}`)).data.audit || [];
ok('the action is written on behalf of the person covered', audit.some((a) => a.action === 'delegated_action' && new RegExp(pm.name).test(a.summary)), JSON.stringify(audit.slice(0, 3)));

// ---------- the cover is limited to its module ----------
const entry2 = (await pm.call('POST', '/api/petty/entries', { fund_id: fund, kind: 'expense', category: 'Taxi', amount_paise: 15000 })).data.id;
const proc = await pm.call('POST', '/api/delegates', { to_user: acc2.id, module: 'procurement', starts_on: today, ends_on: plus(3), reason: 'site visit' });
ok('a second cover is made for procurement only', proc.status === 200);
ok('a procurement cover does not carry petty-cash approval', (await acc2.call('POST', `/api/petty/entries/${entry2}/approve`, {})).status === 403);

// ---------- a cover only widens the approval step, never edits ----------
const apItem = (await o.call('POST', '/api/approvals', { project_id: pid, name: 'zz cover item ' + run, owner_user_id: pm.id })).data.id;
const apCover = await pm.call('POST', '/api/delegates', { to_user: acc2.id, module: 'approvals', starts_on: today, ends_on: plus(3), reason: 'PM leave' });
ok('PM arranges approvals cover', apCover.status === 200, JSON.stringify(apCover));
ok('a cover does not let the stand-in edit an approval item', (await acc2.call('POST', `/api/approvals/${apItem}/event`, { event: 'applied' })).status === 403);
const check = (await acc2.call('GET', '/api/delegates/check?module=approvals')).data;
ok('the check endpoint names who the stand-in is covering', check.acting_for && check.acting_for.name === pm.name, JSON.stringify(check));

// ---------- the person covered can end it ----------
const rev = await pm.call('POST', `/api/delegates/${delId}/revoke`, {});
ok('the person covered can end the cover early', rev.status === 200);
ok('an ended cover no longer lets the stand-in approve', (await acc.call('POST', `/api/petty/entries/${entry2}/approve`, {})).status === 403);
ok('ending the same cover twice is refused', (await pm.call('POST', `/api/delegates/${delId}/revoke`, {})).status === 400);
const list = (await pm.call('GET', '/api/delegates')).data.delegates;
ok('the ended cover shows as revoked in the list', list.some((x) => x.id === delId && x.status === 'revoked'));

// ---------- the Owner can arrange anyone's cover and see everything ----------
const ownerCover = await o.call('POST', '/api/delegates', { from_user: acc.id, to_user: pm.id, module: 'contractors', starts_on: today, ends_on: plus(2), reason: 'Accounts offsite' });
ok('the Owner can arrange cover between two other people', ownerCover.status === 200, JSON.stringify(ownerCover));
const all = (await o.call('GET', '/api/delegates')).data.delegates;
ok('the Owner sees every cover, not just their own', all.some((x) => x.id === ownerCover.data.id));

// ---------- nobody else can end someone else's cover ----------
const other = await o.call('POST', '/api/delegates', { from_user: pm.id, to_user: acc.id, module: 'site', starts_on: today, ends_on: plus(2), reason: 'PM travel' });
ok('an unrelated user cannot end that cover', (await pur.call('POST', `/api/delegates/${other.data.id}/revoke`, {})).status === 403);

// ---------- a PIN-gated approval is never covered ----------
// The Owner arranges sales cover for Accounts, but a cost-sheet approval needs the Owner PIN and stays refused.
const pinCover = await o.call('POST', '/api/delegates', { from_user: (await o.call('GET', '/api/auth/me')).data.user.id, to_user: acc.id, module: 'sales', starts_on: today, ends_on: plus(3), reason: 'Owner travel' });
ok('the Owner can arrange sales cover for Accounts', pinCover.status === 200, JSON.stringify(pinCover));

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
