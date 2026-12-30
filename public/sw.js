/* BigWin1CR — PWA service worker (v24).
   Strategy: network-first for pages and code assets (always fresh), cache-first for images.
   /api/*: network-only (never cached). */
const CACHE = 'bigwin1cr-v25';
const CORE_ASSETS = [
  '/',
  '/index.html',
  '/styles.css',
  '/app.js',
  '/pay.js',
  '/home.css',
  '/home.js',
  '/bonuses.css',
  '/bonuses.js',
  '/vip.css',
  '/vip.js',
  '/rewards.css',
  '/manifest.webmanifest',
  '/img/icon-192.png',
  '/img/icon-512.png',
  '/img/icon-maskable-512.png',
  '/img/apple-touch-icon.png',
  '/img/favicon-32.png',
  '/img/favicon-16.png',
  '/favicon.ico',
  '/img/home/brand-logo.webp',
  '/img/home/hero-brand-logo.webp',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE)
      .then((cache) => cache.addAll(CORE_ASSETS).catch(() => undefined))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

function putCache(req, res) {
  try {
    if (res && res.ok && res.type === 'basic') {
      const copy = res.clone();
      caches.open(CACHE).then((c) => c.put(req, copy)).catch(() => {});
    }
  } catch { /* ignore */ }
  return res;
}

function networkFirst(req, fallback) {
  return fetch(req, { cache: 'no-cache' })
    .then((res) => putCache(req, res))
    .catch(() => caches.match(req).then((hit) => hit || fallback));
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  let url;
  try { url = new URL(req.url); } catch { return; }
  if (url.origin !== self.location.origin) return;

  // API calls always go straight to the network and are never cached.
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/wallet/') || url.pathname.startsWith('/player/')) return;

  // Page navigations: network-first, fall back to cached shell when offline.
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req, { cache: 'no-cache' })
        .then((res) => putCache(req, res))
        .catch(() => caches.match(req).then((hit) => hit || caches.match('/index.html') || caches.match('/')))
    );
    return;
  }

  // Images (covers, logos, icons): cache-first — they never change.
  if (url.pathname.startsWith('/img/')) {
    event.respondWith(
      caches.match(req).then((hit) => hit || fetch(req).then((res) => putCache(req, res)))
    );
    return;
  }

  // Everything else (JS, CSS, JSON, fonts): network-first so updates show immediately.
  event.respondWith(networkFirst(req, caches.match(req)));
});
