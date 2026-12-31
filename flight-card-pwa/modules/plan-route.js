// plan-route.js — the route as filed, pasted from the OFP or the ATC flight
// plan, so Route info, the CPDLC banner and the FDP estimate follow the
// real track instead of the great circle.
//
// The pasted text is read token by token: waypoints and navaids by name
// (data/fixdb.txt, built by scripts/build-fixdb.py), airports by ICAO,
// coordinates as written (3200N03400E, 32N034E, N3201.2 E03452.1), a SID or
// STAR by the fix it's named after (SUVAS1A → SUVAS). Airways, DCT and
// speed/level groups are skipped: the line runs straight between the fixes
// either side, close enough for diversions and FIR crossings. A whole ICAO
// FPL works too — only what's between the departure and destination
// airports is read.
//
// A name that repeats worldwide is taken where it fits the way — the copies
// that make the shortest route with their neighbours (choose()); one that
// fits nowhere is listed as not found and left out. Resolved points are kept with the
// leg (fc.plan), so the 1.6 MB name list is only fetched while pasting —
// on the ground, with internet — and nothing is needed in the air.

const R = Math.PI / 180, NM_PER_RAD = 3440.065;
// A GPS fix further than this off the filed route (a reroute, radar
// vectors far away) isn't on it any more: go direct from where we are.
export const OFF_ROUTE_NM = 40;
// Worse than this (an iPad on Wi-Fi only guesses from networks) and the
// position isn't used at all.
export const GPS_MAX_ACC_M = 1000;
export function goodFix(accM) { return !(Number(accM) > GPS_MAX_ACC_M); }

export function distNm(a, b) {
  const x = Math.sin((b.lat - a.lat) * R / 2) ** 2 + Math.cos(a.lat * R) * Math.cos(b.lat * R) * Math.sin((b.lon - a.lon) * R / 2) ** 2;
  return 2 * Math.asin(Math.min(1, Math.sqrt(x))) * NM_PER_RAD;
}

// ---------- Saved with the leg ----------
const KEY = 'fc.plan';
export function planKey(leg) {
  return [leg?.flight, leg?.dep_date, leg?.dep, leg?.arr, leg?.dep_year].map(v => String(v == null ? '' : v)).join('|');
}
function all() { try { return JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch { return {}; } }
export function getPlan(leg) {
  const p = leg ? all()[planKey(leg)] : null;
  return p && Array.isArray(p.pts) && p.pts.length >= 2 ? withNew(p) : null;
}
export function setPlan(leg, plan) {
  const a = all();
  if (plan) a[planKey(leg)] = { ...plan, at: Date.now() }; else delete a[planKey(leg)];
  // Kept 45 days: long enough for the logbook look-back, small enough.
  for (const k of Object.keys(a)) if (!(a[k].at > Date.now() - 45 * 86400000)) delete a[k];
  try { localStorage.setItem(KEY, JSON.stringify(a)); } catch {}
}

// ---------- Names ----------
// Fixes newer than the 2013 list that no free database has, as published by
// EUROCONTROL (European Route Network Improvement Plan, airspace synopses).
export const NEW_FIXES = {
  STEPA: [32.8164, 32.3969],
  ANIDE: [34.1636, 30.0000],
  IXUPA: [39.5589, 0.6208],           // these two: AIP Spain ENR 4.4
  EFUSO: [39.7542, -1.0944],
};
// A route saved before its fix was in NEW_FIXES: put it in its place, where
// it stands in the text, unless that would bend the way like a namesake.
export function withNew(p) {
  if (!p.text || !(p.missing || []).some(n => NEW_FIXES[n])) return p;
  const pts = p.pts.slice(), put = new Set();
  let k = 0;
  for (const raw of String(p.text).toUpperCase().split(/[\s(),]+/)) {
    const t = raw.split('/')[0], pm = PROC.exec(t);
    const j = pts.findIndex((q, i) => i > k && i < pts.length - 1 && (q.n === t || (pm && q.n === pm[1])));
    if (j > 0) { k = j; continue; }
    if (!NEW_FIXES[t] || !p.missing.includes(t) || put.has(t)) continue;
    const c = { n: t, lat: NEW_FIXES[t][0], lon: NEW_FIXES[t][1] }, a = pts[k], b = pts[k + 1];
    if (distNm(a, c) + distNm(c, b) - distNm(a, b) > SKIP_NM) continue;
    pts.splice(++k, 0, c); put.add(t);
  }
  return put.size ? { ...p, pts, missing: p.missing.filter(n => !put.has(n)), found: (p.found || 0) + put.size } : p;
}
let fixes = null;
export async function loadFixes() {
  if (fixes) return fixes;
  const res = await fetch('./data/fixdb.txt?v=232');
  if (!res.ok) throw new Error('waypoint list ' + res.status);
  const m = new Map();
  for (const line of (await res.text()).split('\n')) {
    if (!line || line[0] === '#') continue;
    const f = line.split(' ');
    const list = [];
    for (let i = 1; i + 1 < f.length; i += 2) list.push({ lat: f[i] / 100, lon: f[i + 1] / 100 });
    m.set(f[0], list);
  }
  for (const [n, [lat, lon]] of Object.entries(NEW_FIXES)) m.set(n, [...(m.get(n) || []), { lat, lon }]);
  return (fixes = m);
}

// ---------- Parsing ----------
const SKIP = new Set(['DCT', 'SID', 'STAR', 'IFR', 'VFR', 'OAT', 'GAT', 'T', 'C']);
// ICAO FPL item 18 indicators: everything from the first one on is remarks.
const ITEM18 = /^(PBN|NAV|COM|DAT|SUR|DEP|DEST|DOF|REG|EET|SEL|TYP|CODE|DLE|OPR|ORGN|PER|ALTN|RALT|TALT|RIF|RMK|STS|RVR)\//;
const SPEED_LEVEL = /^[NKM]\d{3,4}([FASM]\d{3,4}|VFR)$/;
const AIRWAY = /^[A-Z]{1,2}\d{1,4}[A-Z]?$/;
const PROC = /^([A-Z]{2,5})\d[A-Z]?$/;

function coordOf(tok, next) {
  let m = /^(\d{2})(\d{2})?(\d{2})?([NS])(\d{3})(\d{2})?(\d{2})?([EW])$/.exec(tok);
  if (m) {
    const lat = (+m[1] + (+m[2] || 0) / 60 + (+m[3] || 0) / 3600) * (m[4] === 'S' ? -1 : 1);
    const lon = (+m[5] + (+m[6] || 0) / 60 + (+m[7] || 0) / 3600) * (m[8] === 'W' ? -1 : 1);
    return { lat, lon, used: 1 };
  }
  // OFP style, with or without a space: N3201.2 E03452.1
  const NS = /^([NS])(\d{2})(\d{2}(?:\.\d+)?)?$/, EW = /^([EW])(\d{3})(\d{2}(?:\.\d+)?)?$/;
  m = /^([NS])(\d{2})(\d{2}(?:\.\d+)?)?([EW])(\d{3})(\d{2}(?:\.\d+)?)?$/.exec(tok);
  let a, b, used = 1;
  if (m) { a = [m[1], m[2], m[3]]; b = [m[4], m[5], m[6]]; }
  else if ((a = NS.exec(tok)) && next && (b = EW.exec(next))) { a = a.slice(1); b = b.slice(1); used = 2; }
  else return null;
  const lat = (+a[1] + (parseFloat(a[2]) || 0) / 60) * (a[0] === 'S' ? -1 : 1);
  const lon = (+b[1] + (parseFloat(b[2]) || 0) / 60) * (b[0] === 'W' ? -1 : 1);
  return { lat, lon, used };
}

// text → { pts: [{ n, lat, lon }], missing: [names], found }. A and B are
// the leg's airports ({ icao, lat, lon }); airportOf(icao) finds any other.
export function parse(text, A, B, fixMap, airportOf = () => null) {
  let toks = String(text || '').toUpperCase().replace(/[(),]/g, ' ').split(/[\s]+/)
    .map(t => t.replace(/^-+|-+$/g, '')).filter(Boolean);
  const cut = toks.findIndex(t => ITEM18.test(t));
  if (cut >= 0) toks = toks.slice(0, cut);
  const base = (t) => t.split('/')[0];
  const isAp = (t, ap) => ap && new RegExp(`^${ap.icao}(\\d{4})?$`).test(base(t));
  // Only what's between the two airports, when they're there.
  const i0 = toks.findIndex(t => isAp(t, A));
  if (i0 >= 0) toks = toks.slice(i0 + 1);
  const i1 = toks.findIndex(t => isAp(t, B));
  if (i1 >= 0) toks = toks.slice(0, i1);

  // Read every waypoint first, with every copy of its name; then choose for
  // the whole route at once. Picking one at a time went wrong when a
  // namesake happened to lie near the great circle: STEPA near Belgrade, on
  // TLV–CDG, was taken for a fix just past Cyprus, and every Aegean and
  // Balkan fix after it then looked like going backwards and was dropped.
  // Now: the copies (one per name, or none) that make the shortest way from
  // A to B, where leaving a name out costs SKIP_NM — so a namesake is only
  // used when it fits with its neighbours, and a name is only left out when
  // no copy of it does.
  const D = distNm(A, B);
  const plausible = (c) => distNm(A, c) + distNm(c, B) - D <= D * 0.35 + 150;
  const items = [];
  for (let i = 0; i < toks.length; i++) {
    const raw = toks[i], t = base(raw);
    if (!t || SKIP.has(t) || SPEED_LEVEL.test(t) || /^\d+$/.test(t)) continue;
    const c = coordOf(t, toks[i + 1] && base(toks[i + 1]));
    if (c) { i += c.used - 1; items.push({ n: t, cands: [{ lat: c.lat, lon: c.lon }], fixed: true }); continue; }
    if (AIRWAY.test(t)) continue;
    let name = t;
    const pm = PROC.exec(t);
    if (pm) name = pm[1];
    if (!/^[A-Z]{2,5}$/.test(name)) continue;
    let cands = [];
    if (name.length === 4) { const ap = airportOf(name); if (ap) cands.push(ap); }
    cands = cands.concat(fixMap.get(name) || []).filter(plausible);
    items.push({ n: name, cands, fixed: false });
  }
  const pick = choose(A, B, items);
  const pts = [{ n: A.icao, lat: A.lat, lon: A.lon }];
  const missing = [];
  let found = 0;
  items.forEach((it, i) => {
    const p = pick[i];
    if (!p) { if (!it.fixed && !missing.includes(it.n)) missing.push(it.n); return; }
    const prev = pts[pts.length - 1];
    if (distNm(prev, p) < 2) return;               // the same place again
    pts.push({ n: it.n, lat: p.lat, lon: p.lon });
    found++;
  });
  pts.push({ n: B.icao, lat: B.lat, lon: B.lon });
  return { pts, missing, found };
}
// ---------- Levels ----------
// "N0450F360" → 360 (feet / 100); metric levels (S1130 = 11,300 m) converted.
export function levelOf(tok) {
  const m = /^[NKM]\d{3,4}([FASM])(\d{3,4})$/.exec(tok || '');
  if (!m) return null;
  return m[1] === 'F' || m[1] === 'A' ? +m[2] : Math.round(+m[2] * 10 * 3.28084 / 100);
}
// The filed levels of a saved plan, read again from its text: the first
// level, then each FIX/N0450F380. A level at a fix the list doesn't have
// keeps its own name and stands where that fix falls between its known
// neighbours (evenly by its place in the text). [{ s, fl, n, lat, lon }],
// s in nm along the route.
export function stepsOf(p) {
  if (!p || !p.text || !p.pts || p.pts.length < 2) return [];
  let toks = String(p.text).toUpperCase().replace(/[(),]/g, ' ').split(/\s+/).map(t => t.replace(/^-+|-+$/g, '')).filter(Boolean);
  const cut = toks.findIndex(t => ITEM18.test(t));
  if (cut >= 0) toks = toks.slice(0, cut);
  // Only this flight: not what's before the departure or, after the
  // destination, the way to the alternate.
  const isAp = (t, q) => new RegExp(`^${q.n}(\\d{4})?$`).test(t.split('/')[0]);
  const i0 = toks.findIndex(t => isAp(t, p.pts[0]));
  if (i0 >= 0) toks = toks.slice(i0 + 1);
  const i1 = toks.findIndex(t => isAp(t, p.pts[p.pts.length - 1]));
  if (i1 >= 0) toks = toks.slice(0, i1);
  const at = [0];
  for (let i = 1; i < p.pts.length; i++) at.push(at[i - 1] + distNm(p.pts[i - 1], p.pts[i]));
  // The way as written: { n, s (NaN: not in the list), fl }.
  const way = [{ n: p.pts[0].n, s: 0, fl: null }];
  let k = 0, wait = null;                             // k: last point reached
  for (const raw of toks) {
    const [t, suf] = raw.split('/');
    const alone = levelOf(t);
    if (alone) { if (way.length === 1) way[0].fl = alone; else wait = alone; continue; }
    const pm = PROC.exec(t), fl = levelOf(suf);
    const j = p.pts.findIndex((q, i) => i > k && i < p.pts.length - 1 && (q.n === t || (pm && q.n === pm[1])));
    if (j > 0) k = j;
    else if (!fl && (SKIP.has(t) || AIRWAY.test(t) || pm || !/^[A-Z]{2,5}$/.test(t))) continue;
    way.push({ n: t, s: j > 0 ? at[j] : NaN, fl: fl || wait });
    wait = null;
  }
  way.push({ n: p.pts[p.pts.length - 1].n, s: at[at.length - 1], fl: null });
  for (let i = 1; i < way.length; i++) {
    if (Number.isFinite(way[i].s)) continue;
    let e = i; while (!Number.isFinite(way[e].s)) e++;
    const a = way[i - 1].s, n = e - i + 1;
    for (let q = i; q < e; q++) way[q].s = a + (way[e].s - a) * (q - i + 1) / n;
  }
  const out = [];
  for (const w of way) {
    if (!w.fl || (out.length && out[out.length - 1].fl === w.fl)) continue;
    let i = 1; while (i < at.length - 1 && at[i] < w.s) i++;
    const f = at[i] > at[i - 1] ? Math.min(1, Math.max(0, (w.s - at[i - 1]) / (at[i] - at[i - 1]))) : 0, a = p.pts[i - 1], b = p.pts[i];
    let dl = b.lon - a.lon; if (dl > 180) dl -= 360; if (dl < -180) dl += 360;
    out.push({ s: w.s, fl: w.fl, n: w.n, lat: a.lat + (b.lat - a.lat) * f, lon: a.lon + dl * f });
  }
  return out;
}
// Top of climb and of descent, typical (0.3 nm per 100 ft), never past halfway.
export const tocOf = (fl, total) => Math.min(fl * 0.3, total / 2);
// Some filed routes name a level only in the middle ("… FIX/N0450F380 …").
// The first cruise level was then most likely 2,000 ft lower, so it's put in
// from the departure, marked `assumed`. Not when the first filed level comes
// where the climb ends anyway (about half an hour after take-off), nor when
// it is filed near the destination, which is the descent.
const FIRST_NM = 100;                                 // past the top of climb
export function withFirst(steps, total) {
  const f = steps[0];
  if (!f || f.fl <= 200 || f.s <= tocOf(f.fl, total) + FIRST_NM || total - f.s <= Math.min(250, total * 0.25)) return steps;
  return [{ s: 0, fl: f.fl - 20, n: '', assumed: true }, ...steps];
}
// The filed levels as cruise levels, for the map and the side view alike:
// a level held for less than SHORT_NM is left out, and so is a lower one
// filed near the destination, which is the descent starting, not a step.
const SHORT_NM = 40;
export function cruiseSteps(steps, total) {
  let out = steps.map(x => ({ ...x }));
  while (out.length > 1) {
    const l = out[out.length - 1];
    if (l.fl < out[out.length - 2].fl && total - l.s <= Math.min(250, total * 0.25)) { out.pop(); continue; }
    const held = out.map((x, i) => (i + 1 < out.length ? out[i + 1].s : total - tocOf(x.fl, total)) - Math.max(x.s, i ? 0 : tocOf(x.fl, total)));
    const i = held.indexOf(Math.min(...held));
    if (held[i] >= SHORT_NM) break;
    out.splice(i, 1);
    out = out.filter((x, q) => !q || x.fl !== out[q - 1].fl);
  }
  return out;
}
// The filed flight level at s nm (no climb or descent), and how far a height
// is from it: { fl, d } in feet, to the nearest 100; + is above.
export function offLevel(steps, s, altFt) {
  if (!steps.length) return null;
  let on = steps[0];
  for (const x of steps) if (x.s <= s) on = x;
  return { fl: on.fl, d: Math.round((altFt - on.fl * 100) / 100) * 100, ...(on.assumed ? { assumed: true } : {}) };
}
// The planned altitude (feet) at s nm of a route `total` long: a typical
// climb (0.3 nm per 100 ft) and descent (3 nm per 1,000 ft) round the filed
// levels, each step taken from its fix at 5 nm per 1,000 ft.
export function plannedFt(steps, s, total) {
  if (!steps.length) return null;
  let fl = steps[0].fl;
  for (const x of steps.slice(1)) {
    if (s <= x.s) break;
    const d = x.fl - fl, need = Math.abs(d) * 0.5;
    fl += Math.sign(d) * Math.min(Math.abs(d), need ? (s - x.s) / need * Math.abs(d) : 0);
  }
  return Math.round(Math.max(0, Math.min(fl, s / 0.3, (total - s) / 0.3)) * 100);
}
// Leaving a waypoint out costs this much (nm) in choose(): a namesake that
// bends the way by more than this, with its neighbours, isn't the one —
// a real dogleg fix adds far less (a spike to a namesake adds hundreds).
const SKIP_NM = 250;
// items[i].cands → the chosen copy per item (or null), least total distance
// from A through the chosen points to B plus SKIP_NM per item left out.
// Shortest path over the copies, in order: small (a route is tens of names,
// a name has a few copies).
function choose(A, B, items) {
  const n = items.length;
  const skipCost = (it) => (it.fixed ? 1e6 : SKIP_NM);
  // skips[i] = cost of leaving out items 0..i-1
  const skips = [0];
  for (let i = 0; i < n; i++) skips.push(skips[i] + skipCost(items[i]));
  const between = (i, j) => skips[j] - skips[i + 1];   // items strictly between i and j
  const nodes = [];                                    // { i, p, cost, from }
  for (let i = 0; i < n; i++) {
    for (const p of items[i].cands) {
      let best = distNm(A, p) + skips[i], from = -1;
      for (let k = 0; k < nodes.length; k++) {
        const q = nodes[k];
        if (q.i >= i) continue;
        const c = q.cost + distNm(q.p, p) + between(q.i, i);
        if (c < best) { best = c; from = k; }
      }
      nodes.push({ i, p, cost: best, from });
    }
  }
  let best = distNm(A, B) + skips[n], end = -1;
  nodes.forEach((q, k) => { const c = q.cost + distNm(q.p, B) + skips[n] - skips[q.i + 1]; if (c < best) { best = c; end = k; } });
  const pick = new Array(n).fill(null);
  for (let k = end; k >= 0; k = nodes[k].from) pick[nodes[k].i] = nodes[k].p;
  return pick;
}

// Names the waypoint list doesn't have (it's from 2013; fixes come and go
// every AIRAC) looked up in FlightPlanDatabase's free, CORS-open navaid
// search, current data. Only for what's missing, at paste time; each answer
// joins fixMap so parse() can place it.
export async function fillMissing(names, fixMap) {
  let added = 0;
  for (const n of names.slice(0, 25)) {
    try {
      const r = await fetch('https://api.flightplandatabase.com/search/nav?q=' + encodeURIComponent(n));
      if (!r.ok) { if (r.status === 429) break; continue; }
      const hits = (await r.json()).filter(x => x.ident === n && /^(FIX|VOR|NDB|DME|TACAN|VORTAC)$/.test(x.type))
        .map(x => ({ lat: x.lat, lon: x.lon }));
      if (hits.length) { fixMap.set(n, [...(fixMap.get(n) || []), ...hits]); added++; }
    } catch {}
  }
  return added;
}

// Every waypoint name in a pasted route (no airways, levels or coordinates).
export function routeNames(text, A, B) {
  return parse(text, A, B, new Map()).missing.filter(n => n.length >= 3);
}
// Every name checked against the current navaid data, not only the ones the
// 2013 list lacks: that list has fixes that have since moved (OSPOK on N725
// out of Barcelona sits a degree north of where it is now, which bent the
// route up towards France). A current position replaces the old one. Answers
// are kept on the device for 28 days, so the same route is instant next time
// and works offline. Returns how many names were updated.
const FRESH_KEY = 'fc.fixFresh', FRESH_MS = 28 * 864e5;
export async function freshen(names, fixMap, onProgress = () => {}) {
  let cache = {};
  try { cache = JSON.parse(localStorage.getItem(FRESH_KEY) || '{}') || {}; } catch {}
  const now = Date.now();
  let changed = 0, asked = 0, stop = false;
  for (const n of names.slice(0, 40)) {
    let hits = cache[n] && now - cache[n].at < FRESH_MS ? cache[n].hits : null;
    if (!hits && !stop && navigator.onLine !== false) {
      onProgress(++asked);
      try {
        const r = await fetch('https://api.flightplandatabase.com/search/nav?q=' + encodeURIComponent(n));
        if (r.ok) {
          hits = (await r.json()).filter(x => x.ident === n && /^(FIX|VOR|NDB|DME|TACAN|VORTAC)$/.test(x.type))
            .map(x => ({ lat: +(+x.lat).toFixed(4), lon: +(+x.lon).toFixed(4) }));
          cache[n] = { at: now, hits };
        } else if (r.status === 429) stop = true;
      } catch {}
    }
    if (hits && hits.length) { fixMap.set(n, hits); changed++; }
  }
  try {
    // Keep the cache small: the newest 600 names.
    const keep = Object.entries(cache).sort((a, b) => b[1].at - a[1].at).slice(0, 600);
    localStorage.setItem(FRESH_KEY, JSON.stringify(Object.fromEntries(keep)));
  } catch {}
  return changed;
}

// ---------- Along the route ----------
// Where a GPS position is on the filed route: the nearest point on it,
// how far off, flown and still to go (nm), and the path ahead from that
// point. null when it's more than OFF_ROUTE_NM off — not on the route.
export function progress(pts, pos) {
  if (!pts || pts.length < 2) return null;
  let best = null, along = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], b = pts[i + 1];
    const seg = distNm(a, b);
    // Flat projection round the segment — fine for "which point is nearest".
    const k = Math.cos(((a.lat + b.lat) / 2) * R);
    const ax = a.lon * k, bx = b.lon * k, px = pos.lon * k;
    const dx = bx - ax, dy = b.lat - a.lat;
    const L = dx * dx + dy * dy;
    let t = L ? ((px - ax) * dx + (pos.lat - a.lat) * dy) / L : 0;
    t = Math.max(0, Math.min(1, t));
    const q = { lat: a.lat + dy * t, lon: a.lon + (b.lon - a.lon) * t };
    const off = distNm(pos, q);
    if (!best || off < best.off) best = { off, i, q, done: along + seg * t };
    along += seg;
  }
  if (best.off > OFF_ROUTE_NM) return null;
  return { off: best.off, done: best.done, left: Math.max(0, along - best.done), total: along, ahead: [best.q, ...pts.slice(best.i + 1)] };
}
// A polyline's length (nm).
export function lengthNm(pts) { let s = 0; for (let i = 1; i < pts.length; i++) s += distNm(pts[i - 1], pts[i]); return s; }
