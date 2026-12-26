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

// ---------- Speed: ask once, never twice ----------
// 1. Two parts of a screen that ask for the same thing at the same moment share one request.
// 2. An answer is reused for a few seconds, so opening a screen never downloads the same list twice.
// 3. After that the server is asked "has this changed?" and sends the list again only when it has (ETag, 304).
// All of it lives in this tab's memory only, and every save clears it, so a screen never shows figures from before a save.
const READ_FRESH_MS = 3000;
const READ_FRESH_LONGER = [[/^\/api\/auth\/me$/, 60000], [/^\/api\/me\/quote$/, 600000]];
const READ_KEEP = 60;                 // answers remembered
const READ_KEEP_CHARS = 300000;       // a bigger answer is not remembered
const readCache = new Map();          // path -> { text, etag, at, epoch }
const readsInFlight = new Map();      // path -> promise of the answer's text
const writesInFlight = new Map();     // same save pressed twice -> the one request already on its way
const unconfirmed = new Map();        // a save whose reply never came -> its key, so the next try is recognised by the server
let readEpoch = 0;                    // goes up with every save: older answers are then checked again, never trusted

function forgetReads(all) { readEpoch++; readsInFlight.clear(); if (all) readCache.clear(); }

async function errorFrom(res) {
  let data;
  try { data = await res.json(); } catch (e) { data = null; }
  const err = new Error(data && data.error ? data.error : (data ? `Request failed (${res.status})` : res.statusText || 'Request failed'));
  err.data = data; err.status = res.status;
  return err;
}

// The server is busy or restarting (429, 502, 503, 504): a read is tried twice more by itself, after a short and partly random
// wait, so many phones do not all come back in the same second. If the server asks for more than 5 seconds, the person is told.
const BUSY = [429, 502, 503, 504];
async function fetchRead(url, init) {
  for (let n = 0; ; n++) {
    const res = await fetch(url, init);
    const asked = Number(res.headers.get('Retry-After')) || 0;
    if (!BUSY.includes(res.status) || n >= 2 || asked > 5) return res;
    await new Promise((r) => setTimeout(r, Math.max(asked * 1000, 500 * 2 ** n) * (1 + Math.random() * 0.5)));
  }
}

async function readOnce(path, options, headers) {
  const plain = !options.fresh && !options.signal && !options.headers;
  const hit = readCache.get(path);
  if (plain) {
    const rule = READ_FRESH_LONGER.find(([re]) => re.test(path));
    if (hit && hit.epoch === readEpoch && Date.now() - hit.at < (rule ? rule[1] : READ_FRESH_MS)) return JSON.parse(hit.text);
    if (readsInFlight.has(path)) return JSON.parse(await readsInFlight.get(path));
  }
  const epoch = readEpoch;
  const go = (async () => {
    if (hit && hit.etag) headers['If-None-Match'] = hit.etag;
    const { fresh, ...rest } = options; void fresh;
    const res = await fetchRead(API_BASE + path, { ...rest, headers, credentials: 'include' });
    let text, etag;
    if (res.status === 304 && hit) { text = hit.text; etag = hit.etag; }
    else {
      if (!res.ok) { readCache.delete(path); if (res.status === 401) forgetReads(true); throw await errorFrom(res); }
      text = await res.text(); etag = res.headers.get('ETag');
      try { JSON.parse(text); } catch (e) { throw new Error(res.statusText || 'Request failed'); }
    }
    readCache.delete(path);
    if (text.length <= READ_KEEP_CHARS) readCache.set(path, { text, etag, at: Date.now(), epoch });
    while (readCache.size > READ_KEEP) readCache.delete(readCache.keys().next().value);
    return text;
  })();
  if (plain) readsInFlight.set(path, go);
  try { return JSON.parse(await go); } finally { if (readsInFlight.get(path) === go) readsInFlight.delete(path); }
}

// What a save is about, ignoring the random id some screens add on every press.
function saveMark(method, path, body) {
  if (typeof body !== 'string') return body === undefined ? `${method} ${path}` : null;   // files are never matched
  try { const b = JSON.parse(body); if (b && typeof b === 'object') delete b.client_uuid; return `${method} ${path} ${JSON.stringify(b)}`; } catch (e) { return `${method} ${path} ${body}`; }
}

async function saveOnceOnly(method, path, options, headers, body) {
  const mark = saveMark(method, path, body);
  if (mark && writesInFlight.has(mark)) return JSON.parse(await writesInFlight.get(mark));   // second press while the first is still saving
  if (mark && method === 'POST' && !headers['Idempotency-Key']) {
    const old = unconfirmed.get(mark);
    headers['Idempotency-Key'] = old && Date.now() - old.at < 600000 ? old.key : crypto.randomUUID();
  }
  const go = (async () => {
    const free = holdButton();
    forgetReads();
    try {
      let res;
      try { res = await fetch(API_BASE + path, { ...options, body, headers, credentials: 'include' }); }
      catch (e) { if (mark && headers['Idempotency-Key']) unconfirmed.set(mark, { key: headers['Idempotency-Key'], at: Date.now() }); throw e; }
      // 502 and above: the connection or the server gave up half-way, so it may or may not have been saved. Same key next time.
      if (mark && res.status >= 502 && headers['Idempotency-Key']) unconfirmed.set(mark, { key: headers['Idempotency-Key'], at: Date.now() });
      else if (mark) unconfirmed.delete(mark);
      if (!res.ok) throw await errorFrom(res);
      const text = await res.text();
      try { JSON.parse(text); } catch (e) { throw new Error(res.statusText || 'Request failed'); }
      return text;
    } finally { forgetReads(/^\/api\/auth\//.test(path)); free(); }
  })();
  if (mark) writesInFlight.set(mark, go);
  try { return JSON.parse(await go); } finally { if (mark && writesInFlight.get(mark) === go) writesInFlight.delete(mark); }
}

// The button that was just pressed cannot be pressed again until its save has finished.
let pressed = null;
if (typeof document !== 'undefined') {
  document.addEventListener('click', (e) => {
    const b = e.target && e.target.closest ? e.target.closest('button') : null;
    if (b && b.getAttribute('aria-busy') === 'true') { e.preventDefault(); e.stopImmediatePropagation(); return; }
    pressed = b ? { b, at: Date.now() } : null;
  }, true);
}
function holdButton() {
  const p = pressed; if (!p || Date.now() - p.at > 1000 || !p.b.isConnected) return () => {};
  p.b.setAttribute('aria-busy', 'true');
  return () => p.b.removeAttribute('aria-busy');
}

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
  return isGet ? readOnce(path, options, headers) : saveOnceOnly(options.method.toUpperCase(), path, options, headers, body);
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
      <span style="flex:1"><b style="${s.done ? '' : 'color:var(--muted)'}">${esc(s.label)}</b><br><span class="muted" style="font-size:.82rem">${esc(s.owner)}${s.detail ? ' - ' + esc(s.detail) : ''}</span></span>
    </div>`).join('');
  return `<h3>${esc(title || 'Handoff')} <span class="muted" style="font-size:.85rem;font-weight:400">${chain.done} of ${chain.total} done</span></h3>
    <div style="height:8px;background:var(--neutral-bg);border-radius:999px;overflow:hidden;margin:6px 0 10px"><div style="height:100%;width:${pct}%;background:${pct === 100 ? '#16a34a' : '#f59e0b'}"></div></div>
    <div class="card" style="padding:4px 12px">${rows}</div>`;
}
