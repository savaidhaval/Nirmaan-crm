// pages49.js — the floating "Ask me anything" button on every screen (Dhaval, Dec 2026). Loaded last.
// The AI assistant no longer sits in the side menu or the More screen; the button opens it as a panel over the current screen.

(function () {
  // Take "AI assistant" out of every menu (side menu, More screen, Welcome groups).
  const _items49 = sidebarItems;
  sidebarItems = function (role) {
    return _items49(role).map(([g, items]) => [g, items.filter((i) => i.route !== 'ai')]).filter(([g, items]) => items.length || !g);
  };

  const css = document.createElement('style');
  css.textContent = `
  .ai-fab { position: fixed; right: 16px; bottom: calc(84px + env(safe-area-inset-bottom)); z-index: 90; min-height: 56px; padding: 0 20px 0 16px; border: 0; border-radius: 28px;
    display: flex; align-items: center; gap: 8px; background: var(--brand); color: #fff; font-size: 18px; font-weight: 700; box-shadow: 0 6px 20px rgba(0,0,0,.25); cursor: pointer; }
  .ai-fab svg { width: 24px; height: 24px; }
  .ai-fab[hidden], .ai-sheet[hidden] { display: none; }
  .ai-sheet { position: fixed; inset: 0; z-index: 200; background: rgba(0,0,0,.35); display: flex; justify-content: flex-end; align-items: flex-end; }
  .ai-sheet .ai-panel { background: var(--surface, #fff); width: 100%; max-height: 88vh; overflow-y: auto; border-radius: 18px 18px 0 0; padding: 16px 16px calc(20px + env(safe-area-inset-bottom)); font-size: 18px; }
  .ai-panel header { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 6px; }
  .ai-panel header h2 { margin: 0; font-size: 1.3rem; }
  .ai-panel .ai-close { min-width: 48px; min-height: 48px; border: 0; background: transparent; font-size: 28px; cursor: pointer; color: inherit; }
  @media (min-width: 900px) {
    .ai-fab { bottom: 24px; right: 24px; }
    .ai-sheet { align-items: stretch; }
    .ai-sheet .ai-panel { width: 440px; max-height: none; height: 100%; border-radius: 0; }
  }
  body.guest .ai-fab { display: none !important; }
  body.has-ai-fab .main { padding-bottom: 170px; }`;
  document.head.appendChild(css);

  let st = null;          // the last GET /api/ai/status, or false when this role has no AI
  let fab = null, sheet = null;

  const close = () => { if (sheet) sheet.hidden = true; if (fab) fab.focus(); };
  const open = async () => {
    if (!sheet) {
      sheet = document.createElement('div'); sheet.className = 'ai-sheet'; sheet.hidden = true;
      sheet.innerHTML = '<div class="ai-panel" role="dialog" aria-modal="true" aria-label="Ask me anything"><header><h2>Ask me anything</h2><button class="ai-close" aria-label="Close">×</button></header><div class="ai-box"></div></div>';
      document.body.appendChild(sheet);
      sheet.querySelector('.ai-close').onclick = close;
      sheet.onclick = (e) => { if (e.target === sheet) close(); };
      document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && sheet && !sheet.hidden) close(); });
    }
    const box = sheet.querySelector('.ai-box'); box.innerHTML = '<p class="muted">Loading…</p>'; sheet.hidden = false;
    try { st = (await api('/api/ai/status')).data; await aiAskPanel(box, st, close); const q = box.querySelector('[data-ai="q"]'); if (q && window.innerWidth >= 900) q.focus(); }
    catch (e) { box.innerHTML = `<div class="error">${esc(e.message)}</div>`; }
  };

  const paint = async () => {
    if (!currentUser || document.body.classList.contains('guest')) { if (fab) fab.hidden = true; return; }
    if (st === null) {
      st = undefined;     // asking now
      try { st = (await api('/api/ai/status')).data; } catch (e) { st = false; }   // a role without AI (e.g. HR) gets 403: no button
    }
    if (!fab) {
      fab = document.createElement('button'); fab.className = 'ai-fab'; fab.type = 'button'; fab.setAttribute('aria-label', 'Ask me anything');
      fab.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg><span>Ask me anything</span>';
      fab.onclick = open; document.body.appendChild(fab);
    }
    const ownerCanSwitchOn = st && !st.enabled && currentUser.role === 'owner';
    fab.hidden = !st || (!st.enabled && !ownerCanSwitchOn) || currentPage === 'ai' || !scopeProject;   // answers are for one project: open a project first
    document.body.classList.toggle('has-ai-fab', !fab.hidden);
  };

  const _render49 = renderApp;
  renderApp = function () { _render49.apply(this, arguments); paint(); };
  // A new login (another person on the same phone) asks again.
  const _logout49 = typeof logout === 'function' ? logout : null;
  if (_logout49) logout = async function () { st = null; if (fab) fab.hidden = true; document.body.classList.remove('has-ai-fab'); if (sheet) sheet.hidden = true; return _logout49.apply(this, arguments); };
})();
