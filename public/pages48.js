// pages48.js - Phase 3L: approvals on a phone.
// One short list of everything waiting on the signed-in person: indents, POs, work orders, variations,
// debit notes, RA bills, receipts, petty cash and authority approvals. The screen never decides anything
// itself: Approve / Check / Reject calls the same endpoint the desktop screen uses, so limits, maker
// checks, PIN gates and cover (3J) behave exactly as they do today.
const APPROVE_ROUTE = { indent: 'procurement', po: 'procurement', wo: 'contractors', variation: 'contractors', debit_note: 'contractors', ra: 'contractors', receipt_request: 'sales', petty: 'petty', approval: 'approvals' };
const APPROVE_API = {
  indent: '/api/procurement/indents', po: '/api/procurement/pos', wo: '/api/contractors/work-orders',
  variation: '/api/contractors/variations', debit_note: '/api/contractors/debit-notes', ra: '/api/contractors/ra-bills',
  receipt_request: '/api/sales/receipt-requests', petty: '/api/petty/entries',
};
const APPROVE_SAID = {
  indent: ['Indent approved', 'Indent rejected'], po: ['PO approved', 'PO rejected'], wo: ['Work order approved', 'Work order rejected'],
  variation: ['Variation approved', 'Variation rejected'], debit_note: ['Debit note approved', 'Debit note rejected'],
  ra: ['Bill checked', 'Bill cancelled'], receipt_request: ['Receipt approved', 'Receipt not approved'],
  petty: ['Petty cash approved', 'Petty cash rejected'], approval: ['Approval recorded', 'Approval rejected'],
};

function approvalAge(days) {
  if (days == null) return '';
  if (days <= 0) return 'today';
  return days === 1 ? '1 day old' : `${days} days old`;
}

function approvalAmount(it) {
  if (it.amount_paise != null) return moneyP(it.amount_paise);
  if (it.item_count != null) return `${it.item_count} item${it.item_count === 1 ? '' : 's'}`;
  return '';
}

async function renderApproveInbox(main) {
  main.innerHTML = `<div class="appr-wrap">
    <div class="appr-head"><h1>Waiting on you</h1><span class="chip" id="appr-count">...</span></div>
    <p class="help">Everything waiting on you, oldest first. Approve, check or reject here; each tap uses the same rule and the same record as the full screen.</p>
    <div id="appr-cover"></div>
    <div class="appr-filters" id="appr-filters"></div>
    <div id="appr-list"><div class="card muted">Loading...</div></div>
  </div>`;
  const listEl = $('appr-list'), countEl = $('appr-count'), filterEl = $('appr-filters');
  let data = { items: [], counts: {}, total: 0 };
  let filter = 'all';

  try {
    const a = (await api('/api/delegates/active')).data;
    if (a.acting_for.length) {
      const box = $('appr-cover');
      box.innerHTML = `<div class="card" style="border-left:4px solid var(--info-line)"><b>You are covering ${a.acting_for.map((x) => esc(x.from_name)).join(', ')}</b>
        <p class="muted">Until ${a.acting_for.map((x) => esc(x.ends_on)).join(', ')}. Approvals you take now are recorded on their behalf. The Owner PIN stays with the Owner.</p></div>`;
    }
  } catch (e) { /* the queue still works */ }

  const load = async () => {
    try {
      data = (await api('/api/approvals/mobile')).data;
      drawFilters();
      draw();
    } catch (e) {
      listEl.innerHTML = `<div class="error">${esc(e.message)}</div>`;
    }
  };

  const drawFilters = () => {
    const money = data.items.filter((i) => i.group === 'money').length;
    const compliance = data.items.filter((i) => i.group === 'compliance').length;
    filterEl.innerHTML = [['all', 'All', data.total], ['money', 'Money', money], ['compliance', 'Compliance', compliance]]
      .map(([k, label, n]) => `<button class="appr-filter${filter === k ? ' on' : ''}" data-f="${k}">${label} <span>${n}</span></button>`).join('');
    filterEl.querySelectorAll('[data-f]').forEach((b) => { b.onclick = () => { filter = b.dataset.f; drawFilters(); draw(); }; });
    countEl.textContent = data.total ? `${data.total} waiting` : 'Nothing waiting';
    countEl.style.background = data.total ? 'var(--warning-bg)' : 'var(--success-bg)';
    countEl.style.color = data.total ? 'var(--warning)' : 'var(--success)';
  };

  const cardHtml = (it) => {
    const focus = window.APPROVE_FOCUS && Number(window.APPROVE_FOCUS.id) === it.id && window.APPROVE_FOCUS.kind === it.kind;
    const amount = approvalAmount(it);
    const yes = it.action === 'check' ? 'Check' : 'Approve';
    return `<article class="appr-card${focus ? ' focus' : ''}" data-kind="${esc(it.kind)}" data-id="${it.id}">
      <div class="appr-top"><span class="appr-kind">${esc(it.kind_label)}</span>
        <span class="appr-age">${esc(approvalAge(it.age_days))}</span></div>
      <h3>${esc(it.title)}</h3>
      ${it.sub ? `<p class="appr-sub">${esc(it.sub)}</p>` : ''}
      <p class="appr-meta">${esc(it.project)}${amount ? ' - ' + esc(amount) : ''}${it.due ? ' - due ' + esc(it.due) : ''}${it.maker ? ' - by ' + esc(it.maker) : ''}</p>
      ${it.may ? `<div class="appr-actions">
        <button class="btn btn-primary appr-yes" data-do="yes">${yes}</button>
        <button class="btn appr-no" data-do="no">${it.kind === 'ra' ? 'Cancel bill' : 'Reject'}</button>
        <button class="btn appr-open" data-do="open">Open</button>
      </div>
      <div class="appr-reject" hidden>
        <label class="appr-label" for="appr-note-${it.id}">Reason</label>
        <textarea id="appr-note-${it.id}" class="appr-note" rows="2" maxlength="200" placeholder="Say why in one line."></textarea>
        <div class="appr-actions"><button class="btn btn-danger" data-do="confirm-no">${it.kind === 'ra' ? 'Cancel this bill' : 'Reject with this reason'}</button>
          <button class="btn" data-do="never-mind">Never mind</button></div>
      </div>`
      : `<div class="appr-why">${esc(it.why || 'Someone else must decide this one.')}</div><div class="appr-actions"><button class="btn appr-open" data-do="open">Open</button></div>`}
    </article>`;
  };

  const draw = () => {
    const items = data.items.filter((i) => filter === 'all' || i.group === filter);
    if (!items.length) {
      listEl.innerHTML = `<div class="card appr-empty"><b>Nothing waiting on you.</b><p class="muted">${data.total ? 'Try another filter above.' : 'When an indent, PO, bill or other approval needs your decision, it appears here.'}</p></div>`;
      return;
    }
    listEl.innerHTML = items.map(cardHtml).join('');
    listEl.querySelectorAll('.appr-card').forEach((card) => wire(card, items.find((i) => i.kind === card.dataset.kind && i.id === Number(card.dataset.id))));
  };

  const post = async (it, path, body, okMsg) => {
    const r = await act(api(path, { method: 'POST', body: body || {} }), okMsg);
    if (r) {
      if (r.data && r.data.warnings && r.data.warnings.length) toast(r.data.warnings.join(' '), 7000);
      window.APPROVE_FOCUS = null;
      await load();
    }
  };

  const wire = (card, it) => {
    if (!it) return;
    card.querySelectorAll('[data-do]').forEach((b) => {
      b.onclick = async () => {
        const act0 = b.dataset.do;
        const rejectBox = card.querySelector('.appr-reject');
        if (act0 === 'open') {
          setScopeProject(it.project_id);
          navigate(APPROVE_ROUTE[it.kind] || 'tasks');
          return;
        }
        if (act0 === 'no' || act0 === 'never-mind') {
          if (rejectBox) {
            rejectBox.hidden = act0 === 'never-mind';
            // on a phone the reason box and its button can sit under the fixed bottom bar: bring them into view
            if (!rejectBox.hidden) setTimeout(() => { rejectBox.scrollIntoView({ block: 'center' }); card.querySelector('.appr-note').focus(); }, 60);
          }
          return;
        }
        if (!it.may) return;
        if (act0 === 'yes') {
          if (it.kind === 'approval') {
            const v = await openForm({ title: `Record ${it.title}`, intro: 'Enter the approval letter number and its date, exactly as the form reads.', fields: [
              { name: 'letter_no', label: 'Approval letter number', required: true },
              { name: 'letter_date', label: 'Letter date', type: 'date', required: true }] });
            if (!v) return;
            return post(it, `/api/approvals/${it.id}/event`, { event: 'approved', letter_no: v.letter_no, letter_date: v.letter_date }, APPROVE_SAID.approval[0]);
          }
          if (it.kind === 'ra' && it.action === 'check') return post(it, `/api/contractors/ra-bills/${it.id}/check`, {}, APPROVE_SAID.ra[0]);
          return post(it, `${APPROVE_API[it.kind]}/${it.id}/approve`, {}, APPROVE_SAID[it.kind][0]);
        }
        if (act0 === 'confirm-no') {
          const note = (card.querySelector('.appr-note').value || '').trim();
          if (!note) { toast('Please say why.'); card.querySelector('.appr-note').focus(); return; }
          if (it.kind === 'approval') return post(it, `/api/approvals/${it.id}/event`, { event: 'rejected', note }, APPROVE_SAID.approval[1]);
          if (it.kind === 'ra') return post(it, `/api/contractors/ra-bills/${it.id}/cancel`, { reason: note }, APPROVE_SAID.ra[1]);
          return post(it, `${APPROVE_API[it.kind]}/${it.id}/reject`, { note }, APPROVE_SAID[it.kind][1]);
        }
      };
    });
  };

  await load();
  if (window.APPROVE_FOCUS) {
    const card = listEl.querySelector('.appr-card.focus');
    if (card) { card.scrollIntoView({ block: 'center' }); card.classList.add('focus'); }
  }
}
PAGES.approve = (main) => renderApproveInbox(main);   // its own name: "renderApprovals" is the permissions screen (IOD, CC, NOC) in pages23.js
Object.assign(ROUTE_TITLES, { approve: 'Approvals' });
Object.assign(ICONS, { approve: 'M9 12l2 2 4-4M7 4h10a2 2 0 012 2v14a2 2 0 01-2 2H7a2 2 0 01-2-2V6a2 2 0 012-2z' });

// A company-wide screen: without this, opening it with no project chosen bounces to Welcome.
// approvals are read one project at a time (Dhaval, Dec 2026), so this screen needs a project like the others

// Sidebar: one entry for the people who can actually decide (Owner, PM, and anyone who may be covering them).
const _sidebarItemsApprovals = sidebarItems;
sidebarItems = function (role) {
  const groups = _sidebarItemsApprovals(role);
  if (['owner', 'pm', 'accounts', 'sales', 'purchase', 'site'].includes(role) && !groups.some(([, items]) => items.some((i) => i.route === 'approve'))) {
    const g = groups.find((x) => x[0] === 'Company') || groups.find((x) => x[0] === 'Work');
    if (g) g[1].splice(Math.min(2, g[1].length), 0, { label: 'Approvals', route: 'approve', icon: 'approve' });
  }
  return groups;
};
