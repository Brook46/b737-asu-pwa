// Ask the manuals — keeps the page and its libraries for offline use. The
// manuals themselves live in IndexedDB on the device, never in this cache.
const CACHE_VERSION = 'manualask-v5';
const SHELL = [
  './',
  './index.html',
  './app.css?v=5',
  './app.js?v=5',
  './modules/library.js?v=5',
  './modules/chunk.js?v=5',
  './modules/search.js?v=5',
  './modules/rank.js?v=5',
  './vendor/pdfjs/pdf.min.mjs?v=1',
  './vendor/pdfjs/pdf.worker.min.mjs',
  './vendor/minisearch.min.js',
];
self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE_VERSION).then(c => c.addAll(SHELL.map(u => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('manualask-') && k !== CACHE_VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  e.respondWith(caches.match(e.request, { ignoreSearch: u.pathname.endsWith('/') || u.pathname.endsWith('.html') }).then(hit => {
    const net = fetch(e.request).then(r => { if (r.ok) caches.open(CACHE_VERSION).then(c => c.put(e.request, r.clone())); return r; });
    return hit || net.catch(() => caches.match('./index.html'));
  }));
});
