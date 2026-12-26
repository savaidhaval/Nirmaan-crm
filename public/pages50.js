// pages50.js — Companies: the operator's control panel (multi-company phase 2).
// Only the primary Owner of the main company sees it. Lists every company renting the CRM with its users, projects,
// last sign-in and last backup; pauses or resumes a company; sets its limits; adds a new company's first Owner.
function platformDate50(s) { return s ? esc(String(s).slice(0, 16).replace('T', ' ')) : '—'; }

async function renderPlatform(main) {
  if (!window.IS_OPERATOR) { main.innerHTML = '<div class="error">Only the NirmaanCRM operator can open this screen.</div>'; return; }
  main.innerHTML = `<h1>Companies</h1>
    <p class="help">Every company using NirmaanCRM. Each has its own database and address. Pause a company that has not paid (its team cannot sign in, nothing is deleted), set how many users and projects it may have, or add a new company's first Owner.</p>
    <div id="pf-add"></div>
    <div id="pf-trials"></div>
    <div id="pf-body">Loading…</div>`;
  platformTrials50();
  platformAdd50();
  const load = async () => {
    const box = $('pf-body'); if (!box) return;
    try {
      const d = (await api('/api/platform/companies')).data;
      if (!d.companies.length) { box.innerHTML = '<div class="empty-state"><p>No companies yet.</p></div>'; return; }
      box.innerHTML = d.companies.map((c) => `<div class="card" style="margin:12px 0">
        <div style="display:flex;justify-content:space-between;gap:8px;align-items:flex-start;flex-wrap:wrap">
          <div><h2 style="margin:0">${esc(c.name)}</h2><div class="help">${c.address ? esc(c.address) : 'No address yet'}${c.city ? ' · ' + esc(c.city) : ''}${c.primary ? ' · your company' : ''}</div></div>
          <div>${c.plan ? chip(esc(c.plan), 'info') + ' ' : ''}${chip(c.status === 'paused' ? 'Paused' : 'Active', c.status === 'paused' ? 'bad' : 'good')}</div>
        </div>
        ${c.error ? `<div class="error" style="margin-top:8px">${esc(c.error)}</div>` : `<div class="grid" style="margin-top:8px">
          <div><b>${c.users}</b>${c.max_users ? ' of ' + c.max_users : ''} active users</div>
          <div><b>${c.projects}</b>${c.max_projects ? ' of ' + c.max_projects : ''} projects</div>
          <div>Last sign-in: ${platformDate50(c.last_login_at)}</div>
          <div>Last backup: ${c.last_backup ? platformDate50(c.last_backup.at) + ' (' + esc(c.last_backup.status) + ')' : 'none yet'}</div>
          <div>Google Drive: ${c.drive ? esc(c.drive) : 'not connected'}</div>
          <div>Email: ${c.own_mail ? 'own sender' : (c.shared_mail ? 'main company sender, under their name' : 'not set up')}</div>
        </div>`}
        ${c.trial_ends_on ? `<p class="${c.trial_days_left < 0 ? 'error' : 'help'}" style="margin-top:8px">${c.trial_days_left < 0 ? `Trial ended ${esc(c.trial_ends_on)} (${-c.trial_days_left} day${c.trial_days_left === -1 ? '' : 's'} ago). Pause it, or move the date if they are staying.` : `Trial ends ${esc(c.trial_ends_on)} (${c.trial_days_left === 0 ? 'today' : c.trial_days_left + ' day' + (c.trial_days_left === 1 ? '' : 's') + ' left'}).`}</p>` : ''}
        ${c.note ? `<p class="help" style="margin-top:8px">Note: ${esc(c.note)}</p>` : ''}
        ${c.paused_in === 'settings_file' ? '<p class="help">Paused in the settings file (wrangler.toml); resume it there.</p>' : ''}
        ${d.can_change ? `<div class="row-btns" style="margin-top:10px">
          ${c.primary ? '' : `<button class="btn" data-pf-status="${esc(c.slug)}" data-to="${c.status === 'paused' ? 'active' : 'suspended'}">${c.status === 'paused' ? 'Resume' : 'Pause'}</button>`}
          ${c.primary ? '' : `<button class="btn" data-pf-limits="${esc(c.slug)}">Plan &amp; limits</button>`}
          ${!c.primary && !c.error && !c.owners ? `<button class="btn btn-primary" data-pf-owner="${esc(c.slug)}">Add first Owner</button>` : ''}
        </div>` : ''}
      </div>`).join('');
      const byslug = new Map(d.companies.map((c) => [c.slug, c]));
      box.querySelectorAll('[data-pf-status]').forEach((b) => { b.onclick = async () => {
        const c = byslug.get(b.dataset.pfStatus); const pause = b.dataset.to === 'suspended';
        if (pause && !confirm(`Pause ${c.name}? Their team will not be able to sign in until you resume. Nothing is deleted.`)) return;
        try { await api('/api/platform/companies/' + encodeURIComponent(c.slug), { method: 'POST', body: { status: b.dataset.to } }); toast(pause ? 'Paused (takes up to a minute).' : 'Resumed (takes up to a minute).'); load(); } catch (e) { toast(e.message, 6000); }
      }; });
      box.querySelectorAll('[data-pf-limits]').forEach((b) => { b.onclick = () => platformLimits50(byslug.get(b.dataset.pfLimits), load); });
      box.querySelectorAll('[data-pf-owner]').forEach((b) => { b.onclick = () => platformOwner50(byslug.get(b.dataset.pfOwner), load); });
    } catch (e) { box.innerHTML = `<div class="error">${esc(e.message)}</div>`; }
  };
  load();
}

function platformLimits50(c, done) {
  const box = $('pf-body');
  const form = document.createElement('div');
  form.className = 'card'; form.style.margin = '12px 0';
  form.innerHTML = `<h2>${esc(c.name)}: plan, limits and email</h2><p class="help">Leave a box empty for no limit.</p>
    <div class="grid"><div class="field"><label>Most active users</label><input id="pf-mu" type="number" min="1" inputmode="numeric" value="${c.max_users || ''}"></div>
    <div class="field"><label>Most projects</label><input id="pf-mp" type="number" min="1" inputmode="numeric" value="${c.max_projects || ''}"></div></div>
    <div class="grid"><div class="field"><label>Plan name</label><input id="pf-plan" maxlength="40" placeholder="e.g. Trial, Standard" value="${esc(c.plan || '')}"></div>
    <div class="field"><label>Trial ends on</label><input id="pf-trial" type="date" value="${esc(c.trial_ends_on || '')}"></div></div>
    <div class="field"><label>Note (renewal date, contact…)</label><input id="pf-note" maxlength="500" value="${esc(c.note || '')}"></div>
    <label class="check"><input type="checkbox" id="pf-sm"${c.shared_mail ? ' checked' : ''}> Until they set up their own email, send their emails (login codes, demands) through your sender, under their company name</label>
    <div class="row-btns"><button class="btn btn-primary" id="pf-save">Save</button><button class="btn" id="pf-cancel">Cancel</button></div>`;
  box.prepend(form); form.scrollIntoView({ behavior: 'smooth' });
  $('pf-cancel').onclick = () => form.remove();
  $('pf-save').onclick = async () => {
    try {
      await api('/api/platform/companies/' + encodeURIComponent(c.slug), { method: 'POST', body: { max_users: $('pf-mu').value ? Number($('pf-mu').value) : null, max_projects: $('pf-mp').value ? Number($('pf-mp').value) : null, note: $('pf-note').value, shared_mail: $('pf-sm').checked, plan: $('pf-plan').value, trial_ends_on: $('pf-trial').value || null } });
      toast('Saved.'); done();
    } catch (e) { toast(e.message, 6000); }
  };
}

function platformOwner50(c, done) {
  const box = $('pf-body');
  const form = document.createElement('div');
  form.className = 'card'; form.style.margin = '12px 0';
  form.innerHTML = `<h2>${esc(c.name)}: first Owner</h2><p class="help">They get a one-time password, shown only once here. At first sign-in they choose their own and then add their team.</p>
    <div class="grid"><div class="field"><label>Name</label><input id="pf-on" maxlength="100"></div>
    <div class="field"><label>Email</label><input id="pf-oe" type="email" value="${esc(c.owner_email || '')}"></div></div>
    <div class="row-btns"><button class="btn btn-primary" id="pf-osave">Add Owner</button><button class="btn" id="pf-ocancel">Cancel</button></div><div id="pf-oout"></div>`;
  box.prepend(form); form.scrollIntoView({ behavior: 'smooth' });
  $('pf-ocancel').onclick = () => form.remove();
  $('pf-osave').onclick = async () => {
    try {
      const r = (await api('/api/platform/companies/' + encodeURIComponent(c.slug) + '/owner', { method: 'POST', body: { name: $('pf-on').value, email: $('pf-oe').value } })).data;
      $('pf-osave').remove();
      $('pf-oout').innerHTML = `<div class="card" style="margin-top:12px;background:var(--warning-bg)"><p><b>Give these to the Owner now. The password is shown only once.</b></p>
        <p>Address: <b>${esc(r.address || '(not set)')}</b><br>Email: <b>${esc(r.email)}</b><br>One-time password: <b style="font-size:22px;letter-spacing:2px">${esc(r.temporaryPassword)}</b></p></div>`;
      $('pf-ocancel').textContent = 'Done';
      $('pf-ocancel').onclick = () => done();
    } catch (e) { toast(e.message, 6000); }
  };
}

PAGES.platform = (m) => renderPlatform(m);
if (typeof ORG_ROUTES !== 'undefined') ORG_ROUTES.add('platform');   // a company-wide screen: opens without choosing a project
Object.assign(ROUTE_TITLES, { platform: 'Companies' });
Object.assign(ICONS, { platform: 'M3 21h18M5 21V7l7-4 7 4v14M9 9h1M14 9h1M9 13h1M14 13h1M9 17h1M14 17h1' });

const _sidebarItemsPlatform = sidebarItems;
sidebarItems = function (role) {
  const groups = _sidebarItemsPlatform(role);
  if (role === 'owner' && window.IS_OPERATOR && !groups.some(([, items]) => items.some((i) => i.route === 'platform'))) {
    const last = groups[groups.length - 1];
    // never inside a numbered project module (it showed under "5. Handover & Society" once a project was open)
    const g = groups.find((x) => x[0] === 'Admin') || groups.find((x) => x[0] === 'Settings') || (last && !/^\d\./.test(last[0] || '') ? last : null);
    if (g) g[1].push({ label: 'Companies', route: 'platform', icon: 'platform' });
  }
  return groups;
};

// Requests for a trial from the public page /trial.html (phase 5). New ones first; mark each contacted, added or declined.
async function platformTrials50() {
  const box = $('pf-trials'); if (!box) return;
  let reqs = [];
  try { reqs = (await api('/api/platform/trials')).data.requests || []; } catch (e) { box.innerHTML = ''; return; }
  const open = reqs.filter((r) => r.status === 'new' || r.status === 'contacted');
  const label = { new: 'New', contacted: 'Contacted', added: 'Added', declined: 'Declined' };
  box.innerHTML = `<h2>Trial requests ${open.length ? chip(String(open.length), 'warn') : ''}</h2>
    <p class="help">From the public page <b>${esc(location.host)}/trial.html</b>. Share that link with builders who want to try NirmaanCRM.</p>
    ${reqs.length ? reqs.map((r) => `<div class="card" style="margin:10px 0"><div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap"><b>${esc(r.company_name)}</b>${chip(label[r.status] || r.status, r.status === 'new' ? 'warn' : r.status === 'added' ? 'good' : 'info')}</div>
      <p>${esc(r.contact_name)} · <a href="tel:${esc(r.phone)}">${esc(r.phone)}</a> · <a href="mailto:${esc(r.email)}">${esc(r.email)}</a></p>
      <p class="help">${r.city ? esc(r.city) + ' · ' : ''}${r.project_count != null ? esc(String(r.project_count)) + ' projects · ' : ''}asked ${platformDate50(r.created_at)}</p>
      ${r.message ? `<p>${esc(r.message)}</p>` : ''}
      ${r.status === 'new' || r.status === 'contacted' ? `<div class="row-btns">${r.status === 'new' ? `<button class="btn" data-tr="${r.id}" data-to="contacted">Contacted</button>` : ''}<button class="btn btn-primary" data-tr-add="${r.id}">Add this company</button><button class="btn" data-tr="${r.id}" data-to="added">Added as a company</button><button class="btn" data-tr="${r.id}" data-to="declined">Declined</button></div>` : ''}</div>`).join('')
      : '<div class="empty-state"><p>No requests yet.</p></div>'}`;
  box.querySelectorAll('[data-tr-add]').forEach((b) => { b.onclick = () => {
    const r = reqs.find((x) => String(x.id) === b.dataset.trAdd); if (!r || !window.platformOpenAdd50) return;
    window.platformOpenAdd50({ name: r.company_name, city: r.city || '', owner_email: r.email || '' });
  }; });
  box.querySelectorAll('[data-tr]').forEach((b) => { b.onclick = async () => {
    try { await api('/api/platform/trials/' + b.dataset.tr, { method: 'POST', body: { status: b.dataset.to } }); toast('Saved.'); platformTrials50(); } catch (e) { toast(e.message, 6000); }
  }; });
}

// Add a company from here (Dec 2026): the CRM asks GitHub to make the company's database and address, check, merge and
// deploy. About 15 minutes; the company then appears in the list below with an "Add first Owner" button.
async function platformAdd50(prefill) {
  const box = $('pf-add'); if (!box) return;
  let d = null;
  try { d = (await api('/api/platform/company-requests')).data; } catch (e) { box.innerHTML = ''; return; }
  if (!d.can_add) { box.innerHTML = ''; return; }
  const label = { sent: 'Being added (about 15 minutes)', live: 'Live', failed: 'Could not finish' };
  const tone = { sent: 'warn', live: 'good', failed: 'bad' };
  box.innerHTML = `<div class="row-btns" style="margin:8px 0 4px"><button class="btn btn-primary" id="pf-add-btn">+ Add a company</button></div>
    ${d.key_set ? '' : '<p class="help">Before the first company: put the GitHub key in Cloudflare (GITHUB_DISPATCH_TOKEN). Steps: docs/MULTI_COMPANY.md, "Adding a company from the CRM".</p>'}
    ${d.requests.length ? d.requests.map((r) => `<div class="card" style="margin:10px 0"><div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap"><b>${esc(r.name)}</b>${chip(label[r.status] || r.status, tone[r.status] || 'info')}</div>
      <p class="help">${esc(r.host)}${r.city ? ' · ' + esc(r.city) : ''} · asked ${platformDate50(r.created_at)}</p>
      ${r.status === 'failed' ? `<p class="error">${esc(r.error || 'GitHub could not finish.')} <a href="${esc(d.progress_url)}" target="_blank" rel="noopener">See why</a></p>` : ''}
      ${r.status === 'sent' ? `<p class="help">GitHub is making its database and address, checking and publishing. <a href="${esc(d.progress_url)}" target="_blank" rel="noopener">Watch progress</a></p>` : ''}</div>`).join('') : ''}`;
  if (window.__pfPoll50) clearTimeout(window.__pfPoll50);
  if (d.requests.some((r) => r.status === 'sent')) window.__pfPoll50 = setTimeout(() => { if ($('pf-add')) platformAdd50(); }, 60000);
  const open = async (pre = {}) => {
    const slugOf = (n) => String(n || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 32);
    const v = await openForm({ title: 'Add a company', submit: 'Add company',
      intro: 'The CRM makes the company its own database and web address, checks everything and publishes it. It takes about 15 minutes. Nothing changes for your own company.',
      fields: [
        { name: 'name', label: 'Company name', required: true, value: pre.name || '' },
        { name: 'slug', label: 'Short name (letters, digits, dashes; leave empty to make one from the name)', value: pre.slug || '' },
        { name: 'address', label: 'Web address (leave empty for shortname.ssavai.com)', value: pre.address || '' },
        { name: 'city', label: 'Home city', value: pre.city || '' },
        { name: 'owner_email', label: "Owner's email (optional)", type: 'email', value: pre.owner_email || '' },
        { name: 'paid_plan', type: 'checkbox', label: 'Cloudflare plan', checkLabel: 'Cloudflare is on Workers Paid ($5 a month): needed for a second company' },
      ] });
    if (!v) return;
    const slug = String(v.slug || '').trim() || slugOf(v.name);
    const main = (location.host.split('.').slice(-2).join('.')) || 'ssavai.com';
    const body = { name: v.name, slug, address: String(v.address || '').trim() || `${slug}.${main}`, city: v.city, owner_email: v.owner_email, paid_plan: !!v.paid_plan };
    try { await api('/api/platform/companies', { method: 'POST', body }); toast(`${body.name} is being added at ${body.address}. About 15 minutes.`, 6000); platformAdd50(); }
    catch (e) { toast(e.message, 8000); open(v); }
  };
  $('pf-add-btn').onclick = () => open(prefill || {});
  window.platformOpenAdd50 = open;
}
