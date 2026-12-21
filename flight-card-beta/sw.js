// Flight Card service worker.
// App shell is cache-first. Tesseract.js is fetched on demand and then cached.

const CACHE_VERSION = 'fcbeta-v427';
const APP_SHELL = [
  './',
  './index.html',
  './app.css?v=427',
  './app.js?v=427',
  './manifest.json',
  './icon.svg',
  './menu.html',
  './share.html',
  './print.html',
  // Route info's airport database — precached so diversions work offline in flight.
  './data/divdb.json',
  './modules/storage.js?v=427',
  './modules/dates.js?v=427',
  './modules/data-card.js?v=427',
  './modules/checklist.js?v=427',
  './modules/print.js?v=427',
  './modules/print-pdf.js?v=427',
  './modules/crew.js?v=427',
  './modules/duties.js?v=427',
  './modules/tlv-board.js?v=427',
  './modules/cpdlc.js?v=427',
  './modules/backup.js?v=427',
  './modules/share-file.js?v=427',
  './modules/ftl.js?v=427',
  './modules/flight-strip.js?v=427',
  './modules/avoid.js?v=427',
  './modules/altn.js?v=427',
  './modules/tabbar.js?v=427',
  './modules/launcher.js?v=427',
  './modules/whatsnew.js?v=427',
  './icons/apps/foreflight.png',
  './icons/apps/flitedeck.png',
  './icons/apps/flitedeck-blue.png',
  './icons/apps/content.png',
  './icons/apps/skypath.png',
  './icons/apps/aviobook.png',
  './icons/apps/navigraph.png',
  './icons/apps/opt.png',
  './icons/apps/update.svg',
  './modules/seen.js?v=427',
  './modules/report.js?v=427',
  './modules/media.js?v=427',
  './data/msadb.json',
  './data/aptinfo.json',
  './data/approaches.json',
  './modules/pay.js?v=427',
  './modules/ride.js?v=427',
  './modules/pickup-alarm.js?v=427',
  './vendor/leaflet/leaflet.js',
  './vendor/leaflet/leaflet.css',
  './modules/duty-plan.js?v=427',
  './modules/crew-pay-details.js?v=427',
  './modules/duty-kinds.js?v=427',
  './modules/plan-route.js?v=427',
  './modules/ely-traffic.js?v=427',
  './modules/atis-diagram.js?v=427',
  './modules/notam-brief.js?v=427',
  './modules/crew-notes.js?v=427',
  './modules/export.js?v=427',
  './modules/social-changes.js?v=427',
  './modules/route-info.js?v=427',
  './modules/apt-info.js?v=427',
  './modules/route-ui.js?v=427',
  './modules/ui.js?v=427',
  './modules/phase.js?v=427',
  './modules/ocr.js?v=427',
  './modules/speeches.js?v=427',
  './modules/airports.js?v=427',
  './modules/worldmap.js?v=427',
  './modules/mapdata.js?v=427',
  './modules/roster.js?v=427',
  './modules/ly-routes.js?v=427',
  './modules/wx.js?v=427',
  './modules/logbook.js?v=427',
  './modules/logbook-push.js?v=427',
  './modules/gps.js?v=427',
  './modules/g.js?v=427',
  './modules/analytics.js?v=427',
  './modules/sectors-csv.js?v=427',
  './modules/ical.js?v=427',
  './modules/calendar.js?v=427',
  './modules/gcal-api.js?v=427',
  './modules/access.js?v=427',
  './modules/duty-line.js?v=427',
  './modules/proxy.js?v=427',
  './share-roster.html',
  './icons/icon-152.png',
  './icons/icon-167.png',
  './icons/icon-180.png',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-1024.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_VERSION).then((cache) =>
      Promise.all(APP_SHELL.map((url) =>
        fetch(url, { cache: 'reload' })
          .then((res) => { if (res && res.ok) return cache.put(url, res); })
          .catch(() => { /* tolerate missing optional shell files */ })
      ))
    ).then(() => self.skipWaiting())
  );
});

// Backup channel so the page can ALWAYS force this SW to take over even
// if the install-time skipWaiting() got swallowed by iOS. The page posts
// { type: 'SKIP_WAITING' } and we transition active immediately.
self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

// Only this app's OLD caches: every app on the site shares one origin and
// one CacheStorage, and deleting "everything but mine" wiped the others —
// including the ASU copy Flight Card keeps for offline use.
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k.startsWith('fcbeta-') && k !== CACHE_VERSION).map((k) => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

// Google Calendar access requests: the worker pushes to the owner's device
// (cloudflare-worker/access.js); tapping the notification opens Settings on
// the list of requests.
self.addEventListener('push', (event) => {
  let d = {};
  try { d = event.data ? event.data.json() : {}; } catch {}
  event.waitUntil(self.registration.showNotification(d.title || 'Flight Card', {
    body: d.body || '', tag: d.tag || 'fc', data: { url: d.url || './' }, icon: 'icons/icon-192.png', badge: 'icons/icon-192.png',
  }));
});
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = new URL((event.notification.data && event.notification.data.url) || './', self.registration.scope).href;
  event.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const c of wins) {
      if ('focus' in c) { await c.focus(); c.postMessage({ type: 'access-open' }); return; }
    }
    await self.clients.openWindow(url);
  })());
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  // Lazy-loaded CDN library (Tesseract.js for OCR): cache after first fetch
  // so the feature works offline once you've used it once on a connected
  // device.
  // html2canvas is the Share-as-PDF renderer — same treatment, so after one
  // use it's on the device and the PDF doesn't wait on the network.
  const isTesseract = /tesseract(\.js)?|tessdata|jsdelivr.*tesseract|html2canvas/i.test(url.href);
  if (isTesseract) {
    event.respondWith(
      caches.open(CACHE_VERSION).then(async (cache) => {
        const cached = await cache.match(req);
        if (cached) return cached;
        try {
          const res = await fetch(req);
          if (res && res.ok && (res.type === 'basic' || res.type === 'cors')) cache.put(req, res.clone());
          return res;
        } catch (err) {
          // No cache, no network → fail gracefully
          return new Response('OCR engine offline and not cached yet.', { status: 503 });
        }
      })
    );
    return;
  }

  // Social notes' pictures (the worker, named by a hash of their bytes, so
  // they never change): kept in their own cache, which an app update doesn't
  // clear, so they're there offline and aren't fetched again every version.
  if (/\/social\/[0-9a-f-]{36}\/img\/[0-9a-f]{16}$/i.test(url.pathname)) {
    event.respondWith(caches.open('social-img-v1').then(async (cache) => {
      const hit = await cache.match(req);
      if (hit) return hit;
      try {
        const res = await fetch(req);
        if (res && res.ok) cache.put(req, res.clone());
        return res;
      } catch { return new Response('', { status: 504 }); }
    }));
    return;
  }

  // Same-origin app shell: cache-first
  if (url.origin === self.location.origin) {
    event.respondWith(
      caches.match(req).then((cached) => {
        if (cached) return cached;
        return fetch(req).then((res) => {
          if (res && res.ok) {
            const clone = res.clone();
            caches.open(CACHE_VERSION).then((c) => c.put(req, clone));
          }
          return res;
        }).catch(() => caches.match('./index.html'));
      })
    );
  }
});
