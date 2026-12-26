// speed.js — makes screens open sooner. Loaded after every page file; adds no new screen and no new data.
// 1. A screen that needs several lists asks for all of them at once instead of one after the other (WARM below). The page code
//    is unchanged: its own requests find the answers already here or on the way (public/ui.js shares them).
// 2. A list of hundreds of cards comes in by the batch: the first ones at once, the next ones as you scroll towards them.
// 3. When a new version of the CRM has been downloaded in the background, a small bar offers to open it. It never reloads by
//    itself, so nothing being typed is lost.
(function () {
  // Screen -> what it reads, for the roles that may read all of it. P becomes the open project's number.
  const OFFICE = ['owner', 'pm', 'accounts'];
  const WARM = {
    sales: ['/api/sales/leads', '/api/sales/bookings', '/api/sales/inventory?project_id=P', '/api/sales/followups', '/api/sales/receipt-requests', '/api/sales/partners', '/api/reports/funnel'],
    dashboard: ['/api/reports/stacking?project_id=P'],
    insights: ['/api/reports/pack?project_id=P'],
    pricing: ['/api/areas?project_id=P'],
    approve: ['/api/approvals/mobile'],
    reception: ['/api/sales/checkins'],
    tally: ['/api/tally/log'],
    chsvault: ['/api/chs/society?project_id=P', '/api/chs/expenses?project_id=P', '/api/chs/statement?project_id=P'],
  };
  function warm() {
    if (!currentUser || !scopeProject || !OFFICE.includes(currentUser.role) || !navigator.onLine) return;
    for (const p of WARM[currentPage] || []) api(p.replace('P', scopeProject)).catch(() => { /* the screen itself reports any problem */ });
  }
  const _renderAppSpeed = renderApp;
  renderApp = function () { try { warm(); } catch (e) { /* never block the screen */ } return _renderAppSpeed.apply(this, arguments); }; // eslint-disable-line no-global-assign

  // ---- long lists ----
  // The page code writes the whole list as before. Before the browser draws it, everything after the first BATCH cards is set
  // to wait (data-later, see app.css). They stay in the page, so buttons, ids and filters on them keep working.
  const LONG = 60, BATCH = 40;
  const main = document.querySelector('.main');
  if (main && 'IntersectionObserver' in window) {
    // Everything after the last shown card waits, headings included, so the order on the screen never looks wrong.
    const show = (box, upTo) => { let n = 0; for (const c of [...box.querySelectorAll(':scope > [data-later]')]) { c.removeAttribute('data-later'); if (upTo ? c === upTo : ++n >= BATCH) return; } };
    const near = new IntersectionObserver((seen) => {
      for (const s of seen) {
        const end = s.target; if (!s.isIntersecting) continue; near.unobserve(end); if (!end.parentElement) continue;
        show(end.parentElement); if (end.parentElement.querySelector(':scope > [data-later]')) near.observe(end); else end.remove();   // observed again: fires again if still near
      }
    }, { rootMargin: '1500px 0px' });
    const shorten = (box) => {
      if (box.childElementCount < LONG || box.querySelector(':scope > .long-list-end')) return;
      const cards = box.querySelectorAll(':scope > .card'); if (cards.length < LONG) return;
      box.classList.add('long-list');
      for (let c = cards[BATCH - 1].nextElementSibling; c; c = c.nextElementSibling) c.setAttribute('data-later', '');
      const end = document.createElement('div'); end.className = 'long-list-end'; end.setAttribute('aria-hidden', 'true');
      box.append(end); near.observe(end);
    };
    // A "jump to" lands on its target even when the target was still waiting.
    const jump = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = function () { const w = this.closest('[data-later]'); if (w) show(w.parentElement, w); return jump.apply(this, arguments); };
    new MutationObserver((changes) => {
      const boxes = new Set();
      for (const c of changes) {
        if (c.target.childElementCount >= LONG) boxes.add(c.target);
        for (const n of c.addedNodes) if (n.nodeType === 1 && n.childElementCount) for (const card of n.querySelectorAll('.card:nth-child(60)')) boxes.add(card.parentElement); // 60 = LONG
      }
      boxes.forEach(shorten);
    }).observe(main, { childList: true, subtree: true });
  }

  // ---- a new version is ready ----
  if (!('serviceWorker' in navigator)) return;
  const hadVersion = !!navigator.serviceWorker.controller;   // false on the very first visit: there is nothing older to replace
  let offered = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadVersion || offered) return; offered = true;
    const bar = document.createElement('div'); bar.className = 'update-bar'; bar.setAttribute('role', 'status');
    bar.innerHTML = '<span>A newer version is ready.</span><button type="button" class="btn small btn-primary">Refresh now</button><button type="button" class="btn small">Later</button>';
    const [now, later] = bar.querySelectorAll('button');
    now.onclick = () => location.reload(); later.onclick = () => bar.remove();
    document.body.appendChild(bar);
  });
  // An installed app can stay open for days: look for a new version when the person comes back to it, at most once an hour.
  let looked = Date.now();
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible' || Date.now() - looked < 3600000) return; looked = Date.now();
    navigator.serviceWorker.getRegistration().then((r) => r && r.update()).catch(() => {});
  });
})();
