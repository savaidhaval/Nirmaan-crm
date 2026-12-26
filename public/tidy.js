// tidy.js — Owner-only "Clear" for the Audit log and Recent emails, and a safer "Delete project" (type the name to confirm).
// Loaded after pages45.js (which adds the Delete buttons). No restyling: it uses the existing btn / card / field classes.
// "Clear" hides older rows from the screen. They stay in the database and the nightly backup (the audit log is tamper-locked),
// every clear is written to the audit log, and the Owner can still see cleared rows with "Show cleared".

(function () {
  const isOwner = () => typeof currentUser !== 'undefined' && currentUser && currentUser.role === 'owner';
  const KEEP = [[0, 'Clear everything'], [7, 'Keep the last 7 days'], [30, 'Keep the last 30 days'], [90, 'Keep the last 90 days'], [365, 'Keep the last year']];

  // One dialog for both screens: how much to keep, and type CLEAR so it is never pressed by accident.
  async function askClear(what) {
    const v = await openForm({
      title: `Clear ${what}`,
      intro: `Hides the older ${what} from this screen. Nothing is lost: they stay in the nightly backup, you can still see them with "Show cleared", and this clear is recorded in the audit log with your name.`,
      submit: 'Clear',
      fields: [
        { name: 'keep_days', label: 'What to keep', type: 'select', options: KEEP, value: 0 },
        { name: 'confirm', label: 'Type CLEAR to confirm', required: true, placeholder: 'CLEAR' },
      ],
    });
    if (!v) return null;
    if (String(v.confirm).trim().toUpperCase() !== 'CLEAR') { toast('Nothing was cleared: type CLEAR to confirm.', 5000); return null; }
    return Number(v.keep_days) || 0;
  }

  function ownerBar(id, label, onClear, onToggle) {
    const bar = document.createElement('div');
    bar.className = 'row-btns';
    bar.id = id;
    bar.innerHTML = `<button type="button" class="btn" data-clear style="color:var(--danger)">${esc(label)}</button>
      <label class="check" style="min-height:48px;display:inline-flex;align-items:center;gap:8px"><input type="checkbox" data-showcleared> Show cleared</label>`;
    bar.querySelector('[data-clear]').onclick = onClear;
    bar.querySelector('[data-showcleared]').onchange = (e) => onToggle(e.target.checked);
    return bar;
  }

  // ---------- Audit log ----------
  const auditActions = ['price_change', 'plan_change', 'phone_change', 'reassign', 'hold', 'hold_expired', 'cancel', 'reverse', 'refund_request', 'refund_approve', 'refund_paid', 'transfer', 'registration', 'create', 'edit', 'delete', 'deactivate', 'archive', 'clear'];
  renderAudit = PAGES.audit = function (main) {
    main.innerHTML = `<h1>Audit log</h1><div class="brandbar"><input id="au-q" type="search" placeholder="Search text…" style="min-height:42px;padding:4px 12px;border:1px solid var(--border);border-radius:10px;font:inherit">
      <select id="au-a"><option value="">All actions</option>${auditActions.map((a) => `<option>${a}</option>`).join('')}</select></div>
      <p class="help">Who did what, and when. Entries cannot be edited or deleted. The Owner can clear old entries from this screen; they stay in the backup.</p><div id="audit-list">Loading...</div>`;
    let showCleared = false;
    const load = async () => {
      const q = new URLSearchParams();
      if ($('au-q').value) q.set('q', $('au-q').value);
      if ($('au-a').value) q.set('action', $('au-a').value);
      if (showCleared) q.set('show_cleared', '1');
      try {
        const rows = (await api('/api/audit?' + q)).data.audit;
        const el = $('audit-list'); if (!el) return;
        const empty = $('au-q').value || $('au-a').value ? '<div class="empty-state"><p>Nothing matches.</p></div>'
          : '<div class="empty-state"><p>The audit log is empty. New actions will appear here.</p></div>';
        el.innerHTML = rows.map((a) => `<div class="card"><b>${esc(a.name || 'System')}</b> <span class="chip" style="text-transform:none">${esc(a.action)}</span> ${esc(a.summary)}<p class="muted">${esc(dateIST(a.created_at))}</p></div>`).join('') || empty;
      } catch (e) { const el = $('audit-list'); if (el) el.innerHTML = `<div class="error">${esc(e.message)}</div>`; }
    };
    let t; $('au-q').oninput = () => { clearTimeout(t); t = setTimeout(load, 300); }; $('au-a').onchange = load;
    if (isOwner()) {
      $('audit-list').before(ownerBar('au-owner', 'Clear audit log', async () => {
        const keep = await askClear('audit entries'); if (keep === null) return;
        const r = await act(api('/api/audit/clear', { method: 'POST', body: { keep_days: keep } }));
        if (r) { toast(r.data.cleared ? `Cleared ${r.data.cleared} entries from the screen.` : 'Nothing older to clear.', 5000); load(); }
      }, (on) => { showCleared = on; load(); }));
    }
    load();
  };

  // ---------- Recent emails (Email settings screen) ----------
  let emailShowCleared = false;
  loadEmailLog = async function () {
    const box = $('email-log'); if (!box) return;
    if (isOwner() && !$('em-owner')) {
      box.before(ownerBar('em-owner', 'Clear recent emails', async () => {
        const keep = await askClear('emails'); if (keep === null) return;
        const r = await act(api('/api/email/log/clear', { method: 'POST', body: { keep_days: keep } }));
        if (r) { toast(r.data.cleared ? `Cleared ${r.data.cleared} emails from the list.` : 'Nothing older to clear.', 5000); loadEmailLog(); }
      }, (on) => { emailShowCleared = on; loadEmailLog(); }));
    }
    try {
      const rows = (await api('/api/email/log' + (emailShowCleared ? '?show_cleared=1' : ''))).data.emails;
      $('email-log').innerHTML = rows.map((m) => `<div class="card"><div class="row"><div><b>${esc(m.subject)}</b><p class="muted">To ${esc(m.to_email)} · ${esc(dateIST(m.created_at))}</p>${m.error ? `<p style="color:var(--danger)">${esc(m.error)}</p>` : ''}</div>${statusChip(m.status === 'sent' ? 'done' : m.status === 'failed' ? 'rejected' : 'draft').replace(/>[^<]*</, '>' + esc(m.status) + '<')}</div></div>`).join('') || '<p class="muted">No emails to show.</p>';
    } catch (e) { /* the settings box above already shows any error */ }
  };

  // ---------- Delete project: type the name, plain reasons when it must be archived instead ----------
  async function deleteProject(pid, name) {
    const v = await openForm({
      title: 'Delete project',
      intro: `This removes “${name}” from every screen for everyone. It cannot be restored from the CRM (only from a backup). A project with bookings, receipts, purchase orders, bills or work orders cannot be deleted: use Archive for those.`,
      submit: 'Delete project',
      fields: [{ name: 'confirm_name', label: `Type the project name (${name}) to confirm`, required: true }],
    });
    if (!v) return;
    if (v.confirm_name.trim().toLowerCase() !== String(name).trim().toLowerCase()) { toast('The name does not match, so nothing was deleted.', 5000); return; }
    const r = await act(api(`/api/projects/${pid}`, { method: 'DELETE', body: { confirm_name: v.confirm_name } }), 'Project deleted');
    if (r) {
      projectCache = null; if (typeof brandsLoaded !== 'undefined') brandsLoaded = false;
      if (String(scopeProject) === String(pid)) setScopeProject(0);   // never leave the screen pointing at a deleted project
      renderProjects($('app-main'));
    }
  }
  if (typeof loadProjects === 'function') {
    const _lp = loadProjects;
    loadProjects = async function () {
      await _lp.apply(this, arguments);
      if (!isOwner()) return;
      const list = $('projects-list'); if (!list) return;
      list.querySelectorAll('[data-owner-del^="/api/projects/"]').forEach((b) => {
        const pid = b.dataset.ownerDel.split('/').pop();
        const card = b.closest('.card');
        const name = ((card && card.querySelector('h2, b')) || {}).textContent || 'this project';
        b.textContent = 'Delete project';
        b.onclick = (e) => { e.preventDefault(); e.stopPropagation(); deleteProject(pid, name.trim()); };
      });
    };
  }
})();
