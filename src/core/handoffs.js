// core/handoffs.js - Phase 2D: the procurement and possession handoff chains.
//
// These are derived, read-only chains: every step is read from the records that already exist
// (indent, RFQ, quotes, PO, GRN, bills, payments; no-dues, handover, fit-out NOC, society).
// Nothing new is stored and no task row is written, so the chain can never drift from the data.

const PAID_PO = new Set(['approved', 'part_received', 'received', 'closed']);

function step(key, label, owner, done, detail) {
  return { key, label, owner, done: !!done, detail: detail || '' };
}

function finish(steps) {
  const done = steps.filter((s) => s.done).length;
  const next = steps.find((s) => !s.done) || null;
  return { steps, done, total: steps.length, next: next ? next.key : null, complete: done === steps.length };
}

// row: one indent joined to its RFQ, latest PO, quote/GRN/bill/payment counts.
export function procurementChain(row) {
  if (!row) return finish([]);
  const quotes = Number(row.quote_count) || 0;
  const selected = Number(row.selected_count) || 0;
  const grns = Number(row.grn_count) || 0;
  const bills = Number(row.bill_count) || 0;
  const unpaid = Number(row.unpaid_bills) || 0;
  const poLive = PAID_PO.has(String(row.po_status || ''));
  const steps = [
    step('indent', 'Material request raised', 'site', true,
      `${row.indent_no || 'Indent'} · ${Number(row.item_count) || 0} item${Number(row.item_count) === 1 ? '' : 's'}`),
    step('approval', 'Request approved', 'pm', ['approved', 'converted'].includes(row.indent_status),
      row.indent_status === 'rejected' ? 'Rejected' : row.indent_status === 'submitted' ? 'Waiting for the PM' : 'Approved'),
    step('rfq', 'RFQ sent to suppliers', 'purchase', !!row.rfq_id,
      row.rfq_id ? `RFQ #${row.rfq_id}` : 'Not raised yet'),
    step('quotes', 'Quotes received', 'purchase', quotes > 0,
      quotes ? `${quotes} quote${quotes === 1 ? '' : 's'}` : 'No quotes yet'),
    step('selected', 'Quote chosen', 'pm', selected > 0,
      selected ? 'A quote is chosen' : 'No quote chosen'),
    step('po', 'Purchase order approved', 'pm', !!(row.po_id && poLive),
      row.po_id ? `PO ${row.po_no || '#' + row.po_id} · ${String(row.po_status || '').replace('_', ' ')}` : 'No PO yet'),
    step('grn', 'Material received at site', 'site', grns > 0,
      grns ? `${grns} receipt${grns === 1 ? '' : 's'}` : 'Not received yet'),
    step('bill', 'Supplier bill entered', 'accounts', bills > 0,
      bills ? `${bills} bill${bills === 1 ? '' : 's'}` : 'No bill yet'),
    step('payment', 'Bill paid', 'accounts', bills > 0 && unpaid === 0,
      bills === 0 ? 'No bill yet' : unpaid ? `${unpaid} bill${unpaid === 1 ? '' : 's'} still open` : 'Paid'),
  ];
  return finish(steps);
}

// points: the six no-dues points; handover: sal_handover row; fitout: sal_fitout_noc row; society: chs_society row.
export function possessionChain({ points, handover, fitout, society }) {
  const list = Array.isArray(points) ? points : [];
  const green = list.filter((p) => p && p.ok).length;
  const noticeOn = handover && (handover.notice_on || handover.possession_offered_on);
  const notice = !!noticeOn;
  const given = !!(handover && handover.status === 'handed_over');
  const cert = !!(handover && handover.pc_no);
  const noc = !!(fitout && fitout.status === 'issued');
  const registered = !!(society && society.stage === 'registered');
  const steps = [
    step('no_dues', 'All six no-dues points green', 'accounts', list.length > 0 && green === list.length,
      list.length ? `${green} of ${list.length} green` : 'No-dues not checked yet'),
    step('notice', 'Possession notice issued', 'sales', notice,
      notice ? `Issued ${noticeOn}` : 'Not issued yet'),
    step('possession', 'Keys handed over', 'pm', given,
      given ? `Handed over ${handover.possession_given_on || ''}`.trim() : 'Not handed over yet'),
    step('certificate', 'Possession certificate printed', 'accounts', cert,
      cert ? handover.pc_no : 'Not printed yet'),
    step('fitout', 'Fit-out NOC issued', 'pm', noc,
      noc ? `NOC ${fitout.noc_no}` : fitout && fitout.status === 'revoked' ? 'Revoked' : 'Not issued yet'),
    step('society', 'Society registered', 'owner', registered,
      registered ? `Registered ${society.registration_no || ''}`.trim() : society && society.stage === 'provisional' ? 'Provisional' : 'Not registered yet'),
  ];
  return finish(steps);
}
