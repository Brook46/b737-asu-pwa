// grid.js — the SkySight-style gridded weather overlay: the main feature.
//
// We fetch a COLS×ROWS lattice of Open-Meteo point forecasts covering the map
// viewport in ONE batched call (multi-location request), derive the soaring
// numbers per point per hour, and draw THREE independent, stackable overlays:
//
//   • colour field   — thermals / top / base painted as a smooth canvas
//   • wind barbs      — standard meteorological barbs (direction + strength),
//                       shown over whatever colour field is active
//   • convergence     — highlighted zones where the wind field converges
//                       (lift lines), from the horizontal wind divergence
//
// Scrubbing time re-renders all three from the cached grid — no refetch.
// timezone=auto is per-point, so rendering looks hours up by local ISO string.

import { lclAgl, wStar, climbRate, dryThermalTopMSL, STD_HEIGHT } from './soaring.js?v=27';
import { fetchRetry } from './meteo.js?v=27';
import * as Store from './store.js?v=27';

const COLS = 9, ROWS = 7;
const PAD = 0.16;            // fetch this fraction beyond the viewport each side
let ALPHA = 0.8;             // colour-field opacity
/** Direct-sun mode: paint the field harder so it survives glare. */
export function setHighContrast(on) { ALPHA = on ? 0.95 : 0.8; }

const HOURLY_VARS = [
  'temperature_2m', 'dewpoint_2m', 'boundary_layer_height',
  'shortwave_radiation', 'cloud_cover_low',
  'windspeed_10m', 'winddirection_10m',
  'windspeed_925hPa', 'winddirection_925hPa',
  'windspeed_850hPa', 'winddirection_850hPa',
  'windspeed_700hPa', 'winddirection_700hPa',
  // pressure-level temps → dry-adiabat thermal top for models without BL height
  'temperature_850hPa', 'temperature_700hPa', 'temperature_600hPa',
];

// Selectable wind heights (surface → aloft) for the barbs / flow / altitude bar.
export const WIND_LEVELS = [
  { id: 'sfc', label: 'Surface', h: '10 m',   spd: 'windspeed_10m',    dir: 'winddirection_10m' },
  { id: '925', label: '~800 m',  h: '925 hPa', spd: 'windspeed_925hPa', dir: 'winddirection_925hPa' },
  { id: '850', label: '~1500 m', h: '850 hPa', spd: 'windspeed_850hPa', dir: 'winddirection_850hPa' },
  { id: '700', label: '~3000 m', h: '700 hPa', spd: 'windspeed_700hPa', dir: 'winddirection_700hPa' },
];
function levelSpec(id) { return WIND_LEVELS.find((l) => l.id === id) || WIND_LEVELS[0]; }

// Colour-field layers (mutually exclusive). Wind & convergence are separate,
// stackable toggles handled by the app.
export const COLOR_LAYERS = [
  { id: 'climb', label: 'Thermal strength', desc: 'How fast you climb. Green is good, orange is strong.' },
  { id: 'top',   label: 'How high',         desc: 'Highest altitude thermals take you (above sea level).' },
  { id: 'base',  label: 'Cloud base',       desc: 'Where cumulus clouds form. Grey where the sky stays blue.' },
  { id: 'xc',    label: 'Distance potential', desc: 'Rough cross-country km the day allows.' },
  { id: 'off',   label: 'Plain map',        desc: 'No weather colours.' },
];

let cache = null;    // {model, bounds, points:[{lat,lon,elev,idx:Map,hourly}]}
let colorOverlay = null, convOverlay = null, windLayer = null;
let fetching = false;

const fieldCanvas = document.createElement('canvas');
fieldCanvas.width = COLS; fieldCanvas.height = ROWS;
const convCanvas = document.createElement('canvas');
convCanvas.width = COLS; convCanvas.height = ROWS;

function paddedBounds(map) {
  const b = map.getBounds();
  const dLat = (b.getNorth() - b.getSouth()) * PAD;
  const dLon = (b.getEast() - b.getWest()) * PAD;
  return L.latLngBounds(
    [b.getSouth() - dLat, b.getWest() - dLon],
    [b.getNorth() + dLat, b.getEast() + dLon]);
}

export function covered(map, model) {
  if (!cache || cache.model !== model) return false;
  const v = map.getBounds(), c = cache.bounds;
  if (!c.contains(v)) return false;
  // Zoomed well in: the old cells are too far apart to say anything about this
  // view (a region-sized grid has none inside a valley) — fetch a finer one.
  const span = (b) => (b.getNorth() - b.getSouth()) * (b.getEast() - b.getWest());
  return span(v) > span(c) / 6;
}
export function gridReady() { return !!(cache && cache.points.length); }

/** Fetch (or reuse) the grid for the current viewport. */
export async function ensureGrid(map, model) {
  if (covered(map, model)) return true;
  if (fetching) return false;
  fetching = true;
  try {
    const b = paddedBounds(map);
    const lats = [], lons = [];
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        lats.push((b.getNorth() - (r + 0.5) * (b.getNorth() - b.getSouth()) / ROWS).toFixed(3));
        lons.push((b.getWest() + (c + 0.5) * (b.getEast() - b.getWest()) / COLS).toFixed(3));
      }
    }
    const params = new URLSearchParams({
      latitude: lats.join(','), longitude: lons.join(','),
      hourly: HOURLY_VARS.join(','),
      models: model, forecast_days: '7', timezone: 'auto',
    });
    const res = await fetchRetry(`https://api.open-meteo.com/v1/forecast?${params}`);
    if (!res.ok) throw new Error(`grid ${res.status}`);
    const data = await res.json();
    const arr = Array.isArray(data) ? data : [data];
    const points = arr.map((p) => ({
      lat: p.latitude, lon: p.longitude, elev: p.elevation || 0,
      hourly: p.hourly,
      idx: new Map(p.hourly.time.map((t, i) => [t, i])),
    }));
    cache = { model, bounds: b, points };
    // Keep the lattice for offline use. Bounds are stored as plain numbers —
    // L.latLngBounds isn't structured-cloneable.
    Store.put(Store.gridKey(b, model), {
      model, points: points.map(({ lat, lon, elev, hourly }) => ({ lat, lon, elev, hourly })),
      s: b.getSouth(), w: b.getWest(), n: b.getNorth(), e: b.getEast(),
    });
    return true;
  } catch (err) {
    console.warn('grid fetch failed', err);
    return restoreGrid(map, model);
  } finally {
    fetching = false;
  }
}

/** Fall back to the last cached lattice covering this view (offline / rate-limited). */
async function restoreGrid(map, model) {
  try {
    const b = paddedBounds(map);
    const rec = await Store.get(Store.gridKey(b, model));
    if (!rec || !rec.value || !rec.value.points) return false;
    const v = rec.value;
    cache = {
      model: v.model,
      bounds: L.latLngBounds([v.s, v.w], [v.n, v.e]),
      points: v.points.map((p) => ({ ...p, idx: new Map(p.hourly.time.map((t, i) => [t, i])) })),
    };
    return true;
  } catch { return false; }
}

/** Derive the soaring numbers for one grid point at a local time key. */
function derive(p, timeKey) {
  const i = p.idx.get(timeKey);
  if (i === undefined) return null;
  const h = p.hourly;
  const hr = {
    t2m: h.temperature_2m[i], td2m: h.dewpoint_2m[i],
    blHeight: h.boundary_layer_height[i], shortwave: h.shortwave_radiation[i],
  };
  // Mixed-layer depth: BL height when the model has it, else the dry-adiabat
  // top from the 850/700/600 hPa temperatures (standard-atmosphere heights).
  let zi = hr.blHeight;
  if (zi == null) {
    const lv = [
      { h: STD_HEIGHT[850], t: h.temperature_850hPa && h.temperature_850hPa[i] },
      { h: STD_HEIGHT[700], t: h.temperature_700hPa && h.temperature_700hPa[i] },
      { h: STD_HEIGHT[600], t: h.temperature_600hPa && h.temperature_600hPa[i] },
    ];
    const topMSL = dryThermalTopMSL(hr.t2m, p.elev, lv);
    zi = topMSL != null ? Math.max(0, topMSL - p.elev) : 0;
  }
  const ws = wStar(hr, zi);
  const climb = climbRate(ws);
  const lcl = lclAgl(hr.t2m, hr.td2m);
  zi = zi || 0;
  const cumulus = lcl != null && zi > 0 && lcl < zi && (h.cloud_cover_low[i] ?? 0) > 8;
  const top = zi ? p.elev + zi : null;
  const base = lcl != null ? p.elev + lcl : null;
  return {
    climb,
    top: cumulus && base != null ? Math.min(top, base) : top,
    base: cumulus ? base : null,
    thermalTop: top,                       // dry thermal top (cu tops reach here)
    cloudLow: h.cloud_cover_low[i] ?? 0,   // % — how much of the sky the cu cover
    wind: h.windspeed_10m[i], windDir: h.winddirection_10m[i],
  };
}

/** Wind {spd,dir} at a grid point for a chosen height level. */
function levelWind(p, timeKey, levelId) {
  const i = p.idx.get(timeKey);
  if (i === undefined) return null;
  const h = p.hourly, L = levelSpec(levelId);
  const spd = h[L.spd] ? h[L.spd][i] : null;
  const dir = h[L.dir] ? h[L.dir][i] : null;
  if (spd == null) return null;
  return { spd, dir };
}

/** Wind at every level for the nearest grid point — powers the vertical bar. */
export function levelProfile(lat, lon, dayKey, hour) {
  if (!cache || !cache.points.length) return [];
  const timeKey = `${dayKey}T${String(hour).padStart(2, '0')}:00`;
  let best = null, bestD = Infinity;
  for (const p of cache.points) {
    const d = (p.lat - lat) ** 2 + (p.lon - lon) ** 2;
    if (d < bestD) { bestD = d; best = p; }
  }
  if (!best) return [];
  return WIND_LEVELS.map((L) => {
    const w = levelWind(best, timeKey, L.id);
    return { id: L.id, label: L.label, h: L.h, spd: w ? w.spd : null, dir: w ? w.dir : null };
  });
}

/**
 * Regular u/v wind field at a level for the animated flow. Returns
 * {bounds, cols, rows, u, v} (row 0 = north), or null.
 */
export function windField(dayKey, hour, levelId) {
  if (!cache) return null;
  const timeKey = `${dayKey}T${String(hour).padStart(2, '0')}:00`;
  const u = new Float32Array(COLS * ROWS), v = new Float32Array(COLS * ROWS);
  let any = false;
  cache.points.forEach((p, i) => {
    const w = levelWind(p, timeKey, levelId);
    if (!w || w.spd == null) { u[i] = NaN; v[i] = NaN; return; }
    const rad = (w.dir || 0) * Math.PI / 180;
    u[i] = -w.spd * Math.sin(rad);        // eastward (km/h)
    v[i] = -w.spd * Math.cos(rad);        // northward
    any = true;
  });
  return any ? { bounds: cache.bounds, cols: COLS, rows: ROWS, u, v } : null;
}

/**
 * Like sampleAt, but from the nearest LAND grid point (within ~0.35°): a
 * coastal launch's nearest point is often out at sea, where the model's
 * thermals, cloud base and wind say nothing about the hill.
 */
export function sampleLand(lat, lon, dayKey, hour) {
  if (!cache || !cache.points.length) return null;
  const timeKey = `${dayKey}T${String(hour).padStart(2, '0')}:00`;
  let best = null, bestD = Infinity;
  for (const p of cache.points) {
    if (p.elev === 0) continue;
    const d = (p.lat - lat) ** 2 + (p.lon - lon) ** 2;
    if (d < bestD) { bestD = d; best = p; }
  }
  if (!best || bestD > 0.35 ** 2) return sampleAt(lat, lon, dayKey, hour);
  const d = derive(best, timeKey);
  return d ? { ...d, elev: best.elev } : null;
}

/** Sample the derived forecast at an arbitrary lat/lon (nearest grid point). */
export function sampleAt(lat, lon, dayKey, hour) {
  if (!cache || !cache.points.length) return null;
  const timeKey = `${dayKey}T${String(hour).padStart(2, '0')}:00`;
  let best = null, bestD = Infinity;
  for (const p of cache.points) {
    const d = (p.lat - lat) ** 2 + (p.lon - lon) ** 2;
    if (d < bestD) { bestD = d; best = p; }
  }
  if (!best) return null;
  const d = derive(best, timeKey);
  return d ? { ...d, elev: best.elev } : null;
}

// ── colour ramps ──────────────────────────────────────────────────────────
function ramp(stops, v) {
  if (v <= stops[0][0]) return stops[0].slice(1);
  for (let i = 1; i < stops.length; i++) {
    if (v <= stops[i][0]) {
      const [v0, ...c0] = stops[i - 1], [v1, ...c1] = stops[i];
      const t = (v - v0) / (v1 - v0);
      return c0.map((x, k) => Math.round(x + (c1[k] - x) * t));
    }
  }
  return stops[stops.length - 1].slice(1);
}
// Vivid, high-contrast ramps so adjacent strength bands separate at a glance.
const CLIMB_STOPS = [
  [0.15, 70, 105, 220], [0.5, 35, 150, 235], [1.0, 20, 195, 125],
  [1.5, 135, 225, 35], [2.0, 255, 205, 30], [2.8, 255, 120, 30], [4.0, 235, 45, 45],
];
const ALT_STOPS = [
  [0, 60, 75, 160], [1000, 35, 130, 235], [1800, 20, 195, 145],
  [2600, 135, 225, 35], [3400, 255, 205, 30], [4200, 255, 120, 30], [5000, 235, 45, 45],
];
const XC_STOPS = [    // day XC potential, km
  [10, 70, 105, 220], [40, 35, 150, 235], [80, 20, 195, 125],
  [120, 135, 225, 35], [170, 255, 205, 30], [220, 255, 120, 30], [280, 235, 45, 45],
];

/**
 * Day XC potential (km) for one grid point: sum the hourly distance-made-good
 * (same pace model as the route recommender) across the soarable hours.
 */
function xcPotential(p, dayKey) {
  let km = 0;
  for (let h = 9; h <= 18; h++) {
    const d = derive(p, `${dayKey}T${String(h).padStart(2, '0')}:00`);
    if (!d || d.climb < 0.5) continue;
    km += Math.min(30, Math.max(5, (11 + d.climb * 5 + (d.wind || 0) * 0.35) * 0.7));
  }
  return km;
}

/**
 * Strongest XC grid cells for a day — the fallback "where" when the area has
 * no takeoffs in the database. → [{lat, lon, elev, km}] best first.
 */
export function bestCells(dayKey, n = 3, inside = null) {
  if (!cache || !cache.points.length) return [];
  return cache.points
    .filter((p) => p.elev !== 0)          // Open-Meteo gives exactly 0 over the sea
    .filter((p) => !inside || inside(p.lat, p.lon))
    .map((p) => ({ lat: p.lat, lon: p.lon, elev: p.elev, km: xcPotential(p, dayKey) }))
    .sort((a, b) => b.km - a.km)
    .slice(0, n);
}

function fieldColor(layer, d) {
  if (!d) return [0, 0, 0, 0];
  switch (layer) {
    case 'climb': {
      if (d.climb < 0.1) return [0, 0, 0, 0];
      const a = Math.min(1, 0.55 + d.climb / 3);
      return [...ramp(CLIMB_STOPS, d.climb), Math.round(255 * ALPHA * a)];
    }
    case 'top':
      if (!d.top || d.climb < 0.1) return [0, 0, 0, 0];
      return [...ramp(ALT_STOPS, d.top), Math.round(255 * ALPHA)];
    case 'base':
      if (!d.base) return [0, 0, 0, 0];
      return [...ramp(ALT_STOPS, d.base), Math.round(255 * ALPHA)];
    default:
      return [0, 0, 0, 0];
  }
}

// ── standard wind barb (SVG for a divIcon) ──────────────────────────────────
// Staff points toward where the wind comes FROM; feathers sit at that end.
// Half barb = 5 kt, full barb = 10 kt, pennant = 50 kt. Calm = open circle.
export function barbSvg(kmh, dirFrom) {
  const kt = (kmh || 0) * 0.539957;
  const strong = kmh > 35;
  const col = strong ? '#ff6b5c' : '#eef3fb';
  const cx = 16, cy = 16;
  if (kt < 2.5) {
    return `<svg width="32" height="32" viewBox="0 0 32 32">
      <circle cx="${cx}" cy="${cy}" r="3.4" fill="none" stroke="${col}" stroke-width="1.6"/></svg>`;
  }
  const L = 15;                          // staff length (up = toward FROM)
  let parts = `<line x1="${cx}" y1="${cy}" x2="${cx}" y2="${cy - L}" stroke="${col}" stroke-width="1.7"/>`;
  let rem = Math.round(kt / 5) * 5;
  let y = cy - L;                        // start at the FROM end
  const gap = 3.4;
  while (rem >= 50) {                    // pennant (filled triangle)
    parts += `<path d="M${cx} ${y} L${cx + 7} ${y + 2} L${cx} ${y + 4.6} Z" fill="${col}"/>`;
    y += 5.2; rem -= 50;
  }
  while (rem >= 10) {                    // full barb
    parts += `<line x1="${cx}" y1="${y}" x2="${cx + 8}" y2="${y - 3}" stroke="${col}" stroke-width="1.7"/>`;
    y += gap; rem -= 10;
  }
  if (rem >= 5) {                        // half barb
    parts += `<line x1="${cx}" y1="${y + gap * 0.4}" x2="${cx + 4}" y2="${y + gap * 0.4 - 1.5}" stroke="${col}" stroke-width="1.7"/>`;
  }
  return `<svg width="32" height="32" viewBox="0 0 32 32" style="filter:drop-shadow(0 0 1.5px rgba(0,0,0,.85))">
    <g transform="rotate(${dirFrom} ${cx} ${cy})">${parts}</g></svg>`;
}

// ── horizontal wind divergence → convergence highlight ──────────────────────
// u eastward, v northward (m/s-ish; relative magnitudes are what matter).
// convergence = −(∂u/∂x + ∂v/∂y); positive where air piles up ⇒ lift lines.
function convergenceGrid(lw, bounds) {
  const midLat = (bounds.getNorth() + bounds.getSouth()) / 2;
  const dxKm = ((bounds.getEast() - bounds.getWest()) / COLS) * 111 * Math.cos(midLat * Math.PI / 180);
  const dyKm = ((bounds.getNorth() - bounds.getSouth()) / ROWS) * 111;
  const u = new Array(COLS * ROWS).fill(null), v = new Array(COLS * ROWS).fill(null);
  for (let i = 0; i < lw.length; i++) {
    const d = lw[i];
    if (!d || d.spd == null) continue;
    const rad = (d.dir || 0) * Math.PI / 180;
    u[i] = -d.spd * Math.sin(rad);        // FROM dir → vector points downwind
    v[i] = -d.spd * Math.cos(rad);
  }
  const conv = new Array(COLS * ROWS).fill(0);
  const at = (r, c) => r * COLS + c;
  for (let r = 1; r < ROWS - 1; r++) {
    for (let c = 1; c < COLS - 1; c++) {
      const uE = u[at(r, c + 1)], uW = u[at(r, c - 1)];
      const vN = v[at(r - 1, c)], vS = v[at(r + 1, c)];   // row 0 = north
      if (uE == null || uW == null || vN == null || vS == null) continue;
      const dudx = (uE - uW) / (2 * dxKm);
      const dvdy = (vN - vS) / (2 * dyKm);
      conv[at(r, c)] = -(dudx + dvdy);     // >0 ⇒ convergence
    }
  }
  return conv;
}

// ── render ──────────────────────────────────────────────────────────────────
/**
 * Draw the requested overlays for a day/hour. opts = {color, wind, convergence}.
 * All three stack; any can be off.
 */
export function render(map, opts, dayKey, hour) {
  if (!cache) { clearAll(map); return; }
  const timeKey = `${dayKey}T${String(hour).padStart(2, '0')}:00`;
  const derived = cache.points.map((p) => derive(p, timeKey));
  const level = opts.windLevel || 'sfc';
  // Wind at the chosen height, per point (drives barbs + convergence).
  const lw = cache.points.map((p) => levelWind(p, timeKey, level));

  // 1. colour field ('xc' is a day-level field; the others are hourly)
  if (opts.color && opts.color !== 'off') {
    const ctx = fieldCanvas.getContext('2d');
    const img = ctx.createImageData(COLS, ROWS);
    if (opts.color === 'xc') {
      cache.points.forEach((p, i) => {
        const km = xcPotential(p, dayKey);
        const px = km < 15 ? [0, 0, 0, 0] : [...ramp(XC_STOPS, km), Math.round(255 * ALPHA)];
        img.data.set(px, i * 4);
      });
    } else {
      for (let i = 0; i < derived.length; i++) img.data.set(fieldColor(opts.color, derived[i]), i * 4);
    }
    ctx.putImageData(img, 0, 0);
    colorOverlay = putOverlay(map, colorOverlay, fieldCanvas.toDataURL(), 'wx-overlay');
  } else {
    colorOverlay = removeOverlay(map, colorOverlay);
  }

  // 2. convergence highlight (from the selected-level wind field)
  if (opts.convergence) {
    const conv = convergenceGrid(lw, cache.bounds);
    const peak = Math.max(0.02, ...conv);
    const ctx = convCanvas.getContext('2d');
    const img = ctx.createImageData(COLS, ROWS);
    for (let i = 0; i < conv.length; i++) {
      const t = Math.max(0, conv[i]) / peak;               // 0..1
      const a = t > 0.35 ? Math.round(210 * Math.min(1, (t - 0.35) / 0.5)) : 0;
      img.data.set([124, 240, 255, a], i * 4);             // bright cyan lift lines
    }
    ctx.putImageData(img, 0, 0);
    convOverlay = putOverlay(map, convOverlay, convCanvas.toDataURL(), 'wx-conv');
  } else {
    convOverlay = removeOverlay(map, convOverlay);
  }

  // 3. wind barbs (at the selected height)
  if (opts.wind) {
    if (!windLayer) windLayer = L.layerGroup().addTo(map);
    windLayer.clearLayers();
    cache.points.forEach((p, i) => {
      const w = lw[i];
      if (!w || w.spd == null) return;
      const icon = L.divIcon({
        className: 'wx-barb', html: barbSvg(w.spd, w.dir),
        iconSize: [32, 32], iconAnchor: [16, 16],
      });
      windLayer.addLayer(L.marker([p.lat, p.lon], { icon, interactive: false, keyboard: false }));
    });
  } else if (windLayer) {
    windLayer.remove(); windLayer = null;
  }
}

function putOverlay(map, ov, url, cls) {
  if (!ov) {
    ov = L.imageOverlay(url, cache.bounds, { opacity: 1, interactive: false, className: cls });
    ov.addTo(map);
  } else {
    ov.setUrl(url); ov.setBounds(cache.bounds);
    if (!map.hasLayer(ov)) ov.addTo(map);
  }
  return ov;
}
function removeOverlay(map, ov) { if (ov && map.hasLayer(ov)) ov.remove(); return ov; }

function clearAll(map) {
  colorOverlay = removeOverlay(map, colorOverlay);
  convOverlay = removeOverlay(map, convOverlay);
  if (windLayer) { windLayer.remove(); windLayer = null; }
}
export function clear(map) { clearAll(map); }

export function watchMap(map, getModel, onReady) {
  let t = null;
  map.on('moveend', () => {
    clearTimeout(t);
    t = setTimeout(async () => {
      if (!covered(map, getModel()) && await ensureGrid(map, getModel())) onReady();
    }, 700);
  });
}

/** Legend for the active colour field. */
export function legend(layer) {
  const fmt = (c) => `rgb(${c[0]},${c[1]},${c[2]})`;
  switch (layer) {
    case 'climb':
      return { title: 'Climb (m/s)', items: [[0.5, '0.5'], [1, '1'], [1.5, '1.5'], [2, '2'], [3, '3+']]
        .map(([v, l]) => ({ color: fmt(ramp(CLIMB_STOPS, v)), label: l })) };
    case 'top':
    case 'base':
      return { title: layer === 'top' ? 'Thermal top' : 'Cloud base',
        items: [[1000, '1 km'], [1800, '1.8'], [2600, '2.6'], [3400, '3.4'], [4200, '4.2+']]
          .map(([v, l]) => ({ color: fmt(ramp(ALT_STOPS, v)), label: l })) };
    case 'xc':
      return { title: 'XC distance (km)', items: [[40, '40'], [80, '80'], [120, '120'], [170, '170'], [220, '220+']]
        .map(([v, l]) => ({ color: fmt(ramp(XC_STOPS, v)), label: l })) };
    default:
      return null;
  }
}
