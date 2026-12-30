// access.js: makes every screen easier to use, with a thumb, a keyboard or a screen reader. Loaded near the end; adds no data.
// 1. Back (the phone's Back button, or Alt+Left): goes to the screen you came from, at the place you had scrolled to.
//    With a dialog open, Back closes the dialog. Refreshing the page keeps you on the same screen.
// 2. "Try again" on anything that failed to load because of the signal or the server. It also tries by itself when the signal returns.
// 3. Dialogs: Escape closes, Tab stays inside, and the keyboard returns to the button that opened them.
// 4. Cards you can tap can also be reached with Tab and opened with Enter. Boxes are tied to their labels for screen readers.
(function () {
  const main = document.getElementById('app-main'); if (!main) return;

  // ---- 1. Back, and the place on the screen ----
  const SCROLLS = 'nirmaan.scrolls';
  let scrolls; try { scrolls = JSON.parse(sessionStorage.getItem(SCROLLS) || '{}'); } catch (e) { scrolls = {}; }
  const place = () => ({ route: currentPage, project: Number(scopeProject) || 0 });
  const here = () => (history.state && history.state.nirmaan ? history.state : null);
  let returning = false, firstDraw = true, stopReturn = null;
  try { history.scrollRestoration = 'manual'; } catch (e) { /* old browser */ }

  let scrollTimer = null;
  window.addEventListener('scroll', () => {
    if (scrollTimer) return;
    scrollTimer = setTimeout(() => {
      scrollTimer = null; const s = here(); if (!s || stopReturn || !currentUser || s.route !== currentPage) return;
      scrolls[s.id] = Math.round(window.scrollY);
      const ids = Object.keys(scrolls); if (ids.length > 60) delete scrolls[ids[0]];
      try { sessionStorage.setItem(SCROLLS, JSON.stringify(scrolls)); } catch (e) { /* storage blocked: Back opens at the top */ }
    }, 150);
  }, { passive: true });

  // The lists of a screen arrive a moment after it opens, so keep moving down until the old place exists (3 seconds at most).
  // Any touch, wheel or key means the person has taken over.
  function returnTo(y) {
    if (stopReturn) stopReturn(); if (!y) return;
    const end = Date.now() + 3000; let going = true;
    const stop = () => { going = false; stopReturn = null; ['wheel', 'touchstart', 'keydown', 'pointerdown'].forEach((n) => window.removeEventListener(n, stop)); };
    ['wheel', 'touchstart', 'keydown', 'pointerdown'].forEach((n) => window.addEventListener(n, stop, { passive: true }));
    stopReturn = stop;
    const step = () => {
      if (!going) return;
      const max = document.documentElement.scrollHeight - innerHeight;
      if (Math.abs(scrollY - Math.min(y, max)) > 2) window.scrollTo({ top: Math.min(y, max), behavior: 'instant' });
      if (max >= y || Date.now() > end) { stop(); return; }
      setTimeout(step, 60);
    };
    step();
  }

  const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const _renderAppA11y = renderApp;
  renderApp = function () { // eslint-disable-line no-global-assign
    if (!currentUser) return _renderAppA11y.apply(this, arguments);
    const s = here(); let back = 0;
    if (firstDraw) {
      firstDraw = false;   // the page was refreshed: open the screen that was open, if this person has it
      if (s && s.user === currentUser.id && s.project === place().project && currentPage === 'home' && !location.hash) {
        let mine = false; try { mine = !!PAGES[s.route] && sidebarItems(currentUser.role).some((g) => g[1].some((i) => i.route === s.route || areaRouteOf(g[0]) === s.route)); } catch (e) { /* stay on home */ }
        if (mine) { currentPage = s.route; back = scrolls[s.id] || 0; }
      }
    }
    const res = _renderAppA11y.apply(this, arguments);
    const now = place(); const t = here();   // read after drawing: drawing can move a new sign-in to the project list
    const entry = { nirmaan: true, id: t ? t.id : newId(), user: currentUser.id, ...now };
    try {
      if (!t || t.user !== currentUser.id || returning) history.replaceState(entry, '');
      else if (t.route !== now.route || t.project !== now.project) history.pushState({ ...entry, id: newId() }, '');
      else if (again) back = scrolls[t.id] || 0;   // Try again: same screen, same place
    } catch (e) { /* history blocked: Back leaves the CRM, as before */ }
    if (stopReturn) stopReturn();
    if (back) returnTo(back);
    afterDraw();
    return res;
  };

  window.addEventListener('popstate', (e) => {
    const s = e.state; if (!currentUser || !s || !s.nirmaan) return;
    const ov = topDialog();
    if (ov) {   // Back closes the dialog and leaves the screen alone
      const id = newId(); scrolls[id] = scrollY;
      try { history.pushState({ nirmaan: true, id, user: currentUser.id, ...place() }, ''); } catch (err) { /* ignore */ }
      closeDialog(ov, false); return;
    }
    if (s.user !== currentUser.id) return;
    returning = true;
    try {
      if (s.project !== place().project) { setScopeProject(s.project); currentPage = ''; }
      if (s.route === currentPage) renderApp(); else navigate(s.route);
    } finally { returning = false; }
    returnTo(scrolls[s.id] || 0);
  });

  const _logoutA11y = logout;
  logout = async function () { // eslint-disable-line no-global-assign
    scrolls = {}; firstDraw = false; try { sessionStorage.removeItem(SCROLLS); history.replaceState(null, ''); } catch (e) { /* ignore */ }
    return _logoutA11y.apply(this, arguments);
  };

  // ---- 2. Try again ----
  // Only for failures that a second try can fix: no signal, too busy, or a server fault. "You may not see this" gets no button.
  const canRetry = (e) => e && (e instanceof TypeError || !e.status || e.status === 408 || e.status === 429 || e.status >= 500);
  const QUIET = /^\/api\/(notifications|auth|me|public|brands|health|push)(\/|\?|$)/;   // background reads: nothing on the screen is missing
  let again = false;
  function tryAgain() { const y = scrollY; again = true; try { const s = here(); if (s) scrolls[s.id] = y; renderApp(); } finally { again = false; } }
  window.tryAgain = tryAgain;
  function retryButton() {
    const b = document.createElement('button'); b.type = 'button'; b.className = 'btn small retry-btn'; b.textContent = 'Try again'; b.onclick = tryAgain; return b;
  }
  function offerRetry(message, page, scope) {
    if (page !== currentPage || scope !== scopeProject || !currentUser || main.querySelector('.retry-btn')) return;
    const box = [...main.querySelectorAll('.error')].find((x) => x.style.display !== 'none' && !x.closest('form'));
    if (box) {
      box.setAttribute('role', 'alert'); if (/failed to fetch|networkerror|load failed/i.test(box.textContent)) box.textContent = 'No internet right now. Nothing is lost.';
      box.append(document.createTextNode(' '), retryButton()); return;
    }
    const bar = document.createElement('div'); bar.className = 'error retry-bar'; bar.setAttribute('role', 'alert');
    bar.append(document.createTextNode(message + ' '), retryButton()); main.prepend(bar);
  }
  const _apiA11y = api;
  api = async function (path, options = {}) { // eslint-disable-line no-global-assign
    const page = currentPage, scope = scopeProject;
    try { return await _apiA11y(path, options); } catch (e) {
      if ((!options.method || options.method.toUpperCase() === 'GET') && !QUIET.test(path) && canRetry(e)) {
        const text = e instanceof TypeError ? 'No internet right now, so part of this screen is missing.' : 'Part of this screen could not load.';
        setTimeout(() => offerRetry(text, page, scope), 400);   // after the screen has shown its own message
      }
      throw e;
    }
  };
  window.addEventListener('online', () => setTimeout(() => { if (main.querySelector('.retry-btn') && !topDialog()) tryAgain(); }, 1000));

  // ---- 3. Dialogs ----
  const topDialog = () => [...document.querySelectorAll('.modal-overlay')].pop() || null;
  const CLOSE = /^(cancel|close|done|not now|later|back|×|✕|x)$/i;
  const visible = (x) => x.offsetParent !== null || x.getClientRects().length > 0;
  const stops = (box) => [...box.querySelectorAll('a[href],button,input,select,textarea,summary,[tabindex="0"]')].filter((x) => !x.disabled && x.type !== 'hidden' && visible(x));
  const typedIn = (ov) => [...ov.querySelectorAll('input,textarea')].some((x) => (x.type === 'checkbox' || x.type === 'radio' ? x.checked !== x.defaultChecked : x.type === 'file' ? x.files.length : x.value !== x.defaultValue));
  let warnedFor = null, warnedAt = 0;
  function closeDialog(ov, fromKey) {
    if (ov.querySelector('.tempbox')) { toast('Copy the password first, then press Done.'); return; }   // shown only once
    if (typedIn(ov) && !(warnedFor === ov && Date.now() - warnedAt < 4000)) {
      warnedFor = ov; warnedAt = Date.now(); toast(`Not saved yet. ${fromKey ? 'Press Escape' : 'Go back'} again to close without saving.`, 4000); return;
    }
    const b = [...ov.querySelectorAll('button')].reverse().find((x) => CLOSE.test((x.textContent || '').trim()) || /^close$/i.test(x.getAttribute('aria-label') || ''));
    if (b) b.click();
  }
  let count = 0, lastFocus = null;
  document.addEventListener('focusin', (e) => { if (!e.target.closest('.modal-overlay')) lastFocus = e.target; });
  function dressDialog(ov) {
    const box = ov.querySelector('.modal') || ov.firstElementChild; if (!box) return;
    ov.__opener = lastFocus;
    if (!box.hasAttribute('role')) box.setAttribute('role', 'dialog');
    box.setAttribute('aria-modal', 'true');
    const h = box.querySelector('h1,h2'); if (h && !box.hasAttribute('aria-label')) { if (!h.id) h.id = 'dlg-title-' + (++count); box.setAttribute('aria-labelledby', h.id); }
    if (!box.hasAttribute('tabindex')) box.tabIndex = -1;
    if (!ov.contains(document.activeElement)) box.focus({ preventScroll: true });
  }
  new MutationObserver((changes) => {
    for (const c of changes) {
      for (const n of c.addedNodes) if (n.nodeType === 1 && n.classList.contains('modal-overlay')) dressDialog(n);
      for (const n of c.removedNodes) {
        if (n.nodeType !== 1 || !n.classList.contains('modal-overlay')) continue;
        const next = topDialog(); const to = next ? next.querySelector('.modal') : n.__opener;
        if (to && to.isConnected && (document.activeElement === document.body || !document.activeElement)) to.focus({ preventScroll: true });
      }
    }
  }).observe(document.body, { childList: true });
  // On the window and first in line, so one press closes only the top dialog.
  window.addEventListener('keydown', (e) => {
    const ov = topDialog();
    if (e.key === 'Escape') {
      if (ov) { e.preventDefault(); e.stopImmediatePropagation(); closeDialog(ov, true); return; }
      const menu = document.getElementById('user-menu'); if (menu && menu.style.display === 'block') { menu.style.display = 'none'; document.getElementById('btn-user-menu').focus(); }
      return;
    }
    if (e.key === 'Tab' && ov) {
      const list = stops(ov); if (!list.length) { e.preventDefault(); return; }
      const first = list[0], last = list[list.length - 1], at = document.activeElement;
      if (!ov.contains(at) || (e.shiftKey && (at === first || at === ov.querySelector('.modal')))) { e.preventDefault(); (e.shiftKey ? last : first).focus(); }
      else if (!e.shiftKey && at === last) { e.preventDefault(); first.focus(); }
      return;
    }
    if ((e.key === 'Enter' || e.key === ' ') && e.target.dataset && e.target.dataset.tap !== undefined) { e.preventDefault(); e.target.click(); }
  }, true);

  // ---- 4. Names, and cards that can be tapped ----
  const TAP = '.card.clickable, .dashboard-tile[data-go], [data-soc], div.menu-item';
  function dress(root) {
    for (const x of root.querySelectorAll(TAP)) {
      if (x.dataset.tap !== undefined) continue; x.dataset.tap = ''; x.tabIndex = 0;
      if (!x.querySelector('a,button,input,select,textarea') && !x.hasAttribute('role')) x.setAttribute('role', 'button');
    }
    for (const f of root.querySelectorAll('.field')) {
      const l = f.querySelector('label'); if (!l || l.htmlFor || l.querySelector('input,select,textarea')) continue;
      const x = f.querySelector('input:not([type=hidden]),select,textarea'); if (!x || x.hasAttribute('aria-label')) continue;
      if (!x.id) x.id = 'fld-' + (++count); l.htmlFor = x.id;
    }
    for (const x of root.querySelectorAll('input:not([type=hidden]),select,textarea')) {
      if ((x.labels && x.labels.length) || x.hasAttribute('aria-label') || x.hasAttribute('aria-labelledby') || x.title) continue;
      const th = x.closest('td') && x.closest('table').querySelectorAll('thead th')[x.closest('td').cellIndex];
      const near = x.previousElementSibling && /^(B|LABEL|SPAN|H3|P)$/.test(x.previousElementSibling.tagName) ? x.previousElementSibling : null;
      const name = (th && th.textContent.trim()) || (near && near.textContent.trim()) || x.placeholder || (x.tagName === 'SELECT' ? (/proj|-p$/.test(x.id) ? 'Project' : (x.options[0] || {}).text) : '');
      if (name) x.setAttribute('aria-label', name.slice(0, 80));
    }
    for (const x of root.querySelectorAll('.tbl')) if (x.scrollWidth > x.clientWidth && !x.hasAttribute('tabindex')) { x.tabIndex = 0; x.setAttribute('role', 'region'); x.setAttribute('aria-label', 'Table, scrolls sideways'); }
    for (const x of root.querySelectorAll('.error:not([role])')) x.setAttribute('role', 'alert');
  }
  let dressing = false;
  const later = () => { if (dressing) return; dressing = true; requestAnimationFrame(() => { dressing = false; try { dress(document); } catch (e) { /* never block a screen */ } }); };
  new MutationObserver(later).observe(document.body, { childList: true, subtree: true });

  let byKeyboard = false;
  document.addEventListener('keydown', () => { byKeyboard = true; }, true);
  document.addEventListener('pointerdown', () => { byKeyboard = false; }, true);
  function afterDraw() {
    document.querySelectorAll('.side-link,.nav-item,.sub-link').forEach((a) => { if (a.classList.contains('active')) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
    if (byKeyboard && !topDialog()) main.focus({ preventScroll: true });   // the next Tab starts in the new screen, and it is read out
  }
  const skip = document.getElementById('skip-link'); if (skip) skip.onclick = (e) => { e.preventDefault(); main.focus(); };
  const menuBtn = document.getElementById('btn-user-menu'), menu = document.getElementById('user-menu');
  if (menuBtn && menu) new MutationObserver(() => menuBtn.setAttribute('aria-expanded', String(menu.style.display === 'block'))).observe(menu, { attributes: true, attributeFilter: ['style'] });
})();
