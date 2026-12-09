// Ask the manuals — keeps the page and its libraries for offline use. The
// manuals themselves live in IndexedDB on the device, never in this cache.
const CACHE_VERSION = 'manualask-v35';
const SHELL = [
  './',
  './index.html',
  './app.css?v=35',
  './app.js?v=35',
  './modules/library.js?v=35',
  './modules/chunk.js?v=35',
  './modules/search.js?v=35',
  './modules/rank.js?v=35',
  './modules/hebrew.js?v=35',
  './modules/answer.js?v=35', './modules/online.js?v=35',
  './modules/ai.js?v=35',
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
  // The page itself: network first, so a new version shows on the next open.
  if (e.request.mode === 'navigate' || u.pathname.endsWith('/') || u.pathname.endsWith('.html')) {
    e.respondWith(fetch(e.request).then(r => { if (r.ok) { const c = r.clone(); caches.open(CACHE_VERSION).then(k => k.put('./index.html', c)); } return r; })
      .catch(() => caches.match('./index.html')));
    return;
  }
  e.respondWith(caches.match(e.request).then(hit => hit || fetch(e.request).then(r => {
    if (r.ok) { const c = r.clone(); caches.open(CACHE_VERSION).then(k => k.put(e.request, c)); }
    return r;
  })));
});
