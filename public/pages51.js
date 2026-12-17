// pages51.js: multi-company phase 3, the project picker as the home screen.
// - Welcome page: company name, last-opened projects first, a search box once there are more than 6 projects,
//   a few figures on every project card (units sold, overdue dues, last site report) from GET /api/projects/cards.
// - Someone on exactly one project (not the Owner) goes straight into it after signing in.
// - The project chip in the top bar opens a quick switcher instead of going back to the Welcome page.
(function () {
  const RECENT_KEY = 'nirmaan.recentProjects';
  const recent51 = () => { try { return (JSON.parse(localStorage.getItem(RECENT_KEY) || '[]') || []).map(Number).filter(Boolean); } catch (e) { return []; } };
  const _setScope51 = setScopeProject;
  setScopeProject = function (id) {
    _setScope51(id);
    const n = Number(id) || 0;
    if (n) { try { localStorage.setItem(RECENT_KEY, JSON.stringify([n, ...recent51().filter((x) => x !== n)].slice(0, 8))); } catch (e) { /* storage blocked */ } }
  };
  const _logout51 = logout;
  logout = async function () { try { sessionStorage.removeItem('nirmaan.autoopened'); } catch (e) { /* ignore */ } return _logout51.apply(this, arguments); };

  const shortMoney51 = (paise) => {
    const r = Number(paise || 0) / 100;
    if (r >= 1e7) return '₹' + (r / 1e7).toFixed(r >= 1e8 ? 0 : 1) + ' Cr';
    if (r >= 1e5) return '₹' + (r / 1e5).toFixed(r >= 1e6 ? 0 : 1) + ' L';
    return moneyP(paise).replace(/\.00$/, '');
  };
  const dayLabel51 = (d) => { try { return new Date(d + 'T00:00:00Z').toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' }); } catch (e) { return d; } };
  function figuresHtml51(c) {
    if (!c) return '';
    const bits = [];
    if (c.units) bits.push(`${c.sold || 0} of ${c.units} units sold`);
    if (c.overdue_count) bits.push(`<span class="proj-fig-bad">${c.overdue_count} overdue (${esc(shortMoney51(c.overdue_paise))})</span>`);
    if (c.last_dpr) bits.push(`last site report ${esc(dayLabel51(c.last_dpr))}`);
    return bits.length ? `<p class="proj-figs">${bits.join(' · ')}</p>` : '';
  }

  async function enhanceWelcome51(main) {
    if (!main || !main.isConnected || scopeProject) return;
    const help = main.querySelector('p.help');
    const co = window.COMPANY && window.COMPANY.name;
    if (help && co && !help.dataset.co) { help.dataset.co = '1'; help.textContent = `${co} · ${help.textContent}`; }
    const cards = [...main.querySelectorAll('.proj-card[data-pick]')];
    if (!cards.length) return;
    const grid = cards[0].parentElement;
    // one project and not the Owner: open it straight away, once per sign-in
    if (cards.length === 1 && currentUser && currentUser.role !== 'owner') {
      let done = true; try { done = !!sessionStorage.getItem('nirmaan.autoopened'); sessionStorage.setItem('nirmaan.autoopened', '1'); } catch (e) { /* storage blocked: stay */ }
      if (!done) { setScopeProject(cards[0].dataset.pick); navigate('home'); return; }
    }
    // last opened first
    const rec = recent51();
    const byId = Object.fromEntries(cards.map((c) => [Number(c.dataset.pick), c]));
    rec.slice().reverse().forEach((id) => { if (byId[id]) grid.insertBefore(byId[id], grid.firstChild); });
    const first = byId[rec.find((id) => byId[id])];
    if (first && !first.querySelector('.proj-last')) first.querySelector('b').insertAdjacentHTML('afterend', ' <span class="chip info proj-last">Last opened</span>');
    // search once the list is long
    if (cards.length > 6 && !$('proj-search')) {
      grid.insertAdjacentHTML('beforebegin', '<div class="field"><label for="proj-search">Find a project</label><input type="search" id="proj-search" placeholder="Type a name or code" autocomplete="off"></div><p class="muted" id="proj-none" hidden>No project matches.</p>');
      const box = $('proj-search');
      box.oninput = () => {
        const q = box.value.trim().toLowerCase(); let shown = 0;
        cards.forEach((c) => { const hit = !q || c.textContent.toLowerCase().includes(q); c.style.display = hit ? "" : "none"; if (hit) shown++; });
        $('proj-none').hidden = shown > 0;
      };
    }
    // figures
    try {
      const data = (await api('/api/projects/cards')).data.cards || {};
      cards.forEach((c) => {
        if (c.querySelector('.proj-figs')) return;
        const html = figuresHtml51(data[c.dataset.pick]);
        const btn = c.querySelector('.btn'); if (html && btn) btn.insertAdjacentHTML('beforebegin', html);
      });
    } catch (e) { /* offline: cards without figures */ }
  }

  const _home51 = PAGES.home;
  PAGES.home = async function (main) {
    const r = await _home51(main);
    if (!scopeProject) await enhanceWelcome51(main);
    return r;
  };
  PAGES.welcome = PAGES.home;

  // ---------- quick switcher on the project chip ----------
  async function openSwitcher51() {
    let projects = []; try { projects = await (typeof getAllProjects === 'function' ? getAllProjects() : getProjects()); } catch (e) { navigate('welcome'); return; }
    const rec = recent51();
    const order = (p) => { const i = rec.indexOf(p.id); return i < 0 ? 99 : i; };
    projects = projects.slice().sort((a, b) => order(a) - order(b) || String(a.name).localeCompare(String(b.name)));
    const ov = document.createElement('div');
    ov.className = 'modal-overlay'; ov.id = 'proj-switcher';
    ov.innerHTML = `<div class="modal" role="dialog" aria-label="Switch project"><h2>Switch project</h2>
      ${projects.length > 6 ? '<input type="search" id="psw-q" placeholder="Find a project" autocomplete="off">' : ''}
      <div class="psw-list">${projects.map((p) => `<button class="btn psw-item${p.id === scopeProject ? ' btn-primary' : ''}" data-psw="${p.id}"><b>${esc(p.name)}</b><span class="muted">${esc(p.code || '')}</span></button>`).join('')}</div>
      <div class="modal-actions"><button class="btn" data-psw="0">Project list</button><button class="btn" id="psw-cancel">Cancel</button></div></div>`;
    document.body.appendChild(ov);
    const close = () => { ov.remove(); document.removeEventListener('keydown', onKey); };
    const onKey = (e) => { if (e.key === 'Escape') close(); };
    document.addEventListener('keydown', onKey);
    ov.onclick = (e) => { if (e.target === ov) close(); };
    $('psw-cancel').onclick = close;
    const q = $('psw-q');
    if (q) { q.oninput = () => { const s = q.value.trim().toLowerCase(); ov.querySelectorAll('.psw-item').forEach((b) => { b.style.display = s && !b.textContent.toLowerCase().includes(s) ? "none" : ""; }); }; q.focus(); }
    ov.querySelectorAll('[data-psw]').forEach((b) => {
      b.onclick = () => {
        const id = Number(b.dataset.psw); close();
        if (!id) { navigate('welcome'); return; }
        if (id === scopeProject) return;
        const stay = currentPage && currentPage !== 'welcome' ? currentPage : 'home';
        setScopeProject(id); navigate(stay);   // same screen in the new project; navigate() falls back to its home when the screen does not apply
      };
    });
  }
  const _renderApp51 = renderApp;
  renderApp = function () {
    const r = _renderApp51.apply(this, arguments);
    const chip51 = $('proj-chip'); if (chip51) { chip51.onclick = openSwitcher51; chip51.title = 'Switch project'; }
    return r;
  };
  // paintProjectChip may run again after the project names load: keep the switcher on it
  if (typeof paintProjectChip === 'function') {
    const _paint51 = paintProjectChip;
    paintProjectChip = function () { const r = _paint51.apply(this, arguments); const c = $('proj-chip'); if (c) c.onclick = openSwitcher51; return r; };
  }

  const st = document.createElement('style');
  st.textContent = `.proj-figs { font-size: 1rem; margin: 6px 0 8px; color: var(--muted, #555); }
.proj-fig-bad { color: var(--danger, #b42318); font-weight: 600; }
.psw-list { display: flex; flex-direction: column; gap: 8px; max-height: 60vh; overflow-y: auto; margin-top: 10px; }
.psw-item { justify-content: space-between; text-align: left; min-height: 52px; display: flex; gap: 10px; }
#psw-q { width: 100%; min-height: 48px; margin-top: 6px; }
.psw-item.btn-primary .muted { color: inherit; opacity: .85; }`;
  document.head.appendChild(st);
})();
