/**
 * Service worker: makes Manatee work offline.
 *
 * It lives next to index.html so its scope covers the whole app, and every path
 * is relative, so the app works from a sub-folder (for example GitHub Pages).
 * Files are served from the cache straight away and refreshed in the
 * background, so a new version shows up on the next visit.
 */
const VERSION = 'manatee-v3';
const FILES = [
  './',
  'index.html',
  'src/app.js',
  'src/parser.js',
  'src/layout.js',
  'src/renderer.js',
  'src/camera.js',
  'src/styles.css',
  'vendor/pico/pico.min.css',
  'favicon.svg',
  'favicon.ico',
  'manifest.webmanifest',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(VERSION)
      .then((cache) => cache.addAll(FILES.map((f) => new URL(f, self.registration.scope))))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('manatee-') && k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // The app page: the diagram lives in ?d=..., so every such address uses the cached page.
  const scopePath = new URL(self.registration.scope).pathname;
  const isApp = url.pathname === scopePath || url.pathname === `${scopePath}index.html`;
  if (req.mode === 'navigate' && isApp) {
    event.respondWith(
      caches.open(VERSION).then(async (cache) => {
        const cached = await cache.match(new URL('index.html', self.registration.scope));
        const fresh = fetch(req)
          .then((res) => {
            if (res.ok) cache.put(new URL('index.html', self.registration.scope), res.clone());
            return res;
          })
          .catch(() => null);
        if (cached) {
          event.waitUntil(fresh);
          return cached;
        }
        return (await fresh) || new Response('Manatee is offline and has not been saved on this device yet.', { status: 503, headers: { 'Content-Type': 'text/plain' } });
      }),
    );
    return;
  }

  event.respondWith(
    caches.open(VERSION).then(async (cache) => {
      const cached = await cache.match(req, { ignoreSearch: true });
      const fresh = fetch(req)
        .then((res) => {
          if (res.ok) cache.put(req, res.clone());
          return res;
        })
        .catch(() => null);
      if (cached) {
        event.waitUntil(fresh);
        return cached;
      }
      return (await fresh) || Response.error();
    }),
  );
});
