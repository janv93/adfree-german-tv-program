// Service worker: keeps the app shell available offline.
// Same-origin files are served network-first (so a new deploy shows up on the next visit)
// and fall back to the cache when offline. Programme data is cached by the app itself.

const SHELL = 'flimmer-shell-v2';
const ASSETS = [
  './',
  './index.html',
  './styles.css',
  './js/app.js',
  './js/store.js',
  './js/api.js',
  './js/demo.js',
  './manifest.webmanifest',
  './fonts/archivo-latin-wdth-normal.woff2',
  './fonts/archivo-latin-ext-wdth-normal.woff2',
  './icons/icon-192.png',
  './icons/icon-512.png'
];

self.addEventListener('install', event => {
  event.waitUntil(
    caches
      .open(SHELL)
      .then(cache => cache.addAll(ASSETS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches
      .keys()
      .then(keys => Promise.all(keys.filter(k => k.startsWith('flimmer-shell-') && k !== SHELL).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // feed and logos go straight to the network

  event.respondWith(
    (async () => {
      const cache = await caches.open(SHELL);
      const key = req.mode === 'navigate' ? './index.html' : req;
      const cached = await cache.match(key, { ignoreSearch: true });
      const network = fetch(req).then(res => {
        if (res.ok && res.type === 'basic') cache.put(key, res.clone());
        return res;
      });
      if (!cached) return network.catch(() => Response.error());
      // Prefer fresh files, but don't keep a slow connection waiting longer than 3 s.
      const slow = new Promise(resolve => setTimeout(() => resolve(cached), 3000));
      return Promise.race([network.catch(() => cached), slow]);
    })()
  );
});
