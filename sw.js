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

// Logos and show pictures from Telekom's image scaler: kept on the device once loaded (cache-first),
// so they appear instantly on the next visit and offline. Their URLs change when the image does.
const IMAGE_HOST = 'ngiss.t-online.de';
const LOGOS = 'flimmer-logos-v1'; // tiny (2-4 KB each), all kept
const PICTURES = 'flimmer-pictures-v1'; // (app.js reads it too: PICTURE_CACHE) ~38 KB each; the app preloads whole days, the oldest beyond the limit go
const MAX_PICTURES = 2500; // about 3 days of 27 channels, ~95 MB
let picturePuts = 0;

async function cachedImage(req, url) {
  const isLogo = Number(url.searchParams.get('x')) <= 200;
  const cache = await caches.open(isLogo ? LOGOS : PICTURES);
  const hit = await cache.match(req.url);
  if (hit) return hit;
  let res;
  try {
    // CORS request (the scaler allows it), so the cached copy is a normal response, not an opaque one
    res = await fetch(req.url, { mode: 'cors', credentials: 'omit', referrerPolicy: 'no-referrer' });
  } catch {
    return fetch(req);
  }
  if (res.ok && (res.headers.get('Content-Type') || '').startsWith('image/')) {
    cache
      .put(req.url, res.clone())
      .then(() => (isLogo || ++picturePuts % 100 ? null : trim(cache, MAX_PICTURES))) // trimming lists the whole cache: not on every put
      .catch(() => {});
  }
  return res;
}

async function trim(cache, max) {
  const keys = await cache.keys(); // oldest first
  await Promise.all(keys.slice(0, Math.max(0, keys.length - max)).map(k => cache.delete(k)));
}

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.hostname === IMAGE_HOST) {
    event.respondWith(cachedImage(req, url));
    return;
  }
  if (url.origin !== self.location.origin) return; // the feed goes straight to the network (the app caches it)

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
