// ride.js — the Ride window: the crew-transport taxi, live.
//
// The ride link (Settings → Ride, or pasted here) is read through the worker
// (/ride, cloudflare-worker/ride.js): driver, phone, the people in the car
// and the taxi's position. Flight Card then draws it on a street map with the
// time for the driver to reach you, and once you're in the car the time to
// Terminal 3 (against report) or home. Times come from a free route service
// (normal road speeds, no live traffic); Waze / Google Maps buttons open the
// same trip with live traffic.
//
// Kept on this device only (and in the pilot's own backup — every fc.* key
// goes there): the link, the home address, and every driver met with the
// pilot's stars, note, blacklist and the rides together.

import { WORKER_BASE } from './proxy.js?v=400';
import { showOverlay, hideOverlay, raiseOverlay, toast } from './ui.js?v=400';

const K = { link: 'fc.ride.link', home: 'fc.ride.home', drivers: 'fc.ride.drivers', dir: 'fc.ride.dir' };
// Ben Gurion Terminal 3, the departures drop-off.
export const T3 = { lat: 32.0004, lng: 34.8707, label: 'Terminal 3' };
// The report link for a driver: the pilot will supply it.
const REPORT_URL = '';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const get = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const put = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };
const hm = (t) => new Date(t).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jerusalem' });
const day = (t) => new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'Asia/Jerusalem' });
const mins = (s) => { const m = Math.max(1, Math.round(s / 60)); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}`; };

export function getLink() { return get(K.link, ''); }
export function setLink(v) { put(K.link, String(v || '').trim()); }
export function getHome() { return get(K.home, null); }
export function setHome(h) { put(K.home, h); }
export function drivers() { return get(K.drivers, {}); }
function saveDrivers(d) { put(K.drivers, d); }

// Distance in km.
export function km(a, b) {
  const R = 6371, r = Math.PI / 180;
  const dLat = (b.lat - a.lat) * r, dLng = (b.lng - a.lng) * r;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

// The ride page's lines → driver name / car / plate. The page's layout is
// only known from a live ride, so this reads loosely: a plate looks like
// 12-345-67 or 123-45-678, a phone has 9+ digits, a name is a short line of
// letters. Exported for the tests.
const LABELS = /^(שם הנהג|נהג|רכב|טלפון|מספר רכב|זמן הגעה|מרחק|ק"מ|דקות|התקשר לנהג|נוסעים|דרג|דירוג|סקר|פרטי נסיעה|לא נמצאה נסיעה|רענן עכשיו)[:\s]*$/;
export function driverFrom(r) {
  const lines = [...(r.title || []), ...(r.top || []), ...(r.bottom || [])].map(s => s.trim()).filter(Boolean);
  const plateRe = /\b\d{2,3}-\d{2,3}-\d{2,3}\b/;
  const plate = (lines.join(' ').match(plateRe) || [''])[0];
  const value = (s) => s.replace(/^[^:]{1,14}:\s*/, '');           // "נהג: משה" → "משה"
  let name = '', car = '';
  for (const raw of lines) {
    if (LABELS.test(raw)) continue;
    const s = value(raw);
    if (!car && (plateRe.test(s) || /רכב|מונית|car|taxi/i.test(raw)) && s.replace(plateRe, '').trim()) car = s.replace(plateRe, '').replace(/[·,|-]\s*$/, '').trim();
    else if (!name && /^[\p{L}][\p{L} .'"׳״-]{1,30}$/u.test(s) && !/\d/.test(s) && !/^(נהג|driver)$/i.test(s)) name = s;
  }
  const phone = String(r.phone || '').replace(/[^0-9+]/g, '');
  return { name, car, plate, phone };
}
export function driverKey(d) {
  const p = String(d.phone || '').replace(/\D/g, '').slice(-9);
  return p.length >= 9 ? 'p' + p : d.name ? 'n' + d.name.toLowerCase() : '';
}

// ---- state while the window is open ----
let ctx = {};               // { report, release, flight } from the app
let last = null;            // the worker's last answer
let me = null;              // { lat, lng, acc, at }
let watchId = null, pollTm = 0, routeAt = 0, routeFrom = null, route = null;
let map = null, L = null, lyr = {};
let inCar = false, wired = false, busy = false;

export async function open(context = {}) {
  ctx = context;
  wire();
  showOverlay('ride-overlay'); raiseOverlay('ride-overlay');
  paint();
  startGps();
  poll();
}
function close() {
  hideOverlay('ride-overlay');
  clearTimeout(pollTm); pollTm = 0;
  if (watchId != null) { navigator.geolocation?.clearWatch(watchId); watchId = null; }
}
const isOpen = () => !$('ride-overlay')?.classList.contains('hidden');

function direction() {
  const d = get(K.dir, null);
  if (d && d.until > Date.now()) return d.v;
  // Before (or just after) report: to the airport. After the duty: home.
  const now = Date.now();
  if (ctx.report && now < ctx.report + 3600e3) return 't3';
  if (ctx.release && now > ctx.release - 3600e3) return 'home';
  return 't3';
}
function dest() {
  if (direction() === 'home') { const h = getHome(); return h ? { ...h, label: 'Home' } : null; }
  return T3;
}

function startGps() {
  if (!navigator.geolocation || watchId != null) return;
  watchId = navigator.geolocation.watchPosition((p) => {
    me = { lat: p.coords.latitude, lng: p.coords.longitude, acc: p.coords.accuracy, at: Date.now() };
    paintLive();
  }, () => {}, { enableHighAccuracy: true, maximumAge: 15000, timeout: 30000 });
}

async function poll() {
  clearTimeout(pollTm);
  if (!isOpen()) return;
  const link = getLink();
  if (!link) { paint(); return; }
  if (!document.hidden && !busy) {
    busy = true;
    try {
      const r = await fetch(`${WORKER_BASE}/ride?u=${encodeURIComponent(link)}`, { cache: 'no-store' });
      last = await r.json();
      if (!r.ok) last = { error: last.error || `Error ${r.status}` };
      else remember(last);
    } catch { last = { ...(last || {}), offline: true }; }
    busy = false;
    paint();
  }
  // As the page does: every ~10 s with a live taxi, every few minutes without.
  const live = last?.pos?.trip && last.pos.lat;
  pollTm = setTimeout(poll, live ? 12000 : 120000);
}

// A ride with a known driver goes into that driver's history, once.
function remember(r) {
  if (!r.active) return;
  const d = driverFrom(r), key = driverKey(d);
  if (!key) return;
  const all = drivers();
  const p = all[key] || { name: '', phone: '', car: '', plate: '', stars: 0, note: '', black: false, rides: [] };
  Object.assign(p, Object.fromEntries(Object.entries(d).filter(([, v]) => v)));
  const trk = r.trk || getLink();
  const ride = p.rides.find(x => x.trk === trk);
  if (!ride) p.rides.push({ trk, at: Date.now(), dir: direction(), flight: ctx.flight || '', with: (r.passengers || []).slice(0, 8) });
  else ride.dir = direction();                       // the direction as finally chosen
  all[key] = p;
  saveDrivers(all);
}

// ---------- painting ----------
function paint() {
  const body = $('ride-body');
  if (!body) return;
  // The map stays put between repaints (Leaflet keeps its tiles); the rest
  // is redrawn around it.
  if (!$('ride-map')) body.innerHTML = '<div id="ride-top"></div><div id="ride-map" class="ride-map"></div><div id="ride-info"></div>';
  const top = $('ride-top'), info = $('ride-info'), mapEl = $('ride-map');
  const link = getLink();
  mapEl.hidden = !link;
  if (!link) { top.innerHTML = ''; info.innerHTML = linkFormHtml(); return; }
  const r = last;
  const d = r?.active ? driverFrom(r) : null;
  const key = d ? driverKey(d) : '';
  const p = key ? drivers()[key] : null;
  const dir = direction(), ds = dest();
  top.innerHTML = `
    ${p?.black ? `<div class="ride-black">⛔ Blacklisted driver: ${esc(p.name || p.phone)}${p.note ? ` — ${esc(p.note)}` : ''}</div>` : ''}
    <div class="ride-dir view-switch">
      <button type="button" class="vs-btn${dir === 't3' ? ' is-on' : ''}" data-ride-dir="t3">To Terminal 3</button>
      <button type="button" class="vs-btn${dir === 'home' ? ' is-on' : ''}" data-ride-dir="home">Home</button>
    </div>`;
  info.innerHTML = `
    <div id="ride-eta" class="ride-eta"></div>
    ${!ds ? `<p class="muted small">Add your home address in Settings → Ride for the way home.</p>` : ''}
    <div class="ride-nav">
      <a class="btn" id="ride-waze" target="_blank" rel="noopener">Waze</a>
      <a class="btn" id="ride-gmaps" target="_blank" rel="noopener">Google Maps</a>
      <button class="btn" type="button" data-ride-refresh>Refresh</button>
    </div>
    ${statusHtml(r)}
    ${d ? driverHtml(d, key, p) : ''}
    ${r?.passengers?.length ? `<div class="ride-sec"><div class="ride-lbl">In the car</div>${r.passengers.map(s => `<div class="ride-pp">${esc(s)}</div>`).join('')}</div>` : ''}
    ${driversListHtml(key)}
    <details class="ride-sec ride-raw"><summary>From the ride page</summary>
      <p class="muted small">What the ride page shows, as read. If the driver's name or car above is wrong, send me this.</p>
      <pre>${esc([...(r?.title || []), '—', ...(r?.top || []), '—', ...(r?.bottom || []), '—', `phone ${r?.phone || ''}`, `pos ${JSON.stringify(r?.pos || null)}`].join('\n'))}</pre>
      <div class="settings-row-btns"><button class="btn" type="button" data-ride-unlink>Remove the ride link</button></div>
    </details>`;
  mapInit();
  paintLive();
}

function linkFormHtml() {
  return `<div class="ride-sec">
    <p>Paste the ride link from the transport SMS. It's kept on this iPad; the taxi's position is read through your worker, nothing is stored there.</p>
    <input id="ride-link-in" class="cal-url" type="url" inputmode="url" placeholder="https://webapps.appbyweb.net/…?k=…" autocomplete="off" />
    <div class="settings-row-btns">
      <button class="btn" type="button" data-ride-paste>Paste</button>
      <button class="btn primary" type="button" data-ride-save>Show the ride</button>
    </div>
  </div>${driversListHtml('')}`;
}

function statusHtml(r) {
  if (!r) return `<p class="muted small ride-status">Looking for the ride…</p>`;
  if (r.error) return `<p class="ride-status warn">${esc(r.error)}</p>`;
  if (r.offline) return `<p class="ride-status warn">No connection — showing the last position.</p>`;
  if (!r.active) return `<p class="ride-status">No active ride on this link yet. The transport company usually opens it shortly before pickup; this checks again every 2 minutes.</p>`;
  const pos = r.pos;
  if (!pos || pos.error) return `<p class="muted small ride-status">Driver assigned; no position yet.</p>`;
  if (!pos.trip) return `<p class="ride-status">The ride isn't live yet (or has ended).</p>`;
  if (pos.ageMin > 2) return `<p class="ride-status warn">The driver's GPS is off — last seen ${pos.ageMin} min ago.</p>`;
  return '';
}

const starsHtml = (n, key) => `<span class="ride-stars" data-ride-key="${esc(key)}">${[1, 2, 3, 4, 5].map(i =>
  `<button type="button" class="${i <= n ? 'on' : ''}" data-ride-star="${i}" aria-label="${i} star${i > 1 ? 's' : ''}">★</button>`).join('')}</span>`;

function lastTogether(p, trk) {
  const prev = (p?.rides || []).filter(x => x.trk !== trk).sort((a, b) => b.at - a.at)[0];
  if (!prev) return 'First ride together';
  const n = p.rides.length;
  return `${n} ride${n === 1 ? '' : 's'} together · last ${day(prev.at)}, ${prev.dir === 'home' ? 'T3 → home' : 'home → T3'}${prev.flight ? ` (${esc(prev.flight)})` : ''}`;
}

function driverHtml(d, key, p) {
  const tel = d.phone ? `<a class="btn" href="tel:${esc(d.phone)}">Call</a>` : '';
  return `<div class="ride-sec ride-driver">
    <div class="ride-lbl">Driver</div>
    <div class="ride-row"><div><b>${esc(d.name || p?.name || 'Driver')}</b>${d.car || d.plate ? ` <span class="muted small">· ${esc([d.car, d.plate].filter(Boolean).join(' · '))}</span>` : ''}</div>${tel}</div>
    ${key ? `<div class="ride-row">${starsHtml(p?.stars || 0, key)}<span class="muted small">${lastTogether(p, last?.trk || getLink())}</span></div>
    <textarea class="cn-text ride-note" data-ride-note="${esc(key)}" dir="auto" rows="2" placeholder="Your note about this driver…">${esc(p?.note || '')}</textarea>
    <div class="settings-row-btns">
      <button class="btn${p?.black ? ' primary' : ''}" type="button" data-ride-black="${esc(key)}">${p?.black ? 'Remove from blacklist' : 'Blacklist'}</button>
      <button class="btn" type="button" data-ride-report="${esc(key)}">Report</button>
    </div>` : ''}
  </div>`;
}

function driversListHtml(curKey) {
  const all = Object.entries(drivers()).filter(([k]) => k !== curKey)
    .sort((a, b) => Math.max(0, ...b[1].rides.map(x => x.at)) - Math.max(0, ...a[1].rides.map(x => x.at)));
  if (!all.length) return '';
  return `<details class="ride-sec"><summary class="ride-lbl">Drivers you've had · ${all.length}</summary>
    ${all.map(([k, p]) => `<details class="ride-dl${p.black ? ' is-black' : ''}"><summary><span>${p.black ? '⛔ ' : ''}${esc(p.name || p.phone || 'Driver')}${p.stars ? ` <span class="ride-mini">${'★'.repeat(p.stars)}</span>` : ''}</span><span class="muted small">${p.rides.length} ride${p.rides.length === 1 ? '' : 's'}</span></summary>
      <div class="ride-dl-body">
        <div class="muted small">${esc([p.car, p.plate, p.phone].filter(Boolean).join(' · '))}</div>
        <div class="muted small">${p.rides.slice().sort((a, b) => b.at - a.at).slice(0, 6).map(x => `${day(x.at)} ${x.dir === 'home' ? 'T3 → home' : 'home → T3'}${x.flight ? ` · ${esc(x.flight)}` : ''}`).join('<br>')}</div>
        <div class="ride-row">${starsHtml(p.stars || 0, k)}</div>
        <textarea class="cn-text ride-note" data-ride-note="${esc(k)}" dir="auto" rows="2" placeholder="Your note…">${esc(p.note || '')}</textarea>
        <div class="settings-row-btns">
          <button class="btn${p.black ? ' primary' : ''}" type="button" data-ride-black="${esc(k)}">${p.black ? 'Remove from blacklist' : 'Blacklist'}</button>
          <button class="btn" type="button" data-ride-report="${esc(k)}">Report</button>
          <button class="btn" type="button" data-ride-forget="${esc(k)}">Forget</button>
        </div>
      </div></details>`).join('')}
  </details>`;
}

// ---------- map ----------
async function loadLeaflet() {
  if (window.L) return window.L;
  if (!document.querySelector('link[data-leaflet]')) {
    const css = document.createElement('link');
    css.rel = 'stylesheet'; css.href = './vendor/leaflet/leaflet.css'; css.dataset.leaflet = '1';
    document.head.appendChild(css);
  }
  await new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = './vendor/leaflet/leaflet.js'; s.onload = res; s.onerror = rej;
    document.head.appendChild(s);
  });
  return window.L;
}
async function mapInit() {
  const el = $('ride-map');
  if (!el) return;
  try { L = await loadLeaflet(); } catch { el.innerHTML = '<p class="muted small">Map unavailable offline.</p>'; return; }
  if (map && map.getContainer() !== el) { map.remove(); map = null; lyr = {}; }
  if (!map) {
    map = L.map(el, { zoomControl: false, attributionControl: true }).setView([T3.lat, T3.lng], 12);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap' }).addTo(map);
    map._fitted = false;
  }
  // Opened in a sheet that was hidden a moment ago: measure again.
  requestAnimationFrame(() => map?.invalidateSize());
  paintLive();
}
const dot = (cls, html = '') => L.divIcon({ className: '', iconSize: [26, 26], iconAnchor: [13, 13], html: `<div class="ride-pin ${cls}">${html}</div>` });

// ---------- live: markers, route, ETA ----------
async function paintLive() {
  if (!isOpen()) return;
  const pos = last?.pos?.trip && last.pos.lat ? { lat: last.pos.lat, lng: last.pos.lng } : null;
  const ds = dest();
  // In the car: the taxi within 150 m of you (sticky for this ride).
  if (pos && me && km(pos, me) < 0.15 && !inCar) { inCar = true; route = null; if (map) map._fitted = false; }
  const from = inCar ? (pos || me) : pos, to = inCar ? ds : me;
  const eta = $('ride-eta');
  if (map && L) {
    const set = (name, p, icon) => {
      if (!p) { if (lyr[name]) { map.removeLayer(lyr[name]); delete lyr[name]; } return; }
      if (!lyr[name]) lyr[name] = L.marker([p.lat, p.lng], { icon }).addTo(map);
      else { lyr[name].setLatLng([p.lat, p.lng]); lyr[name].setIcon(icon); }
    };
    set('me', me, dot('me'));
    set('taxi', pos, dot('taxi', `<i style="transform:rotate(${last?.pos?.dir || 0}deg)">▲</i>`));
    set('dest', ds, dot('dest', ds === T3 ? 'T3' : '⌂'));
    if (!map._fitted) {
      const pts = [me, pos, inCar ? ds : null].filter(Boolean).map(p => [p.lat, p.lng]);
      if (pts.length > 1) { map.fitBounds(pts, { padding: [30, 30], maxZoom: 15 }); map._fitted = true; }
      else if (pts.length) map.setView(pts[0], 14);
    }
  }
  // Waze / Google Maps: the same leg, with live traffic.
  const w = $('ride-waze'), g = $('ride-gmaps');
  if (to && w && g) {
    w.href = `https://waze.com/ul?ll=${to.lat.toFixed(5)},${to.lng.toFixed(5)}&navigate=yes`;
    g.href = `https://www.google.com/maps/dir/?api=1${from ? `&origin=${from.lat.toFixed(5)},${from.lng.toFixed(5)}` : ''}&destination=${to.lat.toFixed(5)},${to.lng.toFixed(5)}&travelmode=driving`;
  }
  if (!eta) return;
  if (!from || !to) {
    eta.innerHTML = !me ? `<span class="muted small">Waiting for your location…</span>` : !pos ? '' : '';
    return;
  }
  // A new route when the start moved 300 m or a minute has passed.
  if (!route || Date.now() - routeAt > 60000 || !routeFrom || km(routeFrom, from) > 0.3 || route.to !== `${to.lat},${to.lng}`) {
    routeAt = Date.now(); routeFrom = from;
    try {
      const u = `https://router.project-osrm.org/route/v1/driving/${from.lng},${from.lat};${to.lng},${to.lat}?overview=full&geometries=geojson`;
      const j = await (await fetch(u)).json();
      const rt = j.routes?.[0];
      if (rt) route = { s: rt.duration, km: rt.distance / 1000, line: rt.geometry.coordinates.map(([x, y]) => [y, x]), to: `${to.lat},${to.lng}` };
    } catch {}
  }
  if (!route) { eta.innerHTML = `<span class="big">${km(from, to).toFixed(1)} km</span><span class="muted small">straight line · route unavailable</span>`; return; }
  if (map && L) {
    if (lyr.route) lyr.route.setLatLngs(route.line);
    else lyr.route = L.polyline(route.line, { color: '#378ADD', weight: 5, opacity: .8 }).addTo(map);
  }
  const arrive = Date.now() + route.s * 1000;
  if (!inCar) {
    eta.innerHTML = `<span class="big">${mins(route.s)}</span><span class="muted small">driver to you · ${route.km.toFixed(1)} km · ~${hm(arrive)}</span>`;
    return;
  }
  let pill = '';
  if (ds === T3 && ctx.report && ctx.report > Date.now() - 2 * 3600e3) {
    const spare = Math.round((ctx.report - arrive) / 60000);
    pill = `<span class="ride-pill${spare < 15 ? ' warn' : ''}">${spare >= 0 ? `${spare} min before report` : `${-spare} min after report`}</span>`;
  }
  eta.innerHTML = `<span class="big">${hm(arrive)}</span><span class="muted small">arrive ${ds === T3 ? 'T3' : 'home'} · ${mins(route.s)} · ${route.km.toFixed(1)} km</span>${pill}`;
}

// ---------- events ----------
function wire() {
  if (wired) return;
  wired = true;
  $('ride-close')?.addEventListener('click', close);
  document.addEventListener('visibilitychange', () => { if (!document.hidden && isOpen()) poll(); });
  const body = $('ride-body');
  body.addEventListener('click', async (e) => {
    const t = e.target.closest('button, a');
    if (!t) return;
    if (t.dataset.rideDir) {
      put(K.dir, { v: t.dataset.rideDir, until: Date.now() + 6 * 3600e3 });
      route = null; map && (map._fitted = false); paint(); return;
    }
    if (t.hasAttribute('data-ride-refresh')) { route = null; map && (map._fitted = false); poll(); return; }
    if (t.hasAttribute('data-ride-paste')) {
      try { const v = await navigator.clipboard.readText(); if ($('ride-link-in')) $('ride-link-in').value = v.trim(); } catch { toast('Paste with a long press'); }
      return;
    }
    if (t.hasAttribute('data-ride-save')) {
      const v = $('ride-link-in')?.value.trim() || '';
      if (!/^https:\/\/webapps\.appbyweb\.net\/.+[?&]k=/.test(v)) { toast('That isn\'t a ride link'); return; }
      setLink(v); last = null; inCar = false; route = null; paint(); poll(); return;
    }
    if (t.hasAttribute('data-ride-unlink')) { setLink(''); last = null; inCar = false; paint(); return; }
    const all = drivers();
    if (t.dataset.rideStar) {
      const k = t.closest('[data-ride-key]')?.dataset.rideKey; if (!all[k]) return;
      const n = Number(t.dataset.rideStar);
      all[k].stars = all[k].stars === n ? 0 : n; saveDrivers(all); paint(); return;
    }
    if (t.dataset.rideBlack) {
      const k = t.dataset.rideBlack; if (!all[k]) return;
      all[k].black = !all[k].black; saveDrivers(all); paint(); return;
    }
    if (t.dataset.rideForget) {
      const k = t.dataset.rideForget; if (!all[k]) return;
      if (!confirm(`Forget ${all[k].name || 'this driver'}, with your stars, note and rides together?`)) return;
      delete all[k]; saveDrivers(all); paint(); return;
    }
    if (t.dataset.rideReport) {
      if (!REPORT_URL) { toast('The report link isn\'t set up yet', 2400); return; }
      window.open(REPORT_URL, '_blank', 'noopener');
    }
  });
  body.addEventListener('input', (e) => {
    const k = e.target.dataset?.rideNote;
    if (!k) return;
    const all = drivers(); if (!all[k]) return;
    all[k].note = e.target.value; saveDrivers(all);
  });
}

// ---------- Settings → Ride ----------
export function paintSettings() {
  const el = $('ride-settings');
  if (!el) return;
  const h = getHome(), link = getLink();
  el.innerHTML = `
    <label class="muted small" for="ride-set-link">Ride link (from the transport SMS)</label>
    <input id="ride-set-link" class="cal-url" type="url" value="${esc(link)}" placeholder="https://webapps.appbyweb.net/…?k=…" autocomplete="off" />
    <label class="muted small" for="ride-set-home">Home address, for the way back</label>
    <input id="ride-set-home" class="cal-url" type="text" value="${esc(h?.label || '')}" placeholder="Street, number, city" autocomplete="street-address" />
    <p class="muted small" id="ride-set-msg">${h ? `Saved: ${esc(h.label)}` : 'Not set'}</p>
    <div class="settings-row-btns">
      <button class="btn primary" type="button" id="ride-set-save">Save</button>
      <button class="btn" type="button" id="ride-set-here">Home = where I am now</button>
    </div>`;
  $('ride-set-save').onclick = async () => {
    const v = $('ride-set-link').value.trim();
    if (v && !/^https:\/\/webapps\.appbyweb\.net\/.+[?&]k=/.test(v)) { toast('That isn\'t a ride link'); return; }
    setLink(v);
    const addr = $('ride-set-home').value.trim();
    if (addr && addr !== h?.label) {
      $('ride-set-msg').textContent = 'Finding the address…';
      try {
        const j = await (await fetch(`https://nominatim.openstreetmap.org/search?format=json&limit=1&countrycodes=il&q=${encodeURIComponent(addr)}`)).json();
        if (!j[0]) { $('ride-set-msg').textContent = 'Address not found — try "street number, city", or use where you are now.'; return; }
        setHome({ lat: +j[0].lat, lng: +j[0].lon, label: addr });
      } catch { $('ride-set-msg').textContent = 'No connection to find the address.'; return; }
    }
    paintSettings(); toast('Saved');
  };
  $('ride-set-here').onclick = () => {
    if (!navigator.geolocation) return;
    $('ride-set-msg').textContent = 'Getting your location…';
    navigator.geolocation.getCurrentPosition((p) => {
      setHome({ lat: p.coords.latitude, lng: p.coords.longitude, label: $('ride-set-home').value.trim() || 'Home (from GPS)' });
      paintSettings(); toast('Home saved');
    }, () => { $('ride-set-msg').textContent = 'Location not available.'; }, { enableHighAccuracy: true, timeout: 20000 });
  };
}
export function settingsStatus() {
  const n = Object.keys(drivers()).length;
  return getLink() ? `Link set${n ? ` · ${n} driver${n === 1 ? '' : 's'}` : ''}` : n ? `${n} driver${n === 1 ? '' : 's'}` : 'Not set up';
}
