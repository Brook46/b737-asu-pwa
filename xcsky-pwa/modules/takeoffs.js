// takeoffs.js — launch sites from ParaglidingEarth (the open "paragliding map"
// crowd DB that FlyXC also uses), ranked "which launch works right now".
//
// PGE sends no CORS header, so we read it through our own worker's /pge shim.
// While PGE is down the worker answers with DHV flying-site data in the same
// shape (properties.source 'dhv'), so the parsing below serves both.
// Each site carries per-direction suitability weights (N/NE/E/…, 0=no, 1=ok,
// 2=primary). We score a site at the selected day+hour by combining:
//   • wind-direction match — does the forecast surface wind (the direction it
//     comes FROM, i.e. the way you launch INTO) suit a facing this site has?
//   • wind strength — comfortable for a paraglider launch, not too strong
//   • thermal strength at the site (from the weather grid)
// Only sites reachable inside the loaded grid can be scored (so the ranking is
// always consistent with what's painted on the map).

import { sampleLand as sampleAt, gridReady } from './grid.js?v=29';   // launches are on land

const WORKER_BASE = 'https://b737-asu-pwa.alonbrookstein.workers.dev';
const DIRS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];

let cache = null;   // { key, sites:[…] }

function bboxKey(b) {
  return [b.getSouth().toFixed(1), b.getWest().toFixed(1), b.getNorth().toFixed(1), b.getEast().toFixed(1)].join('|');
}

/**
 * Launches for a Leaflet bounds, from two open sources merged: ParaglidingEarth
 * (via our worker) and OpenStreetMap (takeoffs tagged free_flying:site=takeoff
 * with their launch directions — well covered in Israel). Either can be down;
 * a site found in both is kept once. Only sites whose launch directions are
 * known are returned — without them we can't tell the right side from the
 * wrong one. Cached per coarse bbox. Returns [] when both fail.
 */
export async function fetchTakeoffs(bounds) {
  const key = bboxKey(bounds);
  if (cache && cache.key === key) return cache.sites;
  // Live OSM gets 6 s in all (its servers are often busy); the snapshot covers it.
  const osmLive = Promise.race([fetchOsm(bounds), new Promise((r) => setTimeout(() => r([]), 6000))]);
  const [pge, osm, snap] = await Promise.all([fetchPge(bounds), osmLive, bundled(bounds)]);
  const sites = pge.slice();
  for (const o of [...osm, ...snap]) {
    if (!sites.some((p) => Math.abs(p.lat - o.lat) < 0.004 && Math.abs(p.lon - o.lon) < 0.005)) sites.push(o);
  }
  const usable = sites.filter((st) => DIRS.some((d) => st.dirs[d] > 0));
  if (usable.length) cache = { key, sites: usable };   // an outage isn't "no takeoffs here"
  return usable;
}

async function fetchPge(bounds) {
  const q = new URLSearchParams({
    n: bounds.getNorth().toFixed(4), s: bounds.getSouth().toFixed(4),
    e: bounds.getEast().toFixed(4), w: bounds.getWest().toFixed(4), limit: '120',
  });
  let sites = [];
  try {
    const res = await fetch(`${WORKER_BASE}/pge?${q}`);
    if (res.ok) {
      const gj = await res.json();
      sites = (gj.features || []).map(parseSite).filter(Boolean);
    }
  } catch { /* offline / worker down → no takeoffs */ }
  return sites;
}

// ── OpenStreetMap: bundled snapshot + live Overpass ─────────────────────────
// The snapshot (scripts/build-takeoffs.py) means a launch never depends on a
// live service; live Overpass adds sites mapped since. Public Overpass servers
// are often "at capacity", so try a few mirrors, quickly.
const OVERPASS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
];

let snapshot = null;
async function bundled(bounds) {
  if (!snapshot) {
    snapshot = fetch(new URL('../data/takeoffs-osm.json?d=20261215', import.meta.url))
      .then((r) => (r.ok ? r.json() : { sites: [] })).catch(() => ({ sites: [] }));
  }
  const { sites = [] } = await snapshot;
  return sites
    .filter((s) => bounds.contains([s.lat, s.lon]))
    .map((s) => siteFromOsm(s.id, s.n, s.lat, s.lon, s.ele, s.o, s.r))
    .filter(Boolean);
}

async function fetchOsm(bounds) {
  const bb = [bounds.getSouth(), bounds.getWest(), bounds.getNorth(), bounds.getEast()].map((v) => v.toFixed(3)).join(',');
  const q = `[out:json][timeout:15];nwr["free_flying:site"="takeoff"](${bb});out center tags 200;`;
  for (const base of OVERPASS) {
    try {
      const ctl = new AbortController();
      const t = setTimeout(() => ctl.abort(), 8000);
      const res = await fetch(`${base}?data=${encodeURIComponent(q)}`, { signal: ctl.signal });
      clearTimeout(t);
      if (!res.ok) continue;
      const text = await res.text();
      if (text.trimStart()[0] !== '{') continue;            // a server error page, not data
      return (JSON.parse(text).elements || []).map(parseOsm).filter(Boolean);
    } catch { /* busy / timed out → next mirror */ }
  }
  return [];
}

/** "NE;E;SE", "NE,E", "SW-NW" (clockwise range), "WSW-NW" → {N:0,NE:2,…}. */
export function parseDirections(orient, range) {
  const dirs = Object.fromEntries(DIRS.map((d) => [d, 0]));
  const snap = (txt) => {
    const all = ['N','NNE','NE','ENE','E','ESE','SE','SSE','S','SSW','SW','WSW','W','WNW','NW','NNW'];
    const i = all.indexOf(txt.trim().toUpperCase());
    return i < 0 ? null : i * 22.5;
  };
  const mark = (deg) => { dirs[DIRS[Math.round(deg / 45) % 8]] = 2; };
  if (orient) {
    for (const t of orient.split(/[;,\s]+/)) { const d = snap(t); if (d != null) mark(d); }
  }
  if (!DIRS.some((d) => dirs[d]) && range) {
    const [a, b] = range.split('-').map(snap);
    if (a != null && b != null) {
      // Clockwise from a to b — unless that's more than half the compass, then
      // the range was written the other way round ("NNE-N" means N to NNE).
      let from = a, span = ((b - a) + 360) % 360;
      if (span > 180) { from = b; span = 360 - span; }
      for (let x = 0; x <= span + 0.1; x += 22.5) mark((from + x) % 360);
    } else if (a != null) mark(a);
  }
  return dirs;
}

function parseOsm(e) {
  const t = e.tags || {};
  if (t['free_flying:paragliding'] === 'no') return null;
  const lat = e.lat ?? (e.center && e.center.lat), lon = e.lon ?? (e.center && e.center.lon);
  return siteFromOsm(`osm-${e.type}-${e.id}`, t['name:en'] || t.name, lat, lon, t.ele,
    t['free_flying:site_orientation'], t.direction);
}

function siteFromOsm(id, rawName, lat, lon, ele, orient, range) {
  if (lat == null || lon == null) return null;
  const name = (rawName || 'Takeoff')
    .replace(/^עמדת מצנחי רחיפה\s*/, '')                 // "paragliding takeoff" prefix
    .replace(/\s+(Takeoff|Takoff|Launch)$/i, '');        // …and the English suffix
  if (MOTOR_RE.test(name)) return null;
  const [, type, num] = id.split('-');
  return {
    id, name, lat, lon,
    alt: parseInt(ele, 10) || null,
    dirs: parseDirections(orient, range),
    paragliding: true,
    thermals: true,
    link: `https://www.openstreetmap.org/${type}/${num}`,
    src: 'OpenStreetMap',
  };
}

// Motorized / tow operations aren't free-flight takeoffs. PGE has no explicit
// paramotor flag, so we drop winch-only sites (no thermals, no soaring) and
// anything whose name declares it a motor/tow field.
const MOTOR_RE = /paramotor|para-?moteur|\bppg\b|\bmotor\b|motori[sz]ed|\bulm\b|trike|winch|\btow(ing)?\b|treuil/i;

function parseSite(f) {
  const c = f.geometry && f.geometry.coordinates;
  const p = f.properties || {};
  if (!c || c.length < 2) return null;
  const name = p.name || 'Takeoff';
  if (p.paragliding !== '1') return null;
  if (MOTOR_RE.test(name)) return null;
  if (p.winch === '1' && p.thermals !== '1' && p.soaring !== '1') return null;
  const dirs = {};
  for (const d of DIRS) dirs[d] = parseInt(p[d], 10) || 0;
  return {
    id: p.pge_site_id || `${c[1]},${c[0]}`,
    name,
    lat: c[1], lon: c[0],
    alt: parseInt(p.takeoff_altitude, 10) || null,
    dirs,
    paragliding: true,
    thermals: p.thermals === '1',
    link: p.pge_link || `https://www.paraglidingearth.com/?site=${p.pge_site_id}`,
    src: p.source === 'dhv' ? 'DHV' : 'ParaglidingEarth',
  };
}

/** Suitability weight (0/1/2) of a site for wind coming FROM `deg`, blending the
 *  two nearest of the 8 compass facings. */
export function facingWeight(dirs, deg) {
  const idx = ((deg % 360) + 360) % 360 / 45;   // 0..8
  const lo = Math.floor(idx) % 8, hi = (lo + 1) % 8;
  const frac = idx - Math.floor(idx);
  return dirs[DIRS[lo]] * (1 - frac) + dirs[DIRS[hi]] * frac;
}

/** Score one site 0..100 at the given day/hour, plus a short reason. */
export function scoreSite(site, dayKey, hour) {
  const wx = sampleAt(site.lat, site.lon, dayKey, hour);
  if (!wx) return { score: 0, wx: null, reason: 'no data' };

  const wind = wx.wind ?? 0;
  const facing = facingWeight(site.dirs, wx.windDir ?? 0);   // 0..2

  // Wind-direction match (0..45). No matching facing ⇒ cross/tail ⇒ unlaunchable.
  const dirScore = facing <= 0.05 ? 0 : (facing >= 1 ? 45 : 22 + facing * 23);

  // Wind strength for a paraglider launch (0..25): best 6–22 km/h.
  let windScore = 25;
  if (wind < 4) windScore = 15;                    // nil-wind: launchable, less ideal
  else if (wind > 22) windScore = Math.max(0, 25 - (wind - 22) * 2.2);
  if (wind > 34) windScore -= 25;                  // too strong to launch safely

  // Thermal strength at the site (0..30).
  const thermal = Math.min(30, (wx.climb || 0) * 15);

  let score = Math.round(Math.max(0, dirScore + windScore + thermal));
  if (facing <= 0.05) score = Math.min(score, 8);  // wrong-way wind caps it hard

  let reason;
  if (facing <= 0.05) reason = 'wind off the back';
  else if (wind > 34) reason = 'too windy';
  else if ((wx.climb || 0) >= 1.2 && facing >= 1) reason = 'wind on + working';
  else if (facing >= 1) reason = 'good wind line';
  else reason = 'marginal wind angle';

  return { score, wx, facing, reason };
}

/** Rank the sites for a day/hour (best first). Requires a loaded weather grid. */
export function rankSites(sites, dayKey, hour) {
  if (!gridReady()) return [];
  return sites
    .map((s) => ({ site: s, ...scoreSite(s, dayKey, hour) }))
    .filter((r) => r.wx)
    .sort((a, b) => b.score - a.score);
}

/**
 * Rank the sites for a whole DAY: each site keeps its best score across the
 * core soaring hours, plus the hour it peaks at — "which launch works today".
 */
export function rankSitesForDay(sites, dayKey, hours) {
  if (!gridReady()) return [];
  const hrs = hours || [10, 11, 12, 13, 14, 15, 16, 17];
  return sites
    .map((s) => {
      let best = null;
      for (const h of hrs) {
        const r = scoreSite(s, dayKey, h);
        if (r.wx && (!best || r.score > best.score)) best = { ...r, bestHour: h };
      }
      return best ? { site: s, ...best } : null;
    })
    .filter(Boolean)
    .sort((a, b) => b.score - a.score);
}

export function scoreColor(score) {
  if (score >= 78) return '#7cc143';
  if (score >= 60) return '#a7c957';
  if (score >= 42) return '#f2c14e';
  if (score >= 22) return '#ef7d3b';
  return '#8a93a6';
}

export { DIRS };
