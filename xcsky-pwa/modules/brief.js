// brief.js — the XC flight coach: turn one planned day into a compact data
// brief, and the instructions that make the AI build a strategy from it and
// nothing else.
//
// Everything in the brief is computed by the app (weather grid, takeoffs,
// route, airspace file). The AI only reasons over it and writes it up; the
// rules forbid inventing places, landing fields or numbers.

import { sampleLand as sampleAt, levelProfile } from './grid.js?v=28';
import { zonesAt, count as airspaceCount } from './airspace.js?v=28';
import { bearingLabel } from './recommend.js?v=28';

const DIRS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
const r0 = (v) => (v == null ? null : Math.round(v));
const r1 = (v) => (v == null ? null : Math.round(v * 10) / 10);
const hh = (h) => `${String(h).padStart(2, '0')}:00`;
const compass = (deg) => (deg == null ? null : DIRS[Math.round((((deg % 360) + 360) % 360) / 45) % 8]);

/** Conditions at a point and hour, rounded — what a pilot would read off a chart. */
function at(lat, lon, dayKey, h) {
  const w = sampleAt(lat, lon, dayKey, h);
  if (!w) return null;
  const lv = levelProfile(lat, lon, dayKey, h);
  const wind = (id) => { const l = lv.find((x) => x.id === id); return l && l.spd != null ? `${compass(l.dir)} ${r0(l.spd)}` : null; };
  return {
    time: hh(h),
    climb_ms: r1(w.climb),
    thermal_top_m: r0(w.thermalTop),
    cloud_base_m: w.base ? r0(w.base) : null,           // null = blue (no cumulus)
    low_cloud_pct: r0(w.cloudLow),
    ground_m: r0(w.elev),
    wind_kmh: { surface: wind('sfc'), m800: wind('925'), m1500: wind('850'), m3000: wind('700') },
  };
}

function airspaceAlong(points) {
  const seen = new Map();
  for (const p of points) {
    for (const z of zonesAt(p.lat, p.lon)) {
      const k = z.name + '|' + z.class;
      if (!seen.has(k)) seen.set(k, { name: z.name, class: z.class, floor: z.floor.label || z.floor.m, ceiling: z.ceil.label || z.ceil.m, first_at_km: r0(p.km) });
    }
  }
  return [...seen.values()];
}

/**
 * The brief for one day of Week.planWeek().
 * @param d      the day entry (launch, launchHour, window, route, alternatives…)
 * @param ctx    { area, wing, units }
 */
export function buildBrief(d, ctx = {}) {
  const L = d.launch;
  const hours = [];
  for (let h = 8; h <= 19; h++) { const c = at(L.lat, L.lon, d.dayKey, h); if (c) hours.push(c); }

  // The route with the conditions you'd meet at each point at that time.
  let km = 0;
  const path = d.route ? d.route.path : [];
  const route = path.map((p, i) => {
    if (i) km += haversineKm(path[i - 1], p);
    const h = d.route.times[i] ?? d.launchHour;
    return {
      point: i === 0 ? 'launch' : (i === path.length - 1 ? 'goal / end' : `turn ${i}`),
      lat: +p.lat.toFixed(3), lon: +p.lon.toFixed(3), km_from_launch: r0(km),
      heading_from_previous: i ? bearingLabel(bearing(path[i - 1], p)) : null,
      ...at(p.lat, p.lon, d.dayKey, h),
    };
  });
  const along = path.map((p, i) => ({ ...p, km: route[i] ? route[i].km_from_launch : 0 }));

  return {
    note: 'All values come from a free global weather model on a few-km grid (Open-Meteo), not a soaring-specific model. Heights are metres above sea level unless named ground_m. Climb is the average expected thermal climb for a paraglider.',
    date: d.dayKey,
    area: ctx.area || 'map view',
    pilot: { wing_class: ctx.wing || 'not given' },
    app_verdict: { label: d.label, xc_distance_km: d.km, flyable_window: d.window ? `${hh(d.window[0])}-${hh(d.window[1])}` : null },
    launch: {
      name: L.name || null,
      known_takeoff: !!L.real,
      lat: +L.lat.toFixed(4), lon: +L.lon.toFixed(4),
      faces: L.dirs ? DIRS.filter((k) => L.dirs[k] > 0) : 'unknown (not a known takeoff)',
      suggested_launch_time: hh(d.launchHour),
      wind_on_launch_then: d.launchWindDir != null ? `${compass(d.launchWindDir)} ${r0(d.launchWind)} km/h` : null,
    },
    hourly_at_launch: hours,
    suggested_route: route,
    route_rules_applied: ['never out over the sea', ctx.area && ctx.area !== 'map view' ? 'stays inside the chosen country/region' : null].filter(Boolean),
    other_launches_today: (d.alternatives || []).map((a) => ({
      name: a.launch.name, faces: a.launch.dirs ? DIRS.filter((k) => a.launch.dirs[k] > 0) : null,
      launch_time: hh(a.launchHour), heading: a.heading, xc_km: a.km,
    })),
    airspace_file_loaded: airspaceCount() > 0,
    airspace_on_route: airspaceCount() > 0 ? airspaceAlong(along) : 'unknown — no airspace file loaded',
    not_in_data: ['landing fields', 'sea-breeze front timing (only hints from wind changes near the coast)', 'thunderstorm/CAPE indices', 'NOTAMs and temporary airspace', 'local site rules'],
  };
}

/** The coach's instructions. */
export function messages(brief, history = [], question = '') {
  const system = `You are an experienced paragliding cross-country coach helping a pilot plan the best XC flight for one day.

Use ONLY the JSON data brief below. Never invent place names, landing fields, thermal sources, airspace or numbers that are not in it; if something matters and is not in the data, say plainly "not in the forecast data" (see not_in_data). Times are local. Heights are metres above sea level. Wind directions are where the wind comes FROM.

Write a practical flight strategy in short, plain sentences, with these headings:
1. **The day in one line** — how good, and the key reason.
2. **Launch** — where, when to be set up, when to launch and why; check the wind on launch against the way it faces.
3. **First climb and leaving** — how high to get before leaving (use thermal_top_m and cloud_base_m at that time; leave with margin), what the start of the day will feel like.
4. **Route, leg by leg** — for each leg of suggested_route: rough time, heading, distance, the climbs, top/base and wind you can expect there, and what to do (go fast / stay high / slow down).
5. **Timing** — the strongest hours, when you should be on course, and when the day ends (climbs dropping below ~0.5 m/s).
6. **Watch out for** — only what the data supports: wind strengthening or at altitude (drift, leeside), a blue day vs cumulus, high low_cloud_pct (overcast / shading), strong wind at 1500–3000 m, airspace_on_route, sea and borders.
7. **Plan B** — if climbs are weaker or the wind is stronger than forecast: the shorter option or other_launches_today, and when to decide.

Adapt aggressiveness to pilot.wing_class (EN-A/B: conservative, more height margin; EN-C/D/CCC: can push harder). Keep it under about 450 words. End with one line: "Forecast-based plan — check the conditions on launch; you decide."
If the pilot writes in Hebrew, answer in Hebrew.

DATA BRIEF:
${JSON.stringify(brief)}`;
  const msgs = [{ role: 'system', content: system }];
  if (!history.length) msgs.push({ role: 'user', content: 'Build my flight strategy for this day.' });
  else msgs.push(...history);
  if (question) msgs.push({ role: 'user', content: question });
  return msgs;
}

// ── small geo helpers ───────────────────────────────────────────────────────
function haversineKm(a, b) {
  const R = 6371, rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad, dLon = (b.lon - a.lon) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
function bearing(a, b) {
  const rad = Math.PI / 180;
  const y = Math.sin((b.lon - a.lon) * rad) * Math.cos(b.lat * rad);
  const x = Math.cos(a.lat * rad) * Math.sin(b.lat * rad) - Math.sin(a.lat * rad) * Math.cos(b.lat * rad) * Math.cos((b.lon - a.lon) * rad);
  return (Math.atan2(y, x) / rad + 360) % 360;
}
