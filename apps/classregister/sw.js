// ClassRegister service worker — caches the app shell only.
// Record data lives in IndexedDB and is NEVER cached here.

const CACHE = 'classregister-shell-v2';

// Paths are relative to the service worker's location (apps/classregister/)
const SHELL = [
  './',
  './index.html',
  './app.js',
  './generated/schema.js',
  './generated/db.js',
  './generated/forms.js',
  './manifest.webmanifest',
  './icon.svg',
  '../../kit/schema.js',
  '../../kit/db.js',
  '../../kit/forms.js',
  '../../kit/reports.js',
  '../../kit/shell.css',
  '../../kit/vendor/dexie.mjs',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE)
      .then((cache) => cache.addAll(SHELL))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))
      ))
      .then(() => self.clients.claim())
  );
});

// Network-first for GET requests, with the cache as the offline fallback.
// No data requests exist (IndexedDB only), so nothing here can ever cache record data.
self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  event.respondWith(
    fetch(event.request).then((response) => {
      // Only cache same-origin OK responses
      if (response && response.ok && new URL(event.request.url).origin === self.location.origin) {
        const copy = response.clone();
        caches.open(CACHE).then((cache) => cache.put(event.request, copy));
      }
      return response;
    }).catch(() => caches.match(event.request))
  );
});
