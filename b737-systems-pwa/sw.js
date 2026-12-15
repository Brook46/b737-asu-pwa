// 737 NG Inside service worker. Everything is local and keyless, so the whole
// app shell — including the vendored three.js — is cache-first and works
// fully offline in the flight deck once loaded.
//
// Vendor files are immutable per release and are imported with the app's
// ?v= stamp, so they're matched ignoring the query string.

const CACHE_VERSION = 'b737inside-v74';
// Not removed on activate (its name does not start b737inside-): the engine model only changes when its ?v= does.
const ENGINE_CACHE = 'leap1b-engine-v1';
const APP_SHELL = [
  './',
  './index.html',
  './app.css?v=74',
  './app.js?v=74',
  './manifest.json',
  './icon.svg',
  './data/navdb.json',
  './modules/airframe.js?v=74',
  './modules/airlink.js?v=74',
  './modules/cdu-view.js?v=74',
  './modules/cdu.js?v=74',
  './modules/cockpit-cab.js?v=74',
  './modules/cockpit-displays.js?v=74',
  './modules/cockpit-info.js?v=74',
  './modules/cockpit-stand.js?v=74',
  './modules/cockpit.js?v=74',
  './modules/dims.js?v=74',
  './modules/flightsim.js?v=74',
  './modules/fmc.js?v=74',
  './modules/gauges.js?v=74',
  './modules/learn.js?v=74',
  './modules/navdb.js?v=74',
  './modules/metar.js?v=74',
  './modules/notes.js?v=74',
  './modules/orbit-controls.js?v=74',
  './modules/outside.js?v=74',
  './modules/overhead.js?v=74',
  './modules/overlay.js?v=74',
  './modules/panelview.js?v=74',
  './modules/phases.js?v=74',
  './modules/progress.js?v=74',
  './modules/quickref.js?v=74',
  './modules/cues.js?v=74',
  './modules/flow.js?v=74',
  './modules/flow-data.js?v=74',
  './modules/supplementary.js?v=74',
  './modules/supp-advisor.js?v=74',
  './modules/supp-procs.js?v=74',
  './modules/quizbank.js?v=74',
  './modules/reader.js?v=74',
  './modules/resume.js?v=74',
  './modules/rto.js?v=74',
  './modules/scene.js?v=74',
  './modules/schem-air.js?v=74',
  './modules/schem-antiice.js?v=74',
  './modules/schem-autoflight.js?v=74',
  './modules/schem-comms.js?v=74',
  './modules/schem-electrical.js?v=74',
  './modules/schem-engines.js?v=74',
  './modules/schem-fire.js?v=74',
  './modules/schem-flightcontrols.js?v=74',
  './modules/schem-fms.js?v=74',
  './modules/schem-fuel.js?v=74',
  './modules/schem-gear.js?v=74',
  './modules/schem-general.js?v=74',
  './modules/schem-hydraulics.js?v=74',
  './modules/schem-instruments.js?v=74',
  './modules/schem-kit.js?v=74',
  './modules/schem-warnings.js?v=74',
  './modules/search.js?v=74',
  './modules/sheet.js?v=74',
  './modules/speech.js?v=74',
  './modules/statebar.js?v=74',
  './modules/sys-air.js?v=74',
  './modules/sys-antiice.js?v=74',
  './modules/sys-autoflight.js?v=74',
  './modules/sys-comms.js?v=74',
  './modules/sys-electrical.js?v=74',
  './modules/sys-engines.js?v=74',
  './modules/sys-fire.js?v=74',
  './modules/sys-flightcontrols.js?v=74',
  './modules/sys-fms.js?v=74',
  './modules/sys-fuel.js?v=74',
  './modules/sys-gear.js?v=74',
  './modules/sys-general.js?v=74',
  './modules/sys-hydraulics.js?v=74',
  './modules/sys-instruments.js?v=74',
  './modules/sys-warnings.js?v=74',
  './modules/systems.js?v=74',
  './modules/systems3d.js?v=74',
  './modules/viewcube.js?v=74',
  './modules/world.js?v=74',
  './vendor/three.module.min.js',
  './icons/icon-152.png',
  './icons/icon-167.png',
  './icons/icon-180.png',
  './icons/icon-192.png',
  './icons/icon-512.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_VERSION).then((cache) =>
      Promise.all(APP_SHELL.map((url) =>
        fetch(url, { cache: 'reload' })
          .then((res) => { if (res && res.ok) return cache.put(url, res); })
          .catch(() => { /* tolerate a missing optional shell file */ })
      ))
    ).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k.startsWith('b737inside-') && k !== CACHE_VERSION).map((k) => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  // Each handler returns { res, save }: the page gets res at once, and the worker is kept alive until save
  // finishes. Before, the save was not waited for and the browser could stop the worker first, so nothing past
  // the install list was ever kept (the 13 MB engine model came down on every visit).
  const serve = (work) => {
    const w = work.catch(() => ({ res: null, save: null }));
    event.respondWith(w.then(async ({ res }) => res || (url.origin === self.location.origin && await caches.match('./index.html')) || Response.error()));
    event.waitUntil(w.then(({ save }) => save).catch(() => {}));
  };
  const fetchAndKeep = async (cacheName, store = (res) => res.ok && (res.type === 'basic' || res.type === 'cors')) => {
    const res = await fetch(req);
    const copy = store(res) ? res.clone() : null;   // cloned now, before the page starts reading the body
    const save = copy ? caches.open(cacheName).then((c) => c.put(req, copy)) : null;
    return { res, save };
  };

  // Google Fonts: cache-first after the first fetch (the .woff2 URLs are
  // negotiated per browser, so they can't be precached ahead of time).
  if (/fonts\.googleapis\.com|fonts\.gstatic\.com/i.test(url.href)) {
    serve(caches.open(CACHE_VERSION).then(async (cache) => {
      const cached = await cache.match(req);
      return cached ? { res: cached } : fetchAndKeep(CACHE_VERSION);
    }));
    return;
  }

  // LEAP-1B engine page: the 13-24 MB model (versioned ?v=) and the three.js it loads from jsDelivr (versioned in the URL)
  // live in their own cache, kept across app releases, so the engine opens at once after the first visit, offline too.
  if (/\/leap1b\/data\/.+\.glb/.test(url.pathname) || (url.hostname === 'cdn.jsdelivr.net' && /\/npm\/three@[\d.]+\//.test(url.pathname))) {
    serve(caches.open(ENGINE_CACHE).then(async (cache) => {
      const cached = await cache.match(req);
      return cached ? { res: cached } : fetchAndKeep(ENGINE_CACHE);
    }));
    return;
  }

  if (url.origin !== self.location.origin) return;
  const vendor = url.pathname.includes('/vendor/');
  serve(caches.match(req, { ignoreSearch: vendor }).then((cached) => cached ? { res: cached } : fetchAndKeep(CACHE_VERSION, (res) => res.ok)));
});
