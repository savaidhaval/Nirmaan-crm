// pages46.js - Phase 3G: the party master, duplicate report and one ledger for a party.
// One firm or person is one party, whether it is used as a vendor, contractor, professional or broker.
const PARTY_KINDS = { vendor: 'Vendor', contractor: 'Contractor', professional: 'Professional', broker: 'Broker' };
const PARTY_TONE = { purchase: 'warn', contractor: 'warn', brokerage: 'good' };

function partyKinds(p) {
  return Object.keys(PARTY_KINDS).filter((k) => Number(p[k + 's']) > 0);
}

function partyCardHtml(p) {
  const kinds = partyKinds(p);
  return `<div class="card clickable" data-party="${p.id}">
    <div class="row"><div><b>${esc(p.name)}</b>
      <p class="muted">${p.gstin_norm ? 'GSTIN ' + esc(p.gstin_norm) : 'No GSTIN'}${p.pan_last4 ? ' · PAN ends ' + esc(p.pan_last4) : ''}${p.phone_norm ? ' · ' + esc(p.phone_norm) : ''}</p></div>
      <div>${kinds.map((k) => chip(PARTY_KINDS[k], '')).join(' ')}</div></div></div>`;
}

function ledgerRowHtml(b) {
  const what = b.source === 'purchase' ? 'Purchase bill' : b.source === 'contractor' ? 'RA bill' : 'Brokerage';
  const status = String(b.status || '').replace(/_/g, ' ');
  return `<div class="card"><div class="row"><div><b>${esc(b.ref || what)}</b>
    <p class="muted">${what}${b.project ? ' · ' + esc(b.project) : ''}${b.due_date ? ' · due ' + esc(b.due_date) : ''}${b.paid_on ? ' · paid ' + esc(b.paid_on) : ''}</p></div>
    <div style="text-align:right"><b>${moneyP(b.amount_paise)}</b><br>${chip(status, PARTY_TONE[b.source] || '')}</div></div></div>`;
}

async function partyLedger(id) {
  let d;
  try { d = (await api(`/api/parties/${id}/ledger`)).data; } catch (e) { toast(e.message, 4000); return; }
  const p = d.party;
  const ov = document.createElement('div'); ov.className = 'modal-overlay';
  const writable = ['owner', 'pm', 'accounts'].includes(currentUser.role);
  ov.innerHTML = `<div class="modal"><h2>${esc(p.name)}</h2>
    <p class="muted">${p.gstin_norm ? 'GSTIN ' + esc(p.gstin_norm) : 'No GSTIN'}${p.pan_last4 ? ' · PAN ends ' + esc(p.pan_last4) : ''}${p.phone_norm ? ' · ' + esc(p.phone_norm) : ''}</p>
    <div class="grid" style="grid-template-columns:repeat(3,minmax(0,1fr))">
      <div class="card"><b>${moneyP(d.totals.billed)}</b><p class="muted">Billed</p></div>
      <div class="card"><b>${moneyP(d.totals.paid)}</b><p class="muted">Paid</p></div>
      <div class="card"><b>${moneyP(d.totals.outstanding)}</b><p class="muted">Outstanding</p></div></div>
    <h3>Records</h3>${d.links.map((l) => `<div class="card"><div class="row"><div><b>${esc(l.name)}</b><p class="muted">${esc(PARTY_KINDS[l.kind] || l.kind)}</p></div></div></div>`).join('') || '<p class="muted">No register entry is linked yet.</p>'}
    <h3>Bills and payments</h3>${d.bills.map(ledgerRowHtml).join('') || '<p class="muted">Nothing billed or paid yet.</p>'}
    ${writable ? `<h3>Merge a record into this party</h3>
      <p class="muted">Use this when the same firm was added twice. The record's GSTIN and PAN must not already belong to another party.</p>
      <div class="grid"><div class="field"><label>Record type</label><select id="pl-kind">${Object.entries(PARTY_KINDS).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></div>
      <div class="field"><label>Which record</label><select id="pl-entity"><option value="">Loading…</option></select></div>
      ${d.links.some((l) => l.kind === 'vendor') ? `<div class="field"><label>Use vendor record (optional)</label><select id="pl-vendor"><option value="">No vendor link</option>${d.links.filter((l) => l.kind === 'vendor').map((l) => `<option value="${l.id}">${esc(l.name)}</option>`).join('')}</select></div>` : ''}</div>
      <div class="row-btns"><button class="btn small btn-primary" id="pl-save">Link this record</button></div>` : ''}
    <div id="pl-merge"></div>
    <div class="modal-actions"><button class="btn" id="pl-close">Close</button></div></div>`;
  document.body.appendChild(ov);
  ov.querySelector('#pl-close').onclick = () => ov.remove();
  ov.onclick = (e) => { if (e.target === ov) ov.remove(); };

  if (!writable) return;
  const lists = {};
  const load = async (kind) => {
    if (lists[kind]) return lists[kind];
    const path = { vendor: '/api/procurement/vendors', contractor: '/api/contractors/contractors', professional: '/api/professionals', broker: '/api/sales/partners' }[kind];
    const key = { vendor: 'vendors', contractor: 'contractors', professional: 'professionals', broker: 'partners' }[kind];
    try { lists[kind] = ((await api(path)).data)[key] || []; } catch (e) { lists[kind] = []; }
    return lists[kind];
  };
  const fill = async () => {
    const kind = ov.querySelector('#pl-kind').value;
    const sel = ov.querySelector('#pl-entity');
    const rows = await load(kind);
    sel.innerHTML = rows.map((r) => `<option value="${r.id}">${esc(r.name || r.firm)}${r.gstin ? ' · ' + esc(r.gstin) : ''}</option>`).join('') || '<option value="">No records</option>';
  };
  ov.querySelector('#pl-kind').onchange = fill;
  fill();
  ov.querySelector('#pl-save').onclick = async () => {
    const kind = ov.querySelector('#pl-kind').value;
    const entityId = Number(ov.querySelector('#pl-entity').value);
    if (!entityId) { toast('Pick a record first.'); return; }
    const vSel = ov.querySelector('#pl-vendor');
    const body = { kind, entity_id: entityId };
    if (vSel && vSel.value) body.vendor_id = Number(vSel.value);
    const r = await act(api(`/api/parties/${id}/link`, { method: 'POST', body }), 'Linked to this party');
    if (r) { ov.remove(); partyLedger(id); }
  };

  // Merge a second party that is very likely the same firm (same normalised name or phone).
  const pNorm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  try {
    const all = (await api('/api/parties')).data.parties;
    const cand = all.filter((x) => x.id !== id && ((pNorm(x.name) && pNorm(x.name) === pNorm(p.name)) || (x.phone_norm && x.phone_norm === p.phone_norm)));
    if (cand.length) {
      const box = ov.querySelector('#pl-merge');
      box.innerHTML = `<h3>Merge another party into this one</h3>
        <p class="muted">The same firm may have been created twice. Both must share a GSTIN and PAN, or only one of them may have one.</p>
        <div class="grid"><div class="field"><label>Other party</label><select id="pm-from">${cand.map((x) => `<option value="${x.id}">${esc(x.name)}${x.gstin_norm ? ' · ' + esc(x.gstin_norm) : ''}</option>`).join('')}</select></div></div>
        <div class="row-btns"><button class="btn small" id="pm-save">Merge into this party</button></div>`;
      box.querySelector('#pm-save').onclick = async () => {
        const from = Number(box.querySelector('#pm-from').value);
        if (!from) return;
        if (!confirm('Move every record from that party into this one and close the other party?')) return;
        const r = await act(api(`/api/parties/${id}/merge`, { method: 'POST', body: { from_id: from } }), 'Parties merged');
        if (r) { ov.remove(); partyLedger(id); }
      };
    }
  } catch (e) { /* merging is optional */ }
}

async function renderParties(main) {
  main.innerHTML = `<h1>Parties</h1>
    <p class="help">One record per firm or person behind vendors, contractors, professionals and brokers. GSTIN and PAN are unique when present, so the same tax number cannot sit on two parties. The ledger brings purchase bills, RA bills and brokerage together.</p>
    <div class="grid"><div class="field"><label>Search</label><input id="pt-q" placeholder="Name, GSTIN or phone"></div>
      <div class="field"><label>Show</label><select id="pt-kind"><option value="">All parties</option>${Object.entries(PARTY_KINDS).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></div></div>
    <div class="row-btns" style="margin:10px 0">${currentUser.role === 'owner' ? '<button class="btn small" id="pt-sync">Check PANs and duplicates</button>' : ''}<span id="pt-note" class="muted"></span></div>
    <div id="pt-dup"></div><div id="pt-body">Loading.</div>`;
  let rows = [];
  const paint = () => {
    const kind = $('pt-kind').value;
    const list = kind ? rows.filter((p) => Number(p[kind + 's']) > 0) : rows;
    $('pt-body').innerHTML = list.map(partyCardHtml).join('') || '<div class="empty-state"><p>No parties yet. Add a vendor, contractor, professional or broker and it appears here.</p></div>';
    $('pt-body').querySelectorAll('[data-party]').forEach((c) => { c.onclick = () => partyLedger(Number(c.dataset.party)); });
  };
  const duplicates = async () => {
    try { const d = (await api('/api/parties/duplicates')).data;
      $('pt-dup').innerHTML = d.duplicates.length ? `<div class="card" style="border-left:4px solid #f59e0b"><b>${d.duplicates.length} possible duplicate group${d.duplicates.length === 1 ? '' : 's'}</b><p class="muted">These parties share a name or phone. Open one and merge the other record if they are the same firm.</p>${d.duplicates.map((g) => `<p>${esc(g.value)} — ${g.parties.map((p) => `<a href="#" data-party-open="${p.id}">${esc(p.name)}</a>`).join(', ')}</p>`).join('')}</div>` : '';
      $('pt-dup').querySelectorAll('[data-party-open]').forEach((a) => { a.onclick = (e) => { e.preventDefault(); partyLedger(Number(a.dataset.partyOpen)); }; });
    } catch (e) { /* the list still works without the report */ }
  };
  const load = async () => {
    const q = $('pt-q').value.trim();
    try { rows = (await api('/api/parties' + (q ? '?q=' + encodeURIComponent(q) : ''))).data.parties; paint(); }
    catch (e) { $('pt-body').innerHTML = `<div class="error">${esc(e.message)}</div>`; }
  };
  $('pt-q').oninput = () => { clearTimeout(renderParties._t); renderParties._t = setTimeout(load, 250); };
  $('pt-kind').onchange = paint;
  if ($('pt-sync')) $('pt-sync').onclick = async () => {
    $('pt-note').textContent = 'Checking…';
    try {
      // The check is capped per request to stay under the free-plan statement budget; repeat until it is done.
      const sum = { checked: 0, created: 0, linked: 0, pan_set: 0, conflicts: [], duplicates: [], more: false };
      for (let round = 1; round <= 12; round++) {
        if (round > 1) $('pt-note').textContent = `Checking… (part ${round})`;
        const r = (await api('/api/parties/sync', { method: 'POST', body: {} })).data;
        sum.checked = r.checked;
        sum.created += r.created; sum.linked += r.linked; sum.pan_set += r.pan_set;
        sum.conflicts = r.conflicts; sum.duplicates = r.duplicates; sum.more = r.more;
        if (!r.more) break;
      }
      const r = sum;
      $('pt-note').textContent = `${r.checked} records checked · ${r.created} new · ${r.linked} linked · ${r.pan_set} PANs added · ${r.conflicts.length} conflict${r.conflicts.length === 1 ? '' : 's'} · ${r.duplicates.length} duplicate group${r.duplicates.length === 1 ? '' : 's'}${r.more ? ' · press again to continue' : ''}`;
      if (r.conflicts.length) toast(r.conflicts[0].reason, 6000);
      await load(); duplicates();
    } catch (e) { $('pt-note').textContent = ''; toast(e.message, 5000); }
  };
  await load(); duplicates();
}
PAGES.parties = (m) => renderParties(m);
Object.assign(ROUTE_TITLES, { parties: 'Parties' });
Object.assign(ICONS, { parties: 'M17 21v-2a4 4 0 00-4-4H5a4 4 0 00-4 4v2M9 11a4 4 0 100-8 4 4 0 000 8zM23 21v-2a4 4 0 00-3-3.87M16 3.13a4 4 0 010 7.75' });

const _sidebarItemsParties = sidebarItems;
sidebarItems = function (role) {
  const groups = _sidebarItemsParties(role);
  if (['owner', 'pm', 'accounts', 'purchase'].includes(role) && !groups.some(([, items]) => items.some((i) => i.route === 'parties'))) {
    const g = groups.find((x) => x[0] === 'Admin') || groups.find((x) => x[0] === 'Money') || groups.find((x) => x[0] === null);
    if (g) g[1].splice(Math.max(0, g[1].length - 1), 0, { label: 'Parties', route: 'parties', icon: 'parties' });
  }
  return groups;
};
