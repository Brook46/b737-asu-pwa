// Sky Monkeys service worker.
// App shell is cache-first (works offline). The Open-Meteo API, live-pilot feed
// and map tiles are network-only (fresh + huge). Leaflet CDN is cached after
// first load.

const CACHE_VERSION = 'skymonkeys-v28';
const APP_SHELL = [
  './',
  './index.html',
  './app.css?v=28',
  './app.js?v=28',
  './data/takeoffs-osm.json?d=20261215',
  './manifest.json',
  './icon.svg',
  './modules/meteo.js?v=28',
  './modules/soaring.js?v=28',
  './modules/units.js?v=28',
  './modules/chart.js?v=28',
  './modules/location.js?v=28',
  './modules/map.js?v=28',
  './modules/grid.js?v=28',
  './modules/pilots.js?v=28',
  './modules/takeoffs.js?v=28',
  './modules/planning.js?v=28',
  './modules/recommend.js?v=28',
  './modules/stations.js?v=28',
  './modules/webcams.js?v=28',
  './modules/windflow.js?v=28',
  './modules/store.js?v=28',
  './modules/airspace.js?v=28',
  './modules/profile.js?v=28',
  './modules/compare.js?v=28',
  './modules/week.js?v=28',
  './modules/area.js?v=28',
  './modules/ai.js?v=28',
  './modules/brief.js?v=28',
  './modules/resume.js?v=28',
  './icons/icon-192.png',
  './icons/icon-512.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_VERSION).then((cache) =>
      Promise.all(APP_SHELL.map((url) =>
        fetch(url, { cache: 'reload' })
          .then((res) => { if (res && res.ok) return cache.put(url, res); })
          .catch(() => { /* tolerate missing optional shell files (e.g. icons) */ })
      ))
    ).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k.startsWith('skymonkeys-') && k !== CACHE_VERSION).map((k) => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  // Never cache the weather API, geocoding, live pilots, or map tiles.
  if (/open-meteo\.com|bigdatacloud\.net|arcgisonline\.com|opentopomap\.org|kk7\.ch|glidernet\.org|paraglidingearth|pioupiou\.fr|windy\.com|openaip\.net|openstreetmap\.org|overpass|nominatim|tiles?/i.test(url.href)) return;

  // Leaflet CDN library + CSS: cache-first after first fetch.
  if (/unpkg\.com\/leaflet/i.test(url.href)) {
    event.respondWith(
      caches.open(CACHE_VERSION).then(async (cache) => {
        const cached = await cache.match(req);
        if (cached) return cached;
        try {
          const res = await fetch(req);
          if (res && res.ok && (res.type === 'basic' || res.type === 'cors')) cache.put(req, res.clone());
          return res;
        } catch { return new Response('', { status: 503 }); }
      })
    );
    return;
  }

  // Same-origin app shell: cache-first, fall back to index.html when offline.
  if (url.origin === self.location.origin) {
    event.respondWith(
      caches.match(req).then((cached) => cached || fetch(req).then((res) => {
        if (res && res.ok) {
          const clone = res.clone();
          caches.open(CACHE_VERSION).then((c) => c.put(req, clone));
        }
        return res;
      }).catch(() => caches.match('./index.html')))
    );
  }
});
