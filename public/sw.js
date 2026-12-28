const CACHE_NAME = 's5-stock-board-v33';
const PRECACHE_ASSETS = [
  './',
  './index.html',
  './manifest.webmanifest',
  './icon.svg',
  './pwa-192.png',
  './pwa-512.png',
  './apple-touch-icon.png',
];

// Vite content-hashed immutable build assets under ./assets/
const HASHED_ASSET_RE = /\/assets\/[^/]+-[A-Za-z0-9_-]{6,}\.(?:js|mjs|css|woff2?|png|svg|webp)$/i;

function isValidResponseForUrl(url, res) {
  if (!res || res.status !== 200) return false;
  if (res.type !== 'basic' && res.type !== 'cors') return false;
  const ct = (res.headers.get('content-type') || '').toLowerCase();
  if (url.pathname.endsWith('.js') || url.pathname.endsWith('.mjs')) {
    return ct.includes('javascript') || ct.includes('ecmascript');
  }
  if (url.pathname.endsWith('.css')) {
    return ct.includes('text/css');
  }
  return true;
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) =>
        Promise.all(
          PRECACHE_ASSETS.map((asset) => {
            const req =
              asset === './' || asset === './index.html'
                ? new Request(asset, { cache: 'reload' })
                : asset;
            return cache.add(req);
          }),
        ),
      )
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  // Only cache same-origin app shell & static assets; never cache external real-time market feeds
  if (url.origin !== self.location.origin) return;
  // Never intercept SW script itself so browser update checks always hit the network directly
  if (url.pathname.endsWith('/sw.js')) return;
  // Honor explicit cache-bypassing version/health probes directly against the network
  if (req.cache === 'no-store') return;

  // 1. HTML document navigation: Network-First with ETag revalidation; fall back to cached shell offline
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req.url, { cache: 'no-cache', credentials: 'same-origin' })
        .then((res) => {
          if (res.redirected) {
            return Response.redirect(res.url, 302);
          }
          const ct = (res.headers.get('content-type') || '').toLowerCase();
          if (
            res.status === 200 &&
            (res.type === 'basic' || res.type === 'cors') &&
            ct.includes('text/html')
          ) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(req, copy)).catch(() => {});
          }
          return res;
        })
        .catch(() => caches.match(req).then((cached) => cached || caches.match('./index.html'))),
    );
    return;
  }

  // 2. Vite content-hashed immutable assets: Cache-First with strict MIME check (NEVER fall back to index.html)
  if (HASHED_ASSET_RE.test(url.pathname)) {
    event.respondWith(
      caches.match(req).then((cached) => {
        if (cached && isValidResponseForUrl(url, cached)) {
          return cached;
        }
        return fetch(req).then((res) => {
          if (isValidResponseForUrl(url, res)) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(req, copy)).catch(() => {});
          }
          return res;
        });
      }),
    );
    return;
  }

  // 3. Other same-origin static files (manifest, icons): Network-First with cache fallback (NO HTML fallback)
  event.respondWith(
    fetch(req)
      .then((res) => {
        if (isValidResponseForUrl(url, res)) {
          const copy = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(req, copy)).catch(() => {});
        }
        return res;
      })
      .catch(() => caches.match(req).then((cached) => cached || Response.error())),
  );
});
