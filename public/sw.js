/* ARS LMS service worker.
   Caches ONLY the static application shell + brand assets (/assets/**) and the offline page.
   Never caches: HTML pages, /api, /stream, /resource, /thumb, /certificate, /admin, POSTs, or anything authenticated. */
const VERSION = 'ars-lms-v1';
const SCOPE = new URL(self.registration.scope).pathname.replace(/\/$/, '');
const SHELL = [
  '/offline',
  '/assets/css/app.css', '/assets/js/app.js', '/assets/js/theme.js',
  '/assets/branding/logos/ars_lms_horizontal_light.png', '/assets/branding/logos/ars_lms_horizontal_dark.png',
  '/assets/branding/app/icon-192.png', '/assets/branding/favicons/favicon-32.png',
].map(p => SCOPE + p);

self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION).then(c => Promise.all(SHELL.map(u => c.add(new Request(u, { credentials: 'same-origin' })).catch(() => {})))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;
  const path = url.pathname.slice(SCOPE.length);

  // Static assets: stale-while-revalidate (vendor/hls and player are cacheable too — they contain no secrets).
  if (path.startsWith('/assets/')) {
    e.respondWith(caches.open(VERSION).then(async cache => {
      const hit = await cache.match(req, { ignoreSearch: false });
      const net = fetch(req).then(res => { if (res.ok) cache.put(req, res.clone()); return res; }).catch(() => hit);
      return hit || net;
    }));
    return;
  }

  // Page navigations: always network; only when offline show the branded offline page. HTML is never stored.
  if (req.mode === 'navigate') {
    e.respondWith(fetch(req).catch(() => caches.match(SCOPE + '/offline')));
  }
  // Everything else (API, streams, resources, thumbs, certificates): untouched -> straight to network, never cached.
});

self.addEventListener('message', e => { if (e.data === 'skipWaiting') self.skipWaiting(); });
