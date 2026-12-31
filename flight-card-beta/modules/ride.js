// ride.js — the Ride window: the crew-transport taxi, live.
//
// The ride link (Settings → Ride, or pasted here) is read through the worker
// (/ride, cloudflare-worker/ride.js): driver, phone, the people in the car
// and the taxi's position. Flight Card then draws it on a street map with the
// time for the driver to reach you, and once you're in the car the time to
// El Al Building 1 (against report) or home from Terminal 3. Times come from a free route service
// (normal road speeds, no live traffic); Waze / Google Maps buttons open the
// same trip with live traffic.
//
// Kept on this device only (and in the pilot's own backup — every fc.* key
// goes there): the link, the home address, and every driver met with the
// pilot's stars, note, blacklist and the rides together.

import { WORKER_BASE } from './proxy.js?v=462';
import { showOverlay, hideOverlay, raiseOverlay, toast } from './ui.js?v=462';
import { lt as puLt } from './pickup-alarm.js?v=462';
import { tripRides, slotTime, driverText, matches } from './ride-trip.js?v=462';

const K = { link: 'fc.ride.link', home: 'fc.ride.home', drivers: 'fc.ride.drivers', dir: 'fc.ride.dir', setup: 'fc.ride.setup', traffic: 'fc.ride.tomtom', src: 'fc.ride.src', once: 'fc.ride.once', gkey: 'fc.ride.gkey' };
// To the airport the crew taxi drops you at El Al Building 1 (אל על מבנה 1,
// OSM); from the airport it picks you up at Terminal 3 arrivals.
export const ELAL = { lat: 31.99237, lng: 34.89410, label: 'El Al Building 1' };
export const T3 = { lat: 32.0004, lng: 34.8707, label: 'Terminal 3' };
// The report link for a driver: the pilot will supply it.
const REPORT_URL = '';

// App-style icons for the two navigation apps (drawn here, no logos copied).
const ICON_GMAPS = `<svg viewBox="0 0 40 40" aria-hidden="true"><rect width="40" height="40" rx="9" fill="#fff" stroke="#dadce0"/><path d="M0 26 26 0h5L0 31z" fill="#34A853" opacity=".25"/><path d="M14 40 40 14v6L20 40z" fill="#4285F4" opacity=".25"/><path d="M20 7c-5 0-9 3.9-9 8.8 0 6.4 9 16.2 9 16.2s9-9.8 9-16.2C29 10.9 25 7 20 7z" fill="#EA4335"/><path d="M20 7c-2.6 0-4.9 1-6.6 2.7l4.6 4.5c.5-.6 1.2-.9 2-.9V7z" fill="#4285F4"/><path d="M11 15.8c0 1.8.7 3.8 1.8 5.8l5.6-5.4a2.6 2.6 0 0 1-.4-2L13.4 9.7A8.6 8.6 0 0 0 11 15.8z" fill="#FBBC04"/><path d="M20 32s4.1-4.5 6.6-9.2L21.9 18c-.5.5-1.2.8-1.9.8-.6 0-1.2-.2-1.6-.6l-5.6 5.4C15.5 28 20 32 20 32z" fill="#34A853"/><circle cx="20" cy="15.8" r="3" fill="#fff"/></svg>`;

// The taxi seen from above, nose up (rotated to its heading on the map):
// yellow until a driver is assigned, then orange.
const taxiSvg = (on) => { const [c, roof] = on ? ['#F5821F', '#FF9C42'] : ['#F9C80E', '#FFDB4D']; return `<svg class="rv-taxi-svg${on ? ' on' : ''}" viewBox="0 0 26 46" aria-hidden="true">
  <rect x="1.2" y="13" width="3.4" height="3.6" rx="1.4" fill="${c}"/><rect x="21.4" y="13" width="3.4" height="3.6" rx="1.4" fill="${c}"/>
  <path d="M13 1.5C18.6 1.5 22 3.6 22.4 8L23 20V37c0 5-2.6 7.5-10 7.5S3 42 3 37V20L3.6 8C4 3.6 7.4 1.5 13 1.5Z" fill="${c}" stroke="#fff" stroke-width="1.2"/>
  <path d="M5.2 5.8C6 4.3 7.3 3.6 9 3.3L8.4 5.6 5 7.6Z" fill="#fff"/><path d="M20.8 5.8C20 4.3 18.7 3.6 17 3.3L17.6 5.6 21 7.6Z" fill="#fff"/>
  <path d="M5.4 15.2C10 12.4 16 12.4 20.6 15.2L18.8 20.2C15 18.9 11 18.9 7.2 20.2Z" fill="#22303C"/>
  <path d="M4.6 18.4 6.2 21.8V32.4L4.6 35Z" fill="#22303C"/><path d="M21.4 18.4 19.8 21.8V32.4L21.4 35Z" fill="#22303C"/>
  <path d="M7 34.6C11 35.8 15 35.8 19 34.6L20.2 38.6C16 40.6 10 40.6 5.8 38.6Z" fill="#22303C"/>
  <rect x="7.4" y="21" width="11.2" height="12.6" rx="2.6" fill="${roof}"/>
  <rect x="8.2" y="25" width="9.6" height="4.6" rx="1.4" fill="#22303C"/>
  <path d="M9.4 26h1.8v1.3H9.4zM13 26h1.8v1.3H13zM11.2 27.3H13v1.3h-1.8zM14.8 27.3h1.8v1.3h-1.8z" fill="#fff"/>
  <rect x="5" y="41" width="4" height="1.7" rx=".8" fill="#D92D20"/><rect x="17" y="41" width="4" height="1.7" rx=".8" fill="#D92D20"/>
</svg>`; };

// The places on the map: one pin shape, a drawn symbol in each. The same
// pictures go on both maps. Its point (17, 42) is the place itself.
const PIN = {
  home: ['#34A853', '<path d="M17 9.2 9.4 15.8h2.1v6.6h3.9v-4.3h3.2v4.3h3.9v-6.6h2.1Z"/>'],
  once: ['#E8590C', '<path d="m17 8.4 2.4 5 5.4.7-4 3.8 1 5.4-4.8-2.7-4.8 2.7 1-5.4-4-3.8 5.4-.7Z"/>'],
  elal: ['#1E4FA3', '<path fill-rule="evenodd" d="M11 9h12v13.6h-4.4v-3.4h-3.2v3.4H11Zm2.3 2.2v2h2v-2Zm5.4 0v2h2v-2Zm-5.4 3.9v2h2v-2Zm5.4 0v2h2v-2Z"/>'],
  t3: ['#1E6FD9', '<path d="M17 7.6c.9 0 1.5 1 1.5 2.3v3l6 3.7v1.8l-6-1.8v3.6l1.8 1.4v1.3L17 22l-3.3.9v-1.3l1.8-1.4v-3.6l-6 1.8v-1.8l6-3.7v-3c0-1.3.6-2.3 1.5-2.3Z"/>'],
};
export const pinSvg = (k) => `<svg xmlns="http://www.w3.org/2000/svg" width="34" height="44" viewBox="0 0 34 44"><ellipse cx="17" cy="41.6" rx="5" ry="1.8" fill="#000" opacity=".22"/><path d="M17 42C15.6 36.6 3 28.6 3 16a14 14 0 0 1 28 0c0 12.6-12.6 20.6-14 26Z" fill="${PIN[k][0]}" stroke="#fff" stroke-width="2"/><g fill="#fff">${PIN[k][1]}</g></svg>`;
const ico = (d) => `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const ICO_FULL = ico('<path d="M14 4h6v6M20 4l-7 7M10 20H4v-6M4 20l7-7"/>'), ICO_X = ico('<path d="m6 6 12 12M18 6 6 18"/>');
const ICO_REFRESH = ico('<path d="M20 11a8 8 0 1 0-.7 4.5M20 5v6h-6"/>');

const $ = (id) => document.getElementById(id);
const dist = (k) => k < 1 ? `${Math.max(50, Math.round(k * 1000 / 50) * 50)} m` : `${k < 10 ? k.toFixed(1) : Math.round(k)} km`;
// How many ride: the page's own count, else the names it lists (you are one
// of them), else just you.
export function ridersOf(r) { return pageGrid(r).count || cleanPassengers(r?.passengers).length || 1; }
const riders = () => ridersOf(last);
// The taxi's distance to the address: where it picks you up, or where it's
// taking you once you're in it.
const awayPoint = () => inCar ? dest() : pickupPoint();
// How long before the STD you arrive; orange once it's under 15 min to report.
export const toDeparture = (eta, std, report) => ({
  min: Math.round((std - eta) / 60000),
  warn: Math.round(((report || std - 3600e3) - eta) / 60000) < 15,
});
// Its label: at your door it reads "Here", until you've driven off in it.
export const awayText = (k, riding) => k == null ? '' : !riding && k < 0.15 ? 'Here' : dist(k);
const taxiAway = (pos) => { const to = awayPoint(); return pos && to ? km(pos, to) : null; };
const awayName = () => { const p = awayPoint(); return p === ELAL ? 'El Al' : p === T3 ? 'Terminal 3' : p && p === me ? 'you' : onceNow() ? 'the address' : 'home'; };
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
// Before v431 the page's headings were read as the driver's name; drop them
// (the next ride with that phone fills in the real one).
(() => {
  try {
    const d = drivers(), bad = /^(זמן משוער|מרחק.*|מס['׳]? נהג|שם נהג|לחץ לחיוג|נוסעים)$/;
    let n = 0;
    for (const p of Object.values(d)) for (const o of [p, ...(p.rides || [])]) if (bad.test(o.name || '')) { o.name = ''; n++; }
    if (n) saveDrivers(d);
  } catch {}
})();
function saveDrivers(d) { put(K.drivers, d); try { window.dispatchEvent(new Event('fc:rides-changed')); } catch {} }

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
// The driver's box is a grid read row by row: a row of headings (driver no. ·
// driver name · tap to call), then a row of their values in the same order;
// the box above it the same (passengers · estimated time · distance in km).
const GRID = [
  ['no', /^(מס['׳]?|מספר) ?נהג$/], ['name', /^שם ה?נהג$/], ['call', /^לחץ לחיוג$/],
  ['count', /^נוסעים$/], ['eta', /^זמן משוער$/], ['dist', /^מרחק( ק["״׳']+מ)?$/],
];
const headOf = (s) => { const t = String(s).replace(/[:\s]+$/, '').trim(); return GRID.find(([, re]) => re.test(t))?.[0] || ''; };
export function pageGrid(r) {
  const out = {};
  let heads = [], i = 0;
  for (const raw of [...(r?.top || []), '\u0000', ...(r?.bottom || [])]) {
    const s = String(raw).trim(), h = headOf(s);
    if (raw === '\u0000') { heads = []; i = 0; continue; }
    if (h) { if (i) { heads = []; i = 0; } heads.push(h); continue; }
    if (heads[i]) { if (!/^[-–—]*$/.test(s)) out[heads[i]] = s; i++; }
  }
  const n = parseInt(out.count, 10);
  out.count = n > 0 && n < 20 ? n : 0;
  return out;
}
// The page writes surname first ("ישראלי ישראל") → "ישראל ישראלי".
const flipName = (s) => { const w = String(s || '').trim().split(/\s+/); return w.length === 2 && /^[א-ת'׳-]+$/.test(w.join('')) ? `${w[1]} ${w[0]}` : w.join(' '); };
const LABELS = /^(זמן משוער|מרחק ק["״]מ|מס['׳]? נהג|מספר נהג|שם נהג|לחץ לחיוג|ויזה.*|שם הנהג|נהג|רכב|טלפון|מספר רכב|זמן הגעה|מרחק|ק"מ|דקות|התקשר לנהג|נוסעים|דרג|דירוג|סקר|פרטי נסיעה|לא נמצאה נסיעה|רענן עכשיו)[:\s]*$/;
export function driverFrom(r) {
  const lines = [...(r.title || []), ...(r.top || []), ...(r.bottom || [])].map(s => s.trim()).filter(Boolean);
  const plateRe = /\b\d{2,3}-\d{2,3}-\d{2,3}\b/;
  const plate = (lines.join(' ').match(plateRe) || [''])[0];
  const value = (s) => s.replace(/^[^:]{1,14}:\s*/, '');           // "נהג: משה" → "משה"
  const grid = pageGrid(r);
  let name = /\p{L}/u.test(grid.name || '') ? flipName(grid.name) : '', car = '';
  const inGrid = new Set([grid.name, grid.no, grid.eta, grid.dist].filter(Boolean));
  for (const raw of lines) {
    if (LABELS.test(raw) || headOf(raw) || inGrid.has(raw)) continue;
    const s = value(raw);
    if (!car && (plateRe.test(s) || /רכב|מונית|car|taxi/i.test(raw)) && s.replace(plateRe, '').trim()) car = s.replace(plateRe, '').replace(/[·,|-]\s*$/, '').trim();
    else if (!name && /^[\p{L}][\p{L} .'"׳״-]{1,30}$/u.test(s) && !/\d/.test(s) && !/^(נהג|driver)$/i.test(s)) name = s;
  }
  const phone = String(r.phone || '').replace(/[^0-9+]/g, '');
  return { name, car, plate, phone, no: /\d/.test(grid.no || '') ? grid.no : '' };
}
// The ride page's passenger panel → names only: its title, "no passengers",
// × and Close are dropped even when they come glued to a name.
const NOISE = /×|נוסעים בנסיעה|לא נמצאו נוסעים להצגה|סגור|\bclose\b/gi;
export function cleanPassengers(list) {
  return (list || []).flatMap(x => String(x).split(NOISE))
    .map(x => x.replace(/\s+/g, ' ').trim().replace(/^[א-ת\d] (?=\S{2})/, '')).filter(x => x.length > 1);   // ב דנה → דנה
}

// Usual traffic in central Israel (Ayalon, Route 1, 4, 6 into Ben Gurion),
// as a factor on the free-flow time, by local weekday and hour: Sunday to
// Thursday rush hours, a light Friday morning, Saturday free until the
// evening rush back. Used when there's no live traffic (no TomTom key).
const RUSH = {
  work: [1.1,1.1,1.1,1.1,1.1,1.15,1.3,1.6,1.8,1.55,1.35,1.3,1.3,1.35,1.45,1.65,1.8,1.8,1.6,1.4,1.25,1.15,1.1,1.1],
  fri:  [1.1,1.1,1.1,1.1,1.1,1.1,1.1,1.15,1.25,1.35,1.4,1.4,1.35,1.25,1.15,1.1,1.1,1.1,1.1,1.1,1.15,1.15,1.1,1.1],
  sat:  [1.1,1.1,1.1,1.1,1.1,1.1,1.1,1.1,1.1,1.1,1.1,1.1,1.1,1.1,1.1,1.1,1.15,1.2,1.3,1.4,1.4,1.3,1.2,1.1],
};
export function usualTraffic(t) {
  const f = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Jerusalem', weekday: 'short', hour: 'numeric', minute: 'numeric', hourCycle: 'h23' }).formatToParts(new Date(t));
  const v = (k) => f.find(x => x.type === k)?.value;
  const wd = v('weekday'), h = (+v('hour') % 24) + (+v('minute')) / 60;
  const tbl = wd === 'Fri' ? RUSH.fri : wd === 'Sat' ? RUSH.sat : RUSH.work;
  const i = Math.floor(h), k = h - i;
  return tbl[i] + (tbl[(i + 1) % 24] - tbl[i]) * k;
}
// A route option's time at a departure time: live as TomTom gives it, or the
// free-flow time with the usual traffic for that hour.
function timed(o, t) {
  if (!o) return null;
  if (o.live) return { ...o, t: o.s, extra: o.delay || 0, kind: 'live' };
  const tt = o.s * usualTraffic(t);
  return { ...o, t: tt, extra: tt - o.s, kind: 'usual' };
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
let onward = null, spinUntil = 0;          // while waiting: your place → T3 / home, { s, km, at, to }
let map = null, L = null, lyr = {};
let together = {};          // you and the taxi: { meet, riding, seen }
let inCar = false, wired = false, busy = false;

export async function open(context = {}) {
  ctx = context; viewAt = Date.now();
  put(K.src, 'google');                 // Google's map first, each time
  embedKey = '';
  // A flight already flown opens on its own rides; else, or with a taxi on
  // now, on the ride now.
  placeEdit = false; placeKey = '';
  view = ctx.trip && (ctx.showTrip || (ctx.trip.past && !last?.active)) ? 'trip' : 'now'; prof = ''; tripQ = {}; listQ = '';
  wire();
  showOverlay('ride-overlay'); raiseOverlay('ride-overlay');
  paint();
  startGps();
  poll();
}
// The roster changed (a sync) while the window is open: its times at once.
export function updateDuty(c = {}) {
  if (!isOpen()) return;
  const keys = ['report', 'std', 'release', 'pickup', 'pickupHome', 'flight', 'flightHome'].filter(k => c[k] !== ctx[k]);
  if (!keys.length) return;
  for (const k of keys) ctx[k] = c[k];
  paint();
}
function fullMap(on) {
  const w = $('ride-mapwrap');
  if (!w) return;
  w.classList.toggle('is-full', on);
  document.body.classList.toggle('rv-map-full', on);
  const b = w.querySelector('[data-ride-full]');
  if (b) { b.innerHTML = on ? ICO_X : ICO_FULL; b.setAttribute('aria-label', on ? 'Close full screen' : 'Full screen'); }
  if (map) { map._fitted = false; setTimeout(() => { map.invalidateSize(); paintLive(); }, 60); }
}
function close() {
  fullMap(false);
  hideOverlay('ride-overlay');
  clearTimeout(pollTm); pollTm = 0;
  if (watchId != null) { navigator.geolocation?.clearWatch(watchId); watchId = null; }
}
const isOpen = () => !$('ride-overlay')?.classList.contains('hidden');

// To El Al or home, by itself: where you are (the taxi comes to you) —
// at the airport means home, at home means El Al; without a fix, the duty —
// before report to El Al, from an hour before release home. A tap on the
// switch holds for 2 h.
function direction() {
  const d = get(K.dir, null);
  if (d && d.until > Date.now()) return d.v;
  if (inCar && rideDir) return rideDir;      // on the way: arriving near the airport doesn't turn it round
  const h = getHome();
  // Near the airport with report still ahead, you're arriving for work.
  const due = ctx.report && Date.now() > ctx.report - 4 * 3600e3 && Date.now() < ctx.report;
  if (me && !due && (km(me, T3) < 4 || km(me, ELAL) < 4)) return 'home';
  if (me && h && km(me, h) < 2) return 't3';
  const o = getOnce();
  if (me && o?.dir === 't3' && km(me, o) < 2) return 't3';
  const now = Date.now();
  if (ctx.report && now < ctx.report + 3600e3) return 't3';
  if (ctx.release && now > ctx.release - 3600e3) return 'home';
  return 't3';
}
// Another address for one ride only (picked up from a friend's, dropped at a
// hotel): it stands in for home, in the direction it was set for, until 4 h
// after that ride's pickup. The home address itself is never touched.
export function onceUntil(dir, c = {}, now = Date.now()) {
  const t = dir === 'home' ? c.pickupHome || c.release : c.pickup || c.report;
  return (t > now - 3600e3 && t < now + 7 * 86400e3 ? Math.max(t, now) : now) + 4 * 3600e3;
}
function getOnce() { const o = get(K.once, null); return o && o.until > Date.now() ? o : null; }
const onceNow = () => { const o = getOnce(); return o && o.dir === direction() ? o : null; };
function place() {
  const o = onceNow(), h = getHome();
  return o ? { lat: o.lat, lng: o.lng, label: o.label, once: true } : h ? { ...h, label: 'Home' } : null;
}
function setOnce(p) {
  put(K.once, p ? { lat: p.lat, lng: p.lng, label: p.label, dir: direction(), until: onceUntil(direction(), ctx) } : null);
  placeEdit = false; inCar = false; together = {}; route = null; onward = null; if (map) map._fitted = false; embedKey = '';
  paint();
  glanceCb?.(glance());
}
// The address row under the direction. Its own box, painted only when it
// changes: the rest is redrawn every few seconds and would wipe the typing.
let placeEdit = false, placeKey = '';
function paintPlace() {
  const el = $('ride-place');
  if (!el) return;
  const dir = direction(), o = onceNow(), h = getHome();
  const k = [dir, o?.label, h?.label, placeEdit, !!getLink()].join('|');
  if (k === placeKey && el.firstChild) return;
  placeKey = k;
  el.hidden = !getLink();
  const side = dir === 'home' ? 'To' : 'From';
  el.innerHTML = placeEdit ? `
    <div class="rv-pl-edit">
      <label for="ride-place-in"><b>${dir === 'home' ? 'Drop-off' : 'Pickup'} for this ride only</b></label>
      <input id="ride-place-in" class="cal-url" type="text" enterkeyhint="search" placeholder="Street, number, city" autocomplete="off" dir="auto" />
      <div class="settings-row-btns"><button class="btn primary" type="button" data-ride-pl-go>Use address</button><button class="btn" type="button" data-ride-pl-here>Where I am</button><button class="btn" type="button" data-ride-pl-cancel>Cancel</button></div>
      <p class="muted small" id="ride-place-msg" role="status">Your home address stays as it is.</p>
    </div>` : `
    <div class="rv-pl${o ? ' is-once' : ''}">
      <span class="rv-pl-ic">${pinSvg(o ? 'once' : 'home')}</span>
      <span class="rv-pl-t"><small>${side}${o ? ' · this ride only' : ''}</small><b dir="auto">${esc(o ? o.label : h ? h.label : dir === 'home' ? 'No address yet' : 'Where you are')}</b></span>
      ${o ? `<button type="button" class="rv-pl-b" data-ride-pl-home>${h ? 'Back to home' : 'Remove'}</button>` : ''}
      <button type="button" class="rv-pl-b" data-ride-pl-edit>Change</button>
    </div>`;
  if (placeEdit) $('ride-place-in')?.focus();
}
async function findPlace() {
  const q = $('ride-place-in')?.value.trim(), msg = $('ride-place-msg');
  if (!q) return;
  msg.textContent = 'Finding the address…';
  const p = await geocode(q);
  if (!placeEdit) return;
  if (!p) { msg.textContent = navigator.onLine === false ? 'No internet — the address can\'t be looked up.' : 'Address not found — try "street number, city".'; return; }
  setOnce(p);
}
let shownDir = '';
function dest() {
  if (direction() === 'home') { return place(); }
  return ELAL;
}

function startGps() {
  if (!navigator.geolocation || watchId != null) return;
  watchId = navigator.geolocation.watchPosition((p) => {
    me = { lat: p.coords.latitude, lng: p.coords.longitude, acc: p.coords.accuracy, at: Date.now() };
    if (shownDir && direction() !== shownDir && view === 'now' && !prof) { route = null; onward = null; if (map) map._fitted = false; embedKey = ''; paint(); return; }
    paintLive();
  }, () => {}, { enableHighAccuracy: true, maximumAge: 15000, timeout: 30000 });
}

async function poll(force = false) {
  clearTimeout(pollTm);
  if (!isOpen()) return;
  if (force) while (busy) await new Promise(r => setTimeout(r, 150));
  const link = getLink();
  if (!link) { paint(); return; }
  if (!document.hidden && !busy) {
    await fetchRide(link);
    // Only Now follows the taxi; the lists stay as they are (open rides stay
    // open), and a note being typed isn't redrawn under the finger.
    const typing = document.activeElement?.closest?.('#ride-body') && /TEXTAREA|INPUT/.test(document.activeElement.tagName);
    if (view === 'now' && !prof && get(K.setup, false)) typing ? paintLive() : paint();
  }
  // As the page does: every ~10 s with a live taxi, every few minutes without.
  const live = last?.pos?.trip && last.pos.lat;
  pollTm = setTimeout(poll, live ? 12000 : 120000);
  glanceCb?.(glance());
}
async function fetchRide(link) {
  busy = true;
  const trk0 = last?.trk || '';
  try {
    const r = await fetch(`${WORKER_BASE}/ride?u=${encodeURIComponent(link)}`, { cache: 'no-store' });
    last = await r.json(); posAt = Date.now();
    if (!r.ok) last = { error: last.error || `Error ${r.status}` };
    else { if (trk0 && last.trk !== trk0) { inCar = false; together = {}; atDoor = false; } remember(last); }
  } catch { last = { ...(last || {}), offline: true }; }
  busy = false;
}

// ---- the glance: the Ride button shows the ride without opening it ----
// While a duty's report is under 4 h away (or just after release, for the
// way home) the ride is checked in the background: every 2 min, every 15 s
// once the taxi moves. The button then shows a yellow taxi (no driver yet),
// an orange one with how many ride (driver assigned) and, once the taxi
// moves, its distance from the address as the label.
let glanceCb = null, glanceCtx = null, glanceTm = 0;
export function glance() {
  const on = !!last?.active && !last?.error;
  const pos = last?.pos?.trip && last.pos.lat ? last.pos : null;
  let away = pos ? taxiAway(pos) : null;
  if (pos && !inCar && away < 0.15) atDoor = true;
  // It was at the door and drove away, and there's no GPS to tell whether
  // you're in it: no number rather than a wrong one.
  if (atDoor && !inCar && away > 0.6 && !(me && Date.now() - me.at < 60000)) away = null;
  const d = on ? driverFrom(last) : null;
  return { on, no: d ? d.no || drivers()[driverKey(d)]?.no || '' : '', riders: on ? riders() : 0, away: awayText(away, inCar), svg: taxiSvg(on) };
}
let atDoor = false, rideDir = '', trail = [];
// With the window closed nothing follows your GPS: while a taxi is moving,
// one look per check, only where you've already allowed it (never a prompt).
async function lookOnce() {
  try {
    if ((await navigator.permissions.query({ name: 'geolocation' })).state !== 'granted') return;
    await new Promise((ok) => navigator.geolocation.getCurrentPosition((p) => {
      me = { lat: p.coords.latitude, lng: p.coords.longitude, acc: p.coords.accuracy, at: Date.now() }; ok();
    }, ok, { enableHighAccuracy: true, maximumAge: 10000, timeout: 8000 }));
  } catch {}
}
// Are you in the taxi? Asked the same way by the window and the button.
function seeRide(pos) {
  if (me && trail[trail.length - 1]?.at !== me.at) trail = [...trail, me].filter(p => Date.now() - p.at < 60000);
  together = rideTogether(together, { me, pos, trail });
  const was = !!inCar, dir = direction();
  inCar = !!together.riding;
  if (inCar && !was) rideDir = dir;
  return was !== inCar;
}
export function startGlance(ctxFn, cb) {
  glanceCtx = ctxFn; glanceCb = cb;
  document.addEventListener('visibilitychange', () => { if (!document.hidden) glanceTick(); });
  glanceTick();
}
async function glanceTick() {
  clearTimeout(glanceTm);
  const c = glanceCtx?.() || {}, now = Date.now();
  const near = !!getLink() && get(K.setup, false) && (
    (c.report && now > c.report - 4 * 3600e3 && now < c.report + 1800e3) ||
    (c.release && now > c.release - 1800e3 && now < c.release + 3 * 3600e3));
  if (!near) { if (!isOpen()) { last = null; } glanceCb?.(glance()); glanceTm = setTimeout(glanceTick, 300000); return; }
  if (!isOpen() && !document.hidden && !busy) {
    ctx = { ...c };
    await fetchRide(getLink());
    const pos = last?.pos?.trip && last.pos.lat ? last.pos : null;
    if (pos) await lookOnce();
    if (!isOpen()) seeRide(pos);
  }
  glanceCb?.(glance());
  const live = last?.pos?.trip && last.pos.lat;
  glanceTm = setTimeout(glanceTick, live ? 15000 : 120000);
}

// A ride with a known driver goes into that driver's history, once, with
// what the page showed then (name, car, plate, who was in the car), so an
// old ride reads as it was even after the driver's details change.
function remember(r) {
  if (!r.active) return;
  const d = driverFrom(r), key = driverKey(d);
  if (!key) return;
  const all = drivers();
  const p = all[key] || { name: '', nick: '', phone: '', car: '', plate: '', stars: 0, note: '', black: false, rides: [] };
  Object.assign(p, Object.fromEntries(Object.entries(d).filter(([, v]) => v)));
  const trk = r.trk || getLink();
  const snap = { dir: direction(), name: d.name || p.name, car: d.car || p.car, plate: d.plate || p.plate, no: d.no || p.no || '' };
  const pp = cleanPassengers(r.passengers);
  if (pp.length) snap.with = pp.slice(0, 8);
  const ride = p.rides.find(x => x.trk === trk);
  if (!ride) p.rides.push({ trk, at: Date.now(), flight: (snap.dir === 'home' ? ctx.flightHome : ctx.flight) || '', with: [], ...snap });
  else Object.assign(ride, snap);
  all[key] = p;
  saveDrivers(all);
}

// ---------- looks ----------
export const display = (p) => (p?.nick || p?.name || p?.phone || 'Driver').trim();
const hue = (k) => { let h = 0; for (const c of String(k)) h = (h * 31 + c.charCodeAt(0)) % 360; return h; };
const initials = (s) => String(s || '?').trim().split(/\s+/).slice(0, 2).map(w => w[0]).join('').toUpperCase() || '?';
const avatar = (key, p, size = '') => `<span class="rv-av ${size}${p?.black ? ' is-black' : ''}" style="--h:${hue(key)}">${esc(initials(display(p)))}${p?.black ? '<b>⛔</b>' : ''}</span>`;
const carNo = (n) => n ? `<span class="rv-no">Car ${esc(n)}</span>` : '';
const plate = (s) => s ? `<span class="rv-plate"><i>IL</i>${esc(s)}</span>` : '';
const stars = (n, key, big = '') => `<span class="rv-stars ${big}" data-ride-key="${esc(key)}">${[1, 2, 3, 4, 5].map(i =>
  `<button type="button" class="${i <= n ? 'on' : ''}" data-ride-star="${i}" aria-label="${i} star${i > 1 ? 's' : ''}">★</button>`).join('')}</span>`;
const dirTxt = (d) => d === 'home' ? 'T3 → home' : 'Home → El Al';
const wkday = (t) => new Date(t).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'Asia/Jerusalem' });

// Every ride, newest first, with its driver.
function allRides() {
  const out = [];
  for (const [key, p] of Object.entries(drivers())) for (const r of p.rides || []) out.push({ key, p, r });
  return out.sort((a, b) => b.r.at - a.r.at);
}
// "This week" / "Last week" / "December 2026": weeks start on Sunday.
function weekGroup(t) {
  const startOf = (x) => { const d = new Date(x); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - d.getDay()); return +d; };
  const w0 = startOf(Date.now()), w = startOf(t);
  if (w === w0) return 'This week';
  if (w === w0 - 7 * 864e5) return 'Last week';
  return new Date(t).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
}

// ---------- painting ----------
let view = 'now', prof = '', tripQ = {}, listQ = '';
function paint() {
  const body = $('ride-body');
  if (!body) return;
  // First time: the link and home address here, once. After that, Settings.
  if (!get(K.setup, false)) { body.innerHTML = setupHtml(); return; }
  if (!$('ride-map')) {
    body.innerHTML = `<div id="ride-now"><div id="ride-top"></div><div class="rv-row"><div id="ride-place"></div><div id="ride-drv" class="rv-drv" hidden></div></div><div id="ride-eta" class="rv-sum"></div><div class="rv-mapwrap" id="ride-mapwrap"><div id="ride-map" class="ride-map"></div><div id="ride-gmap" class="ride-map rv-gmap" hidden></div><iframe id="ride-embed" class="ride-map rv-embed" title="Live map" hidden referrerpolicy="no-referrer-when-downgrade" allow="geolocation"></iframe><div class="rv-mapsrc view-switch" role="tablist"><button type="button" class="vs-btn" data-ride-src="map">Map</button><button type="button" class="vs-btn" data-ride-src="google">Google</button></div><div class="rv-mapbtns"><button type="button" class="rv-mapbtn" data-ride-full aria-label="Full screen">${ICO_FULL}</button></div></div><div id="ride-opts" class="rv-sec"></div><div id="ride-info"></div></div>
      <div id="ride-list"></div>
      <div class="rv-tabs view-switch" role="tablist">
        <button type="button" class="vs-btn" data-ride-view="now">Now</button>
        <button type="button" class="vs-btn" data-ride-view="rides">Rides</button>
        <button type="button" class="vs-btn" data-ride-view="drivers">Drivers</button>
      </div>`;
  }
  body.querySelectorAll('[data-ride-view]').forEach(b => b.classList.toggle('is-on', b.dataset.rideView === (prof ? 'drivers' : view)));
  if (view === 'trip' && !ctx.trip) view = 'now';
  const now = view === 'now' && !prof;
  $('ride-now').hidden = !now;
  $('ride-list').hidden = now;
  if (prof) { $('ride-list').innerHTML = profileHtml(prof); return; }
  if (view === 'trip') { $('ride-list').innerHTML = tripHtml(); return; }
  if (view === 'rides') { $('ride-list').innerHTML = ridesHtml(); return; }
  if (view === 'drivers') { $('ride-list').innerHTML = driversHtml(); return; }
  paintNow();
}

function setupHtml() {
  const h = getHome();
  return `<div class="rv-setup">
    <div class="rv-setup-h"><span class="rv-setup-ic">${taxiSvg(false)}</span><div><b>Set up your ride</b><div class="muted small">Once — after this, change them in Settings → Ride.</div></div></div>
    <label class="rv-field"><span>1 · Ride link from the transport SMS</span>
      <input id="ride-link-in" class="cal-url" type="url" inputmode="url" value="${esc(getLink())}" placeholder="https://webapps.appbyweb.net/…?k=…" autocomplete="off" /></label>
    <div class="settings-row-btns"><button class="btn" type="button" data-ride-paste>Paste</button></div>
    <label class="rv-field"><span>2 · Home address, for the way back</span>
      <input id="ride-home-in" class="cal-url" type="text" value="${esc(h?.label || '')}" placeholder="Street, number, city" autocomplete="street-address" /></label>
    <div class="settings-row-btns"><button class="btn" type="button" data-ride-here>Use where I am now</button></div>
    <p class="muted small" id="ride-setup-msg">${h ? `Home: ${esc(h.label)}` : ''}</p>
    <div class="settings-row-btns"><button class="btn primary" type="button" data-ride-setup>Done</button></div>
    <p class="muted small">The link and address stay on this iPad. The taxi's position is read through your worker and not kept there.</p>
  </div>`;
}

function paintNow() {
  const top = $('ride-top'), info = $('ride-info');
  const r = last, link = getLink();
  const d = r?.active ? driverFrom(r) : null;
  const key = d ? driverKey(d) : '';
  const p = key ? drivers()[key] : null;
  const dir = direction(), ds = dest();
  shownDir = dir;
  $('ride-map').parentElement.hidden = !link;
  $('ride-eta').hidden = !link;
  // Who's driving, in the address's row: name, car number, phone (tap to call).
  const who = d ? { ...d, ...(p || {}), no: d.no || p?.no || '' } : null, drv = $('ride-drv');
  drv.hidden = !link || !who || !(who.name || who.nick || who.no || who.phone);
  drv.innerHTML = drv.hidden ? '' : `<b dir="auto">${esc(who.nick || who.name || 'Driver')}</b>${carNo(who.no)}${who.phone ? `<a href="tel:${esc(who.phone)}" aria-label="Call the driver"><svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true" fill="currentColor"><path d="M6.6 10.8a15 15 0 0 0 6.6 6.6l2.2-2.2a1 1 0 0 1 1-.25 11.4 11.4 0 0 0 3.6.57 1 1 0 0 1 1 1V20a1 1 0 0 1-1 1A17 17 0 0 1 3 4a1 1 0 0 1 1-1h3.5a1 1 0 0 1 1 1c0 1.25.2 2.45.57 3.57a1 1 0 0 1-.25 1z"/></svg>${esc(who.phone)}</a>` : ''}`;
  const pp = cleanPassengers(r?.passengers);
  top.innerHTML = `
    ${p?.black ? `<div class="ride-black">⛔ Blacklisted driver: ${esc(display(p))}${p.note ? ` — ${esc(p.note)}` : ''}</div>` : ''}
    <div class="ride-dir view-switch">
      <button type="button" class="vs-btn${dir === 't3' ? ' is-on' : ''}" data-ride-dir="t3">To El Al Bldg 1</button>
      <button type="button" class="vs-btn${dir === 'home' ? ' is-on' : ''}" data-ride-dir="home">T3 → Home</button>
    </div>`;
  paintPlace();
  info.innerHTML = !link
    ? `<div class="rv-empty">No ride link. Add it in <b>Settings → Ride</b>.</div>`
    : `<div class="ride-nav">
      <a class="rv-act rv-app" id="ride-gmaps" target="_blank" rel="noopener">${ICON_GMAPS}Google Maps</a>
      ${(() => { const on = busy || Date.now() < spinUntil; return `<button class="rv-act${on ? ' is-spin' : ''}" type="button" data-ride-refresh><span class="rv-spin">${ICO_REFRESH}</span>${on ? 'Refreshing…' : 'Refresh'}</button>`; })()}
    </div>
    ${statusHtml(r)}
    ${d ? cardHtml(key, p || { ...d, rides: [] }, true) : ''}
    ${pp.length ? `<div class="rv-sec"><div class="ride-lbl">In the car · ${ridersOf(r)}</div><div class="rv-chips">${pp.map(s => `<span class="rv-chip" dir="auto">${esc(s)}</span>`).join('')}</div></div>` : ''}
    ${!r?.active ? '' : `<details class="rv-sec ride-raw"><summary>From the ride page</summary>
      <p class="muted small">What the ride page shows, as read. If the driver's name or car is wrong, send me this.</p>
      <pre>${esc([...(r?.title || []), '—', ...(r?.top || []), '—', ...(r?.bottom || []), '—', `phone ${r?.phone || ''}`, `pos ${JSON.stringify(r?.pos || null)}`].join('\n'))}</pre>
    </details>`}`;
  mapInit();
}

function statusHtml(r) {
  if (!r) return `<p class="muted small ride-status">Looking for the ride…</p>`;
  if (r.error) return `<p class="ride-status warn">${esc(r.error)}</p>`;
  if (r.offline) return `<p class="ride-status warn">No connection — showing the last position.</p>`;
  if (!r.active) return `<div class="rv-empty">No active ride on this link yet. The transport company usually opens it shortly before pickup; this checks again every 2 minutes.</div>`;
  const pos = r.pos;
  if (!pos || pos.error) return `<p class="muted small ride-status">Driver assigned; no position yet.</p>`;
  if (!pos.trip) return `<p class="ride-status">The ride isn't live yet (or has ended).</p>`;
  if (pos.ageMin > 2) return `<p class="ride-status warn">The driver's GPS is off — last seen ${pos.ageMin} min ago.</p>`;
  return '';
}

// The driver as a profile card: avatar, name (✎ to rename), car and plate,
// stars, what you have together, your note and the actions.
function cardHtml(key, p, live = false) {
  const rides = (p.rides || []).slice().sort((a, b) => b.at - a.at);
  const cur = live ? (last?.trk || getLink()) : '';
  const prev = rides.find(x => x.trk !== cur);
  const since = rides.length ? rides[rides.length - 1].at : 0;
  const stats = [
    `<span class="rv-stat"><b>${rides.length || 1}</b>ride${(rides.length || 1) === 1 ? '' : 's'}</span>`,
    prev ? `<span class="rv-stat"><b>${day(prev.at)}</b>last together</span>` : `<span class="rv-stat"><b>New</b>first ride</span>`,
    since ? `<span class="rv-stat"><b>${new Date(since).toLocaleDateString('en-GB', { month: 'short', year: '2-digit' })}</b>since</span>` : '',
  ].join('');
  return `<div class="rv-card${p.black ? ' is-black' : ''}" style="--h:${hue(key)}">
    <div class="rv-card-band"></div>
    <div class="rv-card-head">
      ${avatar(key, p, 'xl')}
      <div class="rv-card-id">
        <div class="rv-name">${esc(display(p))} <button type="button" class="rv-edit" data-ride-edit="${esc(key)}" aria-label="Edit name">✎</button></div>
        ${p.nick && p.name && p.nick !== p.name ? `<div class="muted small">${esc(p.name)}</div>` : ''}
        <div class="rv-car">${carNo(p.no)}${p.car ? `<span>${esc(p.car)}</span>` : ''}${plate(p.plate)}</div>
      </div>
    </div>
    ${stars(p.stars || 0, key, 'big')}
    <div class="rv-stats">${stats}</div>
    <textarea class="cn-text ride-note" data-ride-note="${esc(key)}" dir="auto" rows="2" placeholder="Your note about this driver…">${esc(p.note || '')}</textarea>
    <div class="rv-card-acts">
      ${p.phone ? `<a class="rv-round call" href="tel:${esc(p.phone)}" aria-label="Call"><span>📞</span>Call</a>` : ''}
      <button type="button" class="rv-round${p.black ? ' on' : ''} black" data-ride-black="${esc(key)}"><span>⛔</span>${p.black ? 'Unblock' : 'Blacklist'}</button>
      <button type="button" class="rv-round" data-ride-report="${esc(key)}"><span>⚑</span>Report</button>
      ${live ? `<button type="button" class="rv-round" data-ride-prof="${esc(key)}"><span>🕘</span>History</button>` : ''}
    </div>
  </div>`;
}

function rideRow({ key, p, r }, open = false) {
  const name = r.name && !p.nick ? r.name : display(p);
  return `<details class="rv-ride"${open ? ' open' : ''}>
    <summary>${avatar(key, p)}
      <span class="rv-ride-main"><b>${esc(name)}</b><span class="muted small">${wkday(r.at)} · ${dirTxt(r.dir)}${r.flight ? ` · ${esc(r.flight)}` : ''}</span></span>
      ${carNo(r.no || p.no)}${plate(r.plate || p.plate)}
    </summary>
    <div class="rv-ride-body">
      ${(r.car || p.car) ? `<div class="muted small">${esc(r.car || p.car)}</div>` : ''}
      ${r.with?.length ? `<div class="ride-lbl">With you</div><div class="rv-chips">${r.with.map(s => `<span class="rv-chip">${esc(s)}</span>`).join('')}</div>` : `${r.manual ? '<div class="muted small">Added by you.</div>' : '<div class="muted small">No one else listed.</div>'}`}
      <div class="settings-row-btns"><button class="btn" type="button" data-ride-prof="${esc(key)}">Driver card</button>${r.manual ? `<button class="btn" type="button" data-ride-unadd="${esc(r.trk)}" data-key="${esc(key)}">Remove</button>` : ''}</div>
    </div>
  </details>`;
}

function ridesHtml() {
  const rides = allRides();
  if (!rides.length) return `<div class="rv-empty">No rides yet. Each ride with a driver is kept here: the date, the driver, the car's plate and who was with you.</div>`;
  let html = '', g = '';
  for (const x of rides.filter(x => matches(rideText(x), listQ))) {
    const wg = weekGroup(x.r.at);
    if (wg !== g) { html += `<div class="rv-group">${esc(wg)}</div>`; g = wg; }
    html += rideRow(x);
  }
  return `<input type="search" class="cal-url rv-q" data-ride-listq value="${esc(listQ)}" placeholder="Search: driver, car, flight, who was with you…" autocomplete="off" />
    <div id="ride-listres" class="rv-res">${html || '<div class="muted small">No ride matches.</div>'}</div>`;
}
const rideText = ({ p, r }) => `${driverText(p, r)} ${r.flight || ''} ${wkday(r.at)} ${(r.with || []).join(' ')}`.toLowerCase();

// This flight: the ride to the airport and the one back home, found by time.
// Where none was kept, a driver can be searched for and added.
function tripHtml() {
  const t = ctx.trip, got = tripRides(allRides(), t.trips, t.i), tr = t.trips[t.i];
  const side = (k, title, at) => `<div class="rv-side"><div class="rv-group">${title}<span>${wkday(at)}</span></div>
    ${got[k].length ? got[k].map(x => rideRow(x, true)).join('') : `<div class="rv-none"><span class="muted small">${t.past || k === 't3' ? 'No ride kept.' : 'Not yet.'} Add the driver:</span>
      <input type="search" class="cal-url rv-q" data-ride-tripq="${k}" value="${esc(tripQ[k] || '')}" placeholder="Search a driver, or type a new name" autocomplete="off" />
      <div class="rv-res" id="ride-tripres-${k}">${pickHtml(k)}</div></div>`}</div>`;
  return `<div class="rv-trip"><b>${esc(t.title)}</b><span class="muted small">${esc(t.sub)}</span></div>
    ${tr.out ? side('t3', 'To the airport', tr.start) : ''}
    ${tr.back ? side('home', 'Back home', tr.end) : ''}
    ${!tr.out && !tr.back ? '<div class="rv-empty">This flight neither left from nor came back to Tel Aviv.</div>' : ''}`;
}
function pickHtml(k) {
  const q = (tripQ[k] || '').trim(), all = Object.entries(drivers());
  const lastAt = (p) => Math.max(0, ...(p.rides || []).map(x => x.at));
  if (!q) return '';
  const hit = all.filter(([, p]) => matches(driverText(p), q)).sort((a, b) => lastAt(b[1]) - lastAt(a[1])).slice(0, 5);
  return hit.map(([key, p]) => `<button type="button" class="rv-pick" data-ride-add="${k}" data-key="${esc(key)}">${avatar(key, p)}<b dir="auto">${esc(display(p))}</b>${carNo(p.no)}<i>Add</i></button>`).join('')
    + (/\p{L}{2}/u.test(q) && !hit.some(([, p]) => [p.name, p.nick].some(n => String(n || '').toLowerCase() === q.toLowerCase()))
      ? `<button type="button" class="rv-pick" data-ride-add="${k}"><span>New driver:</span><b dir="auto">${esc(q)}</b><i>Add</i></button>` : '');
}

function driversHtml() {
  const all = Object.entries(drivers())
    .sort((a, b) => Math.max(0, ...(b[1].rides || []).map(x => x.at)) - Math.max(0, ...(a[1].rides || []).map(x => x.at)));
  if (!all.length) return `<div class="rv-empty">No drivers yet. Everyone who drives you is kept here with your stars and notes.</div>`;
  return `<div class="rv-grid">${all.map(([k, p]) => {
    const lastAt = Math.max(0, ...(p.rides || []).map(x => x.at));
    return `<button type="button" class="rv-tile${p.black ? ' is-black' : ''}" data-ride-prof="${esc(k)}" style="--h:${hue(k)}">
      ${avatar(k, p, 'lg')}
      <b>${esc(display(p))}</b>
      <span class="rv-mini">${p.stars ? '★'.repeat(p.stars) : '<span class="muted">no stars</span>'}</span>
      <span class="muted small">${(p.rides || []).length} ride${(p.rides || []).length === 1 ? '' : 's'}${lastAt ? ` · ${day(lastAt)}` : ''}</span>
      ${plate(p.plate)}
    </button>`;
  }).join('')}</div>`;
}

function profileHtml(key) {
  const p = drivers()[key];
  if (!p) { prof = ''; return driversHtml(); }
  const rides = (p.rides || []).slice().sort((a, b) => b.at - a.at);
  return `<button type="button" class="rv-back" data-ride-back>‹ Drivers</button>
    ${cardHtml(key, p)}
    <div class="ride-lbl" style="margin-top:6px">Rides together</div>
    ${rides.map(r => rideRow({ key, p, r })).join('') || '<div class="muted small">None kept.</div>'}
    <div class="settings-row-btns"><button class="btn" type="button" data-ride-forget="${esc(key)}">Forget this driver</button></div>`;
}

// ---------- map ----------
// Loaded once: two quick paints must not load it twice (a map from one copy
// and a line from the other can't draw together).
let leafletP = null;
function loadLeaflet() {
  if (window.L) return Promise.resolve(window.L);
  if (leafletP) return leafletP;
  if (!document.querySelector('link[data-leaflet]')) {
    const css = document.createElement('link');
    css.rel = 'stylesheet'; css.href = './vendor/leaflet/leaflet.css'; css.dataset.leaflet = '1';
    document.head.appendChild(css);
  }
  leafletP = new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = './vendor/leaflet/leaflet.js'; s.onload = () => res(window.L); s.onerror = (e) => { leafletP = null; rej(e); };
    document.head.appendChild(s);
  });
  return leafletP;
}
async function mapInit() {
  const el = $('ride-map');
  if (!el) return;
  try { L = await loadLeaflet(); } catch { el.innerHTML = '<p class="muted small">Map unavailable offline.</p>'; return; }
  if (map && map.getContainer() !== el) { map.remove(); map = null; lyr = {}; }
  if (!map) {
    map = L.map(el, { zoomControl: false, attributionControl: true }).setView([ELAL.lat, ELAL.lng], 12);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap' }).addTo(map);
    map._fitted = false;
  }
  // Live traffic colours on the roads, with the pilot's TomTom key.
  const tk = trafficKey();
  if (tk && !lyr.flow) {
    lyr.flow = L.tileLayer(`https://api.tomtom.com/traffic/map/4/tile/flow/relative0/{z}/{x}/{y}.png?key=${encodeURIComponent(tk)}`, { maxZoom: 19, opacity: .8, attribution: 'Traffic © TomTom' }).addTo(map);
  } else if (!tk && lyr.flow) { map.removeLayer(lyr.flow); delete lyr.flow;
  }
  // Opened in a sheet that was hidden a moment ago: measure again.
  requestAnimationFrame(() => { map?.invalidateSize(); setTimeout(paintLive, 350); });
  paintLive();
}
const meIcon = () => L.divIcon({ className: '', iconSize: [22, 22], iconAnchor: [11, 11], html: '<div class="rv-me"></div>' });
const pinIcon = (k) => L.divIcon({ className: 'rv-pin', iconSize: [34, 44], iconAnchor: [17, 42], html: pinSvg(k) });

// ---------- routing ----------
// With the pilot's own TomTom key (Settings → Ride): live traffic, straight
// from the iPad to TomTom. Without one, or if TomTom fails: the free OSRM
// route at normal road speeds.
export function trafficKey() { return get(K.traffic, ''); }
export function googleKey() { return get(K.gkey, ''); }
// Google's encoded polyline → [[lat, lng], …].
export function decodePolyline(s) {
  const out = []; let i = 0, lat = 0, lng = 0;
  const next = () => { let r = 0, sh = 0, b; do { b = s.charCodeAt(i++) - 63; r |= (b & 31) << sh; sh += 5; } while (b >= 32); return r & 1 ? ~(r >> 1) : r >> 1; };
  while (i < s.length) { lat += next(); lng += next(); out.push([lat / 1e5, lng / 1e5]); }
  return out;
}
// With the pilot's Google key (Settings → Ride): Google's own routes and
// live-traffic times, the same as Google Maps shows, straight from the iPad.
// Leaving later than now (the taxi's pickup, or the roster's): the traffic
// Google and TomTom expect at that time.
const later = (dep) => dep && dep > Date.now() + 120000 ? new Date(dep).toISOString().replace(/\.\d+Z$/, 'Z') : '';
export async function googleRoutes(from, to, key, dep = 0) {
  const pt = (p) => ({ location: { latLng: { latitude: p.lat, longitude: p.lng } } });
  // The most accurate traffic model (Google Maps' own); if Google refuses it
  // with alternatives, the standard traffic-aware one.
  const ask = (pref) => fetch('https://routes.googleapis.com/directions/v2:computeRoutes', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': key,
      'X-Goog-FieldMask': 'routes.duration,routes.staticDuration,routes.distanceMeters,routes.polyline.encodedPolyline,routes.description' },
    body: JSON.stringify({ origin: pt(from), destination: pt(to), travelMode: 'DRIVE', routingPreference: pref, computeAlternativeRoutes: true, languageCode: 'he', ...(later(dep) ? { departureTime: later(dep) } : {}) }),
  });
  let r = await ask('TRAFFIC_AWARE_OPTIMAL');
  if (r.status === 400) r = await ask('TRAFFIC_AWARE');
  if (!r.ok) { trafficErr = `Google ${r.status}`; return null; }
  return fromGoogle(await r.json());
}
function fromGoogle(j) {
  const rs = j.routes || [];
  if (!rs.length) return null;
  trafficErr = null;
  return rs.map(rt => {
    const s = parseInt(rt.duration, 10) || 0, st = parseInt(rt.staticDuration, 10) || s;
    return { s, km: (rt.distanceMeters || 0) / 1000, delay: Math.max(0, s - st), live: true, src: 'google',
      via: rt.description || '', line: decodePolyline(rt.polyline?.encodedPolyline || '') };
  });
}
// For everyone, no key on the device: the worker asks Google with the shared
// key (worker groutes.js), inside a daily limit. 'off' = not set up there.
let sharedOff = false;
async function sharedRoutes(from, to, dep) {
  const r = await fetch(`${WORKER_BASE}/groutes`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: [from.lat, from.lng], to: [to.lat, to.lng], dep: dep || 0 }) });
  sharedOff = r.status === 503;
  if (!r.ok) { trafficErr = r.status === 429 ? 'daily limit reached' : `Google ${r.status}`; return null; }
  return fromGoogle(await r.json());
}
const onGoogle = () => get(K.src, 'google') !== 'map';
async function routeOptions(from, to, dep) {
  // On Google: Google's own times. On Map: the map's (TomTom's live traffic
  // with a key, else the usual traffic for the hour).
  if (onGoogle()) { try { const g = await sharedRoutes(from, to, dep); if (g) return g; } catch { trafficErr = 'offline'; } }
  const gk = onGoogle() && sharedOff ? googleKey() : '';
  if (gk) { try { const g = await googleRoutes(from, to, gk, dep); if (g) return g; } catch { trafficErr = 'offline'; } }
  const key = trafficKey();
  if (key) {
    try {
      const u = `https://api.tomtom.com/routing/1/calculateRoute/${from.lat},${from.lng}:${to.lat},${to.lng}/json?key=${encodeURIComponent(key)}&traffic=true&travelMode=car&routeType=fastest&maxAlternatives=2&computeTravelTimeFor=all${later(dep) ? `&departAt=${later(dep)}` : ''}`;
      const r = await fetch(u);
      if (r.ok) {
        const rs = (await r.json()).routes || [];
        if (rs.length) { trafficErr = null; return rs.map(rt => ({
          s: rt.summary.travelTimeInSeconds, km: rt.summary.lengthInMeters / 1000,
          delay: rt.summary.trafficDelayInSeconds || 0, live: true, via: '',
          line: rt.legs.flatMap(l => l.points.map(p => [p.latitude, p.longitude])),
        })); }
      } else trafficErr = r.status;
    } catch { trafficErr = 'offline'; }
  }
  const j = await (await fetch(`https://router.project-osrm.org/route/v1/driving/${from.lng},${from.lat};${to.lng},${to.lat}?overview=full&geometries=geojson&alternatives=3&steps=true`)).json();
  return (j.routes || []).map(rt => ({
    s: rt.duration, km: rt.distance / 1000, delay: 0, live: false,
    via: (rt.legs?.[0]?.summary || '').split(',').map(x => x.trim()).filter(Boolean).slice(0, 2).join(', '),
    line: rt.geometry.coordinates.map(([x, y]) => [y, x]),
  }));
}
// A leg's options, fetched again when either end moved 300 m, it leaves 10
// minutes earlier or later, or it's stale.
async function leg(cur, from, to, maxAge, dep = 0) {
  const o = onceNow();      // another address is another trip, however near
  const k = `${onGoogle() ? 'g' : 'm'}|${o ? `${o.lat},${o.lng}` : ''}|${to.lat.toFixed(4)},${to.lng.toFixed(4)}`;
  if (cur && cur.to === k && Date.now() - cur.at < maxAge && km(cur.from, from) < (onGoogle() ? 4 : 0.3) && Math.abs((cur.dep || 0) - dep) < 600000) return cur;
  try {
    const opts = await routeOptions(from, to, dep);
    if (opts.length) return { opts: opts.sort((x, y) => x.s - y.s), at: Date.now(), from, to: k, dep, sel: cur?.to === k ? Math.min(cur.sel || 0, opts.length - 1) : 0 };
  } catch {}
  // Offline: the last answer, but never one for another departure time.
  return cur && cur.to === k && Math.abs((cur.dep || 0) - dep) < 600000 ? cur : null;
}
let trafficErr = null;
// When the trip starts, and so the time Google is asked about and the ETA is
// counted from: the roster's pickup (or the taxi's arrival, if later — a taxi
// that's early, or still on another job, waits for the pickup), the release
// when the way home has no pickup in the roster, else now (at: 0).
export function tripStart({ inCar = false, pickAt = 0, roster = 0, release = 0, now = Date.now() }) {
  const ahead = (t) => t > now && t < now + 6.9 * 86400e3 ? t : 0;      // Google is asked up to a week ahead
  if (inCar) return { at: 0, by: 'now' };
  const p = ahead(roster), taxi = pickAt ? pickAt + 120000 : 0;
  if (p && p >= taxi) return { at: p, by: 'roster' };
  if (taxi) return { at: taxi, by: 'taxi' };
  const rel = roster > now - 3 * 3600e3 && roster ? 0 : ahead(release);
  return rel ? { at: rel, by: 'release' } : { at: 0, by: 'now' };
}

// The taxi drives smoothly to each new position: its place on the EARTH moves,
// never its place on the screen, so dragging or zooming can't make it slide.
export function glideAt(from, to, f) {
  const k = Math.max(0, Math.min(1, f));
  return { lat: from.lat + (to.lat - from.lat) * k, lng: from.lng + (to.lng - from.lng) * k };
}
const GLIDE_MS = 10000;
// Coming back to a map (opened again, Map ↔ Google, back to the app): the taxi
// is put straight where it is now, not driven there from where you last saw it.
let viewAt = 0, posAt = 0;
export const snaps = (o, view, gap) => !o.now || (o.src || 0) < view || gap > 30000;
function glide(o, to, set) {
  const now = Date.now(), snap = snaps(o, viewAt, now - (o.last || 0));
  o.last = now; o.src = posAt;
  if (snap) { cancelAnimationFrame(o.raf); o.now = o.to = { lat: to.lat, lng: to.lng }; set(o.now); return; }
  if (o.to && o.to.lat === to.lat && o.to.lng === to.lng) return;      // already on its way there
  const from = o.now;
  o.to = { lat: to.lat, lng: to.lng };
  cancelAnimationFrame(o.raf);
  if (!from || km(from, to) > 3) { o.now = o.to; set(o.now); return; }
  const t0 = performance.now();
  const step = (t) => {
    const f = (t - t0) / GLIDE_MS;
    o.now = glideAt(from, to, f); set(o.now);
    if (f < 1) o.raf = requestAnimationFrame(step);
  };
  o.raf = requestAnimationFrame(step);
}
// What the lines on a map were drawn from: drawn again only when it changes.
const linesKey = () => `${onward?.at || 0}|${onward?.sel || 0}|${route?.at || 0}|${inCar}`;

// In the taxi only once you and it have driven off together: both moved since
// you met, still side by side. A taxi waiting at your door, or passing by,
// isn't a ride — the ETA keeps counting from the pickup. It ends when the two
// part, or when they haven't been seen together for 10 minutes.
export function rideTogether(was, { me, pos, trail = [], now = Date.now() }) {
  const s = was || {}, fresh = me && now - (me.at || 0) < 60000;
  const over = s.riding && now - (s.seen || 0) > 600000;
  if (!pos || !fresh) return over ? {} : s;
  // The taxi's position comes late: at speed it's where you were a moment ago,
  // so it's held against your last minute too, not only where you are now.
  const d = Math.min(km(me, pos), ...trail.filter(p => now - p.at < 60000).map(p => km(p, pos)));
  if (d > 0.6) return s.riding && d < 1.5 && !over ? s : {};
  const meet = s.meet || { me: { lat: me.lat, lng: me.lng }, pos: { lat: pos.lat, lng: pos.lng } };
  const riding = !!s.riding || (km(me, meet.me) > 0.3 && km(pos, meet.pos) > 0.2);
  return { meet, riding, seen: now };
}

// What the map frames by itself. While the taxi comes: it and the pickup. Once
// it has been at the door, and all the way in it: you, the taxi and the
// destination. Never closer than about 1 km across, so two points side by
// side don't zoom right in on the taxi.
export function framePts({ me, pos, pu, from, ds, whole }) {
  const pts = (whole ? [me, pos, ds] : pos ? [pos, pu] : [from, ds]).filter(Boolean).map(p => ({ lat: p.lat, lng: p.lng }));
  if (!pts.length) return pts;
  const mid = (k) => { const v = pts.map(p => p[k]); return [(Math.min(...v) + Math.max(...v)) / 2, Math.max(...v) - Math.min(...v)]; };
  const [lat, h] = mid('lat'), [lng, w] = mid('lng');
  if (h < 0.01 && w < 0.01) pts.push({ lat: lat - 0.005, lng: lng - 0.005 }, { lat: lat + 0.005, lng: lng + 0.005 });
  return pts;
}

// ---------- live: markers, routes, ETA ----------
// Two legs: A, the taxi to where you're picked up (home on the way out,
// Terminal 3 on the way back), and B, the pickup to the destination, worked
// out even before the taxi shows, with up to three route options.
function pickupPoint() {
  if (direction() === 'home') return T3;
  return place() || me;
}
let painting = false, again = false;
async function paintLive() {
  if (!isOpen()) return;
  if (painting) { again = true; return; }
  painting = true;
  try { do { again = false; await paintLive1(); } while (again && isOpen()); } finally { painting = false; }
}
async function paintLive1() {
  let pos = last?.pos?.trip && last.pos.lat ? { lat: last.pos.lat, lng: last.pos.lng } : null;
  const changed = seeRide(pos), ds = dest();
  // Riding in it, you and the taxi are one: drawn where your own GPS is, which
  // is fresher than the taxi's.
  if (inCar && me && Date.now() - me.at < 60000) pos = { lat: me.lat, lng: me.lng };
  if (changed) { route = null; onward = null; if (map) map._fitted = false; }
  const pu = inCar ? null : pickupPoint();
  const bFrom = inCar ? (pos || me) : pu;
  const eta = $('ride-eta');
  // Routes (A every minute while the taxi moves, B every 5 min, or 1 min in the car).
  // At the door: no drive left to ask about (one-way streets make it minutes).
  const here = !inCar && !!pos && !!pu && km(pos, pu) < 0.15;
  if (here && !atDoor) { atDoor = true; if (map) map._fitted = false; }
  route = !inCar && !here && pos && pu ? await leg(route, pos, pu, onGoogle() ? 180000 : 60000) : null;
  const A = route?.opts[0] || null, tA = timed(A, Date.now());
  // Counted from when it was asked: Google is asked every 3 min, not every look.
  if (tA) tA.t = Math.max(60, tA.t - (Date.now() - route.at) / 1000);
  // The roster's pickup for this direction (Israel time). The trip starts
  // at that pickup — or when the taxi gets there, if that's later.
  const rpu = direction() === 'home' ? ctx.pickupHome : ctx.pickup;
  const pickAt = here ? Date.now() : tA ? Date.now() + tA.t * 1000 : 0;
  const plan = tripStart({ inCar, pickAt, roster: rpu, release: direction() === 'home' ? ctx.release : 0 });
  const leaves = plan.at;
  // Hours ahead the forecast hardly moves: asked less often.
  const far = leaves > Date.now() + 2 * 3600e3;
  onward = bFrom && ds ? await leg(onward, bFrom, ds, far ? 1800000 : onGoogle() ? (inCar ? 180000 : 600000) : inCar ? 60000 : 300000, leaves) : null;
  const B = onward ? onward.opts[onward.sel] : null;

  if (map && L) {
    const set = (name, p, icon) => {
      if (!p) { if (lyr[name]) { map.removeLayer(lyr[name]); delete lyr[name]; } return; }
      // Moved, never given a new icon: that rebuilds the marker, and it blinks.
      if (!lyr[name]) lyr[name] = L.marker([p.lat, p.lng], { icon }).addTo(map);
      else if (!lyr[name].getLatLng().equals([p.lat, p.lng])) lyr[name].setLatLng([p.lat, p.lng]);
    };
    const pl = place(), way = direction();
    set('me', inCar && pos ? null : me, meIcon());
    // The taxi: one marker that glides to each new position and turns to
    // its heading (a new icon each time would jump).
    if (pos) {
      const on = !!last?.active;
      if (!lyr.taxi) lyr.taxi = L.marker([pos.lat, pos.lng], { zIndexOffset: 1000, icon: L.divIcon({ className: 'rv-taxi-ic', iconSize: [48, 48], iconAnchor: [24, 24],
        html: `<div class="rv-taxi-rot"></div><b class="rv-taxi-n"></b><span class="rv-taxi-d"></span>` }) }).addTo(map);
      const mk = lyr.taxi;
      glide(mk.fcGlide ||= {}, pos, (p) => mk.setLatLng([p.lat, p.lng]));
      const el = lyr.taxi.getElement();
      if (el) {
        const rot = el.querySelector('.rv-taxi-rot');
        if (rot.dataset.on !== String(on)) { rot.innerHTML = taxiSvg(on); rot.dataset.on = String(on); }
        rot.style.transform = `rotate(${last?.pos?.dir || 0}deg)`;
        const n = el.querySelector('.rv-taxi-n'), d = el.querySelector('.rv-taxi-d'), away = taxiAway(pos);
        n.textContent = on ? riders() : ''; n.hidden = !on;
        d.textContent = awayText(away, inCar); d.hidden = away == null;
      }
    } else if (lyr.taxi) { cancelAnimationFrame(lyr.taxi.fcGlide?.raf); map.removeLayer(lyr.taxi); delete lyr.taxi; }
    // Only the places of this ride.
    set('t3', way === 'home' ? T3 : null, pinIcon('t3'));
    set('elal', way === 'home' ? null : ELAL, pinIcon('elal'));
    set('home', pl && !pl.once ? pl : null, pinIcon('home'));
    set('once', pl?.once ? pl : null, pinIcon('once'));
    delete lyr.dest;
    // Lines: other options grey under, the chosen one blue, the taxi's way orange.
    try {
      map.invalidateSize();
      if (map.getSize().x > 0 && lyr.linesKey !== linesKey()) {
        lyr.linesKey = linesKey();
        (lyr.lines || []).forEach(l => map.removeLayer(l));
        lyr.lines = [];
        const add = (line, o) => { const pl = L.polyline(line, o).addTo(map); lyr.lines.push(pl); return pl; };
        onward?.opts.forEach((o, i) => {
          if (i === onward.sel) return;
          add(o.line, { color: '#8E8E93', weight: 6, opacity: .55 }).on('click', () => { onward.sel = i; paintLive(); });
        });
        if (B) { add(B.line, { color: '#fff', weight: 9, opacity: .9 }); add(B.line, { color: '#1E6FD9', weight: 5, opacity: .95 }); }
        if (A) add(A.line, { color: '#E8590C', weight: 5, opacity: .95, dashArray: '2 9', lineCap: 'round' });
      }
    } catch (err) { console.warn('ride lines', err); }
    if (!map._fitted && $('ride-map').offsetWidth) {
      const pts = framePts({ me, pos, pu, from: bFrom, ds, whole: inCar || atDoor }).map(p => [p.lat, p.lng]);
      if (pts.length > 1) { map.fitBounds(pts, { padding: [40, 40], maxZoom: 15 }); map._fitted = true; }
      else if (pts.length) map.setView(pts[0], 14);
    }
  }
  // Google Maps (the app): the trip itself, with its live traffic.
  const g = $('ride-gmaps');
  if (ds && g) {
    g.href = `https://www.google.com/maps/dir/?api=1${bFrom ? `&origin=${bFrom.lat.toFixed(5)},${bFrom.lng.toFixed(5)}` : ''}&destination=${ds.lat.toFixed(5)},${ds.lng.toFixed(5)}&travelmode=driving`;
  }

  paintEmbed({ pos, pu, bFrom, ds, inCar });
  const where = ds === ELAL ? 'El Al Bldg 1' : place()?.once ? 'the address' : 'home';
  const from = direction() === 'home' ? 'Terminal 3' : place()?.once ? 'the address' : getHome() ? 'home' : 'here';
  const now = Date.now();
  // Times with traffic: the taxi's way from now, the trip from when it starts.
  const startB = leaves || (inCar && onward ? onward.at : now);
  const opts = (onward?.opts || []).map(o => timed(o, startB));
  const tB = onward ? opts[onward.sel] : null;
  const fastest = opts.length ? Math.min(...opts.map(o => o.t)) : 0;
  const spare = (t) => {
    if (ds !== ELAL || !ctx.std || ctx.std < now - 3 * 3600e3 || ctx.std > t + 7 * 3600e3) return '';
    const s = toDeparture(t, ctx.std, ctx.report);
    return `<span class="${s.warn ? 'is-warn' : 'is-ok'}">${s.min ? mins(Math.abs(s.min) * 60) : '0 min'} ${s.min >= 0 ? 'before' : 'after'} departure</span>`;
  };
  // One row, side by side: pickup, arrival, the drive. Under it the taxi.
  const cell = (head, big, sub, cls = '') => `<div class="rv-c ${cls}"><span class="rv-sum-l">${head}</span><b>${big}</b><small>${sub}</small></div>`;
  let html = '';
  if (eta) {
    const puCell = !inCar && rpu && rpu > now - 3 * 3600e3 ? cell(direction() === 'home' ? 'Pickup home' : 'Pickup', puLt(rpu), 'roster, Israel time', 'is-pu') : '';
    // On its way: first when it reaches you, then when you're there.
    const youCell = tA ? cell('ETA to you', hm(pickAt), `in ${mins(tA.t)}${pos ? ` · ${dist(taxiAway(pos))}` : ''}`, 'is-you') : '';
    if (!ds) html = `${youCell || puCell ? `<div class="rv-cells">${youCell}${puCell}</div>` : ''}<div class="rv-sum-empty">For the ETA home, tap Change above for an address, or add your home in Settings → Ride.</div>`;
    else if (!bFrom) html = `${puCell ? `<div class="rv-cells">${puCell}</div>` : ''}<div class="rv-sum-empty">Waiting for your location…</div>`;
    else {
      const src = tB?.src === 'google' ? 'Google' : onGoogle() ? 'not Google' : 'Map';
      if (tB) html += `<div class="rv-cells">${youCell || puCell}${cell(youCell ? `ETA ${ds === ELAL ? 'El Al' : place()?.once ? 'address' : 'home'}` : 'ETA', hm(startB + tB.t * 1000), spare(startB + tB.t * 1000) || (youCell && leaves ? `leaving ${hm(leaves)}` : leaves || inCar ? `at ${where}` : 'if you leave now'), 'is-at')}${cell(inCar ? 'To go' : 'Drive', mins(inCar ? Math.max(60, tB.t - (now - startB) / 1000) : tB.t), `${tB.km.toFixed(tB.km < 10 ? 1 : 0)} km · ${src}`)}</div>`;
      else if (youCell || puCell) html += `<div class="rv-cells">${youCell}${puCell}</div>`;
      const away = pos ? taxiAway(pos) : null;
      const taxi = inCar ? `<b>In the taxi</b><span class="muted">${away != null ? `${dist(away)} to ${where}` : `on the way to ${where}`}</span>`
        : here ? `<b>Taxi is here</b>${plan.by === 'roster' ? `<span class="muted">pickup ${hm(rpu)}</span>` : ''}`
        : tA ? `<b>Taxi on its way${direction() === 'home' ? ' to Terminal 3' : ''}</b>${puCell && tB ? `<span class="muted">pickup ${hm(rpu)}</span>` : ''}`
        : last?.active && !pos ? `<b>Driver assigned</b><span class="muted">no position yet</span>`
        : `<b>Taxi not on the way yet</b>`;
      const on = !!last?.active;
      if (tB && leaves > now + 60000 && plan.by !== 'taxi') {
        html += `<div class="rv-sum-note">${plan.by === 'roster' ? `For the ${hm(leaves)} pickup` : `If you leave at release, ${hm(leaves)}`}, with the traffic expected then. The map shows traffic now.</div>`;
      }
      html += `<div class="rv-sum-taxi"><span class="rv-sum-car">${taxiSvg(on)}${on ? `<b class="rv-taxi-n">${riders()}</b>` : ''}</span>${taxi}</div>`;
      if (onGoogle() && trafficErr === 'daily limit reached') html += `<div class="rv-eta-warn">Google's daily limit is reached — usual traffic until tomorrow</div>`;
      else if ((onGoogle() || trafficKey()) && trafficErr && !(tB?.kind === 'live')) html += `<div class="rv-eta-warn">${onGoogle() ? 'Google' : 'Live traffic'} didn't answer (${esc(String(trafficErr))}) — usual traffic for the hour</div>`;
      else if (tB?.src === 'google' && gmapState === 'no') html += `<div class="rv-sum-note">The live taxi isn't available on Google's map right now. Switch to Map to see it.</div>`;
    }
    eta.innerHTML = html;
  }
  // Route options for the trip.
  const ob = $('ride-opts');
  // On Google's map Google shows its own route choices: ours only on Map.
  if (ob) ob.innerHTML = opts.length && get(K.src, 'google') !== 'google' ? `
    <div class="ride-lbl">${inCar ? 'Routes from here' : `Routes ${direction() === 'home' ? `from Terminal 3 ${place()?.once ? 'to the address' : 'home'}` : `from ${from} to El Al Building 1`}`}</div>
    <div class="rv-opts">${opts.map((o, i) => `
      <button type="button" class="rv-opt${i === onward.sel ? ' is-on' : ''}" data-ride-opt="${i}">
        <span class="rv-opt-t">${mins(o.t)}${o.t === fastest ? '<em>Fastest</em>' : `<small>+${mins(o.t - fastest)}</small>`}</span>
        <span class="rv-opt-s">${o.km.toFixed(1)} km${o.via ? ` · via <bdi>${esc(o.via)}</bdi>` : ''}</span>
      </button>`).join('')}</div>` : '';
}

// ---------- Google inside the window ----------
// Google's own route map, by car only, with its live-traffic time, in the
// window instead of handing off to the app (no key). Google can't take our
// own marker, so the taxi is the route's start while it comes to you (where
// it is, and Google's time to reach you); then the trip to the destination.
// Loaded again when an end moves ~400 m, at most every 45 s.
let embedKey = '', embedAt = 0, embedPts = {};
const ll = (p) => `${p.lat.toFixed(5)},${p.lng.toFixed(5)}`;
function paintEmbed(pts) {
  embedPts = pts || {};
  let src = get(K.src, 'google');
  if (src !== 'map') src = 'google';
  const f = $('ride-embed'), m = $('ride-map');
  document.querySelectorAll('[data-ride-src]').forEach(b => b.classList.toggle('is-on', b.dataset.rideSrc === src));
  if (!f || !m) return;
  f.hidden = src === 'map'; m.style.visibility = src === 'map' ? '' : 'hidden';
  // With a key that has Google's map service: a real Google map, the taxi
  // live on it. Without: Google's ready-made route map (no marker of ours).
  if (paintGmap(src !== 'map')) { f.hidden = true; return; }
  if (src === 'map') return;
  const { pos, pu, bFrom, ds, inCar } = embedPts;
  const coming = !inCar && pos && pu;
  const from = coming ? pos : bFrom, to = coming ? pu : ds;
  if (!from || !to) return;
  const r = (p) => `${(p.lat * 250).toFixed(0)},${(p.lng * 250).toFixed(0)}`;
  const key = `${coming ? 't' : 'd'}|${r(from)}|${r(to)}`;
  const [k0, , k2] = key.split('|'), [e0, , e2] = embedKey.split('|');
  if (key === embedKey || (coming && k0 === e0 && k2 === e2 && Date.now() - embedAt < 45000)) return;
  embedKey = key; embedAt = Date.now();
  f.src = `https://maps.google.com/maps?saddr=${ll(from)}&daddr=${ll(to)}&dirflg=d&output=embed`;
}

// ---------- Google's own map, with the taxi live on it ----------
// Needs "Maps JavaScript API" on the pilot's key (Settings → Ride). Google
// says so through gm_authFailure when it isn't: then the ready-made route map
// stays, and the note under the times says why.
let gmap = null, gmapState = '', gly = {}, gmapFit = '';     // '' | 'loading' | 'on' | 'no'
function gmapFail() {
  if (gmapState === 'no') return;
  gmapState = 'no'; gmap = null; gly = {}; $('ride-gmap')?.replaceChildren(); embedKey = '';
  if (isOpen()) paintLive();
}
async function loadGmap() {
  if (gmapState || navigator.onLine === false) return;
  gmapState = 'loading';
  let key = '';
  try { key = (await (await fetch(`${WORKER_BASE}/gmapkey`)).json()).key || ''; } catch {}
  key ||= googleKey();
  if (!key) { gmapState = 'none'; return; }
  window.gm_authFailure = gmapFail;
  window.__rvGmap = () => { if (gmapState === 'loading') { gmapState = 'on'; if (isOpen()) paintLive(); } };
  const s = document.createElement('script');
  s.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(key)}&v=weekly&loading=async&callback=__rvGmap`;
  s.async = true;
  s.onerror = () => { gmapState = ''; s.remove(); };
  document.head.appendChild(s);
}
function taxiOverlay(G) {
  const o = new G.OverlayView();
  o.onAdd = () => { if (!o.getPanes()) return; o.el = document.createElement('div'); o.el.className = 'rv-gtaxi'; o.el.innerHTML = '<div class="rv-taxi-rot"></div><b class="rv-taxi-n"></b><span class="rv-taxi-d"></span>'; o.getPanes().floatPane.appendChild(o.el); };
  o.draw = () => {
    const p = o.at && o.el && o.getProjection()?.fromLatLngToDivPixel(new G.LatLng(o.at.lat, o.at.lng));
    if (!p) return;
    o.el.style.left = `${p.x}px`; o.el.style.top = `${p.y}px`;
    const rot = o.el.querySelector('.rv-taxi-rot');
    if (!rot.firstChild) rot.innerHTML = taxiSvg(true);
    rot.style.transform = `rotate(${o.dir || 0}deg)`;
    o.el.querySelector('.rv-taxi-n').textContent = riders();
    const d = o.el.querySelector('.rv-taxi-d'), a = taxiAway(o.at);
    d.textContent = awayText(a, inCar); d.hidden = a == null;
  };
  o.onRemove = () => { cancelAnimationFrame(o.gl.raf); o.el?.remove(); o.el = null; };
  // Google also calls draw() on every zoom and drag: it always puts the taxi
  // straight at o.at, and only o.at itself moves smoothly.
  o.gl = {};
  o.move = (at, dir) => { o.dir = dir; glide(o.gl, at, (p) => { o.at = p; o.draw(); }); o.draw(); };
  return o;
}
// While Google moves the map to its new frame, its layers slide into place:
// the taxi and its label wait for that, then show where they belong.
let settleTm = 0, gseen = false;
function settle(G) {
  const el = $('ride-gmap'), done = () => { clearTimeout(settleTm); el.classList.remove('is-settling'); gly.taxi?.draw(); };
  el.classList.add('is-settling');
  clearTimeout(settleTm); settleTm = setTimeout(done, 900);
  G.event.addListenerOnce(gmap, 'idle', done);
}
function paintGmap(show) {
  const el = $('ride-gmap');
  if (!el) return false;
  if (show) loadGmap();
  const on = show && gmapState === 'on' && !!window.google?.maps?.Map;
  el.hidden = !on;
  // Behind another page of the window it has no size: framed then, it would
  // zoom out to half the world. It's framed once it can be seen.
  const seen = on && el.offsetWidth > 0, back = seen && !gseen;
  gseen = seen;
  if (!on) return false;
  const G = window.google.maps, { pos, pu, bFrom, ds, inCar: riding } = embedPts;
  if (!gmap || gmap.getDiv() !== el) {
    gmap = new G.Map(el, { center: pos || bFrom || ELAL, zoom: 13, disableDefaultUI: true, zoomControl: true, gestureHandling: 'greedy', clickableIcons: false });
    new G.TrafficLayer().setMap(gmap);
    // Google's "Something went wrong" box, should it come without the call above.
    for (const ms of [1500, 5000]) setTimeout(() => { if (el.querySelector('.gm-err-container')) gmapFail(); }, ms);
    gly = { lines: [] }; gmapFit = '';
  }
  if (back) { viewAt = Date.now(); settle(G); }
  if (pos) {
    if (!gly.taxi) { gly.taxi = taxiOverlay(G); gly.taxi.setMap(gmap); }
    gly.taxi.move(pos, last?.pos?.dir || 0);
  } else if (gly.taxi) { gly.taxi.setMap(null); gly.taxi = null; }
  const line = (pts, o) => { const l = new G.Polyline({ path: pts.map(([lat, lng]) => ({ lat, lng })), map: gmap, ...o }); gly.lines.push(l); return l; };
  // One marker each for T3, LY and home, kept and moved: made anew on every
  // GPS fix, they blinked.
  const marks = gly.marks ||= {}, used = new Set();
  const mark = (p, text) => {
    if (!p) return;
    used.add(text);
    const at = { lat: p.lat, lng: p.lng }, m = marks[text];
    if (m) { if (m.at.lat !== at.lat || m.at.lng !== at.lng) { m.at = at; m.mk.setPosition(at); } return; }
    marks[text] = { at, mk: new G.Marker({ position: at, map: gmap,
      icon: { url: 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(pinSvg(text)), scaledSize: new G.Size(34, 44), anchor: new G.Point(17, 42) } }) };
  };
  if (gly.linesKey !== linesKey()) {
  gly.linesKey = linesKey();
  gly.lines.forEach(l => l.setMap(null)); gly.lines = [];
  onward?.opts.forEach((o, i) => { if (i !== onward.sel) line(o.line, { strokeColor: '#8E8E93', strokeWeight: 5, strokeOpacity: .6 }).addListener('click', () => { onward.sel = i; paintLive(); }); });
  if (onward) line(onward.opts[onward.sel].line, { strokeColor: '#1E6FD9', strokeWeight: 6, strokeOpacity: .9, zIndex: 2 });
  if (route && !riding) line(route.opts[0].line, { strokeColor: '#E8590C', strokeWeight: 5, strokeOpacity: .95, zIndex: 3 });
  }
  // You: a blue dot, until you're in the taxi.
  if (me && !(riding && pos)) {
    const at = { lat: me.lat, lng: me.lng };
    if (gly.me) gly.me.setPosition(at);
    else gly.me = new G.Marker({ position: at, map: gmap, clickable: false, zIndex: 1, icon: { path: G.SymbolPath.CIRCLE, scale: 8, fillColor: '#2F80ED', fillOpacity: 1, strokeColor: '#fff', strokeWeight: 3 } });
  } else if (gly.me) { gly.me.setMap(null); gly.me = null; }
  if (!riding && pu) { if (pu !== me) mark(pu, pu === T3 ? 't3' : pu.once ? 'once' : 'home'); }
  if (ds) mark(ds, ds === ELAL ? 'elal' : ds.once ? 'once' : 'home');
  for (const k of Object.keys(marks)) if (!used.has(k)) { marks[k].mk.setMap(null); delete marks[k]; }
  // Framed on what matters now: the taxi and where it's going; again only
  // when that changes, so your own zoom stays.
  const pts = framePts({ me, pos, pu, from: bFrom, ds, whole: riding || atDoor });
  const fitKey = () => `${!!pos}|${riding || atDoor}|${direction()}|${embedKey}`, k = fitKey();
  if (seen && pts.length && k !== gmapFit) {
    embedKey ||= 'g'; gmapFit = fitKey();
    const b = new G.LatLngBounds(); pts.forEach(p => b.extend(p)); settle(G); gmap.fitBounds(b, 60);
  }
  return true;
}

// ---------- events ----------
function wire() {
  if (wired) return;
  wired = true;
  $('ride-close')?.addEventListener('click', close);
  // A tap outside the window (on the dimmed app behind it) closes it.
  $('ride-overlay')?.addEventListener('click', (e) => { if (e.target === e.currentTarget) close(); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden && isOpen()) { viewAt = Date.now(); poll(); } });
  const body = $('ride-body');
  body.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.id === 'ride-place-in') { e.preventDefault(); findPlace(); } });
  body.addEventListener('click', async (e) => {
    const t = e.target.closest('button, a');
    if (!t) return;
    if (t.dataset.rideView) { view = t.dataset.rideView; prof = ''; paint(); return; }
    if (t.dataset.rideProf) { prof = t.dataset.rideProf; paint(); $('ride-body').scrollTop = 0; return; }
    if (t.hasAttribute('data-ride-back')) { prof = ''; view = 'drivers'; paint(); return; }
    if (t.dataset.rideDir) {
      put(K.dir, { v: t.dataset.rideDir, until: Date.now() + 2 * 3600e3 });
      route = null; onward = null; map && (map._fitted = false); embedKey = ''; paint(); return;
    }
    if (t.hasAttribute('data-ride-pl-edit')) { placeEdit = true; paintPlace(); return; }
    if (t.hasAttribute('data-ride-pl-cancel')) { placeEdit = false; paintPlace(); return; }
    if (t.hasAttribute('data-ride-pl-home')) { setOnce(null); return; }
    if (t.hasAttribute('data-ride-pl-go')) { findPlace(); return; }
    if (t.hasAttribute('data-ride-pl-here')) {
      const msg = $('ride-place-msg');
      msg.textContent = 'Getting your location…';
      navigator.geolocation?.getCurrentPosition((g) => { if (placeEdit) setOnce({ lat: g.coords.latitude, lng: g.coords.longitude, label: `My location at ${hm(Date.now())}` }); },
        () => { msg.textContent = 'Location not available — type the address instead.'; }, { enableHighAccuracy: true, timeout: 20000 });
      return;
    }
    if (t.hasAttribute('data-ride-refresh')) {
      if (t.classList.contains('is-spin')) return;
      const t0 = Date.now(); spinUntil = t0 + 800;
      t.classList.add('is-spin'); t.lastChild.textContent = 'Refreshing…';
      route = null; onward = null; map && (map._fitted = false); embedKey = '';
      await poll(true);
      // At least one full turn, so a quick answer still shows it happened.
      setTimeout(() => {
        const b = document.querySelector('#ride-body [data-ride-refresh]');
        if (b) { b.classList.remove('is-spin'); b.lastChild.textContent = 'Refresh'; }
      }, Math.max(0, 800 - (Date.now() - t0)));
      return;
    }
    if (t.dataset.rideOpt != null && onward) { onward.sel = +t.dataset.rideOpt; paintLive(); return; }
    if (t.dataset.rideSrc) { trafficErr = null; put(K.src, t.dataset.rideSrc); viewAt = Date.now(); if (gmapState !== 'on') embedKey = ''; paintEmbed(embedPts); paintLive(); if (t.dataset.rideSrc === 'map' && map) setTimeout(() => { map.invalidateSize(); paintLive(); }, 60); return; }
    if (t.hasAttribute('data-ride-full')) { fullMap(!$('ride-mapwrap').classList.contains('is-full')); return; }
    if (t.hasAttribute('data-ride-paste')) {
      try { const v = await navigator.clipboard.readText(); if ($('ride-link-in')) $('ride-link-in').value = v.trim(); } catch { toast('Paste with a long press'); }
      return;
    }
    if (t.hasAttribute('data-ride-here')) {
      const msg = $('ride-setup-msg');
      msg.textContent = 'Getting your location…';
      navigator.geolocation?.getCurrentPosition((pp) => {
        setHome({ lat: pp.coords.latitude, lng: pp.coords.longitude, label: $('ride-home-in').value.trim() || 'Home (from GPS)' });
        msg.textContent = `Home: ${getHome().label}`;
      }, () => { msg.textContent = 'Location not available — type the address instead.'; }, { enableHighAccuracy: true, timeout: 20000 });
      return;
    }
    if (t.hasAttribute('data-ride-setup')) {
      const v = $('ride-link-in')?.value.trim() || '';
      if (v && !/^https:\/\/webapps\.appbyweb\.net\/.+[?&]k=/.test(v)) { toast('That isn\'t a ride link'); return; }
      const msg = $('ride-setup-msg'), addr = $('ride-home-in')?.value.trim() || '';
      if (addr && addr !== getHome()?.label) {
        msg.textContent = 'Finding the address…';
        const h = await geocode(addr);
        if (!h) { msg.textContent = 'Address not found — try "street number, city", or use where you are now.'; return; }
        setHome(h);
      }
      setLink(v); put(K.setup, true); last = null; inCar = false; together = {}; route = null; view = 'now';
      paint(); poll(); return;
    }
    const all = drivers();
    if (t.dataset.rideAdd) {
      const k = t.dataset.rideAdd, tr = ctx.trip?.trips[ctx.trip.i];
      if (!tr) return;
      let key = t.dataset.key || '';
      if (!key) {
        const name = (tripQ[k] || '').trim().replace(/\s+/g, ' ');
        key = driverKey({ name });
        if (!key) return;
        all[key] ||= { name, nick: '', phone: '', car: '', plate: '', stars: 0, note: '', black: false, rides: [] };
      }
      const p = all[key]; if (!p) return;
      const at = slotTime(tr, k), leg = tr.legs[k === 't3' ? 0 : tr.legs.length - 1].leg;
      (p.rides ||= []).push({ trk: `m${at}${k}`, at, manual: true, dir: k, flight: ctx.trip.name(leg), with: [], name: p.name, car: p.car, plate: p.plate, no: p.no || '' });
      tripQ[k] = ''; saveDrivers(all); paint(); return;
    }
    if (t.dataset.rideUnadd) {
      const p = all[t.dataset.key]; if (!p) return;
      p.rides = p.rides.filter(x => x.trk !== t.dataset.rideUnadd);
      // A driver who was only ever typed in here goes with their only ride.
      if (!p.rides.length && !p.phone && !p.note && !p.stars && !p.black) delete all[t.dataset.key];
      saveDrivers(all); paint(); return;
    }
    if (t.dataset.rideStar) {
      const k = t.closest('[data-ride-key]')?.dataset.rideKey; if (!all[k]) return;
      const n = Number(t.dataset.rideStar);
      all[k].stars = all[k].stars === n ? 0 : n; saveDrivers(all); paint(); return;
    }
    if (t.dataset.rideEdit) {
      // As on the crew page: a name of your own; empty goes back to the page's.
      const k = t.dataset.rideEdit; if (!all[k]) return;
      const nick = window.prompt(`Name for this driver${all[k].name ? `\n(the ride page says: ${all[k].name}; empty to use it)` : ''}`, all[k].nick || all[k].name || '');
      if (nick === null) return;
      all[k].nick = nick.trim() === all[k].name ? '' : nick.trim();
      const pl = window.prompt('Car plate (empty to clear)', all[k].plate || '');
      if (pl !== null) all[k].plate = pl.trim();
      saveDrivers(all); paint(); return;
    }
    if (t.dataset.rideBlack) {
      const k = t.dataset.rideBlack; if (!all[k]) return;
      all[k].black = !all[k].black; saveDrivers(all); paint(); return;
    }
    if (t.dataset.rideForget) {
      const k = t.dataset.rideForget; if (!all[k]) return;
      if (!confirm(`Forget ${display(all[k])}, with your stars, note and rides together?`)) return;
      delete all[k]; saveDrivers(all); prof = ''; view = 'drivers'; paint(); return;
    }
    if (t.dataset.rideReport) {
      if (!REPORT_URL) { toast('The report link isn\'t set up yet', 2400); return; }
      window.open(REPORT_URL, '_blank', 'noopener');
    }
  });
  body.addEventListener('input', (e) => {
    // Searches repaint only their results: the field keeps its cursor.
    if (e.target.dataset?.rideTripq) { const k = e.target.dataset.rideTripq; tripQ[k] = e.target.value; $(`ride-tripres-${k}`).innerHTML = pickHtml(k); return; }
    if (e.target.hasAttribute?.('data-ride-listq')) {
      listQ = e.target.value;
      const t = document.createElement('div'); t.innerHTML = ridesHtml();
      $('ride-listres').innerHTML = t.querySelector('#ride-listres').innerHTML; return;
    }
    const k = e.target.dataset?.rideNote;
    if (!k) return;
    const all = drivers(); if (!all[k]) return;
    all[k].note = e.target.value; saveDrivers(all);
  });
}

async function geocode(addr) {
  try {
    const j = await (await fetch(`https://nominatim.openstreetmap.org/search?format=json&limit=1&countrycodes=il&q=${encodeURIComponent(addr)}`)).json();
    return j[0] ? { lat: +j[0].lat, lng: +j[0].lon, label: addr } : null;
  } catch { return null; }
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
    <p class="muted small">Google's times and the live taxi on its map work by themselves, with nothing to set up. Your pickup and destination pass through Flight Card's server to Google and aren't kept there.</p>
    ${googleKey() ? `<label class="muted small" for="ride-set-gkey">Your own Google key (only used if the shared one is off — you can clear it)</label>
    <input id="ride-set-gkey" class="cal-url" type="text" value="${esc(googleKey())}" autocomplete="off" autocapitalize="off" spellcheck="false" />` : ''}
    <label class="muted small" for="ride-set-traffic">Live traffic on Map from TomTom — your own free key (optional)</label>
    <input id="ride-set-traffic" class="cal-url" type="text" value="${esc(trafficKey())}" placeholder="Paste the key from developer.tomtom.com" autocomplete="off" autocapitalize="off" spellcheck="false" />
    <p class="muted small">${trafficKey() ? 'Times and road colours include live traffic. The key stays on this iPad (and in your backup); routes go straight to TomTom.' : 'Without a key, times use normal road speeds; Waze and Google Maps still show live traffic.'}</p>
    <div class="settings-row-btns">
      <button class="btn primary" type="button" id="ride-set-save">Save</button>
      <button class="btn" type="button" id="ride-set-here">Home = where I am now</button>
    </div>`;
  $('ride-set-save').onclick = async () => {
    const v = $('ride-set-link').value.trim();
    if (v && !/^https:\/\/webapps\.appbyweb\.net\/.+[?&]k=/.test(v)) { toast('That isn\'t a ride link'); return; }
    setLink(v);
    put(K.traffic, $('ride-set-traffic').value.trim());
    { const gk = $('ride-set-gkey')?.value.trim() ?? googleKey(); if (gk !== googleKey()) { put(K.gkey, gk); if (gmapState === 'no' || gmapState === 'none') gmapState = ''; } }
    route = null; onward = null; trafficErr = null;
    if (map && lyr.flow) { map.removeLayer(lyr.flow); delete lyr.flow; }
    const addr = $('ride-set-home').value.trim();
    if (addr && addr !== h?.label) {
      $('ride-set-msg').textContent = 'Finding the address…';
      const hh = await geocode(addr);
      if (!hh) { $('ride-set-msg').textContent = 'Address not found — try "street number, city", or use where you are now.'; return; }
      setHome(hh);
    }
    put(K.setup, true); paintSettings(); toast('Saved');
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
