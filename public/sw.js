// sw.js — PWA service worker. Keeps the page files (never API answers or documents) on the phone.
// The page files are opened from the phone first, so the app opens at once and also with no signal. They cannot go stale:
// the VERSION below is a fingerprint of all of them, so any change to any file makes a new version, which is downloaded
// complete in the background and then offered to the person (public/speed.js). After changing a file in public/, run
//   node scripts/shell-version.mjs
// The tests fail if that was forgotten.
const VERSION = 'c67fe132cf7f';
const CACHE_NAME = 'nirmaan-shell-' + VERSION;
const PHOTO_CACHE = 'nirmaan-photos';   // kept across versions: a photo's name never changes meaning
const SHELL_URLS = ['/', '/login.html', '/app.css', '/ui.js', '/app.js', '/pages.js', '/pages2.js', '/pages3.js', '/pages4.js', '/pages5.js', '/pages6.js', '/pages7.js', '/pages8.js', '/pages9.js', '/pages10.js', '/pages11.js', '/pages12.js', '/pages13.js', '/pages14.js', '/pages15.js', '/pages16.js', '/pages17.js', '/pages18.js', '/pages19.js', '/pages20.js', '/pages21.js', '/pages22.js', '/pages23.js', '/pages24.js', '/pages25.js', '/pages26.js', '/pages27.js', '/pages28.js', '/pages29.js', '/qr.js', '/pages30.js', '/pages32.js', '/pages34.js', '/pages35.js', '/pages36.js', '/docx.js', '/pages37.js', '/pages38.js', '/pages39.js', '/pages31.js', '/pages33.js', '/pages40.js', '/pages41.js', '/pages42.js', '/pages43.js', '/pages44.js', '/pages45.js', '/pages46.js', '/pages47.js', '/pages48.js', '/pages49.js', '/pages50.js', '/pages51.js', '/identity/brand-kit.css', '/glass.css', '/identity/brand-tokens.css', '/identity/logo-horizontal.png', '/identity/icon-mark.png', '/identity/favicon.svg', '/identity/fonts/bonum-400.woff2', '/identity/fonts/bonum-700.woff2', '/identity/fonts/bonum-400-italic.woff2', '/identity/fonts/bonum-700-italic.woff2', '/identity/fonts/inter-400.woff2', '/identity/fonts/inter-600.woff2', '/identity/fonts/jakarta-700.woff2', '/identity/fonts/jakarta-800.woff2', '/install.js', '/charts.js', '/manifest.json', '/limestone.css', '/tokens.css', '/apple.css', '/flow.css', '/flow.js', '/brandstudio.js', '/apple.js', '/speed.js', '/access.js', '/guard.js', '/tidy.js', '/oneproject.js', '/pwreset.js'];

// Download every page file, or keep the old version: a half-downloaded version is never used.
async function fetchFile(url) {
  for (let i = 0; ; i++) {
    try {
      const res = await fetch(url, { cache: 'no-cache' });
      if (!res.ok) throw new Error(url + ' ' + res.status);
      return res.redirected ? new Response(await res.blob(), { headers: res.headers }) : res;   // a browser refuses to open a page from a stored redirect
    } catch (e) {
      if (i >= 2) throw e;
      await new Promise((r) => setTimeout(r, 500 * 2 ** i + Math.random() * 300));   // a weak signal: wait a little longer each time
    }
  }
}
self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const files = await Promise.all(SHELL_URLS.map(async (u) => [u, await fetchFile(u)]));
    const cache = await caches.open(CACHE_NAME);
    await Promise.all(files.map(([u, res]) => cache.put(u, res)));
    await self.skipWaiting();
  })());
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== location.origin) return;
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/files/') || url.pathname.startsWith('/s/')) return;
  const page = url.pathname === '/index.html' ? '/' : url.pathname;
  if (SHELL_URLS.includes(page)) {
    event.respondWith(caches.open(CACHE_NAME).then((c) => c.match(page)).then((hit) => hit || fetch(req)));
    return;
  }
  if (url.pathname.startsWith('/img/photos/')) {
    // Photos are kept only after they have been seen once, so a phone never downloads all of them up front.
    event.respondWith(caches.open(PHOTO_CACHE).then(async (c) => {
      const hit = await c.match(req); if (hit) return hit;
      const res = await fetch(req); if (res.ok) c.put(req, res.clone()); return res;
    }));
    return;
  }
  if (req.mode === 'navigate') event.respondWith(fetch(req).catch(() => caches.match('/').then((hit) => hit || Response.error())));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME && k !== PHOTO_CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});
