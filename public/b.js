// b.js - the buyer's read-only file: payment schedule, receipts, AFS status and possession steps.
// No login, no KYC and no live ledger; every figure comes from the records the office entered.
(function () {
  const $ = (id) => document.getElementById(id);
  const token = location.pathname.split('/')[2] || '';
  const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const inr = (p) => '₹' + (Number(p || 0) / 100).toLocaleString('en-IN', { maximumFractionDigits: 0 });
  const nice = (s) => String(s || '').replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase());
  const msg = (t, bad) => { $('b-msg').textContent = t; $('b-msg').style.color = bad ? '#b91c1c' : '#166534'; };

  (async function () {
    let info;
    try { info = (await (await fetch('/api/public/buyer/' + encodeURIComponent(token))).json()).data; } catch (e) { info = { state: 'invalid' }; }
    if (!info || info.state === 'invalid') { msg('This link is not valid. Please contact our office.', true); return; }
    if (info.state === 'revoked') { msg('This link has been turned off. Please contact our office for a new one.', true); return; }
    if (info.state === 'expired') { msg('This link has expired. Please contact our office for a new one.', true); return; }

    const contact = [info.phone, info.email].filter(Boolean).join(' · ');
    $('b-title').textContent = info.project || info.company || 'Your flat';
    $('b-sub').textContent = `Dear ${info.customer}, flat ${info.flat}.`;
    const t = info.totals || {};
    const afsText = info.afs.state === 'registered' ? `Registered on ${esc(info.afs.registration_date)}${info.afs.reg_no ? ' · No. ' + esc(info.afs.reg_no) : ''}`
      : info.afs.state === 'signed' ? `Signed on ${esc(info.afs.agreement_date)}; registration is being completed.` : 'Not yet signed.';
    const chipTone = { paid: '#166534', part_paid: '#b45309', overdue: '#b91c1c', due: '#92400e', scheduled: '#334155' };

    $('b-body').innerHTML = `
      <div class="grid" style="grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;margin:16px 0">
        <div class="card"><b style="font-size:22px">${inr(t.demanded_paise)}</b><p class="muted">Total demanded</p></div>
        <div class="card"><b style="font-size:22px">${inr(t.received_paise)}</b><p class="muted">Paid so far</p></div>
        <div class="card"><b style="font-size:22px">${inr(t.outstanding_paise)}</b><p class="muted">Outstanding</p></div>
        <div class="card"><b style="font-size:22px;color:${t.overdue_paise ? '#b91c1c' : '#166534'}">${inr(t.overdue_paise)}</b><p class="muted">Overdue</p></div>
      </div>

      <h2 style="margin:22px 0 6px">Agreement for Sale</h2>
      <p style="font-size:17px">${afsText}</p>

      <h2 style="margin:22px 0 6px">Payment schedule</h2>
      ${info.demands.length ? info.demands.map((d) => `<div class="card" style="margin:8px 0"><div style="display:flex;justify-content:space-between;gap:10px">
        <div><b>${esc(d.label)}</b><p class="muted">${d.due_date ? 'Due ' + esc(d.due_date) : 'Date not set'} · ${inr(d.paid_paise)} paid</p></div>
        <div style="text-align:right"><b>${inr(d.amount_paise)}</b><p style="color:${chipTone[d.status] || '#334155'}">${esc(nice(d.status))}</p></div>
      </div></div>`).join('') : '<p class="muted">No payment schedule has been entered yet.</p>'}

      <h2 style="margin:22px 0 6px">Receipts</h2>
      ${info.receipts.length ? info.receipts.map((r) => `<div class="card" style="margin:8px 0;display:flex;justify-content:space-between;gap:10px">
        <div><b>${inr(r.amount_paise)}</b><p class="muted">${esc(r.received_on)}${r.mode ? ' · ' + esc(r.mode) : ''}${r.ref_no ? ' · Ref ' + esc(r.ref_no) : ''}</p></div>
      </div>`).join('') : '<p class="muted">No receipts have been recorded yet.</p>'}

      <h2 style="margin:22px 0 6px">Possession</h2>
      ${info.possession.notice_on ? `<p style="font-size:17px">Possession notice issued on ${esc(info.possession.notice_on)}.</p>` : ''}
      ${info.possession.offered_on ? `<p style="font-size:17px">Possession offered on ${esc(info.possession.offered_on)}.</p>` : ''}
      ${info.possession.given_on || info.possession.keys_released_on ? `<p style="font-size:17px;color:#166534"><b>Keys handed over on ${esc(info.possession.given_on || info.possession.keys_released_on)}.</b></p>` : ''}
      ${info.possession.steps.length ? info.possession.steps.map((s) => `<p style="font-size:17px">${s.done ? '✓' : '○'} ${esc(s.label)}${s.done && s.done_on ? ' <span class="muted">· ' + esc(s.done_on) + '</span>' : ''}</p>`).join('') : '<p class="muted">Possession steps have not been opened yet.</p>'}

      <p class="muted" style="margin-top:24px">This page is a read-only copy of the records our office has entered. Any correction, receipt or possession step is entered by the office.${contact ? ' Questions? ' + esc(contact) + '.' : ''}</p>`;
  })();
})();
