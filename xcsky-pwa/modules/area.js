// area.js — "where do you want to fly": a country / region, a shape drawn on
// the map, or both (then only where they overlap — e.g. Israel, then just the
// north drawn by finger).
//
// Regions come from OpenStreetMap's Nominatim search with the boundary polygon
// (keyless). Only the typed query is sent; the drawn shape never leaves the
// device. The chosen area is kept in localStorage.
//
// Shape: { region: {name, rings:[[ [lat,lon],… ],…]} | null,
//          drawn:  {rings:[[ [lat,lon],… ]]} | null }

const KEY = 'xcsky.area';
let area = load();
let layer = null;

function load() {
  try { return JSON.parse(localStorage.getItem(KEY)) || { region: null, drawn: null }; }
  catch { return { region: null, drawn: null }; }
}
function save() {
  try { localStorage.setItem(KEY, JSON.stringify(area)); } catch { /* quota: keep in memory */ }
}

export function get() { return area; }
export function isSet() { return !!(area.region || area.drawn); }

export function setRegion(region) { area.region = region; save(); }
export function setDrawn(rings) { area.drawn = rings && rings[0] && rings[0].length >= 3 ? { rings } : null; save(); }
export function clearRegion() { area.region = null; save(); }
export function clearDrawn() { area.drawn = null; save(); }

/** Short label for the chip: "Israel · drawn area", "Northern District", "Map view". */
export function label() {
  const parts = [];
  if (area.region) parts.push(area.region.name);
  if (area.drawn) parts.push(area.region ? 'drawn part' : 'Drawn area');
  return parts.join(' · ') || 'Map view';
}

// ── geometry ────────────────────────────────────────────────────────────────
function inRing(lat, lon, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [yi, xi] = ring[i], [yj, xj] = ring[j];
    if ((yi > lat) !== (yj > lat) && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
const inRings = (lat, lon, rings) => rings.some((r) => inRing(lat, lon, r));

/** Is a point inside the chosen area? (true everywhere when nothing is chosen) */
export function contains(lat, lon) {
  if (area.region && !inRings(lat, lon, area.region.rings)) return false;
  if (area.drawn && !inRings(lat, lon, area.drawn.rings)) return false;
  return true;
}

/** Inside the chosen country/region (ignores the drawn part) — routes stay in it. */
export function inRegion(lat, lon) {
  return !area.region || inRings(lat, lon, area.region.rings);
}

/** [[s,w],[n,e]] around the chosen area — the drawn part when there is one. */
export function bounds() {
  const rings = area.drawn ? area.drawn.rings : area.region ? area.region.rings : null;
  if (!rings) return null;
  let s = 90, w = 180, n = -90, e = -180;
  for (const r of rings) for (const [la, lo] of r) {
    s = Math.min(s, la); n = Math.max(n, la); w = Math.min(w, lo); e = Math.max(e, lo);
  }
  return [[s, w], [n, e]];
}

// ── search (Nominatim) ──────────────────────────────────────────────────────
/** Countries / districts / regions matching the text, each with its boundary. */
export async function search(q) {
  const url = 'https://nominatim.openstreetmap.org/search?' + new URLSearchParams({
    q, format: 'jsonv2', polygon_geojson: '1', polygon_threshold: '0.005', limit: '8',
  });
  const res = await fetch(url, { headers: { 'Accept-Language': 'en' } });
  if (!res.ok) throw new Error(`search ${res.status}`);
  const list = await res.json();
  return list
    .filter((r) => r.geojson && /Polygon/.test(r.geojson.type))
    .map((r) => ({
      name: r.name || r.display_name.split(',')[0],
      where: r.display_name.split(',').slice(1, 3).join(',').trim(),
      kind: r.addresstype || r.type,
      rings: toRings(r.geojson),
    }))
    .filter((r) => r.rings.length);
}

/** GeoJSON (Multi)Polygon → outer rings as [lat,lon], thinned for speed. */
function toRings(g) {
  const polys = g.type === 'Polygon' ? [g.coordinates] : g.coordinates;
  return polys
    .map((p) => p[0])
    .filter((r) => r && r.length >= 4)
    .map((r) => {
      const step = Math.max(1, Math.floor(r.length / 400));   // ≤ ~400 points a ring
      return r.filter((_, i) => i % step === 0).map(([lo, la]) => [+la.toFixed(4), +lo.toFixed(4)]);
    });
}

// ── map drawing ─────────────────────────────────────────────────────────────
/** Outline the chosen area and dim everything outside it. */
export function render(map) {
  if (!layer) layer = L.layerGroup().addTo(map);
  layer.clearLayers();
  const shapes = [area.region, area.drawn].filter(Boolean);
  if (!shapes.length) return;
  // Dim the world outside the innermost shape (drawn part if there is one).
  const inner = (area.drawn || area.region).rings;
  const world = [[-89, -179.9], [-89, 179.9], [89, 179.9], [89, -179.9]];
  L.polygon([world, ...inner], {
    stroke: false, fillColor: '#0b1020', fillOpacity: 0.38, interactive: false,
  }).addTo(layer);
  if (area.region) {
    L.polygon(area.region.rings, { color: '#f2c14e', weight: 2, fill: false, dashArray: area.drawn ? '6 5' : null, interactive: false }).addTo(layer);
  }
  if (area.drawn) {
    L.polygon(area.drawn.rings, { color: '#f2c14e', weight: 3, fill: false, interactive: false }).addTo(layer);
  }
}

/**
 * Finger-draw mode: each tap adds a corner. Returns a controller
 * { undo(), finish() → rings|null, cancel() }.
 */
export function startDrawing(map, onChange) {
  const pts = [];
  const g = L.layerGroup().addTo(map);
  const redraw = () => {
    g.clearLayers();
    if (pts.length >= 2) L.polygon(pts, { color: '#f2c14e', weight: 3, fillOpacity: 0.12, dashArray: '6 5', interactive: false }).addTo(g);
    pts.forEach((p) => L.circleMarker(p, { radius: 6, color: '#fff', weight: 2, fillColor: '#f2c14e', fillOpacity: 1, interactive: false }).addTo(g));
    onChange && onChange(pts.length);
  };
  const onClick = (e) => { pts.push([+e.latlng.lat.toFixed(4), +e.latlng.lng.toFixed(4)]); redraw(); };
  map.on('click', onClick);
  map.getContainer().classList.add('drawing');
  const stop = () => { map.off('click', onClick); map.removeLayer(g); map.getContainer().classList.remove('drawing'); };
  redraw();
  return {
    undo() { pts.pop(); redraw(); },
    finish() { stop(); return pts.length >= 3 ? [pts.slice()] : null; },
    cancel() { stop(); },
  };
}
