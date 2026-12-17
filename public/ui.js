// ui.js — shared helpers for all pages (§4.3 API conventions)
// api() performs fetch with the X-NirmaanCRM header and parses JSON responses.

const API_BASE = '';

// The project picker: when set, list calls are narrowed to that project by the server (?project_id=N).
let scopeProject = 0;
try { scopeProject = Number(localStorage.getItem('nirmaan.project')) || 0; } catch (e) { /* storage blocked */ }
function setScopeProject(id) {
  scopeProject = Number(id) || 0;
  try { scopeProject ? localStorage.setItem('nirmaan.project', String(scopeProject)) : localStorage.removeItem('nirmaan.project'); } catch (e) { /* ignore */ }
}
// Inside a project, every read is narrowed to that project, so two projects' details never mix on one screen
// (Dhaval, Dec 2026). Only company-wide reads are left alone: the project list itself, sign-in, settings, people
// and access, email, the person's own notifications, and the company control panel.
const UNSCOPED_PATHS = /^\/api\/(projects(\/cards)?(\?|$)|me(\?|$|\/)|auth\/|public\/|platform\/|settings|users|access\/|email\/|notifications|storage\/|audit|health)/;
// Company screens (people, library, admin, you): they read company-wide even while a project is open.
const COMPANY_SCREENS = new Set(['parties', 'delegation', 'platform', 'bd', 'projects', 'team', 'people', 'professionals', 'branding', 'sharelinks',
  'users', 'audit', 'datatools', 'storage', 'email', 'settings', 'profile', 'workreport', 'security', 'notifications', 'password', 'help']);
const onCompanyScreen = () => typeof currentPage !== 'undefined' && COMPANY_SCREENS.has(currentPage);

async function api(path, options = {}) {
  const isGet = (options.method || 'GET') === 'GET';
  if (scopeProject && isGet && /^\/api\//.test(path) && !UNSCOPED_PATHS.test(path) && !onCompanyScreen() && !/[?&]project_id=/.test(path)) {
    path += (path.includes('?') ? '&' : '?') + 'project_id=' + scopeProject;
  } else if (!scopeProject && isGet && /^\/api\/documents(\?|$)/.test(path) && !/[?&](project_id|company)=/.test(path)) {
    path += (path.includes('?') ? '&' : '?') + 'company=1';   // the company library outside a project: company files only
  }
  const headers = {
    'Content-Type': 'application/json',
    'X-NirmaanCRM': '1',
    ...options.headers,
  };

  let body = options.body;
  if (body && typeof body === 'object' && !(body instanceof FormData) && !(body instanceof Blob) && !(body instanceof ArrayBuffer)) {
    body = JSON.stringify(body);
  }
  if (body instanceof FormData || body instanceof Blob) delete headers['Content-Type'];
  const res = await fetch(API_BASE + path, {
    ...options,
    body,
    headers,
    credentials: 'include',
  });

  let data;
  try {
    data = await res.json();
  } catch (e) {
    throw new Error(res.statusText || 'Request failed');
  }

  if (!res.ok) {
    const msg = data && data.error ? data.error : `Request failed (${res.status})`;
    const err = new Error(msg);
    err.data = data; err.status = res.status;
    throw err;
  }

  return data;
}

function toast(message, ms = 3000) {
  let el = document.getElementById('toast');
  if (!el) {
    el = document.createElement('div');
    el.id = 'toast';
    el.className = 'toast';
    document.body.appendChild(el);
  }
  el.textContent = message;
  el.style.display = 'block';
  setTimeout(() => { el.style.display = 'none'; }, ms);
}

function showError(containerId, message) {
  const el = document.getElementById(containerId);
  if (el) {
    el.textContent = message;
    el.style.display = 'block';
  }
}

function hideError(containerId) {
  const el = document.getElementById(containerId);
  if (el) el.style.display = 'none';
}

function moneyP(paise) {
  if (paise == null) return '₹0';
  const rupees = (paise / 100).toFixed(2);
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: 2,
  }).format(parseFloat(rupees));
}

function dateIST(utcText) {
  if (!utcText) return '—';
  const d = new Date(utcText + ' UTC');
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: '2-digit', year: 'numeric' });
}

function compressFile(file, maxWidth = 1600, quality = 0.85) {
  return new Promise((resolve) => {
    if (!file.type.startsWith('image/')) { resolve(file); return; }
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement('canvas');
      let w = img.width, h = img.height;
      if (w > maxWidth) { h = Math.round(h * maxWidth / w); w = maxWidth; }
      canvas.width = w; canvas.height = h;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(img, 0, 0, w, h);
      canvas.toBlob(resolve, file.type, quality);
    };
    img.src = URL.createObjectURL(file);
  });
}
// A handoff chain (Phase 2D): indent -> ... -> payment, or no-dues -> ... -> society.
// Derived on the server from the records themselves, so it always matches the data.
function handoffChainHtml(chain, title) {
  if (!chain || !Array.isArray(chain.steps) || !chain.steps.length) return '';
  const pct = chain.total ? Math.round((chain.done * 100) / chain.total) : 0;
  const rows = chain.steps.map((s) => `<div style="display:flex;gap:10px;align-items:flex-start;padding:5px 0">
      <span style="flex:0 0 18px;text-align:center;font-weight:700;color:${s.done ? '#16a34a' : '#9ca3af'}">${s.done ? '&#10003;' : '&#9675;'}</span>
      <span style="flex:1"><b style="${s.done ? '' : 'color:#6b7280'}">${esc(s.label)}</b><br><span class="muted" style="font-size:.82rem">${esc(s.owner)}${s.detail ? ' - ' + esc(s.detail) : ''}</span></span>
    </div>`).join('');
  return `<h3>${esc(title || 'Handoff')} <span class="muted" style="font-size:.85rem;font-weight:400">${chain.done} of ${chain.total} done</span></h3>
    <div style="height:8px;background:#e5e7eb;border-radius:999px;overflow:hidden;margin:6px 0 10px"><div style="height:100%;width:${pct}%;background:${pct === 100 ? '#16a34a' : '#f59e0b'}"></div></div>
    <div class="card" style="padding:4px 12px">${rows}</div>`;
}
