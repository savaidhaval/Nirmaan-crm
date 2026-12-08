// pages47.js - Phase 3J: dated cover for approvals, with the person covered named on every action.
// A cover only widens the approval step ("A") for its module and dates; PIN-gated and Owner-only actions stay put.
const DELEGATE_MODULES = [['all', 'Every approval'], ['approvals', 'Approvals & compliance'], ['procurement', 'Procurement (indents, POs)'], ['contractors', 'Contractors (work orders, RA bills)'], ['petty', 'Petty cash'], ['stores', 'Stores'], ['site', 'Site & quality'], ['sales', 'Sales & collections']];
const delegateModuleLabel = (k) => (DELEGATE_MODULES.find((m) => m[0] === k) || ['', k])[1];
const delegateTone = (s) => (s === 'active' ? 'good' : s === 'upcoming' ? 'info' : '');

async function peopleForDelegation() {
  try { return ((await api('/api/users')).data.users || []).filter((u) => u.active !== false && u.active !== 0); } catch (e) { return []; }
}

async function delegationForm(existing) {
  const owner = currentUser.role === 'owner';
  const people = await peopleForDelegation();
  const startDay = today();
  const plus = (n) => new Date(Date.parse(startDay + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
  const fields = [];
  if (owner) fields.push({ name: 'from_user', label: 'Who needs cover', type: 'select', required: true, value: currentUser.id, options: people.map((u) => [u.id, `${u.name} · ${u.role}`]) });
  const standIns = people.filter((u) => Number(u.id) !== Number(currentUser.id));
  fields.push({ name: 'to_user', label: 'Who is covering', type: 'select', required: true, options: [['', 'Choose…'], ...standIns.map((u) => [u.id, `${u.name} · ${u.role}`])] });
  fields.push({ name: 'module', label: 'What they can decide', type: 'select', options: DELEGATE_MODULES });
  fields.push({ name: 'starts_on', label: 'From', type: 'date', value: startDay, required: true });
  fields.push({ name: 'ends_on', label: 'To (inclusive)', type: 'date', value: plus(7), required: true });
  fields.push({ name: 'reason', label: 'Why (leave, site travel, illness)', required: true });
  const v = await openForm({ title: 'Arrange cover for approvals', intro: 'During these dates the stand-in can take the approval step for the person named, in the module chosen. Every such action is logged "on behalf of". The Owner PIN and Owner-only approvals are never covered.', fields });
  if (!v) return;
  v.to_user = Number(v.to_user);
  if (v.from_user) v.from_user = Number(v.from_user);
  const r = await act(api('/api/delegates', { method: 'POST', body: v }), 'Cover arranged');
  if (r) renderDelegation($('app-main'));
}

async function renderDelegation(main) {
  let d;
  try { d = (await api('/api/delegates')).data; } catch (e) { main.innerHTML = `<h1>Delegation</h1><div class="error">${esc(e.message)}</div>`; return; }
  const owner = currentUser.role === 'owner';
  main.innerHTML = `<h1>Delegation</h1>
    <p class="help">Who is covering whose approvals, and until when. A cover is limited to the module and dates shown. Actions taken under it are written to the audit log as "on behalf of" the person covered. The Owner's approval PIN and Owner-only approvals are never delegated.</p>
    <div class="row-btns" style="margin:10px 0"><button class="btn btn-primary small" id="dl-add">Arrange cover</button><span class="muted">Signed in as ${esc(currentUser.name)}.</span></div>
    <div id="dl-list">${d.delegates.map((x) => `<div class="card"><div class="row"><div><b>${esc(x.to_name)}</b> covers <b>${esc(x.from_name)}</b>
        <p class="muted">${esc(delegateModuleLabel(x.module))} · ${esc(x.starts_on)} to ${esc(x.ends_on)}</p>
        <p class="muted">${esc(x.reason || '')}</p></div>
        <div style="text-align:right">${chip(x.status, delegateTone(x.status))}${x.status === 'active' || x.status === 'upcoming' ? `<div class="row-btns" style="justify-content:flex-end"><button class="btn small" data-dl-revoke="${x.id}">End cover</button></div>` : ''}</div></div></div>`).join('') || '<div class="empty-state"><p>No cover has been arranged. Add one when someone is on leave and still needs to clear approvals.</p></div>'}</div>`;
  $('dl-add').onclick = () => delegationForm();
  main.querySelectorAll('[data-dl-revoke]').forEach((b) => {
    b.onclick = async () => {
      if (!confirm('End this cover now?')) return;
      if (await act(api(`/api/delegates/${b.dataset.dlRevoke}/revoke`, { method: 'POST', body: {} }), 'Cover ended')) renderDelegation(main);
    };
  });
  if (!owner) { const note = document.createElement('p'); note.className = 'muted'; note.textContent = 'You can arrange cover for your own approvals. The Owner arranges cover for other people.'; main.appendChild(note); }
}

PAGES.delegation = (m) => renderDelegation(m);
Object.assign(ROUTE_TITLES, { delegation: 'Delegation' });
Object.assign(ICONS, { delegation: 'M8 7V3m8 4V3M3 11h18M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z' });

// Sidebar: one entry in Admin (owner, pm, accounts). Cover is most useful to people who approve.
const _sidebarItemsDelegation = sidebarItems;
sidebarItems = function (role) {
  const groups = _sidebarItemsDelegation(role);
  if (['owner', 'pm', 'accounts'].includes(role) && !groups.some(([, items]) => items.some((i) => i.route === 'delegation'))) {
    const g = groups.find((x) => x[0] === 'Admin') || groups.find((x) => x[0] === 'Money') || groups.find((x) => x[0] === null);
    if (g) g[1].splice(Math.max(0, g[1].length - 1), 0, { label: 'Delegation', route: 'delegation', icon: 'delegation' });
  }
  return groups;
};

// Tasks: say who you are covering for before you start clearing items.
const _tasksDelegation = PAGES.tasks;
PAGES.tasks = async (main) => {
  await _tasksDelegation(main);
  try {
    const a = (await api('/api/delegates/active')).data;
    if (a.acting_for.length) {
      const box = document.createElement('div');
      box.className = 'card';
      box.style.borderLeft = '4px solid #2563eb';
      box.innerHTML = `<b>You are covering ${a.acting_for.map((x) => esc(x.from_name)).join(', ')}</b>
        <p class="muted">Until ${a.acting_for.map((x) => esc(x.ends_on)).join(', ')}. Approvals you take now are recorded on their behalf. The Owner PIN stays with the Owner.</p>`;
      main.querySelector('h1') ? main.querySelector('h1').after(box) : main.prepend(box);
    }
  } catch (e) { /* the queue still works */ }
};
