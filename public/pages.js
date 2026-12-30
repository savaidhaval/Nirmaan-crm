// pages.js — NirmaanCRM screens (loaded after ui.js and app.js; later definitions win).
// All user-supplied text goes through esc() before it reaches innerHTML.

function esc(v) {
  return String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
const $ = (id) => document.getElementById(id);
const rupeesToPaise = (v) => Math.round((parseFloat(String(v).replace(/,/g, '')) || 0) * 100);
const today = () => new Date(Date.now() + 19800000).toISOString().substring(0, 10);

let projectCache = null;
async function getProjects(force) {
  if (!projectCache || force) {
    try {
      projectCache = (await api('/api/projects')).data.projects;
      try { localStorage.setItem('nirmaan.projects', JSON.stringify(projectCache)); } catch (e) { /* ignore */ }
    } catch (e) {
      // Offline: fall back to the last list this phone saw, so site staff can still file reports.
      let saved = null;
      try { saved = JSON.parse(localStorage.getItem('nirmaan.projects') || 'null'); } catch (e2) { /* ignore */ }
      if (!saved) throw e;
      projectCache = saved;
    }
  }
  return projectCache;
}
async function projectOptions() {
  return (await getProjects()).map((p) => [p.id, p.name]);
}
// " selected" for the project picked at the top, so a page with its own project list opens on that project, not the first one.
const pickedProject = (v) => (scopeProject && String(v) === String(scopeProject) ? ' selected' : '');

// ---------- Checking what is typed (the server checks the same again: src/core/inputs.js) ----------
// Returns a plain-language message for a wrong value, or ''. Negative numbers only where the field says so (f.signed or f.min < 0).
function formFieldError(f, raw) {
  const v = String(raw).trim(), label = String(f.label || f.name).replace(/\s*\(.*$/, '');
  const negOk = f.signed || (f.min !== undefined && f.min < 0) || ['floor', 'rise_from_floor'].includes(f.name);
  if (f.type === 'money') {
    if (!/^-?[\d,]*\.?\d{0,2}$/.test(v) || !/\d/.test(v)) return `${label}: type an amount in rupees, like 125000 or 1,25,000.50`;
    const n = parseFloat(v.replace(/,/g, ''));
    if (n < 0 && !negOk) return `${label}: the amount cannot be negative.`;
    if (Math.abs(n) > 1e11) return `${label}: that amount is too large. Please check it.`;
    return '';
  }
  if (f.type === 'number') {
    const n = Number(v);
    if (!Number.isFinite(n)) return `${label}: type a number.`;
    if (n < 0 && !negOk) return `${label}: the number cannot be negative.`;
    if (f.min !== undefined && n < f.min) return `${label}: the smallest allowed is ${f.min}.`;
    if (f.max !== undefined && n > f.max) return `${label}: the largest allowed is ${f.max}.`;
    if (/(_pct$|^pct$|percent)/.test(f.name) && n > 100) return `${label}: a percentage cannot be more than 100.`;
    return '';
  }
  if (f.type === 'tel') {
    let d = v.replace(/[\s\-().+]/g, '');
    if (d.length > 10 && ['0', '00', '91', '091', '0091'].includes(d.slice(0, d.length - 10))) d = d.slice(-10);
    return /^\d{10}$/.test(d) ? '' : `${label}: the phone number must be 10 digits.`;
  }
  if (f.type === 'email') return /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]{2,}$/.test(v) ? '' : `${label}: enter a proper email address, like name@example.com.`;
  if (f.type === 'date') {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
    const ok = m && +m[1] >= 1900 && +m[1] <= 2100 && +m[2] >= 1 && +m[2] <= 12 && +m[3] >= 1 && +m[3] <= new Date(Date.UTC(+m[1], +m[2], 0)).getUTCDate();
    return ok ? '' : `${label}: pick a proper date.`;
  }
  if (f.type === 'url') return /^https?:\/\/[^\s]+\.[^\s]+$/i.test(v) ? '' : `${label}: enter a full web address starting with https://`;
  return '';
}

// ---------- Modal form helper ----------
// openForm({title, fields:[{name,label,type,options,required,value,placeholder,help}], submit}) -> values | null
function openForm({ title, fields, submit = 'Save', intro = '' }) {
  return new Promise((resolve) => {
    const ov = document.createElement('div');
    ov.className = 'modal-overlay';
    const rows = fields.map((f) => {
      const id = 'f_' + f.name;
      let input;
      if (f.type === 'select') {
        input = `<select id="${id}">${(f.options || []).map(([v, l]) => `<option value="${esc(v)}"${String(v) === String(f.value) ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select>`;
      } else if (f.type === 'textarea') {
        input = `<textarea id="${id}" rows="3" placeholder="${esc(f.placeholder || '')}">${esc(f.value || '')}</textarea>`;
      } else if (f.type === 'file') {
        input = `<input id="${id}" type="file">`;
      } else if (f.type === 'checkbox') {
        input = `<label class="check"><input type="checkbox" id="${id}"${f.value ? ' checked' : ''}> ${esc(f.checkLabel || f.label)}</label>`;
      } else {
        const t = f.type === 'money' ? 'text' : (f.type || 'text');
        input = `<input id="${id}" type="${t}"${t === 'number' ? ' step="any"' : ''} inputmode="${f.type === 'money' || f.type === 'number' ? 'decimal' : 'text'}" value="${esc(f.value == null ? '' : f.value)}" placeholder="${esc(f.placeholder || '')}">`;
      }
      return `<div class="field">${f.type === 'checkbox' ? '' : `<label for="${id}">${esc(f.label)}${f.required ? ' *' : ''}</label>`}${input}${f.help ? `<p class="help">${esc(f.help)}</p>` : ''}</div>`;
    }).join('');
    ov.innerHTML = `<div class="modal"><h2>${esc(title)}</h2>${intro ? `<p class="help">${esc(intro)}</p>` : ''}<form id="modal-form">${rows}<div class="error" id="modal-error" style="display:none"></div><div class="modal-actions"><button type="button" class="btn" id="modal-cancel">${esc(t('Cancel'))}</button><button type="submit" class="btn btn-primary">${esc(submit)}</button></div></form></div>`;
    document.body.appendChild(ov);
    const close = (val) => { ov.remove(); document.removeEventListener('keydown', onKey); resolve(val); };
    const onKey = (e) => { if (e.key === 'Escape') close(null); };
    document.addEventListener('keydown', onKey);
    $('modal-cancel').onclick = () => close(null);
    const first = ov.querySelector('input,select,textarea'); if (first) first.focus();
    $('modal-form').onsubmit = (e) => {
      e.preventDefault();
      const out = {};
      for (const f of fields) {
        const el = $('f_' + f.name);
        let v = f.type === 'checkbox' ? el.checked : (f.type === 'file' ? (el.files[0] || '') : el.value.trim());
        if (f.required && (v === '' || v === false)) {
          const er = $('modal-error'); er.textContent = `${t('Please fill in')}: ${f.label}`; er.style.display = 'block'; el.focus(); return;
        }
        const bad = v === '' || v === false ? '' : formFieldError(f, v);
        if (bad) { const er = $('modal-error'); er.textContent = bad; er.style.display = 'block'; el.focus(); return; }
        if (f.type === 'money') v = rupeesToPaise(v);
        else if (f.type === 'number' && v !== '') v = Number(v);
        out[f.name] = v;
      }
      close(out);
    };
  });
}

// Run an API call; toast the plain error on failure. Returns data or null.
async function act(promise, okMsg) {
  try {
    const r = await promise;
    if (okMsg) toast(okMsg);
    const warning = r && r.data && r.data.warning;
    if (warning) toast(warning, 6000);
    return r;
  } catch (e) {
    toast(e.message, 5000);
    return null;
  }
}

function chip(text, tone) {
  const c = { good: 'var(--success-bg);color:var(--success)', warn: 'var(--warning-bg);color:var(--warning)', bad: 'var(--danger-bg);color:var(--danger)', info: 'var(--info-bg);color:var(--info)' }[tone] || 'var(--neutral-bg);color:var(--neutral)';
  return `<span class="chip" style="background:${c}">${esc(text)}</span>`;
}
const STATUS_TONE = { approved: 'good', paid: 'good', done: 'good', verified: 'good', ifc: 'good', booked: 'good', applied: 'info', ready: 'info', partial: 'warn', query: 'warn', pending_approval: 'warn', open: 'warn', draft: '', rejected: 'bad', expired: 'bad', cancelled: 'bad', superseded: 'bad' };
const statusChip = (s) => chip(String(s || '').replace(/_/g, ' '), STATUS_TONE[s]);

function copyText(t) {
  if (navigator.clipboard) navigator.clipboard.writeText(t).then(() => toast('Copied'), () => toast('Copy failed'));
}


// ---------- Labels: English only (decision: no Hindi or Marathi on the website) ----------
function t(s) { return s; }

// ---------- Offline queue (text only; photos are not queued) ----------
const QKEY = 'nirmaan.queue.v1';
const readQueue = () => { try { return JSON.parse(localStorage.getItem(QKEY) || '[]'); } catch (e) { return []; } };
const writeQueue = (q) => { try { localStorage.setItem(QKEY, JSON.stringify(q)); } catch (e) { /* storage full or blocked */ } };

// POST that survives a dead network: queued on this phone, retried on reconnect. Every item carries a client_uuid so retries never duplicate.
async function postOrQueue(url, body, okMsg) {
  body.client_uuid = body.client_uuid || crypto.randomUUID();
  try {
    const r = await api(url, { method: 'POST', body });
    if (okMsg) toast(okMsg);
    return r;
  } catch (e) {
    if (e instanceof TypeError || !navigator.onLine) {
      const q = readQueue(); q.push({ url, body, at: Date.now() }); writeQueue(q);
      toast(t('Saved on this phone. It will be sent when you are online.'), 6000);
      return { queued: true };
    }
    toast(e.message, 5000);
    return null;
  }
}

let syncing = false;
async function syncQueue() {
  if (syncing || !currentUser) return;
  syncing = true;
  try {
    let q = readQueue();
    const keep = [];
    for (const item of q) {
      try { await api(item.url, { method: 'POST', body: item.body }); }
      catch (e) { if (e instanceof TypeError || !navigator.onLine) { keep.push(item); } /* server said no: drop, it will never succeed */ }
    }
    writeQueue(keep);
    if (q.length && !keep.length) toast('Offline items sent');
  } finally { syncing = false; }
}
window.addEventListener('online', syncQueue);


// ---------- Icons (inline SVG, no external requests) ----------
const ICONS = {
  home: 'M3 12l9-9 9 9M5 10v10h14V10', dashboard: 'M3 3h7v9H3zM14 3h7v5h-7zM14 12h7v9h-7zM3 16h7v5H3z',
  projects: 'M3 21h18M5 21V7l7-4 7 4v14M9 9h2M9 13h2M13 9h2M13 13h2M10 21v-4h4v4',
  approvals: 'M9 12l2 2 4-4M12 21a9 9 0 100-18 9 9 0 000 18z', drawings: 'M12 20h9M16.5 3.5a2.1 2.1 0 013 3L7 19l-4 1 1-4z',
  rera: 'M3 21h18M5 21V10l7-5 7 5v11M9 21v-6h6v6',
  ai: 'M12 3l1.8 4.7L18.5 9.5l-4.7 1.8L12 16l-1.8-4.7L5.5 9.5l4.7-1.8zM19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z',
  professionals: 'M16 21v-2a4 4 0 00-4-4H6a4 4 0 00-4 4v2M9 11a4 4 0 100-8 4 4 0 000 8zM17 11l2 2 4-4',
  stores: 'M3 7l9-4 9 4v10l-9 4-9-4zM3 7l9 4 9-4M12 11v10',
  petty: 'M3 7h18v12H3zM3 11h18M7 15h3',
  budget: 'M3 3v18h18M7 14l4-4 3 3 5-6',
  contractors: 'M17 21v-2a4 4 0 00-4-4H7a4 4 0 00-4 4v2M10 11a4 4 0 100-8 4 4 0 000 8zM20 8v6M23 11h-6',
  site: 'M2 18h20M4 18a8 8 0 0116 0M12 6V3', procurement: 'M6 6h15l-1.5 9h-12zM6 6L5 3H2M9 20.5a.5.5 0 100-1 .5.5 0 000 1zM18 20.5a.5.5 0 100-1 .5.5 0 000 1z',
  sales: 'M3 17l6-6 4 4 8-8M15 7h6v6', documents: 'M14 3H7a2 2 0 00-2 2v14a2 2 0 002 2h10a2 2 0 002-2V8zM14 3v5h5M9 13h6M9 17h6',
  users: 'M17 21v-2a4 4 0 00-4-4H7a4 4 0 00-4 4v2M10 11a4 4 0 100-8 4 4 0 000 8zM21 21v-2a4 4 0 00-3-3.9M16 3.1a4 4 0 010 7.8',
  branding: 'M12 3a9 9 0 100 18c1.1 0 2-.9 2-2 0-.5-.2-1-.5-1.3-.3-.3-.5-.8-.5-1.2 0-1.1.9-2 2-2h2.3A3.7 3.7 0 0021 11c0-4.4-4-8-9-8z',
  sharelinks: 'M10 13a5 5 0 007 0l3-3a5 5 0 00-7-7l-1 1M14 11a5 5 0 00-7 0l-3 3a5 5 0 007 7l1-1',
  audit: 'M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 3h6v4H9zM9 12h6M9 16h6',
  storage: 'M18 18H7a5 5 0 01-.5-10 6 6 0 0111.4 1.5A4.3 4.3 0 0118 18z', email: 'M4 5h16v14H4zM4 7l8 6 8-6',
  settings: 'M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6',
  help: 'M12 21a9 9 0 100-18 9 9 0 000 18zM9.1 9a3 3 0 015.8 1c0 2-3 3-3 3M12 17h.01',
  bell: 'M18 8a6 6 0 10-12 0c0 7-3 9-3 9h18s-3-2-3-9M13.7 21a2 2 0 01-3.4 0', more: 'M5 12h.01M12 12h.01M19 12h.01',
  money: 'M12 1v22M17 5H9.5a3.5 3.5 0 000 7h5a3.5 3.5 0 010 7H6', alert: 'M12 9v4M12 17h.01M10.3 3.9L1.8 18a2 2 0 001.7 3h17a2 2 0 001.7-3L13.7 3.9a2 2 0 00-3.4 0z',
  clipboard: 'M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 3h6v4H9z', userplus: 'M16 21v-2a4 4 0 00-4-4H6a4 4 0 00-4 4v2M9 11a4 4 0 100-8 4 4 0 000 8zM19 8v6M22 11h-6',
  password: 'M5 11h14v10H5zM8 11V7a4 4 0 118 0v4',
};
function icon(name, size) {
  const d = ICONS[name] || ICONS.more;
  return `<svg class="i" viewBox="0 0 24 24" aria-hidden="true"${size ? ` style="width:${size}px;height:${size}px"` : ''}><path d="${d}"/></svg>`;
}

// Everything each role may open, grouped for the desktop sidebar.
function sidebarItems(role) {
  const H = { label: 'Home', route: role === 'owner' ? 'dashboard' : 'home', icon: role === 'owner' ? 'dashboard' : 'home' };
  const I = (label, route) => ({ label, route, icon: route });
  const by = {
    owner: [[null, [H, I('AI assistant', 'ai')]], ['Work', [I('Projects', 'projects'), I('Approvals', 'approvals'), I('Drawings', 'drawings'), I('Site', 'site'), I('Store', 'stores')]], ['Money', [I('Procurement', 'procurement'), I('Contractors', 'contractors'), I('Budget', 'budget'), I('Petty cash', 'petty'), I('RERA account', 'rera'), I('Sales', 'sales')]],
      ['Admin', [I('Documents', 'documents'), I('Professionals', 'professionals'), I('Brochures', 'brochures'), I('People', 'people'), I('Users & access', 'users'), I('Branding', 'branding'), I('Shared links', 'sharelinks'), I('Audit log', 'audit')]], ['Setup', [I('Storage', 'storage'), I('Email', 'email'), I('Settings', 'settings')]]],
    pm: [[null, [H, I('AI assistant', 'ai')]], ['Work', [I('Projects', 'projects'), I('Approvals', 'approvals'), I('Drawings', 'drawings'), I('Site', 'site'), I('Store', 'stores')]], ['Money', [I('Procurement', 'procurement'), I('Contractors', 'contractors'), I('Budget', 'budget'), I('Petty cash', 'petty'), I('RERA account', 'rera'), I('Sales', 'sales')]], ['Admin', [I('Documents', 'documents'), I('Professionals', 'professionals'), I('Brochures', 'brochures'), I('People', 'people'), I('Branding', 'branding'), I('Shared links', 'sharelinks'), I('Audit log', 'audit')]]],
    site: [[null, [H, I('AI assistant', 'ai')]], ['Work', [I('Drawings', 'drawings'), I('Site', 'site'), I('Store', 'stores'), I('Petty cash', 'petty'), I('Procurement', 'procurement'), I('Contractors', 'contractors')]], ['Admin', [I('Documents', 'documents')]]],
    sales: [[null, [H, I('AI assistant', 'ai')]], ['Work', [I('Sales', 'sales'), I('Brochures', 'brochures')]], ['Admin', [I('Documents', 'documents')]]],
    accounts: [[null, [H, I('AI assistant', 'ai')]], ['Money', [I('Sales', 'sales'), I('Procurement', 'procurement'), I('Contractors', 'contractors'), I('Budget', 'budget'), I('Petty cash', 'petty'), I('RERA account', 'rera'), I('Store', 'stores')]], ['Admin', [I('Documents', 'documents'), I('Professionals', 'professionals'), I('Brochures', 'brochures'), I('Branding', 'branding')]]],
    purchase: [[null, [H, I('AI assistant', 'ai')]], ['Work', [I('Procurement', 'procurement'), I('Contractors', 'contractors'), I('Budget', 'budget'), I('Store', 'stores'), I('Drawings', 'drawings')]], ['Admin', [I('Documents', 'documents'), I('Professionals', 'professionals')]]],
    hr: [[null, [H]], ['Work', [I('People', 'people')]]],
    viewer: [[null, [H, I('AI assistant', 'ai'), I('RERA account', 'rera')]], ['Work', [I('Projects', 'projects'), I('Approvals', 'approvals'), I('Drawings', 'drawings'), I('Site', 'site')]], ['Admin', [I('Documents', 'documents')]]],
  };
  return by[role] || by.viewer;
}
const ROUTE_TITLES = { dashboard: 'Home', home: 'Home', more: 'More', notifications: 'Notifications', password: 'Change password', help: 'Help' };

// ---------- Navigation ----------
function getBottomNavItems(role) {
  const home = { label: 'Home', route: 'home', icon: 'home' };
  const more = { label: 'More', route: 'more', icon: 'more' };
  const I = (label, route) => ({ label, route, icon: route });
  const maps = {
    owner: [{ label: 'Home', route: 'dashboard', icon: 'dashboard' }, I('Projects', 'projects'), I('Approvals', 'approvals'), I('Sales', 'sales'), more],
    pm: [home, I('Site', 'site'), I('Approvals', 'approvals'), I('Drawings', 'drawings'), more],
    site: [home, I('Drawings', 'drawings'), I('Site', 'site'), more],
    sales: [home, I('Sales', 'sales'), more],
    accounts: [home, I('Sales', 'sales'), I('Procurement', 'procurement'), more],
    purchase: [home, I('Procurement', 'procurement'), I('Drawings', 'drawings'), more],
    hr: [home, I('People', 'people'), more],
    viewer: [home, I('Projects', 'projects'), more],
  };
  return maps[role] || maps.viewer;
}

const PAGES = {
  home: renderHome, dashboard: renderDashboard, projects: renderProjects, users: renderUsers, documents: renderDocuments,
  settings: renderSettings, approvals: renderApprovals, drawings: renderDrawings, site: renderSite, procurement: renderProcurement, contractors: (m) => renderContractors(m), budget: (m) => renderBudget(m), professionals: (m) => renderProfessionals(m), rera: (m) => renderRera(m), ai: (m) => renderAi(m), stores: (m) => renderStores(m), petty: (m) => renderPetty(m),
  sales: renderSales, storage: renderStorage, branding: (m) => renderBranding(m), sharelinks: renderShareLinks, more: renderMore,
  audit: renderAudit, notifications: renderNotifications, help: renderHelp, password: renderChangePassword, email: renderEmailSettings,
};

let brandChrome = null;
async function loadBrandChrome() {
  if (brandChrome) return brandChrome;
  let name = 'Nirman';
  try { name = JSON.parse(sessionStorage.getItem('nirmaan.brandname') || '"NirmaanCRM"'); } catch (e) { /* ignore */ }
  brandChrome = { name }; noBrandIconUntil = 0;   // branding was changed or just opened: look for the logo again
  try {
    const d = await api('/api/branding');
    const n = d.data.branding && (d.data.branding.trade_name || d.data.branding.legal_name);
    if (n) { brandChrome.name = n; try { sessionStorage.setItem('nirmaan.brandname', JSON.stringify(n)); } catch (e) { /* ignore */ } }
  } catch (e) { /* roles without branding access keep the default */ }
  return brandChrome;
}

let noBrandIconUntil = 0;   // no logo uploaded: do not ask again on every screen
function paintChrome() {
  const name = (brandChrome && brandChrome.name) || 'Nirman';
  const initial = esc(name.trim().charAt(0).toUpperCase() || 'N');
  for (const id of ['side-name', 'topbar-trade-name']) { const el = $(id); if (el) el.textContent = name; }
  for (const id of ['side-logo', 'top-logo']) {
    const el = $(id); if (!el) continue;
    if (Date.now() < noBrandIconUntil) { el.textContent = (name.trim().charAt(0) || 'N').toUpperCase(); continue; }
    el.innerHTML = `${initial}<img src="/brand/logo_icon.png" alt="" hidden>`;
    const img = el.querySelector('img');
    img.addEventListener('load', () => { el.textContent = ''; img.hidden = false; el.appendChild(img); });
    img.addEventListener('error', () => { img.remove(); noBrandIconUntil = Date.now() + 600000; });
  }
}

let brandList = [];
let brandsLoaded = false; // refreshed after any brand or project-brand change
async function fillProjectPicker() {
  const sel = $('project-picker'); if (!sel || !currentUser) return;
  let projects = [];
  try { projects = await getProjects(); } catch (e) { sel.hidden = true; return; }
  if (!brandsLoaded) { try { brandList = (await api('/api/brands')).data.brands; } catch (e) { brandList = []; } brandsLoaded = true; }
  if (projects.length < 2) { sel.hidden = true; if (scopeProject) { setScopeProject(0); } return; }
  if (scopeProject && !projects.some((p) => p.id === scopeProject)) setScopeProject(0);
  const opt = (p) => `<option value="${p.id}"${p.id === scopeProject ? ' selected' : ''}>${esc(p.name)}</option>`;
  const groups = brandList.length > 1 ? brandList.map((b) => ({ b, ps: projects.filter((p) => p.brand_id === b.id) })).filter((g) => g.ps.length) : null;
  sel.innerHTML = `<option value="0">All projects</option>` + (groups ? groups.map((g) => `<optgroup label="${esc(g.b.name)}">${g.ps.map(opt).join('')}</optgroup>`).join('') : projects.map(opt).join(''));
  sel.value = String(scopeProject || 0);
  sel.hidden = false;
  sel.onchange = () => { setScopeProject(sel.value); renderApp(); };
}

function renderApp() {
  const main = $('app-main');
  if (!currentUser) { renderLogin(); return; }
  document.body.classList.remove('guest');
  paintChrome();
  // desktop sidebar
  const side = $('side-nav');
  if (side) {
    side.innerHTML = sidebarItems(currentUser.role).map(([group, items]) => `${group ? `<div class="side-group">${esc(t(group))}</div>` : ''}${items.map((i) => `<a class="side-link${i.route === currentPage ? ' active' : ''}" href="#" data-route="${i.route}">${icon(i.icon)}<span>${esc(t(i.label))}</span></a>`).join('')}`).join('')
      + `<div class="side-group">${esc(t('Help'))}</div><a class="side-link${currentPage === 'help' ? ' active' : ''}" href="#" data-route="help">${icon('help')}<span>${esc(t('Help'))}</span></a>`;
    side.querySelectorAll('[data-route]').forEach((a) => { a.onclick = (e) => { e.preventDefault(); navigate(a.dataset.route); }; });
  }
  $('side-foot').textContent = `${currentUser.name} · ${currentUser.role}`;
  // phone bottom tabs
  const nav = $('bottom-nav');
  if (nav) {
    nav.innerHTML = '';
    getBottomNavItems(currentUser.role).forEach((item) => {
      const a = document.createElement('a');
      a.className = 'nav-item' + (item.route === currentPage ? ' active' : '');
      a.href = '#';
      a.innerHTML = `${icon(item.icon)}<span>${esc(t(item.label))}</span>`;
      a.onclick = (e) => { e.preventDefault(); navigate(item.route); };
      nav.appendChild(a);
    });
  }
  // project picker (grouped by brand when there are several)
  fillProjectPicker();
  // top bar
  $('avatar').textContent = (currentUser.name || '?').split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase();
  $('um-name').textContent = currentUser.name; $('um-role').textContent = `${currentUser.role} · ${currentUser.email}`;
  document.title = `${t(ROUTE_TITLES[currentPage] || (sidebarItems(currentUser.role).flatMap((g) => g[1]).find((i) => i.route === currentPage) || {}).label || 'NirmaanCRM')} — Nirman`;
  window.scrollTo(0, 0);
  (PAGES[currentPage] || renderHome)(main);
}

async function loadUser() {
  try {
    const data = await api('/api/auth/me');
    currentUser = data.data.user;
    window.COMPANY = data.data.company || null;   // this company's name and home city (multi-company)
    window.IS_OPERATOR = !!data.data.operator;     // the NirmaanCRM operator sees the Companies screen
    if (data.data.must_change_password) { renderChangePassword($('app-main'), true); return; }
    await loadBrandChrome();
    renderApp();
    refreshBell();
    syncQueue();
    getProjects(true).catch(() => {}); // keep a copy for offline use
  } catch (e) {
    currentUser = null;
    renderLogin();
  }
}

async function refreshBell() {
  try {
    const d = await api('/api/notifications');
    const unread = d.data.notifications.filter((n) => !n.read_at).length;
    const b = $('notify-count');
    if (b) { b.textContent = unread; b.style.display = unread ? 'inline-block' : 'none'; }
  } catch (e) { /* not fatal */ }
}

function renderChangePassword(main, forced) {
  if (forced) document.body.classList.add('guest');
  main.innerHTML = `
    <div class="login-card" style="${forced ? '' : 'margin-top:0;box-shadow:var(--shadow)'}">
      <h1>${forced ? 'Choose your own password' : 'Change password'}</h1>
      <p class="help">${forced ? 'You are using a temporary password. ' : ''}Use at least 10 characters.</p>
      <div class="field"><label>${forced ? 'Temporary password' : 'Current password'}</label><input type="password" id="pw-cur" autocomplete="current-password"></div>
      <div class="field"><label>New password</label><input type="password" id="pw-new" autocomplete="new-password"></div>
      <div class="field"><label>New password again</label><input type="password" id="pw-new2" autocomplete="new-password"></div>
      <div class="error" id="pw-err" style="display:none"></div>
      <button class="btn btn-primary btn-full" id="pw-save">Save password</button>
      ${forced ? '<p class="help" style="text-align:center"><a href="#" id="pw-out">Log out</a></p>' : ''}
    </div>`;
  if ($('pw-out')) $('pw-out').onclick = (e) => { e.preventDefault(); logout(); };
  $('pw-save').onclick = async () => {
    const er = $('pw-err'); er.style.display = 'none';
    const cur = $('pw-cur').value, n1 = $('pw-new').value, n2 = $('pw-new2').value;
    if (n1.length < 10) { er.textContent = 'New password must be at least 10 characters.'; er.style.display = 'block'; return; }
    if (n1 !== n2) { er.textContent = 'The two new passwords do not match.'; er.style.display = 'block'; return; }
    try {
      await api('/api/auth/change-password', { method: 'POST', body: { currentPassword: cur, newPassword: n1 } });
      toast('Password changed');
      currentPage = 'home';
      await loadUser();
    } catch (e) { er.textContent = e.message; er.style.display = 'block'; }
  };
}

// ---------- Home / More / Help ----------
function renderDashboard(main) {
  const d = new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Kolkata' });
  const tile = (id, label, ico, tone, route, sub) => `<div class="dashboard-tile tone-${tone}" data-go="${route}" tabindex="0" role="link"><span class="ico">${icon(ico, 26)}</span><div class="tile-label">${label}</div><div class="tile-value" id="val-${id}">…</div>${sub ? `<div class="tile-sub" id="sub-${id}"></div>` : ''}</div>`;
  main.innerHTML = `<div class="hero"><div><h1>${esc(t('Hello'))}, ${esc(currentUser.name.split(' ')[0])}</h1><div class="date">${esc(d)}</div></div>
      <div class="row-btns" style="margin:0"><button class="btn btn-primary" data-go="site">${icon('site', 18)} Site report</button><button class="btn" data-go="sales">${icon('sales', 18)} New lead</button></div></div>
    <div class="dashboard-grid" id="dashboard-grid">
      ${tile('money-in', 'Money in — this month', 'money', 'good', 'sales')}
      ${tile('overdue', 'Overdue receivables', 'alert', 'bad', 'sales', 1)}
      ${tile('bills', 'Bills due in 7 days', 'clipboard', 'warn', 'procurement', 1)}
      ${tile('pos', 'POs waiting for approval', 'procurement', 'warn', 'procurement')}
      ${tile('dpr', 'Site reports yesterday', 'site', 'info', 'site')}
      ${tile('snags', 'Open high-severity snags', 'alert', 'bad', 'site')}
      ${tile('leads', 'New leads this week', 'userplus', 'info', 'sales')}
    </div>`;
  main.querySelectorAll('[data-go]').forEach((el) => { el.onclick = () => navigate(el.dataset.go); el.onkeydown = (e) => { if (e.key === 'Enter') navigate(el.dataset.go); }; });
  loadDashboard();
}

function renderHome(main) {
  if (currentUser.role === 'owner') { renderDashboard(main); return; }
  const tiles = {
    site: [['📷', "Today's work report", 'site'], ['📐', 'Latest drawings', 'drawings'], ['⚠', 'Raise a snag', 'site']],
    pm: [['📷', 'Site reports', 'site'], ['✅', 'Approvals', 'approvals'], ['📐', 'Drawings', 'drawings']],
    sales: [['🤝', 'Leads', 'sales']],
    accounts: [['💰', 'Sales & receipts', 'sales'], ['🛒', 'Purchase orders', 'procurement']],
    purchase: [['🛒', 'Procurement', 'procurement'], ['📐', 'Drawings', 'drawings']],
    hr: [['👥', 'People', 'people']], viewer: [['🏗', 'Projects', 'projects']],
  }[currentUser.role] || [];
  main.innerHTML = `<h1>${esc(t('Hello'))}, ${esc(currentUser.name)}</h1><p class="help">${esc(currentUser.role)}</p>
    <div class="grid">${tiles.map(([i, l, r]) => `<button class="btn btn-full tile-btn" data-go="${r}"><span style="font-size:28px">${i}</span><br>${esc(l)}</button>`).join('') || '<div class="empty-state"><p>Nothing here yet.</p></div>'}</div>`;
  main.querySelectorAll('[data-go]').forEach((b) => { b.onclick = () => navigate(b.dataset.go); });
}

function renderMore(main) {
  const o = currentUser.role === 'owner';
  const bottom = getBottomNavItems(currentUser.role).map((i) => i.route);
  const items = [...sidebarItems(currentUser.role).flatMap((g) => g[1]).filter((i) => !bottom.includes(i.route) && i.route !== 'home' && i.route !== 'dashboard'),
    { label: 'Notifications', route: 'notifications', icon: 'bell' }, { label: 'Help', route: 'help', icon: 'help' }, { label: 'Change password', route: 'password', icon: 'password' }];
  const canCsv = ['owner', 'pm', 'accounts', 'viewer'].includes(currentUser.role);
  main.innerHTML = `<h1>${esc(t('More'))}</h1><div class="grid">${items.map((i) => `<button class="btn btn-full" style="justify-content:flex-start;gap:12px" data-go="${i.route}">${icon(i.icon, 20)}${esc(t(i.label))}</button>`).join('')}</div>
    ${canCsv ? `<div class="card"><b>Download for Excel</b><div class="row-btns"><a class="btn small" href="/api/export/receipts">Receipts</a><a class="btn small" href="/api/export/receivables">Receivables</a><a class="btn small" href="/api/export/purchases">Purchases</a><a class="btn small" href="/api/export/leads">Leads</a>${o ? '<a class="btn small" href="/api/export-all?part=1">Backup 1 of 3</a><a class="btn small" href="/api/export-all?part=2">Backup 2 of 3</a><a class="btn small" href="/api/export-all?part=3">Backup 3 of 3</a>' : ''}</div></div>` : ''}
    <button class="btn btn-full" style="margin-top:12px;color:var(--danger)" id="more-logout">${esc(t('Log out'))}</button>`;
  main.querySelectorAll('[data-go]').forEach((b) => { b.onclick = () => navigate(b.dataset.go); });
  $('more-logout').onclick = logout;
}

function renderHelp(main) {
  main.innerHTML = `<h1>Help</h1>
    <div class="card"><h3>Words you will see</h3>
    <p><b>IOD</b> — Intimation of Disapproval: the first building-plan approval from MCGM.</p>
    <p><b>CC</b> — Commencement Certificate: permission to start construction.</p>
    <p><b>IFC</b> — Issued For Construction: the only drawing revision site should build from.</p>
    <p><b>DPR</b> — Daily Progress Report from site.</p>
    <p><b>GRN</b> — Goods Received Note when material arrives.</p>
    <p><b>CLP</b> — Construction-linked payment plan: demands raised as site milestones complete.</p>
    <p><b>TDS</b> — tax the buyer deducts and deposits; counted towards what they have paid.</p></div>
    <div class="card"><h3>Print this</h3><p><a href="/cheatsheets" target="_blank" rel="noopener">One-page cheat sheets for each role</a> (print or save as PDF).</p></div>
    <div class="card"><h3>Need a hand?</h3><p>Ask the Owner. Approval dates and RERA deadlines here are reminders only — confirm them with your CA and architect.</p></div>`;
}

// ---------- Projects ----------
function renderProjects(main) {
  const canCreate = ['owner', 'pm'].includes(currentUser.role);
  main.innerHTML = `<h1>Projects</h1>${canCreate ? '<button class="btn btn-primary" id="btn-new-project" style="margin-bottom:16px">+ New project</button>' : ''}<div id="projects-list">Loading...</div>`;
  if (canCreate) $('btn-new-project').onclick = newProject;
  loadProjects();
}

async function newProject() {
  const v = await openForm({
    title: 'New project',
    fields: [
      { name: 'name', label: 'Project name', required: true },
      { name: 'code', label: 'Short code', required: true, placeholder: 'e.g. SHIV-A', help: 'Used in PO numbers. Letters, digits and dashes.' },
      { name: 'address', label: 'Address' }, { name: 'ward', label: 'MCGM ward' },
      { name: 'city', label: 'City', value: (window.COMPANY && window.COMPANY.city) || '' },
      { name: 'type', label: 'Type', type: 'select', options: [['new_build', 'New build'], ['redevelopment', 'Redevelopment']] },
      { name: 'rera_no', label: 'MahaRERA number' },
    ],
  });
  if (!v) return;
  const r = await act(api('/api/projects', { method: 'POST', body: v }), 'Project created');
  if (r) { projectCache = null; renderProjects($('app-main')); }
}

async function loadProjects() {
  try {
    const projects = await getProjects(true);
    const list = $('projects-list');
    if (!projects.length) { list.innerHTML = '<div class="empty-state"><p>No projects yet.</p></div>'; return; }
    const mgr = ['owner', 'pm'].includes(currentUser.role);
    list.innerHTML = projects.map((p) => `
      <div class="card">
        <div class="row"><div><h2>${esc(p.name)}</h2><p class="muted">${esc(p.code)} · ${esc(p.city || '')}${p.type === 'redevelopment' ? ' · Redevelopment' : ''}</p></div>${statusChip(p.status)}</div>
        ${p.address ? `<p class="muted">${esc(p.address)}</p>` : ''}
        ${mgr ? `<div class="row-btns"><button class="btn small" data-tpl="${p.id}" data-redev="${p.type === 'redevelopment' ? 1 : 0}">Load Mumbai approvals checklist</button></div>` : ''}
      </div>`).join('');
    list.querySelectorAll('[data-tpl]').forEach((b) => {
      b.onclick = async () => {
        const r = await act(api('/api/approvals/load-template', { method: 'POST', body: { project_id: Number(b.dataset.tpl), redevelopment: b.dataset.redev === '1' } }));
        if (r) { toast(`Added ${r.data.count} checklist items`); navigate('approvals'); }
      };
    });
  } catch (e) { $('projects-list').innerHTML = `<div class="error">${esc(e.message)}</div>`; }
}

// ---------- Users ----------
const ROLE_LINES = {
  owner: 'Sees and does everything', pm: 'Runs projects, approves POs up to a limit', site: 'Site engineer: daily reports, latest drawings, snags',
  sales: 'Leads, visits, bookings', accounts: 'Receipts, bills, reports', purchase: 'Vendors, RFQs and POs', hr: 'Staff and hiring only', viewer: 'Read-only',
};
const roleOpts = () => Object.entries(ROLE_LINES).filter(([r]) => r !== 'owner').map(([r, l]) => [r, `${r} — ${l}`]);

function renderUsers(main) {
  main.innerHTML = `<h1>Users & access</h1><div class="row-btns" style="margin-bottom:16px"><button class="btn btn-primary" id="u-add">+ Add person</button><button class="btn" id="u-logout-all">Log everyone out</button></div><div id="users-list">Loading...</div>`;
  $('u-add').onclick = addUser;
  $('u-logout-all').onclick = async () => { if (confirm('Log out every other person right now?')) await act(api('/api/auth/logout-everyone', { method: 'POST' }), 'Everyone else has been logged out'); };
  loadUsers();
}

function showTempPassword(name, pw) {
  const ov = document.createElement('div');
  ov.className = 'modal-overlay';
  ov.innerHTML = `<div class="modal"><h2>Temporary password</h2><p>Give this to <b>${esc(name)}</b>. It is shown only once. They must choose their own password at first login.</p>
    <div class="tempbox">${esc(pw)}</div><div class="modal-actions"><button class="btn" id="tp-copy">Copy</button><button class="btn btn-primary" id="tp-done">Done</button></div></div>`;
  document.body.appendChild(ov);
  $('tp-copy').onclick = () => copyText(pw);
  $('tp-done').onclick = () => ov.remove();
}

async function addUser() {
  const projects = await projectOptions();
  const v = await openForm({
    title: 'Add person',
    fields: [
      { name: 'name', label: 'Full name', required: true }, { name: 'email', label: 'Email', type: 'email', required: true },
      { name: 'phone', label: 'Mobile' },
      { name: 'role', label: 'Role', type: 'select', options: roleOpts() },
      ...projects.map(([id, n]) => ({ name: 'p' + id, type: 'checkbox', label: n, checkLabel: `Can see project: ${n}` })),
    ],
  });
  if (!v) return;
  const body = { name: v.name, email: v.email, phone: v.phone, role: v.role, projects: projects.filter(([id]) => v['p' + id]).map(([id]) => id) };
  const r = await act(api('/api/users', { method: 'POST', body }));
  if (r) { showTempPassword(v.name, r.data.temporaryPassword); loadUsers(); }
}

async function loadUsers() {
  try {
    const d = await api('/api/users');
    $('users-list').innerHTML = d.data.users.map((u) => {
      const self = u.id === currentUser.id;
      const locked = self || u.is_primary_owner;
      return `<div class="card"><div class="row"><div><h2>${esc(u.name)}${u.is_primary_owner ? ' (primary owner)' : ''}</h2><p class="muted">${esc(u.role)} · ${esc(u.email)}</p>
        <p class="muted">Last login: ${u.last_login_at ? esc(dateIST(u.last_login_at)) : 'never'}${u.must_change_password ? ' · has not chosen a password yet' : ''}</p></div>${u.active ? chip('Active', 'good') : chip('Deactivated', 'bad')}</div>
        ${locked ? '' : `<div class="row-btns">
          <button class="btn small" data-act="edit" data-id="${u.id}">Edit</button>
          <button class="btn small" data-act="reset" data-id="${u.id}" data-name="${esc(u.name)}">Reset password</button>
          <button class="btn small" data-act="logout" data-id="${u.id}">Log out</button>
          ${u.active ? `<button class="btn small" data-act="deactivate" data-id="${u.id}" data-name="${esc(u.name)}" style="color:var(--danger)">Deactivate</button>` : `<button class="btn small" data-act="reactivate" data-id="${u.id}">Reactivate</button>`}${currentUser.role === 'owner' ? `<button class="btn small" data-act="remove" data-id="${u.id}" data-name="${esc(u.name)}" style="color:var(--danger)">Delete</button>` : ''}</div>`}</div>`;
    }).join('');
    const users = d.data.users;
    $('users-list').querySelectorAll('[data-act]').forEach((b) => {
      b.onclick = async () => {
        const id = b.dataset.id;
        if (b.dataset.act === 'reset') { if (!confirm(`Reset password for ${b.dataset.name}?`)) return; const r = await act(api(`/api/users/${id}/reset-password`, { method: 'POST' })); if (r) showTempPassword(b.dataset.name, r.data.temporaryPassword); }
        else if (b.dataset.act === 'logout') await act(api(`/api/users/${id}/logout`, { method: 'POST' }), 'Logged out');
        else if (b.dataset.act === 'deactivate') { if (confirm(`Deactivate ${b.dataset.name}? They will be logged out.`)) { await act(api(`/api/users/${id}/deactivate`, { method: 'POST' }), 'Deactivated'); loadUsers(); } }
        else if (b.dataset.act === 'remove') { if (confirm(`Delete ${b.dataset.name} from Users & access? They are logged out and cannot sign in again. Their past entries stay in the history. (To pause someone for a while, use Deactivate.)`)) { await act(api(`/api/users/${id}/remove`, { method: 'POST' }), 'Deleted'); loadUsers(); } }
        else if (b.dataset.act === 'reactivate') { await act(api(`/api/users/${id}/reactivate`, { method: 'POST' }), 'Reactivated'); loadUsers(); }
        else if (b.dataset.act === 'edit') editUser(users.find((x) => String(x.id) === id));
      };
    });
  } catch (e) { $('users-list').innerHTML = `<div class="error">${esc(e.message)}</div>`; }
}

async function editUser(u) {
  const projects = await projectOptions();
  const mine = (await api(`/api/users/${u.id}/projects`)).data.projects;
  const v = await openForm({
    title: `Edit ${u.name}`,
    fields: [
      { name: 'name', label: 'Full name', value: u.name, required: true }, { name: 'phone', label: 'Mobile', value: u.phone },
      { name: 'role', label: 'Role', type: 'select', options: u.role === 'owner' ? [['owner', 'owner']] : roleOpts(), value: u.role },
      ...projects.map(([id, n]) => ({ name: 'p' + id, type: 'checkbox', label: n, checkLabel: `Can see project: ${n}`, value: mine.includes(id) })),
    ],
  });
  if (!v) return;
  const r = await act(api(`/api/users/${u.id}`, { method: 'PUT', body: { name: v.name, phone: v.phone, role: v.role, projects: projects.filter(([id]) => v['p' + id]).map(([id]) => id) } }), 'Saved');
  if (r) loadUsers();
}

// ---------- Documents / Settings / Audit / Notifications ----------
function renderDocuments(main) {
  const canAdd = ['owner', 'pm'].includes(currentUser.role);
  main.innerHTML = `<h1>Documents</h1>${canAdd ? '<div class="row-btns" style="margin-bottom:16px"><button class="btn btn-primary" id="doc-up">⬆ Upload file</button><button class="btn" id="doc-link">🔗 Add link</button></div>' : ''}<div id="docs-list">Loading...</div>`;
  if (canAdd) { $('doc-up').onclick = uploadDoc; $('doc-link').onclick = addDocLink; }
  loadDocuments();
}

const DOC_CATS = [['other', 'Other'], ['kyc', 'Buyer KYC (restricted)'], ['agreement', 'Agreement (restricted)'], ['drawing', 'Drawing'], ['approval', 'Approval / NOC'], ['legal', 'Legal / agreement'], ['brochure', 'Brochure'], ['photo', 'Site photo'], ['invoice', 'Invoice / bill']];

async function uploadDoc() {
  const v = await openForm({ title: 'Upload file', intro: 'JPG, PNG, PDF, Word, Excel or CSV. Photos are shrunk automatically. Up to 1.5 MB while files are stored in the database.', fields: [
    { name: 'file', label: 'File', type: 'file', required: true },
    { name: 'title', label: 'Title', required: true }, { name: 'project_id', label: 'Project', type: 'select', options: [['', '— none —'], ...(await projectOptions())] },
    { name: 'category', label: 'Type', type: 'select', options: DOC_CATS },
    { name: 'audience', label: 'Who may see it', type: 'select', options: [['internal', 'Our team only'], ['customer', 'Can be shared with customers']] }] });
  if (!v) return;
  let file = v.file;
  if (!file) return;
  file = await compressFile(file);
  const fd = new FormData();
  fd.append('file', file, v.file.name);
  fd.append('title', v.title); fd.append('category', v.category); fd.append('audience', v.audience);
  if (v.project_id) fd.append('project_id', v.project_id);
  if (await act(api('/api/files/upload', { method: 'POST', body: fd }), 'Uploaded')) loadDocuments();
}

async function addDocLink() {
  const v = await openForm({ title: 'Add link', intro: 'Paste a Google Drive / Dropbox link for big files.', fields: [
    { name: 'title', label: 'Title', required: true }, { name: 'external_url', label: 'Link (https://…)', type: 'url', required: true },
    { name: 'project_id', label: 'Project', type: 'select', options: [['', '— none —'], ...(await projectOptions())] }, { name: 'category', label: 'Type', type: 'select', options: DOC_CATS }] });
  if (!v) return;
  if (!/^https:\/\//i.test(v.external_url)) { toast('The link must start with https://'); return; }
  const body = { title: v.title, kind: 'link', external_url: v.external_url, category: v.category, project_id: v.project_id ? Number(v.project_id) : null };
  if (await act(api('/api/documents', { method: 'POST', body }), 'Link added')) loadDocuments();
}

function loadDocuments() {
  api('/api/documents').then((d) => {
    $('docs-list').innerHTML = d.data.documents.length
      ? d.data.documents.map((x) => `<div class="card"><h3>${esc(x.title)}</h3><p class="muted">${esc(x.category || '')} · ${esc(dateIST(x.created_at))}${x.audience === 'customer' ? ' · shareable' : ''}</p>${x.audience === 'customer' && userCanClient('share', 'C') ? `<button class="btn small" data-share="${x.id}">Send to customer</button> ` : ''}${x.kind === 'link' && /^https:\/\//i.test(x.external_url || '') ? `<a class="btn small" href="${esc(x.external_url)}" target="_blank" rel="noopener noreferrer">Open link</a>` : (x.blob_id || x.drive_file_id ? `<a class="btn small" href="/api/files/download/${x.id}">Download</a>` : '')}</div>`).join('')
      : '<div class="empty-state"><p>No documents yet.</p></div>';
    $('docs-list').querySelectorAll('[data-share]').forEach((b) => { b.onclick = () => shareDoc(b.dataset.share); });
  }).catch((e) => { $('docs-list').innerHTML = `<div class="error">${esc(e.message)}</div>`; });
}

async function shareDoc(docId) {
  const v = await openForm({ title: 'Send to customer', intro: 'Creates a private link that expires. You can cancel it any time under More → Shared links.', fields: [
    { name: 'recipient_label', label: 'Who is it for?', required: true }, { name: 'max_views', label: 'Stop after this many opens (optional)', type: 'number' }] });
  if (!v) return;
  const r = await act(api('/api/share-links', { method: 'POST', body: { document_id: Number(docId), recipient_label: v.recipient_label, max_views: v.max_views || null } }));
  if (!r) return;
  const url = location.origin + r.data.link;
  const ov = document.createElement('div'); ov.className = 'modal-overlay';
  ov.innerHTML = `<div class="modal"><h2>Link ready</h2><p style="word-break:break-all">${esc(url)}</p><div class="modal-actions"><button class="btn" id="sh-copy">Copy</button><a class="btn btn-primary" target="_blank" rel="noopener" href="https://wa.me/?text=${encodeURIComponent('Here is the document you asked for: ' + url)}">WhatsApp</a><button class="btn" id="sh-done">Done</button></div></div>`;
  document.body.appendChild(ov);
  $('sh-copy').onclick = () => copyText(url); $('sh-done').onclick = () => ov.remove();
}

function renderShareLinks(main) {
  main.innerHTML = '<h1>Shared links</h1><p class="help">Links sent to customers. Cancel one and it stops working at once.</p><div id="share-links-list">Loading...</div>';
  api('/api/share-links').then((d) => {
    $('share-links-list').innerHTML = d.data.links.map((l) => `<div class="card"><div class="row"><div><b>${esc(l.title)}</b><p class="muted">For ${esc(l.recipient_label || '—')} · expires ${esc(dateIST(l.expires_at))} · opened ${esc(l.view_count)}${l.max_views ? ' of ' + esc(l.max_views) : ''} times</p></div><button class="btn small" data-revoke="${l.id}" style="color:var(--danger)">Cancel link</button></div></div>`).join('') || '<div class="empty-state"><p>No active links.</p></div>';
    $('share-links-list').querySelectorAll('[data-revoke]').forEach((b) => { b.onclick = async () => { if (confirm('Cancel this link?') && await act(api(`/api/share-links/${b.dataset.revoke}/revoke`, { method: 'POST' }), 'Link cancelled')) renderShareLinks(main); }; });
  }).catch((e) => { $('share-links-list').innerHTML = `<div class="error">${esc(e.message)}</div>`; });
}

const SETTING_LABELS = {
  'po.pm_approval_limit_paise': ['PM approval limit for purchase orders (₹)', 'money'],
  'pro.quote_min_paise': ['Purchase orders at or above this amount need quotes (₹, default 1,00,000)', 'money'],
  'pro.min_quotes': ['Quotes needed from different suppliers for a purchase order at or above that amount (default 3)', 'number'],
  'ai.enabled': ['AI assistant (the floating "Ask me anything" button)', 'onoff'],
  'ai.daily_limit': ['AI: most requests per day for the whole team', 'number'],
  'ai.model': ['AI model name (leave as it is unless told otherwise)', 'text'],
  'sales.bulk_daily_limit': ['Most demand-letter emails to send in one day (check your email provider\'s daily limit)', 'number'],
  'sales.bulk_chunk': ['Demand letters sent per step in a bulk send (1 to 4; keep at 3 on the free plan)', 'number'],
  'sales.demand_link_days': ['Days a demand-letter link in an email keeps working (default 30)', 'number'],
  'apr.designations': ['Approvals: officer titles offered in the drop-downs (separate them with ; ). Leave empty to use the built-in list. Check the exact titles on your letters with your architect', 'text'],
  'red.member_doc_checklist': ['Redevelopment: documents to collect from each society member (type the items separated by ; , for example: Share certificate; Photo ID). Leave empty until you decide', 'text'],
  'red.rent_due_day': ['Redevelopment: day of the month transit rent is due (1 to 28)', 'number'],
  'red.rtgs_min_paise': ['Redevelopment: bank file marks a payment RTGS from this amount in paise (default 20000000 = Rs 2,00,000). Confirm with your bank', 'number'],
  'red.demolition_proofs': ['Redevelopment: site proofs needed before a demolition work order is approved (separate with ; from: electricity; water; gas; tree_noc; barricade). Leave empty for all five', 'text'],
  'red.oc_grace_days': ['Redevelopment: days after the OC date when transit rent stops (default 30). Confirm the PAAA wording with your advocate', 'number'],
  'apr.alert_days': ['Approvals: days before an expiry when everyone is reminded, separated by commas (default 30,15,7). Confirm renewal lead times with your architect', 'text'],
  'privacy.erase_leads_months': ['Website enquiries are erased this many months after the last contact, unless the person booked (24 = as our privacy notice says; 12 is the least; 0 = never). This cannot be undone', 'number'],
  'bank.keep_days': ['Bank statement lines that nobody matched are deleted after this many days (default 90)', 'number'],
  'drawing.ack_hours': ['Remind site users who have not confirmed a new drawing after this many hours (default 24)', 'number'],
  'fea.review_days': ['Remind the Owner and PM to refresh a project\'s feasibility study after this many days (default 90)', 'number'],
  'rera.designated_pct_bp': ['RERA: share of buyers\' money to deposit in the designated account, in basis points (7000 = 70%). Confirm with your CA', 'number'],
  'sales.visit_objections': ['Site-visit objection choices, separated by ; (blank = starter list)', 'text'],
  'sales.visit_radius_m': ['Site-visit check-in: how far from the project is still fine (metres)', 'number'],
  'sales.receipt_approval_limit_paise': ['Receipts of this amount or more need a second person to approve (₹, 0 = off)', 'money'],
  'sales.discount_pm_limit_paise': ['Largest discount below the rate card the PM may approve on a cost sheet (₹)', 'money'],
  'sales.handover_template': ['Handover checklist items, separated by ; (blank = starter list)', 'text'],
  'petty.low_balance_paise': ['Petty cash: warn when a fund falls below (₹)', 'money'],
  'budget.gst_basis': ['Budget figures: with or without GST (confirm with your CA)', 'basis'],
  'con.enabled': ['Contractors module (work orders, RA bills)', 'onoff'],
  'con.compliance_gate': ['Hold a new work order, or an RA payment, when the contractor\'s licence, policy or agreement is missing or expired (off until you have filled in the contractor records)', 'onoff'],
  'con.pm_approval_limit_paise': ['PM approval limit for work orders and RA bills (₹)', 'money'],
  'con.gst_bp': ['GST on contractor bills, in basis points (1800 = 18%). Confirm with your CA', 'number'],
  'con.variation_owner_limit_paise': ['Variations (extra work) above this need the Owner (₹)', 'money'],
  'con.advance_recovery_bp': ['Default advance recovery from each contractor bill, in basis points (1000 = 10%)', 'number'],
  'con.dlp_months': ['Retention is held for this many months after the OC (defect liability period)', 'number'],
  'pro.tolerance_bp': ['Allowed extra over the PO for material received and vendor bills, in basis points (300 = 3%)', 'number'],
  'tax.tds_no_pan_bp': ['TDS when a vendor has no PAN, in basis points (2000 = 20%). Confirm with your CA', 'number'],
  'rera.cert_valid_days': ['RERA withdrawal: certificates older than this many days are not accepted. Confirm with your CA', 'number'],
  'qa.cube_7day_pct_bp': ['Cubes: the 7-day result must reach this share of the grade, in basis points (6500 = 65%). Confirm with your structural consultant', 'number'],
  'qa.pour_checklist': ['Pour card checks (separate them with ; ). Leave empty for the built-in list', 'text'],
  'dpr.safety_checks': ['Daily report safety checks (separate them with ; ). Leave empty for the built-in list', 'text'],
  'dpr.activities': ['Daily report activities (separate them with ; ). Leave empty for the built-in list', 'text'],
  'con.tds_bp': ['TDS on contractor bills, in basis points (100 = 1%). Confirm with your CA', 'number'],
  'access.allow_second_owner': ['Allow a second Owner', 'onoff'],
  'sales.share_all_leads': ['Sales team can see everyone’s leads', 'onoff'],
  'demand.due_days_after_milestone': ['Days to pay after a milestone is done', 'number'],
  'share.default_expiry_days': ['Customer link expiry (days)', 'number'],
  'files.brochure_max_mb': ['Biggest upload allowed (MB)', 'number'],
};

function renderSettings(main) {
  main.innerHTML = '<h1>Settings</h1><div id="settings-list">Loading...</div>';
  api('/api/settings').then((d) => {
    const s = d.data.settings;
    $('settings-list').innerHTML = Object.entries(SETTING_LABELS).map(([k, [label, kind]]) => {
      const v = s[k];
      const shown = kind === 'money' ? ((Number(v) || 0) / 100) : (v == null ? '' : v);
      const input = kind === 'basis'
        ? `<select data-key="${k}" data-kind="${kind}"><option value="exclusive"${v !== 'inclusive' ? ' selected' : ''}>Without GST</option><option value="inclusive"${v === 'inclusive' ? ' selected' : ''}>With GST</option></select>`
        : kind === 'onoff'
        ? `<select data-key="${k}" data-kind="${kind}"><option value="off"${v !== 'on' ? ' selected' : ''}>Off</option><option value="on"${v === 'on' ? ' selected' : ''}>On</option></select>`
        : `<input data-key="${k}" data-kind="${kind}" inputmode="decimal" value="${esc(shown)}">`;
      return `<div class="field"><label>${esc(label)}</label>${input}</div>`;
    }).join('') + '<button class="btn btn-primary" id="settings-save">Save settings</button>';
    $('settings-save').onclick = async () => {
      for (const el of $('settings-list').querySelectorAll('[data-key]')) {
        let v = el.value;
        if (el.dataset.kind === 'money') v = rupeesToPaise(v); else if (el.dataset.kind === 'number') v = Number(v);
        const ok = await act(api('/api/settings/' + encodeURIComponent(el.dataset.key), { method: 'POST', body: { value: v } }));
        if (!ok) return;
      }
      toast('Settings saved');
    };
  }).catch((e) => { $('settings-list').innerHTML = `<div class="error">${esc(e.message)}</div>`; });
}

function renderAudit(main) {
  main.innerHTML = '<h1>Audit log</h1><div id="audit-list">Loading...</div>';
  api('/api/audit').then((d) => {
    $('audit-list').innerHTML = d.data.audit.map((a) => `<div class="card"><b>${esc(a.name || 'System')}</b> — ${esc(a.summary)}<p class="muted">${esc(dateIST(a.created_at))}</p></div>`).join('') || '<div class="empty-state"><p>Nothing yet.</p></div>';
  }).catch((e) => { $('audit-list').innerHTML = `<div class="error">${esc(e.message)}</div>`; });
}

function renderNotifications(main) {
  main.innerHTML = '<h1>Notifications</h1><div id="notif-list">Loading...</div>';
  api('/api/notifications').then((d) => {
    const list = d.data.notifications;
    $('notif-list').innerHTML = list.map((n) => `<div class="card" style="${n.read_at ? '' : 'border-left:4px solid var(--info-line)'}"><b>${esc(n.title)}</b><p>${esc(n.body || '')}</p><p class="muted">${esc(dateIST(n.created_at))}</p></div>`).join('') || '<div class="empty-state"><p>No notifications.</p></div>';
    list.filter((n) => !n.read_at).forEach((n) => api(`/api/notifications/${n.id}/read`, { method: 'POST' }).catch(() => {}));
    setTimeout(refreshBell, 800);
  }).catch((e) => { $('notif-list').innerHTML = `<div class="error">${esc(e.message)}</div>`; });
}

// ---------- Approvals ----------
const CAT_ORDER = [['approval', 'Approvals'], ['noc', 'NOCs'], ['compliance', 'Compliance'], ['renewal', 'Renewals']];
function daysLeft(d) {
  if (!d) return '';
  const n = Math.round((new Date(d) - new Date(today())) / 86400000);
  if (n < 0) return chip(`Expired ${-n} days ago`, 'bad');
  return chip(`${n} days left`, n <= 30 ? 'warn' : 'info');
}

function renderApprovals(main) {
  const canC = ['owner', 'pm'].includes(currentUser.role);
  main.innerHTML = `<h1>Approvals & Compliance</h1><p class="help">Dates are reminders only. Confirm deadlines with your architect and CA.</p>${canC ? '<button class="btn btn-primary" id="apr-new" style="margin-bottom:16px">+ Add item</button>' : ''}<div id="approvals-list">Loading...</div>`;
  if (canC) $('apr-new').onclick = newApproval;
  loadApprovals();
}

async function newApproval() {
  const v = await openForm({ title: 'New approval item', fields: [
    { name: 'project_id', label: 'Project', type: 'select', options: await projectOptions() },
    { name: 'name', label: 'Item', required: true }, { name: 'authority', label: 'Authority (e.g. MCGM)' },
    { name: 'category', label: 'Type', type: 'select', options: CAT_ORDER },
    { name: 'valid_till', label: 'Valid till', type: 'date' }, { name: 'notes', label: 'Notes', type: 'textarea' }] });
  if (!v) return;
  v.project_id = Number(v.project_id); if (!v.valid_till) delete v.valid_till;
  if (await act(api('/api/approvals', { method: 'POST', body: v }), 'Added')) loadApprovals();
}

async function loadApprovals() {
  try {
    const items = (await api('/api/approvals')).data.items;
    const list = $('approvals-list');
    if (!items.length) { list.innerHTML = '<div class="empty-state"><p>No items yet. Open Projects and tap “Load Mumbai approvals checklist”.</p></div>'; return; }
    const soon = items.filter((a) => a.valid_till && a.status === 'approved' && (new Date(a.valid_till) - new Date(today())) / 86400000 <= 30);
    let html = soon.length ? `<div class="card" style="border-color:var(--warning-line);background:var(--warning-bg)"><b>${soon.length} approval${soon.length > 1 ? 's' : ''} expiring within 30 days</b></div>` : '';
    for (const [cat, label] of CAT_ORDER) {
      const group = items.filter((a) => (a.category || 'approval') === cat);
      if (!group.length) continue;
      html += `<h3>${label}</h3>` + group.map((a) => `<div class="card clickable" data-id="${a.id}"><div class="row"><div><b>${esc(a.name)}</b><p class="muted">${esc(a.authority || '')}</p></div>${statusChip(a.status)}</div><div>${daysLeft(a.valid_till)}</div></div>`).join('');
    }
    list.innerHTML = html;
    list.querySelectorAll('[data-id]').forEach((c) => { c.onclick = () => approvalDetail(Number(c.dataset.id)); });
  } catch (e) { $('approvals-list').innerHTML = `<div class="error">${esc(e.message)}</div>`; }
}

// The buttons offered follow the allowed order (the server enforces it too).
const APR_NEXT = { not_started: [['applied', 'Mark applied'], ['na', 'Not needed']], applied: [['query', 'Query received'], ['approved', 'Approved'], ['rejected', 'Rejected']], query: [['applied', 'Reply sent'], ['approved', 'Approved'], ['rejected', 'Rejected']],
  rejected: [['applied', 'Applied again']], expired: [['applied', 'Applied to renew']], na: [['reopen', 'Needed after all']], approved: [['expired', 'Expired']] };
async function approvalDetail(id) {
  const d = (await api('/api/approvals/' + id)).data;
  const a = d.item;
  const canE = userCanClient('approvals', 'E');
  const ov = document.createElement('div');
  ov.className = 'modal-overlay';
  ov.innerHTML = `<div class="modal"><h2>${esc(a.name)}</h2><p class="muted">${esc(a.authority || '')} · ${statusChip(a.status)}</p>
    <p>Applied: ${esc(a.applied_on || '—')} · Approved: ${esc(a.approved_on || '—')} · Valid till: ${esc(a.valid_till || '—')}</p>
    ${a.notes ? `<p class="muted">Documents needed: ${esc(a.notes)}</p>` : ''}
    ${a.letter_no ? `<p>Letter: <b>${esc(a.letter_no)}</b> dated ${esc(a.letter_date || '')}${a.cc_upto_floor != null ? ` · work allowed up to floor ${esc(a.cc_upto_floor)}` : ''}${a.letter_doc_id ? ` <a class="btn small" href="/api/files/download/${a.letter_doc_id}">View letter</a>` : ''}</p>` : ''}
    ${canE ? `<div class="row-btns">${(APR_NEXT[a.status || 'not_started'] || []).map(([e, l]) => `<button class="btn small${e === 'approved' ? ' btn-primary' : ''}" data-ev="${e}">${l}</button>`).join('')}${a.status === 'approved' && currentUser.role === 'owner' ? '<button class="btn small" data-ev="reopen">Undo approval</button>' : ''}</div>` : ''}
    <h3 style="margin-top:16px">Timeline</h3>${d.events.map((e) => `<p>• <b>${esc(e.event)}</b> ${e.note ? '— ' + esc(e.note) : ''} <span class="muted">${esc(dateIST(e.created_at))}</span></p>`).join('') || '<p class="muted">No activity yet.</p>'}
    <div class="modal-actions"><button class="btn btn-primary" id="ad-close">Close</button></div></div>`;
  document.body.appendChild(ov);
  $('ad-close').onclick = () => ov.remove();
  ov.querySelectorAll('[data-ev]').forEach((b) => {
    b.onclick = async () => {
      const ev = b.dataset.ev;
      const needDate = ev === 'applied' || ev === 'approved';
      const isCc = /commencement|\bcc\b|plinth/i.test(a.name || '') || ['cc', 'plinth_cc', 'further_cc'].includes(a.gate_key);
      const v = await openForm({ title: b.textContent, intro: ev === 'approved' ? 'Enter the approval letter. Approvals that must come first are checked.' : '', fields: [
        ...(ev === 'approved' ? [{ name: 'letter_no', label: 'Letter / approval number', required: true }] : []),
        ...(needDate ? [{ name: 'date', label: ev === 'approved' ? 'Letter date' : 'Date applied', type: 'date', value: today(), required: true }] : []),
        ...(ev === 'approved' && isCc ? [{ name: 'cc_upto_floor', label: 'Work allowed up to floor (0 = up to plinth)', type: 'number', required: true }] : []),
        ...(ev === 'approved' ? [{ name: 'valid_till', label: 'Valid till (if it expires)', type: 'date' }, { name: 'file', label: 'Letter (photo or PDF)', type: 'file' }] : []),
        { name: 'note', label: ev === 'reopen' ? 'Why?' : 'Note', type: 'textarea', required: a.status === 'approved' && ev !== 'expired' }] });
      if (!v) return;
      const body = { event: ev, note: v.note };
      if (ev === 'applied') body.applied_on = v.date;
      if (ev === 'approved') {
        Object.assign(body, { letter_no: v.letter_no, letter_date: v.date, valid_till: v.valid_till || undefined, cc_upto_floor: v.cc_upto_floor === '' ? undefined : v.cc_upto_floor });
        if (v.file) { const fd = new FormData(); fd.append('file', typeof compressFile === 'function' ? await compressFile(v.file) : v.file, v.file.name); fd.append('title', `${a.name} letter ${v.letter_no}`); fd.append('category', 'approval'); fd.append('module', 'approvals'); fd.append('project_id', String(a.project_id)); fd.append('audience', 'internal');
          const up = await act(api('/api/files/upload', { method: 'POST', body: fd })); if (!up) return; body.letter_doc_id = up.data.id; }
      }
      if (await act(api(`/api/approvals/${id}/event`, { method: 'POST', body }), 'Saved')) { ov.remove(); loadApprovals(); }
    };
  });
}

// Client-side permission hint only (the server enforces everything).
function userCanClient(module, action) {
  const r = currentUser.role;
  const deny = { contractors: { C: ['owner', 'pm', 'accounts', 'purchase'], E: ['owner', 'pm', 'accounts', 'purchase'], A: ['owner', 'pm'] }, share: { C: ['owner', 'pm', 'sales'] }, approvals: { E: ['owner', 'pm'] }, drawings: { C: ['owner', 'pm'], A: ['owner', 'pm'] }, site: { C: ['owner', 'pm', 'site'] }, procurement: { C: ['owner', 'pm', 'accounts', 'purchase', 'site'], E: ['owner', 'pm', 'accounts', 'purchase'], A: ['owner', 'pm'] }, sales: { C: ['owner', 'pm', 'sales', 'accounts'], E: ['owner', 'pm', 'sales', 'accounts'], A: ['owner', 'pm'] } };
  return ((deny[module] || {})[action] || []).includes(r);
}

// ---------- Drawings ----------
function renderDrawings(main) {
  main.innerHTML = `<h1>Drawings</h1>${userCanClient('drawings', 'C') ? '<button class="btn btn-primary" id="drw-new" style="margin-bottom:12px">+ New drawing</button>' : ''}
    <div class="field"><input id="drw-q" placeholder="Search by code, e.g. STR-A-501"></div><div id="drawings-list">Loading...</div>`;
  if (userCanClient('drawings', 'C')) $('drw-new').onclick = newDrawing;
  loadDrawings();
}

// Upload a drawing sheet (PDF or picture) for a project; returns the document id.
async function drwUpload(file, projectId, title) {
  const fd = new FormData(); fd.append('file', typeof compressFile === 'function' ? await compressFile(file) : file, file.name);
  fd.append('title', title); fd.append('category', 'drawing'); fd.append('module', 'drawings'); fd.append('project_id', String(projectId)); fd.append('audience', 'internal');
  const up = await act(api('/api/files/upload', { method: 'POST', body: fd })); return up ? up.data.id : null;
}
const DRW_STATUS = [['draft', 'Draft (office only)'], ['ifc', 'Issued For Construction']];

async function newDrawing() {
  const v = await openForm({ title: 'New drawing', intro: 'Attach the drawing to save it as its first revision.', fields: [
    { name: 'project_id', label: 'Project', type: 'select', options: await projectOptions() },
    { name: 'code', label: 'Drawing code', required: true, placeholder: 'STR-A-501' }, { name: 'title', label: 'Title', required: true },
    { name: 'discipline', label: 'Discipline', type: 'select', options: [['arch', 'Architectural'], ['struct', 'Structural'], ['mep', 'MEP'], ['fire', 'Fire'], ['landscape', 'Landscape'], ['interior', 'Interior']] },
    { name: 'zone', label: 'Wing / zone' },
    { name: 'file', label: 'Drawing file (PDF or photo)', type: 'file' },
    { name: 'status', label: 'This first revision is', type: 'select', options: DRW_STATUS, help: 'Issued For Construction goes to site at once.' },
    { name: 'received_from', label: 'Received from (architect / engineer)' }] });
  if (!v) return;
  const body = { project_id: Number(v.project_id), code: v.code, title: v.title, discipline: v.discipline, zone: v.zone };
  const r = await act(api('/api/drawings', { method: 'POST', body }));
  if (!r) return;
  if (v.file) {
    const doc = await drwUpload(v.file, body.project_id, `${v.code} R0`);
    if (doc && await act(api(`/api/drawings/${r.data.id}/revisions`, { method: 'POST', body: { status: v.status, received_from: v.received_from, note: 'First issue', document_id: doc } }))) toast(`${v.code} saved with its drawing`);
  } else toast('Drawing added. Add the file with "New revision".');
  loadDrawings();
}

async function loadDrawings() {
  try {
    const all = (await api('/api/drawings')).data.drawings;
    const draw = () => {
      const q = ($('drw-q').value || '').toLowerCase();
      const rows = all.filter((d) => !q || d.code.toLowerCase().includes(q) || d.title.toLowerCase().includes(q));
      $('drawings-list').innerHTML = rows.map((d) => `<div class="card clickable" data-id="${d.id}"><div class="row"><div><b>${esc(d.code)}</b><p class="muted">${esc(d.title)} · ${esc(d.discipline)}${d.zone ? ' · ' + esc(d.zone) : ''}</p></div><div>${d.current_ifc_rev ? chip(d.current_ifc_rev + ' · IFC', 'good') : chip('No IFC yet', 'warn')}${d.current_ifc_rev && !d.current_ifc_doc ? '<br>' + chip('No file', 'bad') : ''}</div></div></div>`).join('')
        || `<div class="empty-state"><p>${currentUser.role === 'site' ? 'No drawings have been issued for construction yet.' : 'No drawings yet.'}</p></div>`;
      $('drawings-list').querySelectorAll('[data-id]').forEach((c) => { c.onclick = () => drawingDetail(all.find((x) => String(x.id) === c.dataset.id)); });
    };
    $('drw-q').oninput = draw; draw();
  } catch (e) { $('drawings-list').innerHTML = `<div class="error">${esc(e.message)}</div>`; }
}

async function drawingDetail(d) {
  const revs = (await api(`/api/drawings/${d.id}/revisions`)).data.revisions;
  const canC = userCanClient('drawings', 'C');
  const ov = document.createElement('div');
  ov.className = 'modal-overlay';
  ov.innerHTML = `<div class="modal"><h2>${esc(d.code)}</h2><p class="muted">${esc(d.title)}</p>
    ${revs.map((r) => `<div class="card"><div class="row"><b>${esc(r.rev_no)}</b>${statusChip(r.status)}</div><p class="muted">${r.issued_on ? 'Issued ' + esc(r.issued_on) : 'Not issued'}${r.received_from ? ' · from ' + esc(r.received_from) : ''}</p>${r.note ? `<p>${esc(r.note)}</p>` : ''}${r.status === 'superseded' ? '<p style="color:var(--danger)"><b>Superseded — do not build from this.</b></p>' : ''}
      <div class="row-btns">${r.document_id ? `<a class="btn small btn-primary" href="/api/files/download/${r.document_id}">View drawing</a>` : `<span class="muted">No file attached</span>${canC ? ` <button class="btn small" data-rfile="${r.id}">Attach file</button>` : ''}`}</div></div>`).join('') || '<p class="muted">No revisions yet.</p>'}
    <div class="modal-actions">${canC ? '<button class="btn btn-primary" id="drw-rev">+ New revision</button>' : ''}<button class="btn" id="drw-close">Close</button></div></div>`;
  document.body.appendChild(ov);
  $('drw-close').onclick = () => ov.remove();
  const rb = $('drw-rev');
  if (rb) rb.onclick = async () => {
    const v = await openForm({ title: `New revision of ${d.code}`, intro: `This becomes R${revs.length}. Earlier revisions and their files are kept.`, fields: [
      { name: 'file', label: 'Revised drawing (PDF or photo)', type: 'file', required: true },
      { name: 'status', label: 'Status', type: 'select', options: DRW_STATUS, help: 'Issuing IFC supersedes the previous IFC and tells site and PM.' },
      { name: 'received_from', label: 'Received from (architect / engineer)' }, { name: 'note', label: 'What changed', type: 'textarea' }] });
    if (!v) return;
    const doc = await drwUpload(v.file, d.project_id, `${d.code} R${revs.length}`); if (!doc) return;
    const r = await act(api(`/api/drawings/${d.id}/revisions`, { method: 'POST', body: { status: v.status, received_from: v.received_from, note: v.note, document_id: doc } }));
    if (r) { toast(`${r.data.rev_no} saved`); ov.remove(); loadDrawings(); }
  };
  ov.querySelectorAll('[data-rfile]').forEach((b) => { b.onclick = async () => {
    const v = await openForm({ title: 'Attach the drawing file', fields: [{ name: 'file', label: 'Drawing (PDF or photo)', type: 'file', required: true }] }); if (!v) return;
    const r = revs.find((x) => String(x.id) === b.dataset.rfile);
    const doc = await drwUpload(v.file, d.project_id, `${d.code} ${r.rev_no}`); if (!doc) return;
    if (await act(api(`/api/drawings/revisions/${r.id}/file`, { method: 'POST', body: { document_id: doc } }), 'File attached')) { ov.remove(); drawingDetail(d); }
  }; });
}

// ---------- Site ----------
function renderSite(main) {
  const pending = readQueue().length;
  main.innerHTML = `<h1>${esc(t('Site work'))}</h1>${pending ? `<div class="card" style="background:var(--warning-bg);border-color:var(--warning-line)">${esc(t('Waiting to send'))}: <b>${pending}</b> <button class="btn small" id="s-sync">${esc(t('Send now'))}</button></div>` : ''}<div class="grid">
    <button class="btn btn-primary btn-full" id="s-dpr">📷 ${esc(t("Today's work report"))}</button>
    <button class="btn btn-full" id="s-snag">⚠ ${esc(t('Raise a snag'))}</button>
    ${userCanClient('site', 'C') && currentUser.role !== 'site' ? '<button class="btn btn-full" id="s-ms">📐 Add milestone</button>' : ''}</div><div id="site-list">Loading...</div>`;
  $('s-dpr').onclick = newDpr; $('s-snag').onclick = newSnag;
  if ($('s-sync')) $('s-sync').onclick = async () => { await syncQueue(); renderSite(main); };
  if ($('s-ms')) $('s-ms').onclick = newMilestone;
  loadSite();
}

async function newDpr() {
  const v = await openForm({ title: t("Today's work report"), submit: t('Save'), fields: [
    { name: 'project_id', label: t('Project'), type: 'select', options: await projectOptions() },
    { name: 'report_date', label: t('Date'), type: 'date', value: today() },
    { name: 'work_summary', label: t('What work happened today?'), type: 'textarea', required: true },
    { name: 'labour_count', label: t('Labour on site'), type: 'number' }, { name: 'issues', label: t('Problems / delays'), type: 'textarea' }] });
  if (!v) return;
  v.project_id = Number(v.project_id);
  if (await postOrQueue('/api/site/dprs', v, t('Report saved'))) renderSite($('app-main'));
}

async function newSnag() {
  const v = await openForm({ title: t('Raise a snag'), submit: t('Save'), fields: [
    { name: 'project_id', label: t('Project'), type: 'select', options: await projectOptions() },
    { name: 'title', label: t('What is wrong?'), required: true }, { name: 'location', label: t('Where (wing / floor)') },
    { name: 'severity', label: t('How serious?'), type: 'select', options: [['low', t('Low')], ['medium', t('Medium')], ['high', t('High')]], value: 'medium' }] });
  if (!v) return;
  v.project_id = Number(v.project_id);
  if (await postOrQueue('/api/site/snags', v, t('Snag raised'))) renderSite($('app-main'));
}

async function newMilestone() {
  const v = await openForm({ title: 'Add milestone', fields: [
    { name: 'project_id', label: 'Project', type: 'select', options: await projectOptions() },
    { name: 'name', label: 'Milestone', required: true, placeholder: '5th slab' }, { name: 'wing', label: 'Wing (optional)' },
    { name: 'milestone_key', label: 'Key', placeholder: 'slab5', help: 'Payment-plan stages with the same key become due when this is done.' },
    { name: 'planned_date', label: 'Planned date', type: 'date' }] });
  if (!v) return;
  v.project_id = Number(v.project_id);
  if (await act(api('/api/site/milestones', { method: 'POST', body: v }), 'Milestone added')) loadSite();
}

async function loadSite() {
  if (!$('site-list')) return;
  try {
    const [dprs, snags, ms] = await Promise.all([api('/api/site/dprs'), api('/api/site/snags'), api('/api/site/milestones')]);
    let html = `<h3>${esc(t('Milestones'))}</h3>` + (ms.data.milestones.map((m) => `<div class="card"><div class="row"><div><b>${esc(m.name)}</b>${m.wing ? ' · ' + esc(m.wing) : ''}<p class="muted">Planned ${esc(m.planned_date || '—')}${m.actual_date ? ' · Done ' + esc(String(m.actual_date).substring(0, 10)) : ''}</p></div>${m.status === 'done' ? statusChip('done') : (userCanClient('site', 'C') ? `<button class="btn small" data-done="${m.id}">${esc(t('Done today'))}</button>` : statusChip('pending'))}</div></div>`).join('') || '<p class="muted">No milestones yet.</p>');
    html += `<h3>${esc(t('Recent reports'))}</h3>` + (dprs.data.dprs.map((d) => `<div class="card"><b>${esc(d.report_date)}</b> · ${esc(d.labour_count || 0)} labour<p>${esc(d.work_summary)}</p></div>`).join('') || '<p class="muted">No reports yet.</p>');
    html += `<h3>${esc(t('Snags'))}</h3>` + (snags.data.snags.map((s) => `<div class="card"><div class="row"><div><b>${esc(s.title)}</b><p class="muted">${esc(s.location || '')}</p></div><div>${chip(s.severity, s.severity === 'high' ? 'bad' : s.severity === 'medium' ? 'warn' : '')} ${statusChip(s.status)}</div></div></div>`).join('') || '<p class="muted">No open snags.</p>');
    if (!$('site-list')) return;
    $('site-list').innerHTML = html;
    $('site-list').querySelectorAll('[data-done]').forEach((b) => {
      b.onclick = async () => {
        const v = await openForm({ title: 'Milestone done', fields: [{ name: 'actual_date', label: 'Date completed', type: 'date', value: today() }] });
        if (!v) return;
        const r = await act(api(`/api/site/milestones/${b.dataset.done}/done`, { method: 'POST', body: v }));
        if (r) { toast(r.data.demands_ready ? `Done. ${r.data.demands_ready} customer payment demand(s) are now ready.` : 'Marked done'); loadSite(); }
      };
    });
  } catch (e) {
    const el = $('site-list');
    if (el) el.innerHTML = `<div class="error">${esc(e instanceof TypeError ? 'You are offline. Reports you file now are saved on this phone and sent later.' : e.message)}</div>`;
  }
}

// ---------- Procurement ----------
function renderProcurement(main) {
  main.innerHTML = `<h1>Procurement</h1><div class="grid">
    <button class="btn btn-primary btn-full" id="p-po">📄 New purchase order</button>
    <button class="btn btn-full" id="p-vendor">🛒 New vendor</button>
    <button class="btn btn-full" id="p-rfq">📋 New RFQ</button>
    <button class="btn btn-full" id="p-indent">📝 Ask for material (indent)</button></div><div id="procurement-list">Loading...</div>`;
  $('p-po').onclick = newPo; $('p-vendor').onclick = newVendor; $('p-rfq').onclick = newRfq; $('p-indent').onclick = newIndent;
  loadProcurement();
}

async function newVendor() {
  const v = await openForm({ title: 'New vendor', fields: [{ name: 'name', label: 'Vendor name', required: true }, { name: 'category', label: 'Supplies (cement, steel…)' }, { name: 'contact_person', label: 'Contact person' }, { name: 'phone', label: 'Phone' }, { name: 'gstin', label: 'GSTIN' }, { name: 'agreement_no', label: 'Rate agreement number (if any)' }, { name: 'agreement_valid_till', label: 'Agreement valid till', type: 'date' }] });
  if (v && await act(api('/api/procurement/vendors', { method: 'POST', body: v }), 'Vendor added')) loadProcurement();
}

async function newRfq() {
  const v = await openForm({ title: 'New RFQ', fields: [{ name: 'project_id', label: 'Project', type: 'select', options: await projectOptions() }, { name: 'title', label: 'What do you need?', required: true }, { name: 'qty', label: 'Quantity', type: 'number' }, { name: 'unit', label: 'Unit' }, { name: 'needed_by', label: 'Needed by', type: 'date' }] });
  if (!v) return;
  v.project_id = Number(v.project_id);
  if (await act(api('/api/procurement/rfqs', { method: 'POST', body: v }), 'RFQ added')) loadProcurement();
}

async function newPo() {
  const vendors = (await api('/api/procurement/vendors')).data.vendors;
  if (!vendors.length) { toast('Add a vendor first'); return; }
  const heads = await budgetHeadOptions();
  const stockItems = await stockItemOptions();
  const v = await openForm({ title: 'New purchase order', intro: 'One line item for now. Add more lines later from the PO.', fields: [
    { name: 'project_id', label: 'Project', type: 'select', options: await projectOptions() },
    { name: 'vendor_id', label: 'Vendor', type: 'select', options: vendors.map((x) => [x.id, x.name]) },
    { name: 'description', label: 'Item', required: true }, { name: 'qty', label: 'Quantity', type: 'number', required: true }, { name: 'unit', label: 'Unit' },
    { name: 'rate', label: 'Rate per unit (₹)', type: 'money', required: true },
    { name: 'gst_bp', label: 'GST', type: 'select', options: [['1800', '18%'], ['1200', '12%'], ['500', '5%'], ['0', 'None']] }, { name: 'terms', label: 'Terms', type: 'textarea' },
    ...(heads.length ? [{ name: 'budget_head_id', label: 'Budget head', type: 'select', options: heads, help: 'Which cost this belongs to. Used to watch the budget.' }] : []),
    ...(stockItems.length ? [{ name: 'stock_item_id', label: 'Goes into the store as', type: 'select', options: stockItems, help: 'Pick the store item so what you receive is added to stock.' }] : [])] });
  if (!v) return;
  const body = { project_id: Number(v.project_id), vendor_id: Number(v.vendor_id), gst_bp: Number(v.gst_bp), terms: v.terms, budget_head_id: v.budget_head_id ? Number(v.budget_head_id) : null, stock_item_id: v.stock_item_id ? Number(v.stock_item_id) : null, items: [{ description: v.description, qty: v.qty, unit: v.unit, rate_paise: v.rate }] };
  if (await act(api('/api/procurement/pos', { method: 'POST', body }), 'PO created as draft')) loadProcurement();
}

const openPrint = (k, id) => window.open(`/print.html?k=${k}&id=${id}`, '_blank', 'noopener');

// A PO at or above pro.quote_min_paise needs a chosen quote with enough quotes. The server
// checks again; this only explains the rule and lets the PM/Owner record a single-source reason.
async function submitPo(id) {
  try {
    await api(`/api/procurement/pos/${id}/submit`, { method: 'POST' });
    toast('Sent for approval'); loadProcurement(); return;
  } catch (e) {
    if (!(e.data && e.data.code === 'quote_control')) { toast(e.message, 7000); return; }
    if (!['owner', 'pm'].includes(currentUser.role)) { toast(e.message, 9000); return; }
    const v = await openForm({ title: 'Single-source purchase', intro: e.message, fields: [{ name: 'reason', label: 'Why can only this supplier be used?', type: 'textarea', required: true, help: 'At least 10 characters. It is saved on the PO and in the audit log.' }] });
    if (!v) return;
    try {
      await api(`/api/procurement/pos/${id}/single-source`, { method: 'POST', body: { reason: v.reason } });
      await api(`/api/procurement/pos/${id}/submit`, { method: 'POST' });
      toast('Single-source reason recorded; sent for approval', 7000);
      loadProcurement();
    } catch (e2) { toast(e2.message, 9000); }
  }
}

async function loadProcurement() {
  try {
    const noBills = currentUser.role === 'site';
    // A site engineer may raise indents and receive material but cannot view the lists below: show what is allowed, quietly skip the rest.
    const soft = (p, d) => p.catch(() => ({ data: d }));
    const [vendors, pos, rfqs, bills, indents, score] = await Promise.all([soft(api('/api/procurement/vendors'), { vendors: [] }), soft(api(noBills ? '/api/procurement/pos-to-receive' : '/api/procurement/pos'), { pos: [] }), soft(api('/api/procurement/rfqs'), { rfqs: [] }), noBills ? { data: { bills: [] } } : soft(api('/api/procurement/bills'), { bills: [] }), soft(api('/api/procurement/indents'), { indents: [] }), soft(api('/api/procurement/scorecard'), { vendors: [], expediting: [] })]);
    const canA = userCanClient('procurement', 'A'), canE = userCanClient('procurement', 'E');
    const qc = pos.data.quote_control || { threshold_paise: 10000000, min_quotes: 3 };
    const quoteNote = (p) => {
      if (noBills || Number(p.total_paise) < qc.threshold_paise) return '';
      const n = Number(p.quote_count) || 0;
      if (p.quote_exception_reason) return ' · ' + chip('Single source', 'warn');
      const ok = n >= qc.min_quotes && Number(p.selected_quote_vendor_id) === Number(p.vendor_id);
      return ' · ' + chip(ok ? `${n} quote${n === 1 ? '' : 's'}` : `${n} of ${qc.min_quotes} quotes`, ok ? 'good' : 'warn');
    };
    const sc = score.data || { vendors: [], expediting: [] };
    const exp = sc.expediting || [];
    const expHtml = '<h3>Expediting</h3>' + (exp.length ? exp.map((p) => `<div class="card"><div class="row"><div><b>${esc(p.po_no)}</b>${p.vendor_name ? ' · ' + esc(p.vendor_name) : ''}<p class="muted">${p.late ? `Delivery was due ${esc(p.delivery_date)} (${p.days_late} day${p.days_late === 1 ? '' : 's'} late)` : 'Partly received'}${Number(p.line_count) ? ` · ${Number(p.lines_done) || 0} of ${Number(p.line_count)} lines complete` : ''}${Number(p.lines_partial) ? `, ${p.lines_partial} part received` : ''}${p.last_received ? ' · last receipt ' + esc(p.last_received) : ''}</p></div>${p.late ? chip('Late', 'bad') : chip('Partly received', 'warn')}</div></div>`).join('') : '<p class="muted">Nothing is late or partly received.</p>');
    const scoreRows = (sc.vendors || []).filter((v) => Number(v.pos) || Number(v.quotes) || Number(v.bills_held));
    const scoreHtml = !noBills && sc.can_see_scorecard && scoreRows.length ? `<h3>Vendor scorecard</h3><div class="tbl"><table><tr><th>Vendor</th><th class="r">POs</th><th class="r">On time</th><th class="r">Quote wins</th><th class="r">Bills held</th><th class="r">Paid in</th></tr>${scoreRows.map((v) => `<tr><td>${esc(v.name)}</td><td class="r">${Number(v.pos) || 0}</td><td class="r">${v.on_time_pct == null ? '—' : v.on_time_pct + '%'}${Number(v.delivered) ? ` <span class="muted">(${v.on_time}/${v.delivered})</span>` : ''}</td><td class="r">${v.quote_win_pct == null ? '—' : v.quote_win_pct + '%'}${Number(v.quotes) ? ` <span class="muted">(${v.wins}/${v.quotes})</span>` : ''}</td><td class="r">${Number(v.bills_held) || 0}</td><td class="r">${v.avg_pay_days == null ? '—' : v.avg_pay_days + ' days'}</td></tr>`).join('')}</table></div>` : '';
    let html = indentsHtml(indents.data.indents) + expHtml + '<h3>Purchase orders</h3>' + (pos.data.pos.map((p) => `<div class="card"><div class="row"><div><b>${esc(p.po_no)}</b>${p.vendor_name ? ' · ' + esc(p.vendor_name) : ''}<p class="muted">${noBills ? esc(p.vendor_name || '') : 'Total ' + moneyP(p.total_paise)}${quoteNote(p)}</p>${p.quote_exception_reason ? `<p class="muted">Single-source: ${esc(p.quote_exception_reason)}</p>` : ''}</div>${statusChip(p.status)}</div>
      <div class="row-btns">${['draft', 'rejected'].includes(p.status) && canE ? `<button class="btn small" data-poterms="${p.id}">Charges &amp; terms</button>` : ''}${p.status === 'draft' && canE ? `<button class="btn small" data-po="submit" data-id="${p.id}">Send for approval</button>` : ''}${p.status === 'pending_approval' && canA ? `<button class="btn small btn-primary" data-po="approve" data-id="${p.id}">Approve</button><button class="btn small" data-po="reject" data-id="${p.id}">Reject</button>` : ''}
      ${['approved', 'part_received'].includes(p.status) ? `<button class="btn small btn-primary" data-grn="${p.id}">Material received</button>` : ''}${!noBills && canE && ['approved', 'part_received', 'received'].includes(p.status) ? `<button class="btn small" data-bill="${p.id}" data-vendor="${p.vendor_id}">Add bill</button>` : ''}
      ${!noBills ? `<button class="btn small" data-print="${p.id}">Print</button>` : ''}</div></div>`).join('') || '<p class="muted">No purchase orders yet.</p>');
    if (!noBills) html += '<h3>Bills</h3>' + (bills.data.bills.map((b) => `<div class="card"><div class="row"><div><b>${esc(b.vendor)}</b> · ${esc(b.bill_no || '')}<p class="muted">${moneyP(b.amount_paise)}${b.due_date ? ' · due ' + esc(b.due_date) : ''}${b.po_no ? ' · ' + esc(b.po_no) : ''}</p>${b.paid_paise && b.balance_paise ? `<p class="muted">Paid ${moneyP(b.paid_paise)} · <b>Still due ${moneyP(b.balance_paise)}</b></p>` : ''}</div>${b.hold_reason && !b.released_at ? chip('On hold', 'bad') : statusChip(b.status === 'received' ? 'open' : b.status)}</div>${b.hold_reason && !b.released_at ? `<p class="muted">${esc(b.hold_reason)}</p>${['owner', 'pm'].includes(currentUser.role) ? `<button class="btn small btn-primary" data-billrel="${b.id}">Check and release</button>` : ''}` : ''}${!(b.hold_reason && !b.released_at) && b.balance_paise > 0 && canE && ['owner', 'accounts'].includes(currentUser.role) ? `<button class="btn small" data-pay="${b.id}" data-bal="${b.balance_paise}">Record payment</button>` : ''}</div>`).join('') || '<p class="muted">No bills yet.</p>');
    html += '<h3>RFQs</h3>' + (rfqs.data.rfqs.map((r) => `<div class="card clickable" data-rfq="${r.id}"><div class="row"><div><b>${esc(r.title)}</b><p class="muted">${Number(r.quote_count) || 0} quote${Number(r.quote_count) === 1 ? '' : 's'}${r.selected_vendor ? ' · chosen: ' + esc(r.selected_vendor) : ''}</p></div>${statusChip(r.status)}</div></div>`).join('') || '<p class="muted">No RFQs.</p>');
    html += '<h3>Vendors</h3>' + (vendors.data.vendors.map((v) => `<div class="card ${noBills ? '' : 'clickable'}" data-vendor-led="${v.id}"><b>${esc(v.name)}</b><p class="muted">${esc(v.category || '')}${v.phone ? ' · ' : ''}${v.phone ? `<a href="tel:${esc(v.phone)}">${esc(v.phone)}</a>` : ''}</p></div>`).join('') || '<p class="muted">No vendors yet.</p>');
    html += scoreHtml;
    const el = $('procurement-list'); el.innerHTML = html;
    el.querySelectorAll('[data-po]').forEach((b) => { b.onclick = async () => {
      if (b.dataset.po === 'submit') return submitPo(Number(b.dataset.id));
      const r = await act(api(`/api/procurement/pos/${b.dataset.id}/${b.dataset.po}`, { method: 'POST' }), 'Done');
      if (r) { if (r.data && r.data.warnings && r.data.warnings.length) toast('Budget warning: ' + r.data.warnings.join(' '), 9000); loadProcurement(); }
    }; });
    el.querySelectorAll('[data-print]').forEach((b) => { b.onclick = () => openPrint('po', b.dataset.print); });
    el.querySelectorAll('[data-grn]').forEach((b) => { b.onclick = () => receiveMaterial(b.dataset.grn); });
    el.querySelectorAll('[data-bill]').forEach((b) => { b.onclick = () => addBill(b.dataset.bill, b.dataset.vendor); });
    el.querySelectorAll('[data-pay]').forEach((b) => { b.onclick = () => payBill(b.dataset.pay, Number(b.dataset.bal)); });
    wireIndents(el);
    el.querySelectorAll('[data-rfq]').forEach((b) => { b.onclick = () => rfqDetail(b.dataset.rfq); });
    if (!noBills) el.querySelectorAll('[data-vendor-led]').forEach((b) => { b.onclick = () => vendorLedger(b.dataset.vendorLed); });
  } catch (e) { $('procurement-list').innerHTML = `<div class="error">${esc(e.message)}</div>`; }
}

async function addBill(poId, vendorId) {
  const v = await openForm({ title: 'Add vendor bill', fields: [{ name: 'bill_no', label: 'Bill number' }, { name: 'amount_paise', label: 'Amount (₹, with GST)', type: 'money', required: true }, { name: 'due_date', label: 'Due date', type: 'date' }] });
  if (v && await act(api('/api/procurement/bills', { method: 'POST', body: { ...v, po_id: Number(poId), vendor_id: Number(vendorId) } }), 'Bill recorded')) loadProcurement();
}

// ---------- Sales ----------
function renderSales(main) {
  const mgr = userCanClient('sales', 'C');
  main.innerHTML = `<h1>Sales</h1><div class="grid">
    <button class="btn btn-primary btn-full" id="sl-lead">🤝 New lead</button>
    ${mgr ? '<button class="btn btn-full" id="sl-inv">🏠 Add flat</button><button class="btn btn-full" id="sl-plan">📊 Payment plan</button>' : ''}</div><div id="sales-list">Loading...</div>`;
  $('sl-lead').onclick = newLead;
  if (mgr) { $('sl-inv').onclick = newUnit; $('sl-plan').onclick = editPlan; }
  loadSales();
}

async function newLead() {
  const v = await openForm({ title: 'New lead', fields: [
    { name: 'name', label: 'Name', required: true }, { name: 'phone', label: 'Mobile', type: 'tel', required: true },
    { name: 'project_id', label: 'Project', type: 'select', options: await projectOptions() },
    { name: 'source', label: 'Source', type: 'select', options: [['walk_in', 'Walk-in'], ['referral', 'Referral'], ['online', 'Online'], ['broker', 'Broker'], ['other', 'Other']] },
    { name: 'config_pref', label: 'Wants (1BHK / 2BHK…)' },
    { name: 'consent', type: 'checkbox', label: 'Consent', checkLabel: 'Customer agreed we may contact them (DPDP consent)', value: true }] });
  if (!v) return;
  v.project_id = Number(v.project_id); if (v.consent) v.consent_at = new Date().toISOString();
  if (await act(api('/api/sales/leads', { method: 'POST', body: v }), 'Lead added')) loadSales();
}

async function newUnit() {
  const v = await openForm({ title: 'Add flat to inventory', fields: [
    { name: 'project_id', label: 'Project', type: 'select', options: await projectOptions() },
    { name: 'wing', label: 'Wing' }, { name: 'floor', label: 'Floor', type: 'number' }, { name: 'unit_no', label: 'Flat number', required: true },
    { name: 'type', label: 'Type (2BHK…)' }, { name: 'carpet_sqft', label: 'Carpet area (sq ft)', type: 'number' }, { name: 'price_paise', label: 'Price (₹)', type: 'money', required: true }] });
  if (!v) return;
  v.project_id = Number(v.project_id);
  if (await act(api('/api/sales/inventory', { method: 'POST', body: v }), 'Flat added')) loadSales();
}

async function editPlan() {
  const pid = (await projectOptions());
  const v = await openForm({ title: 'Payment plan', intro: 'One stage per line: name | percent | milestone key (optional). Percentages must total 100.', fields: [
    { name: 'project_id', label: 'Project', type: 'select', options: pid },
    { name: 'text', label: 'Stages', type: 'textarea', value: 'On booking | 10\n5th slab | 30 | slab5\nPossession | 60', required: true }] });
  if (!v) return;
  const stages = v.text.split('\n').map((l) => l.trim()).filter(Boolean).map((l) => { const [n, p, k] = l.split('|').map((x) => x.trim()); return { stage_name: n, pct_bp: Math.round(parseFloat(p) * 100), milestone_key: k || null }; });
  await act(api('/api/sales/plan-stages', { method: 'POST', body: { project_id: Number(v.project_id), stages } }), 'Payment plan saved');
}

async function bookUnit(unit) {
  const v = await openForm({ title: `Book ${unit.wing ? unit.wing + '-' : ''}${unit.unit_no}`, intro: 'Payment demands are created from the project payment plan, to the paisa.', fields: [
    { name: 'customer_name', label: 'Customer name', required: true }, { name: 'phone', label: 'Mobile' }, { name: 'email', label: 'Email', type: 'email' },
    { name: 'agreed_price_paise', label: 'Agreed price (₹)', type: 'money', value: ((unit.price_paise + (unit.floor_rise_paise || 0)) / 100) }, { name: 'token_paise', label: 'Token received (₹)', type: 'money' }] });
  if (!v) return;
  const r = await act(api('/api/sales/bookings', { method: 'POST', body: { unit_id: unit.id, ...v } }), 'Booked');
  if (r) { if (r.data.warning) alert(r.data.warning); loadSales(); }
}

async function bookingDetail(id) {
  const d = (await api('/api/sales/bookings/' + id)).data;
  const ov = document.createElement('div');
  ov.className = 'modal-overlay';
  ov.innerHTML = `<div class="modal"><h2>${esc(d.booking.customer_name)}</h2><p class="muted">${esc(d.booking.wing || '')}-${esc(d.booking.unit_no)} · ${moneyP(d.booking.agreed_price_paise)}</p>
    <h3>Demands</h3>${d.demands.map((x) => `<div class="card"><div class="row"><div><b>${esc(x.label)}</b><p class="muted">${moneyP(x.amount_paise)} + GST ${moneyP(x.gst_paise)}${x.due_date ? ' · due ' + esc(x.due_date) : ''}${x.demand_no ? ' · ' + esc(x.demand_no) : ''}</p></div>${statusChip(x.status)}</div><div class="row-btns">${['ready', 'partial', 'scheduled'].includes(x.status) && userCanClient('sales', 'E') ? `<button class="btn small" data-rcpt="${x.id}">Record receipt</button>` : ''}<button class="btn small" data-pdem="${x.id}">Print demand letter</button></div></div>`).join('')}
    <h3>Receipts</h3>${d.receipts.map((r) => `<p>${esc(r.received_on)} · ${moneyP(r.amount_paise)}${r.tds_paise ? ' + TDS ' + moneyP(r.tds_paise) : ''} · ${esc(r.mode || '')} <button class="btn small" data-prcp="${r.id}">Print</button></p>`).join('') || '<p class="muted">None yet.</p>'}
    <div class="modal-actions">${d.booking.status !== 'cancelled' && userCanClient('sales', 'A') ? '<button class="btn" id="bk-cancel" style="color:var(--danger)">Cancel booking</button>' : ''}<button class="btn btn-primary" id="bk-close">Close</button></div></div>`;
  document.body.appendChild(ov);
  $('bk-close').onclick = () => ov.remove();
  ov.querySelectorAll('[data-pdem]').forEach((b) => { b.onclick = () => openPrint('demand', b.dataset.pdem); });
  ov.querySelectorAll('[data-prcp]').forEach((b) => { b.onclick = () => openPrint('receipt', b.dataset.prcp); });
  if ($('bk-cancel')) $('bk-cancel').onclick = async () => {
    const v = await openForm({ title: 'Cancel booking', intro: 'The flat goes back to available.', fields: [{ name: 'reason', label: 'Reason', required: true }], submit: 'Cancel booking' });
    if (v && await act(api(`/api/sales/bookings/${id}/cancel`, { method: 'POST', body: v }), 'Cancelled')) { ov.remove(); loadSales(); }
  };
  ov.querySelectorAll('[data-rcpt]').forEach((b) => {
    b.onclick = async () => {
      const v = await openForm({ title: 'Record receipt', fields: [{ name: 'amount_paise', label: 'Amount received (₹)', type: 'money', required: true }, { name: 'tds_paise', label: 'TDS deducted by the buyer (₹) (1% on flats of ₹50 lakh and above; it counts as received only after the challan is verified)', type: 'money' }, { name: 'mode', label: 'Mode', type: 'select', options: [['bank', 'Bank transfer'], ['cheque', 'Cheque'], ['upi', 'UPI'], ['cash', 'Cash']] }, { name: 'ref_no', label: 'Reference / cheque no.' }, { name: 'received_on', label: 'Date', type: 'date', value: today() }] });
      if (v) { const r = await postWithOwnerOverride(`/api/sales/bookings/${id}/receipts`, { ...v, demand_id: Number(b.dataset.rcpt) }); if (r) { toast(r.data && r.data.pending ? r.data.message : 'Receipt saved', r.data && r.data.pending ? 8000 : 3000); ov.remove(); bookingDetail(id); } }
    };
  });
}

async function loadSales() {
  try {
    const [leads, bookings, projects] = await Promise.all([api('/api/sales/leads'), api('/api/sales/bookings'), getProjects()]);
    const inv = (await Promise.all(projects.filter((p) => !scopeProject || p.id === scopeProject).map((p) => api('/api/sales/inventory?project_id=' + p.id).then((r) => r.data.inventory.map((u) => ({ ...u, project: p.name }))).catch(() => [])))).flat();
    let html = '<h3>Flats</h3>' + (inv.map((u) => `<div class="card"><div class="row"><div><b>${esc(u.wing ? u.wing + '-' : '')}${esc(u.unit_no)}</b> · ${esc(u.type || '')}<p class="muted">${esc(u.project)} · ${moneyP(u.price_paise)}</p></div>${statusChip(u.status)}</div>${u.status === 'available' && userCanClient('sales', 'C') ? `<button class="btn small" data-book="${u.id}">Book this flat</button>` : ''}</div>`).join('') || '<p class="muted">No flats added yet.</p>');
    html += '<h3>Bookings</h3>' + (bookings.data.bookings.map((b) => `<div class="card clickable" data-bk="${b.id}"><div class="row"><div><b>${esc(b.customer_name)}</b> · ${esc(b.wing || '')}-${esc(b.unit_no)}<p class="muted">${moneyP(b.collected_paise)} of ${moneyP(b.agreed_price_paise)} collected</p></div>${statusChip(b.status)}</div></div>`).join('') || '<p class="muted">No bookings yet.</p>');
    html += '<h3>Leads</h3>' + (leads.data.leads.map((l) => `<div class="card clickable" data-lead="${l.id}"><div class="row"><div><b>${esc(l.name)}</b><p class="muted">${esc(l.phone)} · ${esc(l.source || '')}${l.next_followup_at ? ' · next ' + esc(String(l.next_followup_at).substring(0, 10)) : ''}</p></div>${statusChip(l.status)}</div></div>`).join('') || '<p class="muted">No leads yet.</p>');
    const el = $('sales-list'); if (!el) return;   // the person left the Sales screen (e.g. booked from the Stacking plan)
    el.innerHTML = html;
    el.querySelectorAll('[data-book]').forEach((b) => { b.onclick = () => bookUnit(inv.find((u) => String(u.id) === b.dataset.book)); });
    el.querySelectorAll('[data-bk]').forEach((b) => { b.onclick = () => bookingDetail(b.dataset.bk); });
    el.querySelectorAll('[data-lead]').forEach((b) => { b.onclick = () => leadDetail(b.dataset.lead); });
    if (typeof decorateSales === 'function') decorateSales(el);
  } catch (e) { if ($('sales-list')) $('sales-list').innerHTML = `<div class="error">${esc(e.message)}</div>`; }
}

// ---------- Init extras ----------
document.addEventListener('DOMContentLoaded', () => {
  $('bell-icon').innerHTML = icon('bell');
  $('btn-help').innerHTML = icon('help');
  $('btn-bell').onclick = () => navigate('notifications');
  $('btn-help').onclick = () => navigate('help');
  $('menu-password').onclick = () => { $('user-menu').style.display = 'none'; navigate('password'); };
  if (location.hash === '#drive=ok' || location.hash === '#storage') { currentPage = 'storage'; if (location.hash === '#drive=ok') setTimeout(() => toast('Google Drive connected'), 800); history.replaceState(null, '', location.pathname); }
});

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => { navigator.serviceWorker.register('/sw.js').catch(() => {}); });
}

// ---------- Login (password or emailed code) ----------
function renderLogin() {
  document.body.classList.add('guest');
  document.title = 'Sign in — Nirman';
  $('app-main').innerHTML = `
    <div class="login-card">
      <img class="login-logo" src="/identity/logo-horizontal.png" alt="Nirman: Construction CRM" width="300" height="61">
      <h1>Welcome back</h1>
      <p class="sub">Sign in to Nirman</p>
      <div class="field"><label for="login-email">Email</label><input type="email" id="login-email" autocomplete="username" placeholder="you@yourcompany.in"></div>
      <div id="login-pw-block">
        <div class="field"><label for="login-password">Password</label><div class="password-input"><input type="password" id="login-password" autocomplete="current-password"><button type="button" id="login-toggle">Show</button></div></div>
        <div class="error" id="login-error" style="display:none;"></div>
        <button class="btn btn-primary btn-full" id="login-btn">Sign in</button>
      </div>
      <div id="login-otp-block" style="display:none;margin-top:12px">
        <button class="btn btn-full" id="otp-send">Email me a login code instead</button>
        <div id="otp-enter" style="display:none;margin-top:12px"><div class="field"><label for="otp-code">6-digit code from your email</label><input id="otp-code" inputmode="numeric" maxlength="6" autocomplete="one-time-code"></div><button class="btn btn-primary btn-full" id="otp-verify">Sign in with code</button></div>
      </div>
      <p class="help" style="text-align:center;margin-top:18px">First time? Use the temporary password you were given. You will then choose your own.</p>
      <p class="help" style="text-align:center"><a href="/privacy">Privacy</a> · <a href="/terms">Terms</a></p>
    </div>`;
  const err = (m) => { const e = $('login-error'); e.textContent = m; e.style.display = 'block'; };
  $('login-toggle').onclick = () => { const i = $('login-password'); i.type = i.type === 'password' ? 'text' : 'password'; };
  const go = async () => {
    $('login-error').style.display = 'none';
    try { await api('/api/auth/login', { method: 'POST', body: { email: $('login-email').value.trim(), password: $('login-password').value } }); await loadUser(); }
    catch (e) { err(e.message); }
  };
  $('login-btn').onclick = go;
  $('login-password').onkeydown = (e) => { if (e.key === 'Enter') go(); };
  api('/api/auth/methods').then((m) => { if (m.data.otp) $('login-otp-block').style.display = 'block'; }).catch(() => {});
  $('otp-send').onclick = async () => {
    const email = $('login-email').value.trim();
    if (!email) { err('Type your email first.'); return; }
    try { const r = await api('/api/auth/otp/send', { method: 'POST', body: { email } }); toast(r.data.message, 6000); $('otp-enter').style.display = 'block'; $('otp-code').focus(); $('login-error').style.display = 'none'; }
    catch (e) { err(e.message); }
  };
  $('otp-verify').onclick = async () => {
    try { await api('/api/auth/otp/verify', { method: 'POST', body: { email: $('login-email').value.trim(), code: $('otp-code').value.trim() } }); await loadUser(); }
    catch (e) { err(e.message); }
  };
}

// ---------- Storage (Google Drive) ----------
function renderStorage(main) {
  main.innerHTML = `<h1>Storage</h1>
    <div class="card" id="drv-card" style="max-width:640px">Loading...</div>
    <div class="card" style="max-width:640px"><h2>Where new files go</h2>
      <label class="check"><input type="radio" name="sd" value="gdrive" id="sd-gdrive"> Google Drive (recommended, big files)</label>
      <label class="check" style="margin-top:8px"><input type="radio" name="sd" value="d1" id="sd-d1"> Database (small files only, max 1.5 MB)</label></div>`;
  $('sd-gdrive').onchange = () => saveDriver('gdrive'); $('sd-d1').onchange = () => saveDriver('d1');
  loadStorageStatus();
}

async function saveDriver(driver) {
  if (await act(api('/api/storage/driver', { method: 'POST', body: { driver } }), 'Saved')) loadStorageStatus();
}

async function loadStorageStatus() {
  const card = $('drv-card'); if (!card) return;
  try {
    const d = (await api('/api/storage/status')).data;
    $('sd-gdrive').checked = d.driver === 'gdrive'; $('sd-d1').checked = d.driver === 'd1';
    const gb = (n) => (n / 1073741824).toFixed(1);
    if (d.gdriveStatus === 'connected') {
      card.innerHTML = `<div class="row"><div><h2>Google Drive</h2><p class="muted">Connected as <b>${esc(d.accountEmail || 'your Google account')}</b></p></div>${chip('Connected', 'good')}</div>
        ${d.quota ? `<p style="margin-top:10px">Account storage: <b>${gb(d.quota.usage)} GB</b> of ${gb(d.quota.limit)} GB (${d.quota.percent}%)</p>` : '<p class="muted" style="margin-top:10px">Storage meter unavailable.</p>'}
        <div class="row-btns"><button class="btn btn-primary" id="drv-test">Test upload</button><button class="btn" id="drv-tidy">Tidy Drive folders</button><button class="btn" id="drv-off" style="color:var(--danger)">Disconnect</button></div><div id="drv-result"></div>
        <p class="help">Files are kept in NirmaanCRM › Projects › <i>code - project name</i> › numbered sections (01 Land &amp; Approvals … 09 Other), Company for files without a project, Backups by month and Archive. <b>Tidy Drive folders</b> moves files saved before this layout into it.</p>`;
      $('drv-tidy').onclick = async () => {
        const btn = $('drv-tidy'); btn.disabled = true; let total = 0;
        try {
          for (let i = 0; i < 60; i++) {
            $('drv-result').innerHTML = `<p class="muted">Tidying… ${total} moved so far.</p>`;
            const r = (await api('/api/storage/google/tidy', { method: 'POST' })).data;
            total += r.moved;
            if (!r.remaining || !r.moved) break;
          }
          $('drv-result').innerHTML = `<p style="color:var(--success)"><b>Done.</b> ${total ? total + ' item(s) moved into place.' : 'Everything was already in place.'}</p>`;
        } catch (e) { $('drv-result').innerHTML = `<div class="error">${esc(e.message)}</div>`; }
        btn.disabled = false;
      };
      $('drv-test').onclick = async () => {
        $('drv-result').innerHTML = '<p class="muted">Testing...</p>';
        try { const r = await api('/api/storage/test', { method: 'POST' }); $('drv-result').innerHTML = `<p style="color:var(--success)"><b>Works.</b> ${esc(r.data.steps.join(' → '))}</p>`; }
        catch (e) { $('drv-result').innerHTML = `<div class="error">${esc(e.message)}</div>`; }
      };
      $('drv-off').onclick = async () => { if (confirm('Disconnect Google Drive? Files stay in Drive, but the CRM cannot open them until you reconnect.') && await act(api('/api/storage/google/disconnect', { method: 'POST' }), 'Disconnected')) loadStorageStatus(); };
    } else {
      const re = d.gdriveStatus === 'needs_reconnect';
      card.innerHTML = `<div class="row"><div><h2>Google Drive</h2><p class="muted">${re ? 'Google asked us to sign in again.' : 'Not connected. New files are saved in the database (max 1.5 MB each).'}</p></div>${chip(re ? 'Reconnect needed' : 'Not connected', re ? 'bad' : '')}</div>
        <p class="help">You will be sent to Google to sign in with the account that should hold the files, then brought back here. The CRM only sees files it creates itself.</p>
        <div class="row-btns"><button class="btn btn-primary" id="drv-on">${re ? 'Reconnect' : 'Connect'} Google Drive</button></div><div id="drv-result"></div>`;
      $('drv-on').onclick = async () => {
        $('drv-on').disabled = true;
        try { const r = await api('/api/storage/google/start', { method: 'POST' }); location.href = r.data.authUrl; }
        catch (e) { $('drv-on').disabled = false; $('drv-result').innerHTML = `<div class="error">${esc(e.message)}</div>`; }
      };
    }
  } catch (e) { card.innerHTML = `<div class="error">${esc(e.message)}</div>`; }
}

// ---------- Email settings ----------
function renderEmailSettings(main) {
  main.innerHTML = '<h1>Email settings</h1><div id="email-box">Loading...</div><h3 style="margin-top:24px">Recent emails</h3><div id="email-log"></div>';
  loadEmailSettings();
}

async function loadEmailSettings() {
  try {
    const s = (await api('/api/email/settings')).data;
    const presets = { custom: ['', 465, 'ssl'], gmail: ['smtp.gmail.com', 465, 'ssl'], zoho: ['smtp.zoho.in', 465, 'ssl'], hostinger: ['smtp.hostinger.com', 465, 'ssl'], outlook: ['smtp.office365.com', 587, 'starttls'] };
    $('email-box').innerHTML = `
      ${s.shared_sender ? '<div class="card" style="margin-bottom:12px"><b>Using the NirmaanCRM sender for now</b><p class="help">Your login codes and emails go out under your company name through the NirmaanCRM mail account. Fill this in to send from your own address instead.</p></div>' : ''}
      <p class="help">Emails go from your own company address. Gmail, Zoho and Outlook need an <b>app password</b>, not your normal one. The password is stored encrypted.</p>
      <div class="field"><label>Provider preset</label><select id="em-preset">${Object.keys(presets).map((k) => `<option value="${k}">${k === 'custom' ? 'Custom / other' : k[0].toUpperCase() + k.slice(1)}</option>`).join('')}</select></div>
      <div class="field"><label>Send using</label><select id="em-provider"><option value="smtp"${s.provider === 'smtp' ? ' selected' : ''}>My own mail server (SMTP)</option><option value="brevo_api"${s.provider === 'brevo_api' ? ' selected' : ''}>Brevo (API key)</option></select></div>
      <div class="field"><label>Mail server</label><input id="em-host" value="${esc(s.host)}" placeholder="smtp.yourcompany.in"></div>
      <div class="field"><label>Port</label><input id="em-port" inputmode="numeric" value="${esc(s.port)}"></div>
      <div class="field"><label>Security</label><select id="em-sec"><option value="ssl"${s.security === 'ssl' ? ' selected' : ''}>SSL/TLS (port 465, recommended)</option><option value="starttls"${s.security === 'starttls' ? ' selected' : ''}>STARTTLS (port 587)</option></select></div>
      <div class="field"><label>Username</label><input id="em-user" value="${esc(s.username)}" autocomplete="off"></div>
      <div class="field"><label>Password ${s.password_set ? '(saved — leave blank to keep)' : ''}</label><input id="em-pass" type="password" autocomplete="new-password"></div>
      <div class="field"><label>Brevo API key ${s.brevo_key_set ? '(saved — leave blank to keep)' : ''}</label><input id="em-brevo" type="password" autocomplete="new-password"></div>
      <div class="field"><label>Sender name</label><input id="em-fname" value="${esc(s.from_name)}"></div>
      <div class="field"><label>Sender address</label><input id="em-from" type="email" value="${esc(s.from_email)}" placeholder="crm@yourcompany.in"></div>
      <div class="row-btns"><button class="btn btn-primary" id="em-save">Save</button><button class="btn" id="em-test">Send test email to me</button><button class="btn" id="em-digest">Send morning report now</button></div>
      <p class="help">Login by emailed code is <b>${s.otp_enabled ? 'ON' : 'OFF'}</b>. It switches on after a successful test email.</p>`;
    $('em-preset').onchange = () => { const p = presets[$('em-preset').value]; if (p[0]) { $('em-host').value = p[0]; $('em-port').value = p[1]; $('em-sec').value = p[2]; } };
    const body = () => ({ provider: $('em-provider').value, host: $('em-host').value, port: $('em-port').value, security: $('em-sec').value, username: $('em-user').value, password: $('em-pass').value, brevo_key: $('em-brevo').value, from_name: $('em-fname').value, from_email: $('em-from').value });
    $('em-save').onclick = async () => { if (await act(api('/api/email/settings', { method: 'POST', body: body() }), 'Saved. Now send a test email.')) loadEmailSettings(); };
    $('em-test').onclick = async () => {
      if (!await act(api('/api/email/settings', { method: 'POST', body: body() }))) return;
      toast('Sending...');
      const r = await act(api('/api/email/test', { method: 'POST' }));
      if (r) { r.data.sent ? toast(`Test email sent to ${r.data.to}`, 6000) : alert('Could not send: ' + r.data.error); loadEmailSettings(); }
    };
    $('em-digest').onclick = async () => { const r = await act(api('/api/email/digest-now', { method: 'POST' })); if (r) { r.data.sent ? toast('Sent to your email') : alert('Could not send: ' + r.data.error); loadEmailLog(); } };
    loadEmailLog();
  } catch (e) { $('email-box').innerHTML = `<div class="error">${esc(e.message)}</div>`; }
}

async function loadEmailLog() {
  try {
    const rows = (await api('/api/email/log')).data.emails;
    $('email-log').innerHTML = rows.map((m) => `<div class="card"><div class="row"><div><b>${esc(m.subject)}</b><p class="muted">To ${esc(m.to_email)} · ${esc(dateIST(m.created_at))}</p>${m.error ? `<p style="color:var(--danger)">${esc(m.error)}</p>` : ''}</div>${statusChip(m.status === 'sent' ? 'done' : m.status === 'failed' ? 'rejected' : 'draft').replace(/>[^<]*</, '>' + esc(m.status) + '<')}</div></div>`).join('') || '<p class="muted">Nothing sent yet.</p>';
  } catch (e) { /* ignore */ }
}
