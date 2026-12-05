// tests/procurement2.mjs — WP-4: indents, line quotes, GRN by line, part payments. Same env vars as security.mjs.
const BASE = process.env.BASE || 'http://localhost:8787';
let pass = 0, fail = 0;
const ok = (n, c, x = '') => { c ? pass++ : fail++; console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${c ? '' : '  ' + x}`); };
class C { constructor() { this.cookie = ''; }
  async call(m, p, b, raw) { const h = { 'X-NirmaanCRM': '1' }; if (this.cookie) h.cookie = this.cookie; let body = b; if (b) { h['Content-Type'] = 'application/json'; body = JSON.stringify(b); }
    const r = await fetch(BASE + p, { method: m, headers: h, body, redirect: 'manual' }); const sc = r.headers.get('set-cookie'); if (sc) this.cookie = sc.split(';')[0]; if (raw) return r; let d = null; try { d = await r.json(); } catch (e) { /* */ } return { status: r.status, data: d && d.data, err: d && d.error, code: d && d.code }; } }
const run = Date.now().toString(36); const digits = String(Date.now()).slice(-8);
const iso = (d) => new Date(Date.now() + 19800000 + d * 86400000).toISOString().slice(0, 10);
const o = new C(); await o.call('POST', '/api/auth/login', { email: process.env.OWNER_EMAIL, password: process.env.OWNER_PASSWORD });
await o.call('POST', '/api/settings/pro.quote_min_paise', { value: 10000000 });   // Rs 1,00,000: this suite checks quote control
await o.call('POST', '/api/settings/pro.min_quotes', { value: 3 });

// A receipt needs its gate photo before the supplier bill can be paid ("no photo, no payment"): one shared test photo per project.
let _gp = {}; const gatePhoto = async (project) => { if (_gp[project]) return _gp[project]; const fd = new FormData(); fd.append('file', new Blob([new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])], { type: 'image/png' }), 'g.png'); fd.append('title', 'gate'); fd.append('category', 'other'); fd.append('module', 'procurement'); fd.append('project_id', String(project)); fd.append('audience', 'internal');
  _gp[project] = (await (await fetch(BASE + '/api/files/upload', { method: 'POST', headers: { 'X-NirmaanCRM': '1', cookie: o.cookie }, body: fd })).json()).data.id; return _gp[project]; };
let seq = 0;
const mkUser = async (role, projects) => { const email = `zp-${role}-${++seq}-${run}@test.local`; const r = await o.call('POST', '/api/users', { name: 'zp ' + role, email, role, projects }); const pw = 'ZpStrongPass-' + run; const c = new C(); await c.call('POST', '/api/auth/login', { email, password: r.data.temporaryPassword }); await c.call('POST', '/api/auth/change-password', { currentPassword: r.data.temporaryPassword, newPassword: pw }); c.id = r.data.id; c.email = email; c.pw = pw; return c; };
const pid = (await o.call('POST', '/api/projects', { rera_no: 'P518000TEST', name: 'zz-wp4 ' + run, code: 'W4' + run.toUpperCase().slice(-6), budget_paise: 50000000 })).data.id;
const site = await mkUser('site', [pid]); const pm = await mkUser('pm', []); const pur = await mkUser('purchase', []); const acc = await mkUser('accounts', []);

// ---------- indents ----------
const uuid = 'ind-' + run;
const i1 = await site.call('POST', '/api/procurement/indents', { project_id: pid, client_uuid: uuid, items: [{ description: 'Cement', qty: 100, unit: 'bags' }, { description: 'Sand', qty: 5, unit: 'brass' }] });
ok('site raises an indent', i1.status === 200 && /^IND-W4/.test(i1.data.indent_no), JSON.stringify(i1));
const i1b = await site.call('POST', '/api/procurement/indents', { project_id: pid, client_uuid: uuid, items: [{ description: 'Cement', qty: 100, unit: 'bags' }] });
ok('same client_uuid never makes a second indent', i1b.data.duplicate && i1b.data.id === i1.data.id);
ok('indent needs an item with a quantity', (await site.call('POST', '/api/procurement/indents', { project_id: pid, items: [{ description: 'x', qty: 0 }] })).status === 400);
const i2 = await site.call('POST', '/api/procurement/indents', { project_id: pid, items: [{ description: 'Steel', qty: 2, unit: 't' }] });
ok('indent numbers are sequential', Number(i2.data.indent_no.slice(-4)) === Number(i1.data.indent_no.slice(-4)) + 1);
ok('site cannot approve', (await site.call('POST', `/api/procurement/indents/${i1.data.id}/approve`, {})).status === 403);
ok('PM approves', (await pm.call('POST', `/api/procurement/indents/${i1.data.id}/approve`, {})).status === 200);
ok('cannot decide twice', (await pm.call('POST', `/api/procurement/indents/${i1.data.id}/approve`, {})).status === 409);
ok('reject needs a reason', (await pm.call('POST', `/api/procurement/indents/${i2.data.id}/reject`, {})).status === 400);
ok('PM rejects with reason', (await pm.call('POST', `/api/procurement/indents/${i2.data.id}/reject`, { note: 'duplicate' })).status === 200);
ok('site cannot convert', (await site.call('POST', `/api/procurement/indents/${i1.data.id}/convert`, {})).status === 403);
const cv = await pur.call('POST', `/api/procurement/indents/${i1.data.id}/convert`, {});
ok('Purchase converts approved indent to RFQ', cv.status === 200 && cv.data.rfq_id, JSON.stringify(cv));
ok('second convert refused', (await pur.call('POST', `/api/procurement/indents/${i1.data.id}/convert`, {})).status === 409);
const rfqId = cv.data.rfq_id;
const ln = (await pur.call('GET', `/api/procurement/rfqs/${rfqId}/lines`)).data;
ok('RFQ carries the indent items', ln.items.length === 2 && ln.items[0].description === 'Cement');
ok('pending-indents report excludes converted/rejected', !(await o.call('GET', '/api/procurement/reports/pending-indents')).data.rows.some((r) => r.indent_no === i1.data.indent_no || r.indent_no === i2.data.indent_no));

// ---------- per-line quotes ----------
const mkVendor = async (n) => (await o.call('POST', '/api/procurement/vendors', { name: `zz ${n} ${run}` })).data.id;
const v1 = await mkVendor('A'), v2 = await mkVendor('B');
const [cement, sand] = ln.items;
const q1 = await pur.call('POST', `/api/procurement/rfqs/${rfqId}/line-quote`, { vendor_id: v1, rates: { [cement.id]: 40000, [sand.id]: 500000 } });
ok('quote total = sum(qty x rate), worked out by the server', q1.data.total_paise === 100 * 40000 + 5 * 500000, JSON.stringify(q1));
await pur.call('POST', `/api/procurement/rfqs/${rfqId}/line-quote`, { vendor_id: v2, rates: { [cement.id]: 38000, [sand.id]: 520000 } });
const cmp = (await pur.call('GET', `/api/procurement/rfqs/${rfqId}/lines`)).data;
ok('lowest total is flagged', cmp.quotes.length === 2 && cmp.quotes[0].lowest && !cmp.quotes[1].lowest && cmp.quotes[0].rates.length === 2);
ok('missing a rate is refused', (await pur.call('POST', `/api/procurement/rfqs/${rfqId}/line-quote`, { vendor_id: v1, rates: { [cement.id]: 1 } })).status === 400);
ok('items locked once quotes exist', (await pur.call('POST', `/api/procurement/rfqs/${rfqId}/items`, { items: [{ description: 'x', qty: 1 }] })).status === 409);

// ---------- quote control (Phase 2B) ----------
const v3 = await mkVendor('C');
const bigRfq = (await pur.call('POST', '/api/procurement/rfqs', { project_id: pid, title: 'zz bulk cement ' + run })).data.id;
await pur.call('POST', `/api/procurement/rfqs/${bigRfq}/items`, { items: [{ description: 'Bulk cement', qty: 100, unit: 'bags' }] });
const bigLines = (await pur.call('GET', `/api/procurement/rfqs/${bigRfq}/lines`)).data;
const bigItem = bigLines.items[0];
await pur.call('POST', `/api/procurement/rfqs/${bigRfq}/line-quote`, { vendor_id: v1, rates: { [bigItem.id]: 200000 } });
await pur.call('POST', `/api/procurement/rfqs/${bigRfq}/line-quote`, { vendor_id: v2, rates: { [bigItem.id]: 195000 } });
await pur.call('POST', `/api/procurement/rfqs/${bigRfq}/line-quote`, { vendor_id: v3, rates: { [bigItem.id]: 205000 } });
const bigCmp = (await pur.call('GET', `/api/procurement/rfqs/${bigRfq}/lines`)).data;
const bigChosen = bigCmp.quotes[0];
await pur.call('POST', `/api/procurement/quotes/${bigChosen.id}/select`, {});
const bigPo = await pur.call('POST', '/api/procurement/pos', { project_id: pid, vendor_id: bigChosen.vendor_id, rfq_id: bigRfq, gst_bp: 0, items: [{ description: 'Bulk cement', qty: 100, unit: 'bags', rate_paise: 195000 }] });
const bigSub = await pur.call('POST', `/api/procurement/pos/${bigPo.data.id}/submit`, {});
ok('3 quotes and a chosen quote satisfy quote control', bigSub.status === 200, JSON.stringify(bigSub));
const bigRow = (await o.call('GET', '/api/procurement/pos')).data.pos.find((p) => p.id === bigPo.data.id);
ok('the PO list shows 3 quotes and the chosen supplier', bigRow.quote_count === 3 && bigRow.selected_quote_vendor_id === bigChosen.vendor_id, JSON.stringify(bigRow));

const bigNo = await pur.call('POST', '/api/procurement/pos', { project_id: pid, vendor_id: v1, gst_bp: 0, items: [{ description: 'Single-source cement', qty: 100, unit: 'bags', rate_paise: 200000 }] });
const held = await pur.call('POST', `/api/procurement/pos/${bigNo.data.id}/submit`, {});
ok('a large PO without quotes is held for a reason', held.status === 409 && held.code === 'quote_control', JSON.stringify(held));
ok('Purchase cannot allow single-source', (await pur.call('POST', `/api/procurement/pos/${bigNo.data.id}/single-source`, { reason: 'Only one supplier can deliver this week.' })).status === 403);
ok('the single-source reason must be written', (await pm.call('POST', `/api/procurement/pos/${bigNo.data.id}/single-source`, { reason: 'short' })).status === 400);
const ex = await pm.call('POST', `/api/procurement/pos/${bigNo.data.id}/single-source`, { reason: 'Only this supplier can match the approved mix design; the other two failed trial mixes.' });
ok('the PM records a single-source reason', ex.status === 200, JSON.stringify(ex));
const subEx = await pur.call('POST', `/api/procurement/pos/${bigNo.data.id}/submit`, {});
ok('after the reason the PO goes for approval', subEx.status === 200, JSON.stringify(subEx));
const noRow = (await o.call('GET', '/api/procurement/pos')).data.pos.find((p) => p.id === bigNo.data.id);
ok('the PO keeps the reason and shows no quotes', /mix design/.test(noRow.quote_exception_reason || '') && noRow.quote_count === 0, JSON.stringify(noRow));
const exAudit = (await o.call('GET', `/api/audit?entity=pro_pos&entity_id=${bigNo.data.id}`)).data.audit;
ok('the single-source reason is in the audit log', exAudit.some((a) => /single-source/.test(a.summary) && /mix design/.test(a.summary)));

// ---------- handoff chain (Phase 2D) ----------
const ch1 = (await pur.call('GET', `/api/procurement/indents/${i1.data.id}/chain`)).data;
ok('handoff chain: indent, approval, RFQ and quotes are done', ['indent', 'approval', 'rfq', 'quotes'].every((k) => ch1.steps.find((s) => s.key === k).done) && ch1.next === 'selected', JSON.stringify(ch1));
ok('site can read the handoff chain', (await site.call('GET', `/api/procurement/indents/${i1.data.id}/chain`)).status === 200);
await pur.call('POST', `/api/procurement/quotes/${q1.data.id}/select`, {});
const chPo = await pur.call('POST', '/api/procurement/pos', { project_id: pid, vendor_id: v1, rfq_id: rfqId, gst_bp: 0, items: [{ description: 'Cement', qty: 100, unit: 'bags', rate_paise: 40000 }, { description: 'Sand', qty: 5, unit: 'brass', rate_paise: 500000 }] });
await pur.call('POST', `/api/procurement/pos/${chPo.data.id}/submit`, {});
await o.call('POST', `/api/procurement/pos/${chPo.data.id}/approve`, {});
const ch2 = (await pur.call('GET', `/api/procurement/indents/${i1.data.id}/chain`)).data;
ok('handoff chain: chosen quote and approved PO are done, material is next', ch2.steps.find((s) => s.key === 'selected').done && ch2.steps.find((s) => s.key === 'po').done && ch2.next === 'grn', JSON.stringify(ch2));

// ---------- GRN by line ----------
const po = await pur.call('POST', '/api/procurement/pos', { project_id: pid, vendor_id: v1, gst_bp: 1800, items: [{ description: 'Cement', qty: 100, unit: 'bags', rate_paise: 40000 }, { description: 'Sand', qty: 5, unit: 'brass', rate_paise: 500000 }] });
const sub = await pur.call('POST', `/api/procurement/pos/${po.data.id}/submit`, {}); const apr = await o.call('POST', `/api/procurement/pos/${po.data.id}/approve`, {});
ok('below Rs 1,00,000 no quotes are needed', sub.status === 200, JSON.stringify(sub));
const pl = (await site.call('GET', `/api/procurement/pos/${po.data.id}/lines`)).data;
ok('site sees quantities but no rates', pl.items.length === 2 && pl.items.every((i) => !('rate_paise' in i) && !('amount_paise' in i)));
const [pc, ps] = pl.items;
const gu = 'grn-' + run;
const g1 = await site.call('POST', `/api/procurement/pos/${po.data.id}/grn-lines`, { challan_no: 'CH' + Math.random().toString(36).slice(2, 10), photo_doc_id: await gatePhoto(pid), client_uuid: gu, lines: [{ po_item_id: pc.id, qty_received: 90 }] });
ok('90 of 100 bags received: PO part_received', g1.status === 200 && g1.data.po_status === 'part_received', JSON.stringify(g1));
const sc1 = (await pur.call('GET', `/api/procurement/scorecard?project_id=${pid}`)).data;
const ex1 = sc1.expediting.find((p) => p.id === po.data.id);
ok('expediting shows the partly received PO with 1 of 2 lines part received', ex1 && ex1.partly_received && ex1.line_count === 2 && ex1.lines_done === 0 && ex1.lines_partial === 1, JSON.stringify(ex1));
const g1b = await site.call('POST', `/api/procurement/pos/${po.data.id}/grn-lines`, { challan_no: 'CH' + Math.random().toString(36).slice(2, 10), photo_doc_id: await gatePhoto(pid), client_uuid: gu, lines: [{ po_item_id: pc.id, qty_received: 90 }] });
ok('offline retry does not duplicate', g1b.data.duplicate === true);
ok('received total stays 90 after retry', (await site.call('GET', `/api/procurement/pos/${po.data.id}/lines`)).data.items.find((i) => i.id === pc.id).received === 90);
ok('item from another PO refused', (await site.call('POST', `/api/procurement/pos/${po.data.id}/grn-lines`, { challan_no: 'CH' + Math.random().toString(36).slice(2, 10), photo_doc_id: await gatePhoto(pid), lines: [{ po_item_id: 99999999, qty_received: 1 }] })).status === 400);
await site.call('POST', `/api/procurement/pos/${po.data.id}/grn-lines`, { challan_no: 'CH' + Math.random().toString(36).slice(2, 10), photo_doc_id: await gatePhoto(pid), lines: [{ po_item_id: pc.id, qty_received: 10 }, { po_item_id: ps.id, qty_received: 5 }] });
ok('everything received: PO received', (await o.call('GET', '/api/procurement/pos')).data.pos.find((p) => p.id === po.data.id).status === 'received');
const latePo = await pur.call('POST', '/api/procurement/pos', { project_id: pid, vendor_id: v1, gst_bp: 0, items: [{ description: 'Late cement', qty: 10, unit: 'bags', rate_paise: 40000 }] });
await pur.call('PUT', `/api/procurement/pos/${latePo.data.id}/terms`, { delivery_date: iso(-3) });
await pur.call('POST', `/api/procurement/pos/${latePo.data.id}/submit`, {});
await o.call('POST', `/api/procurement/pos/${latePo.data.id}/approve`, {});
const sc2 = (await pur.call('GET', `/api/procurement/scorecard?project_id=${pid}`)).data;
const ex2 = sc2.expediting.find((p) => p.id === latePo.data.id);
ok('a PO past its delivery date is in expediting', ex2 && ex2.late && ex2.days_late >= 3, JSON.stringify(ex2));
const rep = (await o.call('GET', '/api/procurement/reports/po-vs-received')).data.rows.filter((r) => r.po_no === po.data.po_no);
ok('PO vs received report is exact', rep.length === 2 && rep.every((r) => r.received === r.ordered));

// ---------- bill part payments ----------
const bill = await o.call('POST', '/api/procurement/bills', { po_id: po.data.id, vendor_id: v1, bill_no: 'B' + run, amount_paise: 1000000, gst_paise: 152542, tds_bp: 0 });
const bid = bill.data.id;
ok('site cannot record a payment', (await site.call('POST', `/api/procurement/bills/${bid}/payments`, { amount_paise: 100 })).status === 403);
ok('PM cannot record a payment', (await pm.call('POST', `/api/procurement/bills/${bid}/payments`, { amount_paise: 100 })).status === 403);
const p1 = await acc.call('POST', `/api/procurement/bills/${bid}/payments`, { amount_paise: 400000, mode: 'neft', ref_no: 'N1' });
ok('first instalment: part_paid, balance exact', p1.data.status === 'part_paid' && p1.data.balance_paise === 600000, JSON.stringify(p1));
ok('cannot overpay', (await acc.call('POST', `/api/procurement/bills/${bid}/payments`, { amount_paise: 600001 })).status === 400);
const p2 = await acc.call('POST', `/api/procurement/bills/${bid}/payments`, { amount_paise: 600000, ref_no: 'N2' });
ok('second instalment settles: paid, balance 0', p2.data.status === 'paid' && p2.data.balance_paise === 0, JSON.stringify(p2));
ok('paid bill takes no more', (await acc.call('POST', `/api/procurement/bills/${bid}/payments`, { amount_paise: 1 })).status === 400);
ok('reverse needs a reason', (await acc.call('POST', `/api/procurement/payments/${p2.data.id}/reverse`, {})).status === 400);
ok('reversal reopens the balance', (await acc.call('POST', `/api/procurement/payments/${p2.data.id}/reverse`, { reason: 'bounced' })).status === 200
  && (await o.call('GET', '/api/procurement/bills')).data.bills.find((b) => b.id === bid).balance_paise === 600000);
ok('cannot reverse twice', (await acc.call('POST', `/api/procurement/payments/${p2.data.id}/reverse`, { reason: 'x' })).status === 409);
const st = (await acc.call('GET', `/api/procurement/vendors/${v1}/statement`)).data;
const sb = st.bills.find((b) => b.id === bid);
ok('vendor ledger shows exact balance payable', sb.paid_paise === 400000 && sb.balance_paise === 600000 && st.payable_paise === 600000 && st.payments.length === 1, JSON.stringify(st));
ok('site cannot read the vendor ledger', (await site.call('GET', `/api/procurement/vendors/${v1}/statement`)).status === 403);
const pay = await acc.call('POST', `/api/procurement/bills/${bid}/pay`, { payment_ref: 'FULL' });
ok('legacy one-tap pay settles the balance as a payment row', pay.status === 200 && (await o.call('GET', '/api/procurement/bills')).data.bills.find((b) => b.id === bid).status === 'paid');
const sc3 = (await pur.call('GET', `/api/procurement/scorecard?project_id=${pid}`)).data;
const v1row = sc3.vendors.find((v) => v.id === v1);
ok('vendor scorecard counts quotes and wins', v1row && v1row.quotes >= 1 && v1row.wins >= 1 && v1row.quote_win_pct === Math.round((v1row.wins * 100) / v1row.quotes), JSON.stringify(v1row));
ok('vendor scorecard shows the payment days', v1row && v1row.avg_pay_days !== null, JSON.stringify(v1row));
ok('site sees expediting but not the scorecard', (await site.call('GET', `/api/procurement/scorecard?project_id=${pid}`)).data.can_see_scorecard === false);
const fin = (await o.call('GET', `/api/reports/project-financials?project_id=${pid}`)).data;
ok('project financials count payments', JSON.stringify(fin).includes('1000000'), JSON.stringify(fin).slice(0, 300));
ok('requests without the header are refused', (await fetch(BASE + '/api/procurement/indents', { method: 'POST', headers: { cookie: o.cookie, 'Content-Type': 'application/json' }, body: '{}' })).status === 403);

// ---------- Phase 1: the unified work queue picks up waiting procurement work ----------
const qi = await site.call('POST', '/api/procurement/indents', { project_id: pid, items: [{ description: 'Queue check', qty: 1 }] });
const qo = (await o.call('GET', `/api/tasks?project_id=${pid}`)).data;
ok('the work queue lists a waiting indent under Procurement', qo.tasks.some((t) => t.kind === 'indent' && t.id === qi.data.id) && qo.groups.some((g) => g.key === 'procurement' && g.count >= 1), JSON.stringify(qo.groups));
ok('the queue carries the person in charge and the age', qo.tasks.filter((t) => t.kind === 'indent' && t.id === qi.data.id).every((t) => 'in_charge' in t && t.age_days != null && t.age_bucket));
ok('"only mine" shows the indent to the site engineer who raised it', (await site.call('GET', '/api/tasks?mine=1')).data.tasks.some((t) => t.kind === 'indent' && t.id === qi.data.id));
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
