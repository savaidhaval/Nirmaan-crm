// guard.js: when a screen breaks, the person sees a plain sentence and a way on, never a blank page. Loaded after every screen; only oneproject.js comes later.
// 1. A screen that cannot be drawn is replaced by a card with "Try again" and "Go to Home". The menu keeps working.
// 2. A fault while a screen is filling itself shows a bar with "Try again".
// 3. A refused or failed press that no screen caught is shown as a short message.
// 4. Each fault is reported once to the CRM (Storage, System check), without anything that was typed or shown.
(function () {
  const main = document.getElementById('app-main'); if (!main) return;
  let openedAt = Date.now(); const told = new Set();

  function report(e) {
    const message = String((e && e.message) || e || 'Unknown fault'); const key = currentPage + message;
    if (!currentUser || !navigator.onLine || told.has(key) || told.size >= 10) return; told.add(key);
    const where = (String((e && e.stack) || '').match(/([a-z0-9_-]+\.js)[^:]*:(\d+)/i) || []).slice(1).join(':');
    fetch('/api/system/screen-error', { method: 'POST', credentials: 'include', headers: { 'X-NirmaanCRM': '1', 'Content-Type': 'application/json' }, body: JSON.stringify({ screen: currentPage, message, where }) }).catch(() => {});
  }
  const button = (text, primary, press) => { const b = document.createElement('button'); b.type = 'button'; b.className = 'btn' + (primary ? ' btn-primary' : ''); b.textContent = text; b.onclick = press; return b; };

  function broken() {
    const card = document.createElement('div'); card.className = 'card guard-card'; card.setAttribute('role', 'alert');
    const h = document.createElement('h2'); h.textContent = 'This screen could not open';
    const p = document.createElement('p'); p.textContent = 'Your saved work is safe. Try again, or carry on with another screen. The Owner can see this fault on the Storage screen.';
    const row = document.createElement('div'); row.className = 'row-btns';
    row.append(button('Try again', true, () => window.tryAgain()));
    if (currentPage !== 'home') row.append(button('Go to Home', false, () => navigate('home')));
    card.append(h, p, row); main.replaceChildren(card);
  }

  const _renderAppGuard = renderApp;
  renderApp = function () { // eslint-disable-line no-global-assign
    openedAt = Date.now();
    try { return _renderAppGuard.apply(this, arguments); } catch (e) {
      if (!currentUser) throw e;   // the sign-in page has its own messages
      console.error('screen fault', currentPage, e); broken(); report(e); return undefined;
    }
  };

  const fromServer = (e) => e && (e.status || e.data);
  const noSignal = (e) => e instanceof TypeError && /fetch|network|load failed/i.test(e.message);
  const leftEarly = (e) => e instanceof TypeError && /null|undefined is not an object/i.test(e.message) && Date.now() - openedAt < 15000;
  function loose(e, ev) {
    if (!currentUser || !e) return;
    if (noSignal(e)) return;                               // access.js and the offline bar already say so
    if (fromServer(e)) { if (e.status !== 401) toast(e.message, 5000); if (ev) ev.preventDefault(); return; }
    if (e.name === 'AbortError') return;
    // A list that arrives after the person has gone to another screen has nowhere to go. That is not a fault.
    if (leftEarly(e) && !main.querySelector('.skeleton') && !/^\s*(loading|please wait)/i.test(main.textContent)) { if (ev) ev.preventDefault(); return; }
    report(e);
    if (main.querySelector('.guard-card, .guard-bar, .retry-btn')) return;
    const bar = document.createElement('div'); bar.className = 'error guard-bar'; bar.setAttribute('role', 'alert');
    bar.append(document.createTextNode('Something on this screen did not work. Your saved work is safe. '), button('Try again', false, () => window.tryAgain())); main.prepend(bar);
  }
  window.addEventListener('unhandledrejection', (ev) => loose(ev.reason, ev));
  window.addEventListener('error', (ev) => { if (ev.error) loose(ev.error, null); });

  // ---- System check, on the Owner's Storage screen ----
  const when = (t) => (t ? new Date(/Z$/.test(t) ? t : t.replace(' ', 'T') + 'Z').toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : 'not yet');
  const late = (t, hours) => t && Date.now() - Date.parse(t) > hours * 3600000;
  async function systemCheck() {
    const card = document.createElement('div'); card.className = 'card'; card.id = 'sys-card'; card.style.maxWidth = '640px'; card.innerHTML = '<h2>System check</h2><p class="muted">Checking...</p>'; main.append(card);
    try {
      const d = (await api('/api/system/check', { fresh: true })).data;
      const b = d.backup, line = (name, good, text) => `<p>${chip(good ? 'OK' : 'Look here', good ? 'good' : 'bad')} <b>${name}</b><br><span class="muted">${esc(text)}</span></p>`;
      card.innerHTML = `<h2>System check</h2>
        ${line('Hourly jobs', !late(d.hourly_at, 3), d.hourly_at ? `Last run ${when(d.hourly_at)}` : 'Not run yet')}
        ${line('Night backup', !b || b.status !== 'failed', b ? (b.status === 'failed' ? `Failed ${when(b.at)}: ${b.note || ''}` : `${b.status === 'ok' ? 'Saved' : 'Being saved'} ${when(b.at)}`) : 'Not run yet')}
        ${line('Faults', !d.faults.length, d.faults.length ? `${d.faults.length} waiting` : 'None')}
        ${d.faults.map((f) => `<div class="card"><b>${esc(f.kind === 'screen' ? 'Screen ' + f.label.split(':')[0] : f.label)}</b><p class="muted">${esc(f.error || '')}<br>${f.times} time${f.times > 1 ? 's' : ''}, last ${esc(when(f.last_at))}</p>
          <div class="row-btns">${f.can_run ? `<button class="btn" data-sys="faults/${f.id}/run">Run again</button>` : ''}<button class="btn" data-sys="faults/${f.id}/solve">Close</button></div></div>`).join('')}
        ${line('Emails not sent', !d.emails.length, d.emails.length ? `${d.emails.length} given up after 3 tries` : 'None')}
        ${d.emails.map((m) => `<div class="card"><b>${esc(m.subject)}</b><p class="muted">To ${esc(m.to_email)}, ${esc(when(m.created_at))}<br>${esc(m.error || '')}</p>${m.can_send ? `<div class="row-btns"><button class="btn" data-sys="emails/${m.id}/send">Send again</button></div>` : ''}</div>`).join('')}`;
      card.querySelectorAll('[data-sys]').forEach((x) => { x.onclick = async () => { if (await act(api('/api/system/' + x.dataset.sys, { method: 'POST' }), 'Done')) { card.remove(); systemCheck(); } }; });
    } catch (e) { card.innerHTML = `<h2>System check</h2><div class="error">${esc(e.message)}</div>`; }
  }
  const _storage = PAGES.storage;
  PAGES.storage = function (m) { _storage(m); if (currentUser.role === 'owner') systemCheck(); };
})();
