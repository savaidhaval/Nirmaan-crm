// apple.js — Apple-style screen flow (pairs with apple.css). Presentation only: no network calls, no data.
// 1. Tab switch fades in; opening a screen that is not a tab slides in from the right (like iPhone "push").
// 2. Tapping the tab you are already on scrolls back to the top.
// 3. A screen that is not in the tab bar lights up the "Menu" tab, so you always know where you are.
// 4. When the big screen title scrolls away, a small title appears in the top bar (iPhone "large title").
// Everything stays still for people who turn motion off.
(function () {
  const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let lastPage = null;

  function tabRoutes() {
    try { return new Set(getBottomNavItems(currentUser.role).map((i) => i.route)); } catch (e) { return new Set(); }
  }

  // ----- 1 + 2: screen change motion and tap-again-to-top -----
  if (typeof navigate === 'function') {
    const _nav = navigate;
    let navScope = null;   // the project open when the current screen was drawn
    navigate = function (route) { // eslint-disable-line no-global-assign
      // same tab again scrolls to the top, but not after a project was picked or switched: "home" is then another screen
      if (route === currentPage && tabRoutes().has(route) && navScope === (typeof scopeProject !== 'undefined' ? scopeProject : null)) {
        window.scrollTo({ top: 0, behavior: reduce ? 'auto' : 'smooth' });
        return undefined;
      }
      document.body.dataset.apFlow = tabRoutes().has(route) ? 'tab' : 'push';
      navScope = typeof scopeProject !== 'undefined' ? scopeProject : null;
      return _nav.apply(this, arguments);
    };
  }

  function enter() {
    const page = typeof currentPage !== 'undefined' ? currentPage : '';
    if (reduce || page === lastPage) { lastPage = page; return; }
    lastPage = page;
    const nodes = [document.getElementById('app-main'), document.getElementById('ls-module-hero')];
    nodes.forEach((n) => { if (!n) return; n.classList.remove('ap-enter'); void n.offsetWidth; n.classList.add('ap-enter'); });
    clearTimeout(enter.t);
    enter.t = setTimeout(() => nodes.forEach((n) => n && n.classList.remove('ap-enter')), 600);
  }

  // ----- 3: Menu tab lights up for screens outside the tab bar -----
  function markTab() {
    const nav = document.getElementById('bottom-nav');
    if (!nav || nav.querySelector('.nav-item.active')) return;
    const items = nav.querySelectorAll('.nav-item');
    if (items.length) items[items.length - 1].classList.add('active');
  }

  // ----- 4: small title in the top bar once the big title has scrolled away -----
  let io = null;
  function largeTitle() {
    const bar = document.querySelector('.topbar');
    if (!bar) return;
    let t = document.getElementById('ap-navtitle');
    if (!t) { t = document.createElement('div'); t.id = 'ap-navtitle'; t.setAttribute('aria-hidden', 'true'); bar.insertBefore(t, bar.querySelector('.top-right')); }
    const big = document.querySelector('#ls-module-hero .ls-hero-title') || document.querySelector('#app-main h1');
    t.textContent = big ? big.textContent.trim() : '';
    bar.classList.remove('ap-titled');
    if (io) io.disconnect();
    if (!big || !('IntersectionObserver' in window)) return;
    io = new IntersectionObserver(([e]) => { bar.classList.toggle('ap-titled', !e.isIntersecting && e.boundingClientRect.top < 80); }, { rootMargin: '-64px 0px 0px 0px' });
    io.observe(big);
  }

  if (typeof renderApp === 'function') {
    const _ra = renderApp;
    renderApp = function () { // eslint-disable-line no-global-assign
      const res = _ra.apply(this, arguments);
      try { enter(); markTab(); setTimeout(largeTitle, 400); } catch (e) { /* decoration only */ }
      return res;
    };
  }
})();
