// pages50.js — "Aurora Blocks" theme motion and art (pairs with genz.css).
// Presentation only: adds a small 3D-style SVG illustration to each screen's hero (one per section),
// a soft rise-in when the screen changes, and a gentle tilt of the hero photo that follows the mouse
// on desktop. No network calls, no data access. Everything stays still for people who turn motion off.
(function () {
  const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // Isometric box: centre of the top face at (x, y), half-width a, height h, with three face fills.
  function box(x, y, a, h, top, left, right) {
    const b = a / 2;
    return `<path d="M${x} ${y - b}L${x + a} ${y}L${x} ${y + b}L${x - a} ${y}Z" fill="${top}"/>`
      + `<path d="M${x - a} ${y}L${x} ${y + b}L${x} ${y + b + h}L${x - a} ${y + h}Z" fill="${left}"/>`
      + `<path d="M${x} ${y + b}L${x + a} ${y}L${x + a} ${y + h}L${x} ${y + b + h}Z" fill="${right}"/>`;
  }
  // Glossy ball.
  function ball(x, y, r, id) {
    return `<circle cx="${x}" cy="${y}" r="${r}" fill="url(#${id})"/>`;
  }
  const shadow = (x, y, rx) => `<ellipse cx="${x}" cy="${y}" rx="${rx}" ry="${rx / 4}" fill="#140F2E" opacity=".14"/>`;

  const DEFS = `<defs>
    <linearGradient id="gzV" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#A27BFF"/><stop offset="1" stop-color="#6D28FF"/></linearGradient>
    <linearGradient id="gzVd" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#5A1BE6"/><stop offset="1" stop-color="#3A0FA8"/></linearGradient>
    <linearGradient id="gzP" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#FF8AC6"/><stop offset="1" stop-color="#FF3D9A"/></linearGradient>
    <linearGradient id="gzPd" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#E0247F"/><stop offset="1" stop-color="#A3005A"/></linearGradient>
    <linearGradient id="gzL" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#E6FF8A"/><stop offset="1" stop-color="#B5E61C"/></linearGradient>
    <linearGradient id="gzLd" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#8DBA0A"/><stop offset="1" stop-color="#5E8500"/></linearGradient>
    <linearGradient id="gzC" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#7FF0E6"/><stop offset="1" stop-color="#14B8AA"/></linearGradient>
    <linearGradient id="gzS" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#FFD873"/><stop offset="1" stop-color="#FF9F0A"/></linearGradient>
    <radialGradient id="gzBallL" cx=".32" cy=".28" r=".8"><stop offset="0" stop-color="#fff"/><stop offset=".2" stop-color="#E6FF8A"/><stop offset=".6" stop-color="#A8D80F"/><stop offset="1" stop-color="#5E8500"/></radialGradient>
    <radialGradient id="gzBallP" cx=".32" cy=".28" r=".8"><stop offset="0" stop-color="#fff"/><stop offset=".22" stop-color="#FF9BCB"/><stop offset=".62" stop-color="#FF3D9A"/><stop offset="1" stop-color="#A3005A"/></radialGradient>
    <radialGradient id="gzBallV" cx=".32" cy=".28" r=".8"><stop offset="0" stop-color="#fff"/><stop offset=".22" stop-color="#C4ABFF"/><stop offset=".62" stop-color="#6D28FF"/><stop offset="1" stop-color="#2E0A8A"/></radialGradient>
    <radialGradient id="gzBallS" cx=".32" cy=".28" r=".8"><stop offset="0" stop-color="#fff"/><stop offset=".22" stop-color="#FFE29A"/><stop offset=".62" stop-color="#FFB020"/><stop offset="1" stop-color="#B26A00"/></radialGradient>
  </defs>`;

  const ART = {
    // Towers: home, portfolio
    towers: () => shadow(60, 104, 40) + box(44, 52, 16, 46, 'url(#gzL)', '#A8D80F', '#6E9A00')
      + box(72, 34, 18, 66, 'url(#gzV)', '#6D28FF', '#4A12C9')
      + `<g fill="#fff" opacity=".55"><rect x="78" y="48" width="4" height="6"/><rect x="84" y="45" width="4" height="6"/><rect x="78" y="62" width="4" height="6"/><rect x="84" y="59" width="4" height="6"/><rect x="78" y="76" width="4" height="6"/><rect x="84" y="73" width="4" height="6"/></g>`
      + ball(28, 30, 9, 'gzBallP'),
    // Land plot with a location pin
    land: () => shadow(60, 100, 44) + box(60, 70, 40, 10, 'url(#gzL)', '#8DBA0A', '#5E8500')
      + `<path d="M60 74c-12-16-18-24-18-33a18 18 0 0 1 36 0c0 9-6 17-18 33z" fill="url(#gzP)"/><circle cx="60" cy="41" r="7" fill="#fff"/>`
      + ball(96, 30, 7, 'gzBallV'),
    // House for sales
    house: () => shadow(60, 104, 40) + box(60, 62, 28, 30, '#EDE6FF', 'url(#gzV)', '#4A12C9')
      + `<path d="M32 62L60 36L60 76Z" fill="url(#gzP)"/><path d="M60 36L88 62L60 76Z" fill="#A3005A"/>`
      + `<rect x="68" y="78" width="9" height="14" rx="1" transform="skewY(-27)" transform-origin="68 78" fill="url(#gzL)"/>`
      + ball(98, 28, 8, 'gzBallL'),
    // Hard hat for site work
    site: () => shadow(60, 100, 42)
      + `<path d="M24 78a36 34 0 0 1 72 0z" fill="url(#gzS)"/><path d="M56 44h8v34h-8z" fill="#FFE29A" opacity=".8"/>`
      + `<ellipse cx="60" cy="80" rx="44" ry="10" fill="#E08900"/><ellipse cx="60" cy="78" rx="44" ry="9" fill="url(#gzS)"/>`
      + `<path d="M36 60a26 24 0 0 1 14-14" stroke="#fff" stroke-width="5" stroke-linecap="round" fill="none" opacity=".6"/>`
      + ball(98, 30, 7, 'gzBallV'),
    // Coin stack for collections and money
    coins: () => shadow(56, 104, 38)
      + [88, 76, 64].map((y, i) => `<ellipse cx="54" cy="${y + 8}" rx="30" ry="11" fill="#5E8500"/><rect x="24" y="${y}" width="60" height="8" fill="#8DBA0A"/><ellipse cx="54" cy="${y}" rx="30" ry="11" fill="url(#gzL)"/>${i === 2 ? '<text x="54" y="69" text-anchor="middle" font-family="Arial" font-weight="900" font-size="15" fill="#3F5A00">₹</text>' : ''}`).join('')
      + ball(96, 40, 11, 'gzBallS'),
    // Key for possession
    key: () => shadow(60, 104, 36)
      + `<circle cx="42" cy="46" r="20" fill="none" stroke="url(#gzV)" stroke-width="12"/>`
      + `<path d="M56 60l34 34" stroke="url(#gzV)" stroke-width="12" stroke-linecap="round"/><path d="M80 84l8-8M72 76l7-7" stroke="#4A12C9" stroke-width="8" stroke-linecap="round"/>`
      + `<path d="M30 36a14 14 0 0 1 10-8" stroke="#fff" stroke-width="4" stroke-linecap="round" fill="none" opacity=".7"/>`
      + ball(94, 30, 9, 'gzBallL'),
    // Shield for approvals, compliance, governance
    shield: () => shadow(60, 106, 34)
      + `<path d="M60 16l34 12v24c0 24-15 38-34 46c-19-8-34-22-34-46V28z" fill="url(#gzV)"/><path d="M60 16l34 12v24c0 24-15 38-34 46z" fill="#4A12C9" opacity=".55"/>`
      + `<path d="M44 56l11 11l22-24" stroke="#C6F432" stroke-width="8" stroke-linecap="round" stroke-linejoin="round" fill="none"/>`
      + ball(98, 26, 8, 'gzBallP'),
    // Bell for the compliance radar (expiry reminders)
    radar: () => shadow(60, 106, 34)
      + `<path d="M60 18a28 28 0 0 1 28 28v22l8 12H24l8-12V46a28 28 0 0 1 28-28z" fill="url(#gzP)"/><path d="M60 18a28 28 0 0 1 28 28v22l8 12H60z" fill="#A3005A" opacity=".45"/>`
      + `<path d="M40 44a20 20 0 0 1 12-16" stroke="#fff" stroke-width="5" stroke-linecap="round" fill="none" opacity=".6"/>` + ball(60, 88, 9, 'gzBallS')
      + ball(98, 24, 7, 'gzBallL'),
    // People
    people: () => shadow(60, 104, 42)
      + `<rect x="18" y="62" width="40" height="36" rx="18" fill="url(#gzP)"/>` + ball(38, 46, 14, 'gzBallP')
      + `<rect x="58" y="56" width="44" height="42" rx="20" fill="url(#gzV)"/>` + ball(80, 38, 16, 'gzBallV')
      + ball(100, 20, 6, 'gzBallL'),
    // Book stack for library and documents
    books: () => shadow(60, 104, 42) + box(60, 80, 36, 9, 'url(#gzC)', '#14B8AA', '#0E8C82')
      + box(58, 66, 32, 9, 'url(#gzP)', '#FF3D9A', '#A3005A') + box(62, 52, 34, 9, 'url(#gzV)', '#6D28FF', '#4A12C9')
      + ball(96, 26, 8, 'gzBallL'),
    // Sparkle for AI and intelligence
    spark: () => shadow(56, 104, 30)
      + `<path d="M56 14c4 24 10 30 34 34c-24 4-30 10-34 34c-4-24-10-30-34-34c24-4 30-10 34-34z" fill="url(#gzV)"/>`
      + `<path d="M56 14c4 24 10 30 34 34H56z" fill="#fff" opacity=".25"/>`
      + `<path d="M94 66c2 10 4 12 14 14c-10 2-12 4-14 14c-2-10-4-12-14-14c10-2 12-4 14-14z" fill="url(#gzL)"/>`
      + ball(24, 86, 7, 'gzBallP'),
    // Bar chart for executive and reports
    chart: () => shadow(60, 106, 44) + box(34, 70, 12, 26, 'url(#gzP)', '#FF3D9A', '#A3005A')
      + box(60, 52, 12, 52, 'url(#gzV)', '#6D28FF', '#4A12C9') + box(86, 62, 12, 38, 'url(#gzL)', '#A8D80F', '#6E9A00')
      + ball(100, 26, 7, 'gzBallS'),
    // Cloud for backup
    cloud: () => shadow(60, 104, 38)
      + `<path d="M34 84a18 18 0 0 1 2-36a24 24 0 0 1 46-6a18 18 0 0 1 6 42z" fill="url(#gzC)"/><path d="M40 52a22 22 0 0 1 22-14" stroke="#fff" stroke-width="5" stroke-linecap="round" fill="none" opacity=".6"/>`
      + `<path d="M60 92V62m-10 10l10-10l10 10" stroke="#140F2E" stroke-width="6" stroke-linecap="round" stroke-linejoin="round" fill="none"/>`
      + ball(100, 24, 7, 'gzBallP'),
    // Phone for the client portal
    phone: () => shadow(60, 106, 30)
      + `<g transform="rotate(-12 60 60)"><rect x="38" y="14" width="44" height="84" rx="10" fill="#140F2E"/><rect x="42" y="22" width="36" height="66" rx="5" fill="url(#gzV)"/><rect x="47" y="30" width="26" height="8" rx="4" fill="#C6F432"/><rect x="47" y="44" width="20" height="5" rx="2.5" fill="#fff" opacity=".7"/><rect x="47" y="54" width="24" height="5" rx="2.5" fill="#fff" opacity=".5"/></g>`
      + ball(96, 30, 8, 'gzBallL'),
    // Briefcase for consultants
    case: () => shadow(60, 104, 40)
      + `<path d="M48 34h24v10h-6v-4H54v4h-6z" fill="#140F2E"/><rect x="22" y="44" width="76" height="52" rx="12" fill="url(#gzS)"/><rect x="22" y="44" width="76" height="20" rx="12" fill="#FFE29A" opacity=".6"/><rect x="54" y="60" width="12" height="10" rx="3" fill="#140F2E"/>`
      + ball(100, 26, 7, 'gzBallV'),
    // Palette for branding
    palette: () => shadow(60, 104, 40)
      + `<path d="M60 18c26 0 44 16 44 36c0 14-12 16-20 14c-8-2-12 4-8 12c4 10-4 16-16 16c-24 0-42-16-42-38s18-40 42-40z" fill="url(#gzV)"/>`
      + ball(40, 46, 7, 'gzBallL') + ball(58, 34, 7, 'gzBallP') + ball(80, 40, 7, 'gzBallS') + ball(36, 68, 6, 'gzBallL'),
    // Gear block for admin
    admin: () => shadow(60, 104, 40) + box(60, 54, 30, 34, 'url(#gzV)', '#6D28FF', '#4A12C9')
      + `<g transform="translate(60 54) scale(1 .5)"><circle r="15" fill="none" stroke="#C6F432" stroke-width="8" stroke-dasharray="6 4"/><circle r="6" fill="#C6F432"/></g>`
      + ball(98, 28, 7, 'gzBallP'),
  };

  // Which picture each section shows, keyed by the hero's section label.
  const BY_SECTION = [
    [/^1\./, 'land'], [/^2\./, 'house'], [/^3\./, 'site'], [/^4\./, 'coins'], [/^5\./, 'key'],
    [/studio|portfolio/i, 'towers'], [/executive/i, 'chart'], [/intelligence/i, 'spark'],
    [/people/i, 'people'], [/library/i, 'books'], [/compliance/i, 'radar'], [/governance/i, 'shield'],
    [/backup/i, 'cloud'], [/portal/i, 'phone'], [/consultant/i, 'case'], [/brand/i, 'palette'],
    [/admin/i, 'admin'],
  ];
  function artFor(label, page) {
    if (/^(ai|assistant)/.test(page || '')) return 'spark';
    for (const [re, key] of BY_SECTION) if (re.test(label)) return key;
    return 'towers';
  }

  function paintArt() {
    const hero = document.getElementById('ls-module-hero');
    const copy = hero && hero.querySelector('.ls-hero-copy');
    if (!copy || copy.querySelector('.gz-art')) return;
    const label = ((copy.querySelector('.ls-eyebrow') || {}).textContent || '').trim();
    const page = typeof currentPage !== 'undefined' ? currentPage : '';
    const key = artFor(label, page);
    const el = document.createElement('div');
    el.className = 'gz-art';
    el.setAttribute('aria-hidden', 'true');
    el.dataset.art = key;
    el.innerHTML = `<svg viewBox="0 0 120 120" xmlns="http://www.w3.org/2000/svg">${DEFS}${ART[key]()}</svg>`;
    copy.appendChild(el);
  }

  // Tilt the hero photo toward the mouse (desktop only, never on touch or reduced motion).
  let tiltBound = false;
  function bindTilt() {
    if (tiltBound || reduce || !window.matchMedia('(hover: hover) and (pointer: fine)').matches) return;
    tiltBound = true;
    let raf = 0;
    document.addEventListener('pointermove', (e) => {
      const media = document.querySelector('#ls-module-hero .ls-hero-media');
      if (!media || raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        const r = media.getBoundingClientRect();
        if (e.clientY > r.bottom + 120 || e.clientY < r.top - 120) { media.style.removeProperty('--gz-rx'); media.style.removeProperty('--gz-ry'); return; }
        const dx = (e.clientX - (r.left + r.width / 2)) / r.width;
        const dy = (e.clientY - (r.top + r.height / 2)) / r.height;
        media.style.setProperty('--gz-ry', (-8 + dx * 8).toFixed(2) + 'deg');
        media.style.setProperty('--gz-rx', (3 - dy * 6).toFixed(2) + 'deg');
      });
    }, { passive: true });
  }

  // Rise-in only when the screen changes, not on every refresh of the same screen.
  let lastPage = null;
  function enter() {
    const page = typeof currentPage !== 'undefined' ? currentPage : '';
    if (reduce || page === lastPage) { lastPage = page; return; }
    lastPage = page;
    const main = document.getElementById('app-main');
    const hero = document.getElementById('ls-module-hero');
    [main, hero].forEach((n) => {
      if (!n) return;
      n.classList.remove('gz-enter');
      void n.offsetWidth;
      n.classList.add('gz-enter');
    });
    clearTimeout(enter.t);
    enter.t = setTimeout(() => [main, hero].forEach((n) => n && n.classList.remove('gz-enter')), 900);
  }

  if (typeof renderApp === 'function') {
    const _ra50 = renderApp;
    renderApp = function () {
      const res = _ra50.apply(this, arguments);
      try { paintArt(); enter(); bindTilt(); } catch (e) { /* decoration only */ }
      return res;
    };
  }
})();
// pages50.js — Companies: the operator's control panel (multi-company phase 2).
// Only the primary Owner of the main company sees it. Lists every company renting the CRM with its users, projects,
// last sign-in and last backup; pauses or resumes a company; sets its limits; adds a new company's first Owner.
function platformDate50(s) { return s ? esc(String(s).slice(0, 16).replace('T', ' ')) : '—'; }

async function renderPlatform(main) {
  if (!window.IS_OPERATOR) { main.innerHTML = '<div class="error">Only the NirmaanCRM operator can open this screen.</div>'; return; }
  main.innerHTML = `<h1>Companies</h1>
    <p class="help">Every company using NirmaanCRM. Each has its own database and address. Pause a company that has not paid (its team cannot sign in, nothing is deleted), set how many users and projects it may have, or add a new company's first Owner.</p>
    <p class="help">To add a new company, ask for its database and address first (GitHub → Actions → "Add a company"). It then appears here.</p>
    <div id="pf-body">Loading…</div>`;
  const load = async () => {
    const box = $('pf-body'); if (!box) return;
    try {
      const d = (await api('/api/platform/companies')).data;
      if (!d.companies.length) { box.innerHTML = '<div class="empty-state"><p>No companies yet.</p></div>'; return; }
      box.innerHTML = d.companies.map((c) => `<div class="card" style="margin:12px 0">
        <div style="display:flex;justify-content:space-between;gap:8px;align-items:flex-start;flex-wrap:wrap">
          <div><h2 style="margin:0">${esc(c.name)}</h2><div class="help">${c.address ? esc(c.address) : 'No address yet'}${c.city ? ' · ' + esc(c.city) : ''}${c.primary ? ' · your company' : ''}</div></div>
          ${chip(c.status === 'paused' ? 'Paused' : 'Active', c.status === 'paused' ? 'bad' : 'good')}
        </div>
        ${c.error ? `<div class="error" style="margin-top:8px">${esc(c.error)}</div>` : `<div class="grid" style="margin-top:8px">
          <div><b>${c.users}</b>${c.max_users ? ' of ' + c.max_users : ''} active users</div>
          <div><b>${c.projects}</b>${c.max_projects ? ' of ' + c.max_projects : ''} projects</div>
          <div>Last sign-in: ${platformDate50(c.last_login_at)}</div>
          <div>Last backup: ${c.last_backup ? platformDate50(c.last_backup.at) + ' (' + esc(c.last_backup.status) + ')' : 'none yet'}</div>
        </div>`}
        ${c.note ? `<p class="help" style="margin-top:8px">Note: ${esc(c.note)}</p>` : ''}
        ${c.paused_in === 'settings_file' ? '<p class="help">Paused in the settings file (wrangler.toml); resume it there.</p>' : ''}
        ${d.can_change ? `<div class="row-btns" style="margin-top:10px">
          ${c.primary ? '' : `<button class="btn" data-pf-status="${esc(c.slug)}" data-to="${c.status === 'paused' ? 'active' : 'suspended'}">${c.status === 'paused' ? 'Resume' : 'Pause'}</button>`}
          ${c.primary ? '' : `<button class="btn" data-pf-limits="${esc(c.slug)}">Limits &amp; note</button>`}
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
  form.innerHTML = `<h2>${esc(c.name)}: limits</h2><p class="help">Leave a box empty for no limit.</p>
    <div class="grid"><div class="field"><label>Most active users</label><input id="pf-mu" type="number" min="1" inputmode="numeric" value="${c.max_users || ''}"></div>
    <div class="field"><label>Most projects</label><input id="pf-mp" type="number" min="1" inputmode="numeric" value="${c.max_projects || ''}"></div></div>
    <div class="field"><label>Note (plan, renewal date…)</label><input id="pf-note" maxlength="500" value="${esc(c.note || '')}"></div>
    <div class="row-btns"><button class="btn btn-primary" id="pf-save">Save</button><button class="btn" id="pf-cancel">Cancel</button></div>`;
  box.prepend(form); form.scrollIntoView({ behavior: 'smooth' });
  $('pf-cancel').onclick = () => form.remove();
  $('pf-save').onclick = async () => {
    try {
      await api('/api/platform/companies/' + encodeURIComponent(c.slug), { method: 'POST', body: { max_users: $('pf-mu').value ? Number($('pf-mu').value) : null, max_projects: $('pf-mp').value ? Number($('pf-mp').value) : null, note: $('pf-note').value } });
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
      $('pf-oout').innerHTML = `<div class="card" style="margin-top:12px;background:#FFF8E6"><p><b>Give these to the Owner now. The password is shown only once.</b></p>
        <p>Address: <b>${esc(r.address || '(not set)')}</b><br>Email: <b>${esc(r.email)}</b><br>One-time password: <b style="font-size:22px;letter-spacing:2px">${esc(r.temporaryPassword)}</b></p></div>`;
      $('pf-ocancel').textContent = 'Done';
      $('pf-ocancel').onclick = () => done();
    } catch (e) { toast(e.message, 6000); }
  };
}

PAGES.platform = (m) => renderPlatform(m);
Object.assign(ROUTE_TITLES, { platform: 'Companies' });
Object.assign(ICONS, { platform: 'M3 21h18M5 21V7l7-4 7 4v14M9 9h1M14 9h1M9 13h1M14 13h1M9 17h1M14 17h1' });

const _sidebarItemsPlatform = sidebarItems;
sidebarItems = function (role) {
  const groups = _sidebarItemsPlatform(role);
  if (role === 'owner' && window.IS_OPERATOR && !groups.some(([, items]) => items.some((i) => i.route === 'platform'))) {
    const g = groups.find((x) => x[0] === 'Admin') || groups.find((x) => x[0] === 'Settings') || groups[groups.length - 1];
    if (g) g[1].push({ label: 'Companies', route: 'platform', icon: 'platform' });
  }
  return groups;
};
