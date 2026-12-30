// flow.js: one simple way to move around the CRM (pairs with flow.css). Presentation only: no network calls and no new data.
// 1. AREAS sorts every screen by the job it belongs to. The side bar shows areas, not screens; an area page lists its screens.
//    The menu itself (who may open what) still comes from sidebarItems(), so a screen a role may not open never appears, and a
//    screen that is missing from AREAS is still listed under "More" in its area: nothing can get lost.
// 2. Above a screen: the way back to its area, and a switch to the two or three screens that do the same job.
// 3. "New" starts a daily job from anywhere in two taps. It presses the screen's own button, so every rule stays where it was.
// 4. On a screen: one main button, one more, the rest behind "More". Long pages show one section at a time.
// A new screen needs one line in AREAS, and a photo in pages46.js.
const FLOW = (function () {
  const main = document.getElementById('app-main');
  const phone = window.matchMedia('(max-width: 899px)');
  const S = (route, label, about) => ({ route, label, about });

  // match: the menu group(s) of sidebarItems() that this area shows
  const AREAS = [
    { key: 'land', match: /^1\./, name: 'Land & Approvals', icon: 'g-projects', about: 'Permissions, planning and project files', groups: [
      ['Permissions', [S('approvals', 'Permissions', 'IOD, CC, NOCs and their expiry dates'), S('expiry', 'Expiry dates', 'Licences, NOCs and papers that run out soon'), S('siteboard', 'Site board', 'What is cleared to build today')]],
      ['Planning', [S('feasibility', 'Feasibility', 'Cost, sale value and profit, version by version'), S('redevelopment', 'Redevelopment', 'Society members, consent, rent and corpus')]],
      ['Files', [S('documents', 'Documents', 'Every paper of this project')]]] },
    { key: 'sales', match: /^2\./, name: 'Sales', icon: 'g-sales', about: 'Buyers, flats and prices', groups: [
      ['Buyers', [S('sales', 'Leads & bookings', 'Enquiries, follow-ups and booked flats'), S('reception', 'Walk-in', 'Someone is at the desk: check their number'), S('tokens', 'Token holds', 'Flats held for a buyer, waiting for the bank'), S('updates', 'Buyer updates', 'Send site progress to interested buyers')]],
      ['Flats and prices', [S('stacking', 'Flats', 'Which flats are free, held or sold'), S('pricing', 'Price list', 'Today\'s rate for every flat')]],
      ['Promotion', [S('brochures', 'Brochures', 'Brochures and plans to send'), S('enquiryform', 'Website form', 'Your enquiry link and QR code')]]] },
    { key: 'site', match: /^3\./, name: 'Site', icon: 'g-site', about: 'Daily work, material and contractors', groups: [
      ['Daily work', [S('site', 'Site work', 'Daily report, milestones and photos'), S('drawings', 'Drawings', 'The latest drawing to build from'), S('quality', 'Quality', 'Pour checks, cube tests and faults')]],
      ['Material', [S('procurement', 'Purchases', 'Requests, orders, quotes and bills'), S('stores', 'Store', 'Stock in, stock out, stock left'), S('gatephotos', 'Gate photos', 'Deliveries still missing a photo')]],
      ['Contractors and cost', [S('contractors', 'Contractors', 'Work orders and running bills'), S('budget', 'Budget', 'Planned against spent'), S('costmeter', 'Cost to finish', 'What the rest of the work will cost'), S('boq', 'Quantities', 'BOQ: quantity and rate of each item'), S('petty', 'Petty cash', 'Small site expenses with their bills')]]] },
    { key: 'money', match: /^4\./, name: 'Money', icon: 'g-money', about: 'Collections, RERA and accounts', groups: [
      ['From buyers', [S('collections', 'Collections', 'Who owes, how much, since when'), S('demandletters', 'Demand letters', 'Letters ready to send'), S('letters', 'Letter wording', 'The text of your letters')]],
      ['Bank and RERA', [S('rera', 'RERA account', 'Deposits, withdrawals and certificates'), S('bank', 'Bank statement', 'Match bank entries to buyers')]],
      ['Accounts', [S('finance', 'Finance', 'Project figures, late interest and TDS'), S('reports', 'Reports', 'Cash flow, dues and sales'), S('tally', 'Tally', 'Entries for your accountant')]]] },
    { key: 'handover', match: /^5\./, name: 'Handover', icon: 'g-handover', about: 'Keys, repairs and the society', groups: [
      ['Flats', [S('possession', 'Flat handover', 'Dues, checks and keys, flat by flat'), S('snags', 'Snags', 'Faults to fix before the keys'), S('dlp', 'Repairs', 'Residents\' complaints for five years')]],
      ['Society', [S('chsvault', 'Society papers', 'Papers, money and formation')]]] },
    { key: 'team', match: /^(People)$/, name: 'People', icon: 'g-people', about: 'Your team, staff and hiring', groups: [
      ['People', [S('team', 'Team', 'Who does what, and thank-you notes'), S('people', 'Staff & hiring', 'Staff records, openings and interviews')]]] },
    { key: 'library', match: /^Library$/, name: 'Library', icon: 'g-library', about: 'Files, firms and branding', groups: [
      ['Files', [S('documents', 'Documents', 'Company papers and project files'), S('sharelinks', 'Shared links', 'Links your customers can open')]],
      ['Firms', [S('professionals', 'Professionals', 'Architects, engineers, lawyers and CAs')]],
      ['Brand', [S('branding', 'Brand studio', 'Logo, colours and letterhead')]]] },
    { key: 'admin', match: /^Admin$/, name: 'Settings', icon: 'settings', about: 'Access, connections and records', groups: [
      ['Access', [S('users', 'Users & access', 'Who can sign in, and what they see'), S('delegation', 'Cover', 'Who approves when someone is away')]],
      ['Company', [S('settings', 'Settings', 'Limits, rules and rates'), S('parties', 'Parties', 'One record for each firm or person'), S('platform', 'Companies', 'Companies that use this CRM')]],
      ['Connections', [S('storage', 'Storage & backup', 'Google Drive and backups'), S('email', 'Email', 'The address your emails go from')]],
      ['Records', [S('audit', 'Audit log', 'Who did what, and when'), S('datatools', 'Import & privacy', 'Bring in lists, handle privacy requests')]]] },
    { key: 'you', match: /^You$/, name: 'You', icon: 'g-you', about: 'Your profile and work report', groups: [
      ['You', [S('profile', 'My profile', 'Photo, phone and designation'), S('workreport', 'My work report', 'Everything recorded in your name'), S('security', 'Two-step sign-in', 'Extra safety for your account')]]] },
  ];
  // Two pairs that are one job each: they sit at the top of the side bar as one row
  const PAIRS = [
    { name: 'To do', icon: 'tasks', items: [S('approve', 'Waiting on you', ''), S('tasks', 'All open work', '')] },
    { name: 'Overview', icon: 'dashboard', items: [S('dashboard', 'Today', ''), S('insights', 'Charts', '')] },
  ];
  const ABOUT = { bd: ['Business Development', 'New societies and land'], projects: ['Projects', 'Project details and start papers'] };
  const areaRoute = (k) => 'area-' + k;
  const inProject = (a) => /\d/.test(a.match.source);   // the five areas of a project; the others belong to the company
  const role = () => currentUser.role;

  // What this person has in one area now: [[group, [screen…]]…]
  function areaGroups(a, menu) {
    const have = new Map(); menu.filter(([g]) => g && a.match.test(g)).forEach(([, items]) => items.forEach((i) => have.set(i.route, i)));
    const out = a.groups.map(([n, list]) => [n, list.filter((s) => have.has(s.route)).map((s) => { const i = have.get(s.route); have.delete(s.route); return { ...s, icon: i.icon }; })]);
    if (have.size) out.push(['More', [...have.values()].map((i) => ({ ...i, about: '' }))]);
    return out.filter(([, l]) => l.length);
  }
  const count = (gs) => gs.reduce((n, [, l]) => n + l.length, 0);
  // Everything this person can open: areas, the pairs at the top, and the company rows that belong to no area
  function layout() {
    const menu = sidebarItems(role()), flat = new Map(); menu.forEach(([, items]) => items.forEach((i) => flat.set(i.route, i)));
    const areas = AREAS.map((a) => ({ ...a, now: areaGroups(a, menu) })).filter((a) => a.now.length);
    const pairs = PAIRS.map((p) => ({ ...p, items: p.items.filter((i) => flat.has(i.route)) })).filter((p) => p.items.length);
    const paired = new Set(PAIRS.flatMap((p) => p.items.map((i) => i.route)));
    const rows = menu.filter(([g]) => g === null || g === 'Company' || !AREAS.some((a) => a.match.test(g))).flatMap(([, items]) => items)
      .filter((i) => !paired.has(i.route) && i.route !== 'home' && i.route !== 'welcome').map((i) => ({ ...i, label: (ABOUT[i.route] || [i.label])[0], about: (ABOUT[i.route] || [])[1] || '' }));
    return { areas, pairs, rows };
  }
  // The area and the group a screen sits in
  function whereIs(route, L) {
    for (const a of L.areas) {
      if (areaRoute(a.key) === route) return { area: a, siblings: [] };
      for (const [name, list] of a.now) if (list.some((s) => s.route === route)) return { area: a, group: name, siblings: list };
    }
    for (const p of L.pairs) if (p.items.some((s) => s.route === route)) return { pair: p, siblings: p.items };
    return { siblings: [] };
  }
  const go = (root) => root.querySelectorAll('[data-fl-go]').forEach((b) => { b.onclick = (e) => { e.preventDefault(); navigate(b.dataset.flGo); }; });
  const chev = () => icon('chev');

  // ---------- area pages ----------
  const rowHtml = (s, tone) => `<button type="button" class="fl-row" data-fl-go="${esc(s.route)}"><span class="fl-ico ${tone || ''}">${icon(s.icon || s.route)}</span><span class="tx"><b>${esc(s.label)}</b>${s.about ? `<small>${esc(s.about)}</small>` : ''}</span>${chev()}</button>`;
  const photoOf = (route) => { const p = (window.SCREEN_PHOTOS || {})[{ sharelinks: 'share', chsvault: 'chs' }[route] || route]; return p ? p.replace('.webp', '-800.webp') : ''; };
  const tileHtml = (s, tone) => `<button type="button" class="fl-tile" data-fl-go="${esc(s.route)}">${photoOf(s.route) ? `<img src="${photoOf(s.route)}" alt="" loading="lazy">` : `<span class="fl-pic ${tone || ''}">${icon(s.icon || s.route)}</span>`}<span class="tx"><b>${esc(s.label)}</b>${s.about ? `<small>${esc(s.about)}</small>` : ''}</span></button>`;
  // Photos on a computer, a light list with icons on a phone (nothing to download on a slow signal)
  const itemsHtml = (list, tone) => (phone.matches ? `<div class="fl-list">${list.map((s) => rowHtml(s, tone)).join('')}</div>` : `<div class="fl-tiles">${list.map((s) => tileHtml(s, tone)).join('')}</div>`);
  function renderArea(key) {
    const a = layout().areas.find((x) => x.key === key);
    if (!a) { navigate('home'); return; }
    main.innerHTML = `<h1>${esc(a.name)}</h1>${a.now.map(([name, list]) => `${a.now.length > 1 ? `<h2>${esc(name)}</h2>` : ''}${itemsHtml(list, a.key)}`).join('')}`;
    go(main);
  }
  AREAS.forEach((a) => {
    const r = areaRoute(a.key); PAGES[r] = () => renderArea(a.key); ROUTE_TITLES[r] = a.name;
    if (!inProject(a)) { ORG_ROUTES.add(r); COMPANY_SCREENS.add(r); }   // company areas open without a project
  });

  // ---------- "New": the daily jobs ----------
  // roles: who has the button on that screen. press: the screen's own button. section: the part of a long screen to open.
  const JOBS = [
    { t: 'Site report', d: 'Work, labour and photos of the day', route: 'site', press: '#s-dpr', icon: 'site', roles: ['site', 'pm', 'owner'] },
    { t: 'New lead', d: 'Someone asked about a flat', route: 'sales', press: '#sl-lead', icon: 'userplus', roles: ['sales', 'owner', 'pm'] },
    { t: 'Walk-in visitor', d: 'Check the number at the desk', route: 'reception', icon: 'users', roles: ['sales'] },
    { t: 'Ask for material', d: 'The store or site needs something', route: 'procurement', press: '#p-indent', icon: 'stores', roles: ['site', 'purchase', 'pm'] },
    { t: 'Raise a snag', d: 'Something is wrong on site', route: 'site', press: '#s-snag', icon: 'alert', roles: ['site', 'pm', 'owner'] },
    { t: 'Purchase order', d: 'Order material from a vendor', route: 'procurement', press: '#p-po', icon: 'procurement', roles: ['purchase', 'owner', 'pm'] },
    { t: 'Buyer payment', d: 'Open the booking to add a receipt', route: 'sales', section: 'Bookings', icon: 'money', roles: ['accounts', 'owner'] },
    { t: 'Demand letters', d: 'Send the ones that are ready', route: 'demandletters', icon: 'email', roles: ['accounts', 'owner'] },
    { t: 'Stock received', d: 'Material came in', route: 'stores', press: '#stk-receive', icon: 'download', roles: ['site', 'purchase'] },
    { t: 'Issue material', d: 'Material goes to the work', route: 'stores', press: '#stk-issue', icon: 'stores', roles: ['site'] },
    { t: 'Petty cash', d: 'A small expense with its bill', route: 'petty', icon: 'petty', roles: ['site', 'accounts'] },
    { t: 'Work order', d: 'Give work to a contractor', route: 'contractors', press: '#con-wo', icon: 'contractors', roles: ['pm', 'owner'] },
    { t: 'Upload a document', d: 'A photo, PDF or drawing', route: 'documents', press: '#doc-up', icon: 'documents', roles: ['owner', 'pm'], both: true },
    { t: 'New opportunity', d: 'A society or land to look at', route: 'bd', press: '#bd-new', icon: 'bd', roles: ['owner', 'pm'], company: true },
    { t: 'Add a person', d: 'Give someone a sign-in', route: 'users', press: '#u-add', icon: 'userplus', roles: ['owner'], company: true },
  ];
  function jobs() {
    const L = layout(), can = new Set([...L.areas.flatMap((a) => a.now.flatMap(([, l]) => l.map((s) => s.route))), ...L.rows.map((r) => r.route)]);
    return JOBS.filter((j) => j.roles.includes(role()) && can.has(j.route) && (j.both || !!j.company === !scopeProject));
  }
  let jobRun = 0;
  function start(j) {
    const run = ++jobRun; if (j.section) chosen[j.route] = j.section;
    if (currentPage === j.route) renderApp(); else navigate(j.route);
    if (!j.press) return;
    const until = Date.now() + 8000;
    (function look() {   // the screen draws its buttons after its list arrives
      if (run !== jobRun || currentPage !== j.route) return;
      const b = main.querySelector(j.press); if (b && !b.disabled && b.onclick) { b.click(); return; }
      if (Date.now() < until) setTimeout(look, 60); else toast('Tap the button on this screen to start.', 4000);
    })();
  }
  function openNew() {
    const list = jobs(), ov = document.createElement('div'); ov.className = 'modal-overlay';
    ov.innerHTML = `<div class="modal fl-sheet"><h2>New</h2><div class="fl-list">${list.map((j, i) => `<button type="button" class="fl-row" data-job="${i}"><span class="fl-ico ${(AREAS.find((a) => a.groups.some(([, l]) => l.some((s) => s.route === j.route))) || {}).key || ''}">${icon(j.icon)}</span><span class="tx"><b>${esc(j.t)}</b><small>${esc(j.d)}</small></span></button>`).join('')}</div><div class="modal-actions"><button class="btn" data-x>Cancel</button></div></div>`;
    document.body.appendChild(ov);
    ov.onclick = (e) => { if (e.target === ov) ov.remove(); };
    ov.querySelector('[data-x]').onclick = () => ov.remove();
    ov.querySelectorAll('[data-job]').forEach((b) => { b.onclick = () => { ov.remove(); start(list[Number(b.dataset.job)]); }; });
  }

  // ---------- side bar (computer) ----------
  paintSideNav = function () { // eslint-disable-line no-global-assign
    const side = $('side-nav'); if (!side || !currentUser) return;
    const L = layout(), at = whereIs(currentPage, L);
    const link = (label, route, ic, on) => `<a class="side-link${on ? ' active' : ''}" href="#" data-fl-go="${esc(route)}">${icon(ic)}<span>${esc(label)}</span></a>`;
    const p = scopeProject > 0 ? (projectCache || []).find((x) => x.id === scopeProject) : null;
    side.innerHTML = `${scopeProject ? `<button type="button" class="fl-switch" id="fl-switch" title="Switch project"><span class="fl-ico">${icon('projects')}</span><span><b>${esc(p ? p.name : 'Project')}</b><small>Switch project</small></span>${icon('updown')}</button>` : ''}
      ${jobs().length ? `<button type="button" class="btn btn-primary fl-new" id="fl-new">${icon('plus')}New</button>` : ''}
      ${link(scopeProject ? 'Home' : 'All projects', 'home', 'home', currentPage === 'home')}
      ${L.pairs.map((x) => link(x.name, x.items[0].route, x.icon, at.pair && at.pair.name === x.name)).join('')}
      ${L.rows.map((r) => link(r.label, r.route, r.icon, currentPage === r.route)).join('')}
      ${L.areas.length ? '<div class="fl-side-head">Areas</div>' : ''}${L.areas.map((a) => link(a.name, count(a.now) === 1 ? a.now[0][1][0].route : areaRoute(a.key), a.icon, at.area && at.area.key === a.key)).join('')}
      <div class="side-sep"></div>${link('Help', 'help', 'help', currentPage === 'help')}`;
    go(side);
    const n = $('fl-new'); if (n) n.onclick = openNew;
    const sw = $('fl-switch'); if (sw) sw.onclick = () => { const c = $('proj-chip'); if (c) c.click(); else navigate('welcome'); };
    const foot = $('side-foot'); if (foot) foot.textContent = `${currentUser.name}${currentUser.position ? ' · ' + currentUser.position : ''}`;
  };
  // the project's name arrives a moment after a reload
  const _chip = paintProjectChip;
  paintProjectChip = function () { const r = _chip.apply(this, arguments); const b = document.querySelector('#fl-switch b'), p = (projectCache || []).find((x) => x.id === scopeProject); if (b && p) b.textContent = p.name; return r; }; // eslint-disable-line no-global-assign

  // ---------- phone tabs: Home, To do, New, this role's main screen, Menu ----------
  const _tabs = getBottomNavItems;
  const MAIN_TAB = { site: 'site', pm: 'site', sales: 'sales', accounts: 'collections', purchase: 'procurement', owner: 'dashboard', viewer: 'approvals' };
  getBottomNavItems = function (r) { // eslint-disable-line no-global-assign
    if (!currentUser || !scopeProject) return _tabs(r);
    const L = layout(), items = [{ label: 'Home', route: 'home', icon: 'home' }], todo = L.pairs.find((p) => p.name === 'To do');
    if (todo) items.push({ label: 'To do', route: todo.items[0].route, icon: 'tasks' });
    const m = MAIN_TAB[r]; const w = m && whereIs(m, L).siblings.find((s) => s.route === m);
    if (w) items.push({ label: m === 'dashboard' ? 'Overview' : m === 'sales' ? 'Sales' : w.label, route: m, icon: m });
    items.push({ label: 'Menu', route: 'more', icon: 'menu' });
    return items;
  };
  function paintTabs() {
    const nav = $('bottom-nav'); if (!nav || !currentUser) return;
    if (jobs().length) {
      const a = document.createElement('a'); a.href = '#'; a.className = 'nav-item fl-plus'; a.id = 'fl-plus'; a.setAttribute('role', 'button');
      a.innerHTML = `${icon('plus')}<span>New</span>`; a.onclick = (e) => { e.preventDefault(); openNew(); };
      const k = nav.children; nav.insertBefore(a, k[Math.floor(k.length / 2)] || null);
    }
    const at = whereIs(currentPage, layout());   // "All open work" also lights up To do
    if (at.pair && !nav.querySelector('.active')) { const t = [...nav.children].find((x) => x.textContent.trim() === at.pair.name); if (t) t.classList.add('active'); }
  }

  // ---------- above a screen: back, and the screens beside it ----------
  paintSubNav = function () { // eslint-disable-line no-global-assign
    let bar = $('fl-strip'); const L = currentUser ? layout() : null, at = L ? whereIs(currentPage, L) : { siblings: [] };
    const onArea = !!at.area && !at.group; const seg = at.siblings.length > 1;
    const back = onArea ? (phone.matches ? ['more', 'Menu'] : null) : at.area && count(at.area.now) > 1 ? [areaRoute(at.area.key), at.area.name] : null;
    if (!seg && !back) { if (bar) bar.remove(); return; }
    if (!bar) { bar = document.createElement('nav'); bar.id = 'fl-strip'; main.parentNode.insertBefore(bar, main); }
    bar.className = 'fl-strip' + (seg ? ' has-seg' : ''); bar.setAttribute('aria-label', 'Where you are');
    bar.innerHTML = `${back ? `<button type="button" class="fl-back" data-fl-go="${back[0]}" title="Back to ${esc(back[1])}">${chev()}<span>${esc(back[1])}</span></button>` : ''}${seg ? `<div class="fl-seg">${at.siblings.map((s) => `<button type="button" data-fl-go="${esc(s.route)}"${s.route === currentPage ? ' class="on" aria-current="page"' : ''}>${esc(s.label)}</button>`).join('')}</div>` : ''}`;
    go(bar);
    const box = bar.querySelector('.fl-seg'), on = box && box.querySelector('.on'); if (on) box.scrollLeft = on.offsetLeft - (box.clientWidth - on.clientWidth) / 2;
  };

  // ---------- Menu (phone) ----------
  renderMore = function (m) { // eslint-disable-line no-global-assign
    const L = layout(), menu = sidebarItems(role()), extra = scopeProject ? (() => { const keep = scopeProject; scopeProject = 0; try { return layout(); } finally { scopeProject = keep; } })() : L;
    const areaRow = (a) => rowHtml({ route: count(a.now) === 1 ? a.now[0][1][0].route : areaRoute(a.key), label: a.name, about: a.about, icon: a.icon }, a.key);
    const company = extra.areas.filter((a) => !inProject(a));
    const own = L.areas.filter((a) => inProject(a));
    const over = L.pairs.find((p) => p.name === 'Overview');
    const csv = ['owner', 'pm', 'accounts', 'viewer'].includes(role()) && menu.length;
    const file = (label, href) => `<a class="fl-row plain" href="${href}"><span class="tx"><b>${label}</b></span>${icon('download')}</a>`;
    m.innerHTML = `<h1>Menu</h1>
      <div class="install-card" data-install><img class="app-icon" src="/identity/android-chrome-192x192.png" alt=""><div style="flex:1"><b>Install the app</b><p class="muted">Add Nirman to your home screen</p></div><button class="btn small btn-primary" id="more-install">Install</button></div>
      ${own.length ? `<h2>This project</h2><div class="fl-list">${over ? rowHtml({ route: over.items[0].route, label: 'Overview', about: 'The figures of this project', icon: 'dashboard' }) : ''}${own.map(areaRow).join('')}</div>` : ''}
      <h2>Company</h2><div class="fl-list">${rowHtml({ route: 'welcome', label: 'All projects', about: 'Choose another project', icon: 'home' })}${extra.rows.map((r) => rowHtml(r)).join('')}${company.map(areaRow).join('')}</div>
      <div class="fl-list">${[['Notifications', 'notifications', 'bell'], ['Help', 'help', 'help'], ['Change password', 'password', 'password']].map(([label, route, ic]) => rowHtml({ label, route, icon: ic }, 'you')).join('')}</div>
      ${csv ? `<h2>Download for Excel</h2><div class="fl-list">${file('Receipts', '/api/export/receipts')}${file('Receivables', '/api/export/receivables')}${file('Purchases', '/api/export/purchases')}${file('Leads', '/api/export/leads')}${role() === 'owner' ? [1, 2, 3].map((n) => file(`Backup, part ${n} of 3`, '/api/export-all?part=' + n)).join('') : ''}</div>` : ''}
      <button class="btn btn-full" style="color:var(--danger)" id="more-logout">Log out</button>`;
    go(m); $('more-logout').onclick = () => logout(); $('more-install').onclick = () => nirmaanInstall.open();
    m.querySelectorAll('[data-install]').forEach((b) => { b.hidden = nirmaanInstall.standalone(); if (b.hidden) b.style.display = 'none'; });
  };

  // ---------- 4. the inside of a screen ----------
  // Long pages: which part opens first, and the order of the parts. rename: the plainer name on the switch. pre: the part that the
  // cards above the first heading belong to.
  const SECTIONS = {
    sales: { box: '#sales-list', order: ['Leads', 'Bookings', 'Flats', 'Channel partners', 'Lead funnel'], rename: { 'Channel partners': 'Partners', 'Lead funnel': 'Results' }, pre: 'Leads' },
    procurement: { box: '#procurement-list', order: ['Purchase orders', 'Bills', 'Expediting', 'RFQs', 'Vendors'], rename: { 'Purchase orders': 'Orders', Expediting: 'Late', RFQs: 'Quotes' } },
    site: { box: '#site-list', order: ['Recent reports', 'Milestones', 'Snags'], rename: { 'Recent reports': 'Reports' } },
    stores: { box: '#stk-body', order: ['Stock on hand', 'Recent movements'], rename: { 'Stock on hand': 'In stock', 'Recent movements': 'In and out' } },
    contractors: { box: '#con-list', order: ['Work orders', 'Contractors'] },
  };
  const chosen = {};   // screen -> the part open now; kept while the person moves around, forgotten on reload
  const TOGGLES = new Set(['quality', 'collections', 'possession', 'snags', 'dlp']);   // rows of buttons that are really a switch
  const setIf = (el, name, on) => { if (el.hasAttribute(name) !== on) el.toggleAttribute(name, on); };

  function sections() {
    const c = SECTIONS[currentPage], box = c && main.querySelector(c.box); if (!box) return;
    const heads = [...box.children].filter((x) => x.tagName === 'H3'); if (heads.length < 2) return;
    const parts = new Map([[null, []]]); let at = null;
    for (const x of box.children) { if (x.classList.contains('fl-sections') || x.classList.contains('long-list-end')) continue; if (x.tagName === 'H3') { at = x.textContent.trim(); parts.set(at, []); } parts.get(at).push(x); }
    const names = [...c.order.filter((n) => parts.has(n)), ...[...parts.keys()].filter((n) => n && !c.order.includes(n))];
    if (!names.includes(chosen[currentPage])) chosen[currentPage] = names[0];
    const now = chosen[currentPage];
    for (const [name, list] of parts) for (const x of list) setIf(x, 'data-fl-off', name === null ? !!c.pre && c.pre !== now && !x.querySelector('.fl-tuck') : name !== now || x.tagName === 'H3');
    let bar = box.querySelector(':scope > .fl-sections');
    if (!bar) { bar = document.createElement('div'); bar.className = 'fl-seg fl-sections'; bar.setAttribute('role', 'group'); bar.setAttribute('aria-label', 'Show'); box.prepend(bar); }
    const sig = names.join('|') + '>' + now; if (bar.dataset.sig === sig) return; bar.dataset.sig = sig;
    bar.innerHTML = names.map((n) => `<button type="button" data-sec="${esc(n)}"${n === now ? ' class="on" aria-pressed="true"' : ' aria-pressed="false"'}>${esc((c.rename || {})[n] || n)}</button>`).join('');
    bar.querySelectorAll('[data-sec]').forEach((b) => { b.onclick = () => { chosen[currentPage] = b.dataset.sec; tidy(); }; });
  }
  // A jump to something in a part that is not open opens that part first
  const _jump = Element.prototype.scrollIntoView;
  Element.prototype.scrollIntoView = function () {
    let x = this.closest('[data-fl-off]');
    if (x) { while (x && x.tagName !== 'H3') x = x.previousElementSibling; if (x) { chosen[currentPage] = x.textContent.trim(); tidy(); } }
    return _jump.apply(this, arguments);
  };

  // Pictures in front of button names become the CRM's own line icons
  const EMOJI = /^\s*([\u2190-\u21FF\u2300-\u23FF\u2600-\u27BF\u2795-\u2797\u2B00-\u2BFF]|[\u{1F300}-\u{1FAFF}])\uFE0F?\s*(?=\S)/u;
  const EMOJI_ICON = { '🤝': 'userplus', '🏠': 'home', '📊': 'g-sales', '📷': 'camera', '⚠': 'alert', '📐': 'drawings', '📤': 'upload', '📥': 'download', '⚖': 'settings', '➕': 'plus', '🚚': 'procurement', '📄': 'documents', '🛒': 'procurement', '📋': 'clipboard', '📝': 'clipboard', '👷': 'userplus', '⬇': 'download', '⬆': 'upload', '🔗': 'sharelinks', '📞': 'phone', '✅': 'approve' };
  function plainButton(b) {
    const n = b.firstChild; if (!n || n.nodeType !== 3) return;
    const m = n.nodeValue.match(EMOJI), plus = !m && /^\s*\+\s+(?=\S)/.exec(n.nodeValue); if (!m && !plus) return;
    const ic = plus ? 'plus' : EMOJI_ICON[m[1]]; if (!ic) return;
    n.nodeValue = n.nodeValue.slice((m || plus)[0].length); b.insertAdjacentHTML('afterbegin', icon(ic));
  }

  const isFile = (b) => /\((CSV|Excel)[^)]*\)\s*$|\bCSV$|^Download/i.test(b.textContent.trim());
  const RARE = new Set(['ms-baseline', 'rp-num', 'u-logout-all', 'pt-sync']);   // once in a while: always behind "More"
  function actions() {
    const h1 = main.querySelector('h1'); if (!h1 || currentPage === 'home' || currentPage === 'more' || currentPage === 'branding' || currentPage.startsWith('area-')) return;
    // the row of full-width buttons most screens start with
    const rows = [...main.querySelectorAll('.grid')].filter((g) => g.childElementCount && !g.closest('.card,.modal') && [...g.children].every((x) => x.matches('.btn') && !x.dataset.go));
    const first = rows[0]; let tucked = [];
    rows.forEach((r) => r.classList.add('fl-acts'));
    if (first) {
      const all = [...first.children].filter((x) => !x.classList.contains('fl-morebtn')), show = all.length === (phone.matches ? 2 : 3) ? all.length : phone.matches ? 1 : 2;
      all.forEach((b, i) => { b.classList.remove('btn-full'); b.classList.toggle('fl-tuck', i >= show); }); tucked = all.slice(show);
    }
    main.querySelectorAll('.btn').forEach((b) => { if ((RARE.has(b.id) || (isFile(b) && !b.closest('table'))) && !b.closest('.card,.modal,.empty-state,.fl-acts')) { b.classList.add('fl-tuck'); tucked.push(b); } });
    // a row that has nothing left to show leaves no gap
    tucked.forEach((b) => { let x = b.parentElement; while (x && x !== main && x !== first && ![...x.childNodes].some((n) => (n.nodeType === 3 ? n.nodeValue.trim() : n.nodeType === 1 && !n.matches('.fl-tuck,[data-fl-empty]')))) { setIf(x, 'data-fl-empty', true); x = x.parentElement; } });
    let more = main.querySelector('.fl-morebtn');
    if (!tucked.length) { if (more) more.remove(); return; }
    if (!more) { more = document.createElement('button'); more.type = 'button'; more.className = 'btn fl-morebtn'; more.setAttribute('aria-haspopup', 'true'); more.innerHTML = `${icon('more')}More`; more.onclick = () => openMore(more); }
    if (first ? more.parentElement !== first || more !== first.lastElementChild : !more.isConnected) {
      if (first) first.append(more);
      else { let row = main.querySelector('.fl-acts') || [...main.querySelectorAll('.row-btns')].find((x) => !x.closest('.card,.fl-seg') && x.querySelector('.btn-primary:not(.fl-tuck)')); if (!row) { row = document.createElement('div'); row.className = 'fl-acts'; let at = h1; while (at.nextElementSibling && at.nextElementSibling.matches('.help')) at = at.nextElementSibling; (h1.parentElement === main ? at : h1.parentElement).after(row); } row.append(more); }
    }
  }
  let closeMenu = null;
  // A card with many buttons keeps its main ones (at least two); the others go behind its own "More"
  function cardButtons() {
    main.querySelectorAll('.card .row-btns:not(.fl-seg):not(.fl-setup *)').forEach((row) => {
      const all = [...row.children].filter((x) => x.matches('.btn') && !x.classList.contains('fl-cardmore')); let more = row.querySelector(':scope > .fl-cardmore');
      if (all.length < 5 || all.length !== row.childElementCount - (more ? 1 : 0)) { if (more) { more.remove(); all.forEach((b) => b.classList.remove('fl-tuck')); } return; }
      const main1 = all.filter((b) => b.classList.contains('btn-primary')), keep = new Set([...main1, ...all.filter((b) => !main1.includes(b))].slice(0, Math.max(2, main1.length)));
      all.forEach((b) => b.classList.toggle('fl-tuck', !keep.has(b)));
      if (!more) { more = document.createElement('button'); more.type = 'button'; more.className = 'btn small fl-cardmore'; more.setAttribute('aria-haspopup', 'true'); more.innerHTML = `${icon('more')}More`; more.onclick = (e) => { e.stopPropagation(); openMore(more, [...row.querySelectorAll('.btn.fl-tuck')]); }; row.append(more); }
    });
  }

  function openMore(btn, own) {
    if (closeMenu) { closeMenu(); return; }
    const list = own || [...main.querySelectorAll('.btn.fl-tuck')].filter((b) => !b.closest('.card')), box = document.createElement('div'); box.className = 'fl-menu'; box.setAttribute('role', 'menu');
    list.forEach((b) => {
      const x = document.createElement('button'); x.type = 'button'; x.setAttribute('role', 'menuitem'); x.disabled = !!b.disabled; if (b.classList.contains('btn-danger')) x.className = 'danger';
      const pic = b.querySelector('svg.i'); x.innerHTML = (pic ? pic.outerHTML : icon(isFile(b) ? 'download' : 'more')) + `<span>${esc(b.textContent.trim())}</span>`;
      x.onclick = () => { closeMenu(); b.click(); }; box.append(x);
    });
    document.body.append(box);
    const r = btn.getBoundingClientRect(), w = box.offsetWidth, h = box.offsetHeight, left = Math.max(12, Math.min(r.left, innerWidth - w - 12));
    box.style.left = left + 'px'; box.style.top = (r.bottom + 8 + h > innerHeight - 12 ? Math.max(12, r.top - h - 8) : r.bottom + 8) + 'px'; box.style.setProperty('--ox', (r.left - left) + 'px');
    btn.setAttribute('aria-expanded', 'true');
    const away = (e) => { if (!box.contains(e.target) && !btn.contains(e.target)) closeMenu(); };
    const keys = (e) => {
      if (e.key === 'Escape') { e.stopImmediatePropagation(); closeMenu(); btn.focus(); }
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); const k = [...box.children], i = k.indexOf(document.activeElement); k[(i + (e.key === 'ArrowDown' ? 1 : -1) + k.length) % k.length].focus(); }
    };
    closeMenu = () => { box.remove(); btn.setAttribute('aria-expanded', 'false'); document.removeEventListener('pointerdown', away, true); document.removeEventListener('keydown', keys, true); window.removeEventListener('scroll', closeMenu); closeMenu = null; };
    document.addEventListener('pointerdown', away, true); document.addEventListener('keydown', keys, true); window.addEventListener('scroll', closeMenu, { passive: true });
    if (box.firstElementChild) box.firstElementChild.focus({ preventScroll: true });
  }

  // A long explanation under the title shows its first line; tap to read all of it
  function shortHelp() {
    main.querySelectorAll('.help').forEach(shorten);
  }
  function shorten(h) {
    if (h.closest('.card,.modal,.field,form') || h.dataset.short || h.querySelector('a,button,input,b') || h.textContent.trim().length < 110) return;
    h.dataset.short = '1'; h.classList.add('fl-more-text'); h.tabIndex = 0; h.setAttribute('role', 'button'); h.setAttribute('aria-expanded', 'false');
    const flip = () => { const on = h.classList.toggle('open'); h.setAttribute('aria-expanded', String(on)); };
    h.onclick = flip; h.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); flip(); } };
  }

  // The title says the same word as the menu and the switch above it
  function title() {
    const h = main.querySelector('h1'); if (!h || h.firstElementChild || currentPage === 'branding') return;
    const at = whereIs(currentPage, layout()), me = at.area && at.siblings.find((s) => s.route === currentPage);
    if (me && h.textContent !== me.label) h.textContent = me.label;
  }

  // Inside a project there is only one project to choose: the empty choice goes away. Its value stays, so the screen works as before.
  function oneChoice() {
    main.querySelectorAll('.field > select').forEach((x) => { const l = x.parentElement.querySelector('label'); if (l && /project/i.test(l.textContent) && !x.closest('.card,.modal')) setIf(x.parentElement, 'data-fl-empty', x.options.length === 1); });
  }

  const eyes = new MutationObserver(() => tidy());
  // Runs before the browser draws, so nothing jumps. The watcher rests while this makes its own changes.
  function tidy() {
    if (!currentUser || document.body.classList.contains('guest')) return;
    eyes.disconnect();
    try {
      document.querySelectorAll('#app-main .btn, .modal .btn').forEach(plainButton);
      if (TOGGLES.has(currentPage)) { const r = [...main.querySelectorAll('.row-btns')].find((x) => !x.closest('.card') && x.childElementCount > 1 && x.querySelector('.btn-primary')); if (r) r.classList.add('fl-seg'); }
      title(); oneChoice(); actions(); cardButtons(); sections(); shortHelp();
    } catch (e) { console.error('tidy', e); /* never block a screen */ }
    eyes.observe(main, { childList: true, subtree: true });
  }
  eyes.observe(main, { childList: true, subtree: true });
  new MutationObserver((cs) => { for (const c of cs) for (const n of c.addedNodes) if (n.nodeType === 1 && n.classList.contains('modal-overlay')) n.querySelectorAll('.btn').forEach(plainButton); }).observe(document.body, { childList: true });
  phone.addEventListener('change', () => { if (currentUser && !document.querySelector('.modal-overlay')) { paintSubNav(); tidy(); } });

  // ---------- search: screens and jobs too, and Ctrl+K ----------
  const ALSO = { approvals: 'iod cc noc approval permission', stacking: 'flats inventory unit wing', procurement: 'po purchase order vendor rfq indent bill grn', contractors: 'work order ra bill labour', collections: 'dues overdue receivable follow up', demandletters: 'demand letter', rera: 'escrow 70%', sales: 'lead booking customer broker partner', dlp: 'defect complaint', possession: 'keys handover', stores: 'stock cement steel material', users: 'permission role password staff', settings: 'limits gst tax rates', storage: 'drive backup', petty: 'cash expense', site: 'dpr report labour milestone', boq: 'quantity rate', chsvault: 'society chs conveyance', approve: 'approve reject waiting', reports: 'cash flow aging mis' };
  function found(q) {
    const L = layout(), hit = (s) => q.split(/\s+/).every((w) => s.toLowerCase().includes(w));
    const screens = [...L.pairs.flatMap((p) => p.items.map((s) => ({ ...s, about: p.name, icon: p.icon }))), ...L.rows, ...L.areas.flatMap((a) => a.now.flatMap(([, l]) => l.map((s) => ({ ...s, tone: a.key }))))];
    return [...jobs().filter((j) => hit(`${j.t} ${j.d} new add`)).map((j) => ({ label: j.t, about: j.d, icon: j.icon, job: j })), ...screens.filter((s) => hit(`${s.label} ${s.about || ''} ${ALSO[s.route] || ''}`))].slice(0, 6);
  }
  document.addEventListener('input', (e) => {
    if (e.target.id !== 'gs-q' || !currentUser) return;
    let box = $('gs-screens'); if (!box) { box = document.createElement('div'); box.id = 'gs-screens'; $('gs-out').before(box); }
    const q = e.target.value.trim().toLowerCase(), list = q.length < 2 ? [] : found(q);
    box.innerHTML = list.length ? `<div class="fl-list" style="box-shadow:none;margin:0 0 10px">${list.map((s, i) => `<button type="button" class="fl-row" data-n="${i}"><span class="fl-ico ${s.tone || ''}">${icon(s.icon || s.route)}</span><span class="tx"><b>${esc(s.label)}</b><small>${esc(s.about || '')}</small></span>${chev()}</button>`).join('')}</div>` : '';
    box.querySelectorAll('[data-n]').forEach((b) => { b.onclick = () => { const s = list[Number(b.dataset.n)]; $('gs-close').click(); if (s.job) start(s.job); else navigate(s.route); }; });
  });
  document.addEventListener('keydown', (e) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k' && currentUser && !document.querySelector('.modal-overlay')) { e.preventDefault(); $('btn-search').click(); } });

  Object.assign(ICONS, { plus: 'M12 5v14M5 12h14', updown: 'M8 9l4-4 4 4M8 15l4 4 4-4', camera: 'M4 8h3l2-3h6l2 3h3v11H4zM12 17a3.500 3.500 0 100-7 3.500 3.500 0 000 7z', upload: 'M12 15V3M7 8l5-5 5 5M4 21h16', phone: 'M5 4h4l2 5-2.500 1.500a11 11 0 005 5L15 13l5 2v4a2 2 0 01-2 2A16 16 0 013 6a2 2 0 012-2z' });

  const _render = renderApp;
  renderApp = function () { // eslint-disable-line no-global-assign
    if (closeMenu) closeMenu();
    const r = _render.apply(this, arguments);
    if (currentUser) { paintTabs(); tidy(); } else { const b = $('fl-strip'); if (b) b.remove(); }
    return r;
  };

  return { AREAS, layout, whereIs, jobs, start, openNew, itemsHtml, rowHtml, go, areaRoute, count, inProject };
})();
// the page of a menu group, for the "same screen after a refresh" rule in access.js
function areaRouteOf(group) { const a = group && FLOW.AREAS.find((x) => x.match.test(group)); return a ? FLOW.areaRoute(a.key) : ''; }
