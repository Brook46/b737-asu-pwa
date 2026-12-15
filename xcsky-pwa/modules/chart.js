// chart.js — the two canvas visualisations that make this a soaring tool:
//   1. time-height thermal plot (the heart of any RASP/BLIPMAP)
//   2. vertical wind profile (barbs) for the selected hour
//
// Pure canvas, no library. Retina-aware. Colours come from CSS variables so the
// charts follow the app theme.

import { deriveHour } from './soaring.js?v=24';
import { altNum, altUnit } from './units.js?v=24';

/** Lift colour ramp: net climb (m/s) → CSS colour. Blue(weak)→green→gold→red(strong). */
export function liftColor(net) {
  if (net <= 0.05) return 'rgba(120,130,150,0.20)';   // dead air
  const stops = [
    [0.3,  '#3b6ea5'], // weak, blue
    [0.8,  '#2f9e6f'], // ok, teal-green
    [1.4,  '#7cc143'], // good, green
    [2.0,  '#f2c14e'], // strong, gold
    [2.8,  '#ef7d3b'], // very strong, orange
    [4.0,  '#e0453f'], // ripping, red
  ];
  for (let i = 0; i < stops.length; i++) {
    if (net <= stops[i][0]) {
      if (i === 0) return stops[0][1];
      return lerpColor(stops[i - 1][1], stops[i][1],
        (net - stops[i - 1][0]) / (stops[i][0] - stops[i - 1][0]));
    }
  }
  return stops[stops.length - 1][1];
}

function lerpColor(a, b, t) {
  const pa = hex(a), pb = hex(b);
  const r = Math.round(pa[0] + (pb[0] - pa[0]) * t);
  const g = Math.round(pa[1] + (pb[1] - pa[1]) * t);
  const bl = Math.round(pa[2] + (pb[2] - pa[2]) * t);
  return `rgb(${r},${g},${bl})`;
}
function hex(h) {
  const n = parseInt(h.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function setupCanvas(canvas, cssW, cssH) {
  const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
  canvas.width = Math.round(cssW * dpr);
  canvas.height = Math.round(cssH * dpr);
  canvas.style.width = cssW + 'px';
  canvas.style.height = cssH + 'px';
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return ctx;
}

function css(name, fallback) {
  const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return v || fallback;
}

/**
 * Task cross-section: terrain along the legs, airspace floor/ceiling bands, and
 * a wind vector per leg. x = distance along task, y = altitude MSL.
 * @param samples from profile.buildProfile()
 * @param opts    {wpts, winds:[{spd,dir}] per leg, height, top}
 */
/**
 * Cumulus clouds for the side views, drawn as ONE shape so neighbouring hours
 * or kilometres merge into a cloud line instead of a row of bubbles.
 * Each cloud: {cx, w, yb (base, px), yt (top, px)} — a rounded body from the
 * base up, puffs along its top. A dark rim then an opaque white fill, so it
 * reads on both light and dark themes; a grey underside marks the base.
 */
export function drawClouds(ctx, clouds) {
  if (!clouds.length) return;
  const shape = () => {
    ctx.beginPath();
    for (const c of clouds) {
      const h = Math.max(8, c.yb - c.yt);
      const r = Math.min(c.w * 0.36, h * 0.45, 13);
      const x0 = c.cx - c.w / 2, x1 = c.cx + c.w / 2;
      // body: flat base, sides up to just below the puff centres
      const bodyTop = Math.min(c.yb - 3, c.yt + r * 1.5);
      ctx.moveTo(x0 + 2, c.yb);
      ctx.lineTo(x0, c.yb - 2); ctx.lineTo(x0, bodyTop); ctx.lineTo(x1, bodyTop);
      ctx.lineTo(x1, c.yb - 2); ctx.lineTo(x1 - 2, c.yb); ctx.closePath();
      // puffs along the top: the outer two sit on the corners and round them,
      // the middle one is tallest — a cauliflower top
      const n = Math.max(2, Math.round(c.w / (r * 1.3)));
      for (let k = 0; k < n; k++) {
        const t = n === 1 ? 0.5 : k / (n - 1);
        const px = x0 + r + (c.w - 2 * r) * t;
        const mid = 1 - Math.abs(t - 0.5) * 2;           // 0 at the edges, 1 in the middle
        const pr = r * (0.9 + 0.3 * mid);
        const py = bodyTop - (bodyTop - (c.yt + pr)) * (0.35 + 0.65 * mid);   // middle puff reaches the top
        ctx.moveTo(px + pr, py); ctx.arc(px, py, pr, 0, Math.PI * 2);
      }
    }
  };
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.35)'; ctx.shadowBlur = 4; ctx.shadowOffsetY = 1;
  ctx.strokeStyle = 'rgba(45,55,75,0.9)'; ctx.lineWidth = 2.6; ctx.lineJoin = 'round';
  shape(); ctx.stroke();
  ctx.shadowColor = 'transparent';
  ctx.fillStyle = '#f3f6fb';
  shape(); ctx.fill('nonzero');
  // grey flat underside — where the lift is
  ctx.fillStyle = 'rgba(110,122,145,0.75)';
  for (const c of clouds) ctx.fillRect(c.cx - c.w / 2, c.yb - 3, c.w, 3);
  ctx.restore();
}

export function drawTaskProfile(canvas, samples, opts = {}) {
  const wrapW = canvas.parentElement ? canvas.parentElement.clientWidth - 12 : 0;
  const cssW = wrapW > 60 ? wrapW : (canvas.clientWidth || 340);
  const cssH = opts.height || 190;
  const ctx = setupCanvas(canvas, cssW, cssH);
  ctx.clearRect(0, 0, cssW, cssH);
  if (!samples || samples.length < 2) return;

  const padL = 40, padR = 8, padT = 10, padB = 20;
  const plotW = cssW - padL - padR, plotH = cssH - padT - padB;
  const totalKm = samples[samples.length - 1].km || 1;

  // Altitude range. The floor can be below sea level (Dead Sea / Jordan valley),
  // so don't assume 0 is the bottom of the plot.
  let maxA = 0, minA = 0;
  for (const s of samples) {
    maxA = Math.max(maxA, s.terrain || 0);
    minA = Math.min(minA, s.terrain || 0);
    for (const z of s.zones || []) if (z.floor < 1e5) maxA = Math.max(maxA, z.floor);
    if (s.wx) maxA = Math.max(maxA, (s.wx.thermalTop || 0) + 200, (s.wx.base || 0) + 400);
  }
  maxA = Math.max(maxA * 1.15, (opts.top || 0) * 1.1, 1200);
  const step = maxA > 4000 ? 1000 : 500;
  maxA = Math.ceil(maxA / 250) * 250;
  minA = Math.floor((minA - (minA < 0 ? 50 : 0)) / step) * step;

  const xFor = (km) => padL + plotW * (km / totalKm);
  const yFor = (m) => padT + plotH * (1 - (m - minA) / (maxA - minA));

  const muted = css('--muted', '#8a93a6');
  ctx.font = '9px system-ui, sans-serif';

  // altitude gridlines
  ctx.textBaseline = 'middle';
  for (let a = minA; a <= maxA; a += step) {
    ctx.strokeStyle = css('--grid', 'rgba(255,255,255,0.06)');
    ctx.beginPath(); ctx.moveTo(padL, yFor(a)); ctx.lineTo(cssW - padR, yFor(a)); ctx.stroke();
    ctx.fillStyle = muted; ctx.textAlign = 'right';
    ctx.fillText(String(Math.round(altNum(a))), padL - 4, yFor(a));
  }

  // ── thermal band (ground → working top, coloured by climb) + cumulus ──
  const segW = plotW / Math.max(1, samples.length - 1);
  samples.forEach((s, i) => {
    const w = s.wx;
    if (!w || !w.top || w.climb < 0.1) return;
    const x = xFor(s.km);
    ctx.fillStyle = liftColor(w.climb); ctx.globalAlpha = 0.6;
    ctx.fillRect(x - segW / 2, yFor(w.top), segW + 0.5, yFor(s.terrain || 0) - yFor(w.top));
    ctx.globalAlpha = 1;
  });
  // working-top line
  ctx.beginPath(); let on = false;
  samples.forEach((s) => {
    const w = s.wx; if (!w || !w.top || w.climb < 0.1) { on = false; return; }
    const x = xFor(s.km), y = yFor(w.top);
    if (!on) { ctx.moveTo(x, y); on = true; } else ctx.lineTo(x, y);
  });
  ctx.strokeStyle = css('--accent', '#5ec2ff'); ctx.lineWidth = 2; ctx.stroke();
  // cumulus wherever they form along the task
  const cloudStep = Math.max(1, Math.round(28 / segW));
  drawClouds(ctx, samples.filter((s, i) => i % cloudStep === 0 && s.wx && s.wx.base && s.wx.climb >= 0.2).map((s) => ({
    cx: xFor(s.km), w: Math.max(16, segW * cloudStep * 0.95),
    yb: yFor(s.wx.base), yt: Math.max(padT + 4, yFor(Math.max(s.wx.thermalTop || 0, s.wx.base + 250))),
  })));

  // ── airspace bands: draw each contiguous run of a zone as a hatched block ──
  const seen = new Map();
  samples.forEach((s, i) => {
    for (const z of (s.zones || [])) {
      const k = z.name + '|' + z.class;
      if (!seen.has(k)) seen.set(k, { z, from: i, to: i });
      else seen.get(k).to = i;
    }
  });
  for (const { z, from, to } of seen.values()) {
    const x0 = xFor(samples[from].km), x1 = xFor(samples[Math.min(to, samples.length - 1)].km);
    const yTop = yFor(Math.min(z.ceil, maxA)), yBot = yFor(Math.min(z.floor, maxA));
    const col = /^(P|R|D|TRA|TSA)/.test(z.class) ? '#e0453f'
      : /^(CTR|C|B|A)/.test(z.class) ? '#ef7d3b' : '#f2c14e';
    ctx.fillStyle = col; ctx.globalAlpha = 0.16;
    ctx.fillRect(x0, yTop, Math.max(2, x1 - x0), Math.max(2, yBot - yTop));
    ctx.globalAlpha = 1;
    // solid floor line — the bit that actually caps you
    ctx.strokeStyle = col; ctx.lineWidth = 1.8;
    ctx.beginPath(); ctx.moveTo(x0, yBot); ctx.lineTo(x1, yBot); ctx.stroke();
    if (x1 - x0 > 42) {
      ctx.fillStyle = col; ctx.textAlign = 'left'; ctx.textBaseline = 'bottom';
      ctx.fillText(`${z.class || 'A'} ${z.raw ? z.raw.floor.label : ''}`, x0 + 3, yBot - 2);
    }
  }

  // ── terrain ──
  ctx.beginPath();
  samples.forEach((s, i) => { const x = xFor(s.km), y = yFor(s.terrain || 0); i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); });
  ctx.lineTo(xFor(totalKm), padT + plotH); ctx.lineTo(xFor(0), padT + plotH); ctx.closePath();
  ctx.fillStyle = css('--terrain', 'rgba(92,72,54,0.6)'); ctx.fill();
  ctx.strokeStyle = 'rgba(170,140,105,0.95)'; ctx.lineWidth = 1.4;
  ctx.beginPath();
  samples.forEach((s, i) => { const x = xFor(s.km), y = yFor(s.terrain || 0); i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); });
  ctx.stroke();

  // ── turnpoint markers ──
  const wpts = opts.wpts || [];
  if (wpts.length > 1) {
    let acc = 0;
    for (let i = 0; i < wpts.length; i++) {
      if (i > 0) acc += haversineKmLocal(wpts[i - 1], wpts[i]);
      const x = xFor(acc);
      ctx.strokeStyle = 'rgba(94,194,255,.55)'; ctx.setLineDash([3, 3]); ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(x, padT); ctx.lineTo(x, padT + plotH); ctx.stroke(); ctx.setLineDash([]);
      ctx.fillStyle = '#f2c14e'; ctx.textAlign = 'center'; ctx.textBaseline = 'top';
      ctx.fillText(i === 0 ? 'S' : (i === wpts.length - 1 ? 'G' : String(i)), x, padT + 1);
    }
  }

  // ── wind vector per leg (arrow points downwind) ──
  const winds = opts.winds || [];
  if (winds.length) {
    const legOf = new Map();
    samples.forEach((s) => { if (!legOf.has(s.leg)) legOf.set(s.leg, []); legOf.get(s.leg).push(s); });
    for (const [legIdx, pts] of legOf) {
      const w = winds[legIdx];
      if (!w || w.spd == null) continue;
      const mid = pts[Math.floor(pts.length / 2)];
      const x = xFor(mid.km), y = padT + 16;
      ctx.save(); ctx.translate(x, y); ctx.rotate(((w.dir || 0) + 180) * Math.PI / 180);
      ctx.strokeStyle = '#eef3fb'; ctx.fillStyle = '#eef3fb'; ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.moveTo(0, 7); ctx.lineTo(0, -7); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0, -9); ctx.lineTo(-3.5, -3.5); ctx.lineTo(3.5, -3.5); ctx.closePath(); ctx.fill();
      ctx.restore();
      ctx.fillStyle = '#eef3fb'; ctx.textAlign = 'center'; ctx.textBaseline = 'top';
      ctx.fillText(`${Math.round(w.spd)}`, x, y + 10);
    }
  }

  // x-axis distance labels
  ctx.fillStyle = muted; ctx.textAlign = 'center'; ctx.textBaseline = 'top';
  for (let f = 0; f <= 1.0001; f += 0.25) {
    ctx.fillText(`${Math.round(totalKm * f)} km`, xFor(totalKm * f), padT + plotH + 4);
  }
}
function haversineKmLocal(a, b) {
  const R = 6371, r = Math.PI / 180;
  const dLat = (b.lat - a.lat) * r, dLon = (b.lon - a.lon) * r;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/** Dewpoint (°C) from temperature and relative humidity (Magnus). */
function dewpoint(t, rh) {
  if (t == null || rh == null || rh <= 0) return null;
  const a = 17.625, b = 243.04;
  const g = Math.log(rh / 100) + a * t / (b + t);
  return (b * g) / (a - g);
}

/**
 * A soaring sounding: environmental temperature and dewpoint against height,
 * with the dry adiabat lifted from the surface, and the thermal top (where the
 * adiabat meets the environment) and cloud base (LCL) marked. Reads left→warm.
 * @param hr       normalised point-forecast hour (t2m, td2m, levels[{z,t,rh}])
 * @param terrain  ground height, m MSL
 */
/**
 * Sample the sounding at an arbitrary altitude: temperature, dewpoint, wind and
 * whether we're inside an inversion or a shear layer. Powers the drag cursor.
 */
export function soundingAt(hr, terrain, zMSL) {
  const lin = (arr, key) => {
    const pts = arr.filter((p) => p[key] != null).sort((a, b) => a.z - b.z);
    if (!pts.length) return null;
    if (zMSL <= pts[0].z) return pts[0][key];
    for (let i = 1; i < pts.length; i++) {
      if (zMSL <= pts[i].z) {
        const t = (zMSL - pts[i - 1].z) / (pts[i].z - pts[i - 1].z || 1);
        return pts[i - 1][key] + (pts[i][key] - pts[i - 1][key]) * t;
      }
    }
    return pts[pts.length - 1][key];
  };
  const env = [{ z: terrain, t: hr.t2m, rh: null, spd: hr.wind10, dir: hr.windDir10 }];
  for (const lv of (hr.levels || [])) if (lv.z != null && lv.z >= terrain) env.push(lv);
  env.sort((a, b) => a.z - b.z);

  const t = lin(env, 't');
  const rh = lin(env, 'rh');
  const spd = lin(env, 'spd');
  const dir = lin(env, 'dir');
  const td = rh != null && t != null ? dewpoint(t, rh) : (zMSL <= terrain + 50 ? hr.td2m : null);

  // Inversion: environmental temperature rising with height across the layer.
  let inversion = false, shear = 0;
  for (let i = 1; i < env.length; i++) {
    const lo = env[i - 1], hi = env[i];
    if (zMSL < lo.z || zMSL > hi.z) continue;
    if (lo.t != null && hi.t != null && hi.t > lo.t + 0.1) inversion = true;
    if (lo.spd != null && hi.spd != null) {
      const dv = Math.abs((hi.spd || 0) - (lo.spd || 0));
      const dd = Math.abs(((hi.dir || 0) - (lo.dir || 0) + 540) % 360 - 180);
      const dz = Math.max(1, (hi.z - lo.z) / 1000);
      shear = (dv + dd * 0.35) / dz;      // km/h + weighted veer, per km
    }
  }
  return { t, td, spd, dir, inversion, shear };
}

export function drawSounding(canvas, hr, terrain, opts = {}) {
  const wrapW = canvas.parentElement ? canvas.parentElement.clientWidth - 12 : 0;
  const cssW = wrapW > 60 ? wrapW : (canvas.clientWidth || 320);
  const cssH = opts.height || 210;
  const ctx = setupCanvas(canvas, cssW, cssH);
  ctx.clearRect(0, 0, cssW, cssH);

  // Build the profile: surface point + pressure levels above the ground.
  const env = [];      // {z, t}
  const dew = [];      // {z, td}
  if (hr.t2m != null) env.push({ z: terrain, t: hr.t2m });
  if (hr.td2m != null) dew.push({ z: terrain, td: hr.td2m });
  for (const lv of (hr.levels || [])) {
    if (lv.z == null || lv.z < terrain) continue;
    if (lv.t != null) env.push({ z: lv.z, t: lv.t });
    const td = dewpoint(lv.t, lv.rh);
    if (td != null) dew.push({ z: lv.z, td });
  }
  if (env.length < 2) return;

  const topZ = Math.min(terrain + 6000, Math.max(...env.map((e) => e.z)));
  const zMin = terrain, zMax = Math.ceil(topZ / 500) * 500;

  // Temperature range from the visible portion, padded.
  let tMin = Infinity, tMax = -Infinity;
  for (const e of env) if (e.z <= zMax) { tMin = Math.min(tMin, e.t); tMax = Math.max(tMax, e.t); }
  for (const d of dew) if (d.z <= zMax) tMin = Math.min(tMin, d.td);
  // parcel end temp
  const parcelTop = hr.t2m - 9.8 * (zMax - terrain) / 1000;
  tMin = Math.min(tMin, parcelTop);
  tMin = Math.floor((tMin - 2) / 5) * 5; tMax = Math.ceil((tMax + 2) / 5) * 5;

  const padL = 34, padR = 8, padT = 8, padB = 18;
  const plotW = cssW - padL - padR, plotH = cssH - padT - padB;
  const xFor = (t) => padL + plotW * (t - tMin) / (tMax - tMin);
  const yFor = (z) => padT + plotH * (1 - (z - zMin) / (zMax - zMin));

  const muted = css('--muted', '#8a93a6');
  ctx.font = '9px system-ui, sans-serif';

  // gridlines
  ctx.strokeStyle = css('--grid', 'rgba(255,255,255,0.06)');
  ctx.fillStyle = muted; ctx.textBaseline = 'middle';
  // Round gridlines (every 1000 m from a round number), so labels read cleanly.
  for (let z = Math.ceil(zMin / 1000) * 1000; z <= zMax; z += 1000) {
    ctx.beginPath(); ctx.moveTo(padL, yFor(z)); ctx.lineTo(cssW - padR, yFor(z)); ctx.stroke();
    ctx.textAlign = 'right'; ctx.fillText(String(Math.round(altNum(z))), padL - 4, yFor(z));
  }
  ctx.textBaseline = 'top'; ctx.textAlign = 'center';
  // Enough room per label (~28 px) at phone width.
  const tStep = [5, 10, 20].find((st) => plotW / ((tMax - tMin) / st) >= 28) || 20;
  for (let t = Math.ceil(tMin / tStep) * tStep; t <= tMax; t += tStep) ctx.fillText(`${t}°`, xFor(t), padT + plotH + 4);

  const line = (pts, key, color, width, dash) => {
    ctx.setLineDash(dash || []); ctx.strokeStyle = color; ctx.lineWidth = width;
    ctx.beginPath();
    pts.forEach((p, i) => { const x = xFor(p[key]), y = yFor(p.z); i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); });
    ctx.stroke(); ctx.setLineDash([]);
  };

  // dry adiabat from the surface (the parcel a thermal follows)
  ctx.setLineDash([5, 4]); ctx.strokeStyle = 'rgba(245,193,78,.9)'; ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(xFor(hr.t2m), yFor(terrain));
  ctx.lineTo(xFor(parcelTop), yFor(zMax));
  ctx.stroke(); ctx.setLineDash([]);

  line(dew, 'td', '#3fa9f5', 2);          // dewpoint (blue)
  line(env, 't', '#e0453f', 2);           // environment temperature (red)

  // thermal top: where the dry adiabat crosses the environment curve
  const d = deriveHour(hr, terrain);
  if (d.thermalTop && d.thermalTop <= zMax) {
    const y = yFor(d.thermalTop);
    ctx.strokeStyle = 'rgba(124,193,67,.9)'; ctx.setLineDash([3, 3]); ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.moveTo(padL, y); ctx.lineTo(cssW - padR, y); ctx.stroke(); ctx.setLineDash([]);
    ctx.fillStyle = '#9fe06b'; ctx.textAlign = 'left'; ctx.textBaseline = 'bottom';
    ctx.fillText(`top ${Math.round(altNum(d.thermalTop))}`, padL + 3, y - 1);
  }
  if (d.cumulus && d.cloudBase && d.cloudBase <= zMax) {
    const y = yFor(d.cloudBase);
    ctx.fillStyle = '#dfe6f2'; ctx.textAlign = 'left'; ctx.textBaseline = 'top';
    ctx.fillText(`cu base ${Math.round(altNum(d.cloudBase))}`, padL + 3, y + 1);
  }

  // Draggable altitude cursor — the read-out lives in the DOM beside the canvas.
  if (opts.cursorZ != null) {
    const z = Math.max(zMin, Math.min(zMax, opts.cursorZ));
    const y = yFor(z);
    ctx.strokeStyle = '#f2c14e'; ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.moveTo(padL, y); ctx.lineTo(cssW - padR, y); ctx.stroke();
    ctx.fillStyle = '#f2c14e';
    ctx.beginPath(); ctx.arc(padL + 5, y, 3.5, 0, Math.PI * 2); ctx.fill();
  }

  // legend
  ctx.textBaseline = 'top'; ctx.textAlign = 'right';
  ctx.fillStyle = '#e0453f'; ctx.fillText('temp', cssW - padR, padT);
  ctx.fillStyle = '#3fa9f5'; ctx.fillText('dew', cssW - padR, padT + 11);

  // Geometry so the caller can turn a pointer y into an altitude.
  return { zMin, zMax, padT, plotH, cssH };
}

/**
 * Side-view of a suggested flight: x = time of day along the route, y = altitude.
 * Shows the working ceiling (climb-coloured) you can climb to at each position,
 * the cloud base, and the terrain underneath.
 * @param samples [{hour, terrain, top, base, climb}] in flight order
 */
export function drawRouteSection(canvas, samples, opts = {}) {
  const wrapW = canvas.parentElement ? canvas.parentElement.clientWidth - 4 : 0;
  const cssW = wrapW > 60 ? wrapW : (canvas.clientWidth || 320);
  const cssH = opts.height || 118;
  const ctx = setupCanvas(canvas, cssW, cssH);
  ctx.clearRect(0, 0, cssW, cssH);
  if (!samples || samples.length < 2) return;

  const padL = 34, padR = 6, padT = 8, padB = 16;
  const plotW = cssW - padL - padR, plotH = cssH - padT - padB;

  let minA = Infinity, maxA = 0;
  for (const s of samples) {
    minA = Math.min(minA, s.terrain ?? 0);
    maxA = Math.max(maxA, s.top ?? 0, s.base ?? 0);
  }
  minA = Math.floor(minA / 250) * 250;
  maxA = Math.ceil((maxA + 150) / 250) * 250;
  if (maxA <= minA) maxA = minA + 500;

  const xFor = (i) => padL + plotW * (samples.length === 1 ? 0.5 : i / (samples.length - 1));
  const yFor = (a) => padT + plotH * (1 - (a - minA) / (maxA - minA));

  // gridlines + altitude labels
  ctx.font = '9px system-ui, sans-serif'; ctx.textBaseline = 'middle';
  ctx.fillStyle = css('--muted', '#8a93a6');
  const step = (maxA - minA) > 3500 ? 1000 : 500;
  for (let a = minA; a <= maxA; a += step) {
    ctx.strokeStyle = css('--grid', 'rgba(255,255,255,0.06)');
    ctx.beginPath(); ctx.moveTo(padL, yFor(a)); ctx.lineTo(cssW - padR, yFor(a)); ctx.stroke();
    ctx.textAlign = 'right'; ctx.fillText(String(Math.round(altNum(a))), padL - 4, yFor(a));
  }

  // working-band columns (terrain → working top), climb-coloured
  const colW = plotW / (samples.length - 1);
  samples.forEach((s, i) => {
    if (s.top == null) return;
    const x = xFor(i);
    ctx.fillStyle = liftColor(s.climb || 0);
    ctx.globalAlpha = 0.85;
    ctx.fillRect(x - colW / 2, yFor(s.top), colW, yFor(s.terrain ?? minA) - yFor(s.top));
    ctx.globalAlpha = 1;
  });

  // cloud-base dashed line
  ctx.setLineDash([4, 3]); ctx.strokeStyle = 'rgba(230,235,245,0.6)'; ctx.lineWidth = 1;
  ctx.beginPath(); let started = false;
  samples.forEach((s, i) => {
    if (s.base == null) { started = false; return; }
    const x = xFor(i), y = yFor(s.base);
    if (!started) { ctx.moveTo(x, y); started = true; } else ctx.lineTo(x, y);
  });
  ctx.stroke(); ctx.setLineDash([]);

  // terrain profile
  ctx.beginPath();
  samples.forEach((s, i) => { const x = xFor(i), y = yFor(s.terrain ?? minA); i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); });
  ctx.lineTo(xFor(samples.length - 1), padT + plotH); ctx.lineTo(xFor(0), padT + plotH); ctx.closePath();
  ctx.fillStyle = css('--terrain', 'rgba(92,72,54,0.6)'); ctx.fill();

  // flight ceiling line (the height you can be at)
  ctx.beginPath(); started = false;
  samples.forEach((s, i) => {
    if (s.top == null) { started = false; return; }
    const x = xFor(i), y = yFor(s.top);
    if (!started) { ctx.moveTo(x, y); started = true; } else ctx.lineTo(x, y);
  });
  ctx.strokeStyle = css('--accent', '#5ec2ff'); ctx.lineWidth = 2; ctx.stroke();

  // hour labels
  ctx.fillStyle = css('--muted', '#8a93a6'); ctx.textAlign = 'center'; ctx.textBaseline = 'top';
  samples.forEach((s, i) => {
    if (i % Math.ceil(samples.length / 6) !== 0 && i !== samples.length - 1) return;
    ctx.fillText(`${String(s.hour).padStart(2, '0')}h`, xFor(i), padT + plotH + 3);
  });
}

/**
 * Draw the time-height thermal plot for one day.
 * @returns {{hourAtX:(px:number)=>number, cols:number}} hit-test helper.
 */
export function drawTimeHeight(canvas, day, terrain, opts = {}) {
  const hours = day.hours;
  // Measure the wrapper, not the canvas: setupCanvas pins style.width, so the
  // canvas's own clientWidth goes stale when the container resizes (phone).
  const wrapW = canvas.parentElement ? canvas.parentElement.clientWidth - 12 : 0;
  const cssW = wrapW > 40 ? wrapW : (canvas.clientWidth || opts.width || 340);
  const cssH = opts.height || 260;
  const ctx = setupCanvas(canvas, cssW, cssH);
  ctx.clearRect(0, 0, cssW, cssH);

  const padL = 42, padR = 8, padT = 10, padB = 22;
  const plotW = cssW - padL - padR;
  const plotH = cssH - padT - padB;

  // Vertical range: terrain → a little above the day's max top / cloud base.
  let maxTop = terrain + 500;
  const derived = hours.map((hr) => deriveHour(hr, terrain));
  for (const d of derived) {
    if (d.thermalTop) maxTop = Math.max(maxTop, d.thermalTop);
    if (d.cloudBase) maxTop = Math.max(maxTop, d.cloudBase);
  }
  maxTop = Math.ceil((maxTop + 200) / 250) * 250;
  const minAlt = Math.floor(terrain / 250) * 250;

  const yFor = (mMSL) => padT + plotH * (1 - (mMSL - minAlt) / (maxTop - minAlt));
  const colW = plotW / hours.length;
  const xFor = (i) => padL + i * colW;

  const textColor = css('--muted', '#8a93a6');
  const gridColor = css('--grid', 'rgba(255,255,255,0.06)');

  // Horizontal gridlines + altitude labels.
  ctx.font = '10px system-ui, sans-serif';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = textColor;
  const step = (maxTop - minAlt) > 4000 ? 1000 : 500;
  for (let a = minAlt; a <= maxTop; a += step) {
    const y = yFor(a);
    ctx.strokeStyle = gridColor;
    ctx.beginPath(); ctx.moveTo(padL, y); ctx.lineTo(cssW - padR, y); ctx.stroke();
    ctx.textAlign = 'right';
    ctx.fillText(String(Math.round(altNum(a))), padL - 5, y);
  }
  // Axis unit.
  ctx.save(); ctx.translate(11, padT + plotH / 2); ctx.rotate(-Math.PI / 2);
  ctx.textAlign = 'center'; ctx.fillText(altUnit() + ' MSL', 0, 0); ctx.restore();

  // Thermal columns.
  for (let i = 0; i < hours.length; i++) {
    const hr = hours[i], d = derived[i];
    const x = xFor(i);
    if (!d.workingTop || d.workingTop <= terrain) continue;

    // Sub-sample each column vertically so the colour follows lift falling off
    // with height (thermals weaken near the inversion → fade the top).
    const yBase = yFor(terrain);
    const yTopWork = yFor(d.workingTop);
    const bandH = yBase - yTopWork;
    const cells = Math.max(1, Math.round(bandH / 6));
    for (let c = 0; c < cells; c++) {
      const frac = c / cells;                 // 0 at ground → 1 at top
      // Lift is strongest in the lower-mid layer, tapers to ~0 at the top.
      const taper = Math.sin(Math.min(1, frac * 1.05) * Math.PI * 0.85);
      const net = d.climb * (0.55 + 0.45 * taper) * (1 - frac * 0.15);
      ctx.fillStyle = liftColor(net);
      const y0 = yBase - bandH * (c / cells);
      const y1 = yBase - bandH * ((c + 1) / cells);
      ctx.fillRect(x + 0.5, y1, colW - 1, (y0 - y1) + 0.6);
    }

  }

  // Cumulus: drawn from cloud base up to the thermal top, after the columns
  // so they sit on top and read clearly.
  // Cumulus only where thermals build them (daytime climb); low cloud without
  // thermals (night, stratus, fog) is a flat grey layer instead.
  const cus = [];
  for (let i = 0; i < hours.length; i++) {
    const d = derived[i], low = hours[i].cloudLow ?? 0;
    if (!d.cloudBase) continue;
    const yb = yFor(d.cloudBase);
    if (d.cumulus && d.climb >= 0.2) {
      const yt = yFor(Math.max(d.thermalTop || 0, d.cloudBase + 250));
      cus.push({ cx: xFor(i) + colW / 2, w: colW * 1.9, yb, yt: Math.max(padT + 16, yt) });
    } else if (low >= 40) {
      ctx.fillStyle = `rgba(170,178,192,${(0.35 + low / 200).toFixed(2)})`;
      ctx.fillRect(xFor(i), yb - 7, colW + 0.5, 7);
    }
  }
  drawClouds(ctx, cus);

  // Middle and high cloud: shaded strips along the top (they're above the
  // plotted heights) — darker = more of the sky covered.
  const strip = (row, key, label) => {
    const y0 = padT + row * 7;
    let any = false;
    for (let i = 0; i < hours.length; i++) {
      const c = hours[i][key] ?? 0;
      if (c < 10) continue;
      any = true;
      ctx.fillStyle = `rgba(200,208,222,${(0.25 + c / 140).toFixed(2)})`;
      ctx.fillRect(xFor(i), y0, colW + 0.5, 6);
    }
    if (any) {
      ctx.fillStyle = css('--muted', '#8a93a6'); ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
      ctx.font = '8px system-ui, sans-serif';
      ctx.fillText(label, padL - 4, y0 + 3);
      ctx.font = '10px system-ui, sans-serif';
    }
  };
  strip(0, 'cloudHigh', 'high cl');
  strip(1, 'cloudMid', 'mid cl');

  // Cloud-base line (dashed) across the day.
  ctx.setLineDash([5, 3]);
  ctx.strokeStyle = css('--cloudline', 'rgba(240,244,250,0.85)');
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  let started = false;
  for (let i = 0; i < hours.length; i++) {
    const d = derived[i];
    if (!d.cloudBase) { started = false; continue; }
    const x = xFor(i) + colW / 2, y = yFor(d.cloudBase);
    if (!started) { ctx.moveTo(x, y); started = true; } else ctx.lineTo(x, y);
  }
  ctx.stroke();
  ctx.setLineDash([]);

  // Terrain fill.
  const yG = yFor(terrain);
  ctx.fillStyle = css('--terrain', 'rgba(90,70,55,0.55)');
  ctx.fillRect(padL, yG, plotW, (padT + plotH) - yG);
  ctx.strokeStyle = 'rgba(160,130,100,0.8)';
  ctx.beginPath(); ctx.moveTo(padL, yG); ctx.lineTo(cssW - padR, yG); ctx.stroke();

  // Hour labels (every 3rd) + selected-hour highlight.
  ctx.fillStyle = textColor;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  for (let i = 0; i < hours.length; i++) {
    if (hours[i].hourOfDay % 3 !== 0) continue;
    ctx.fillText(String(hours[i].hourOfDay), xFor(i) + colW / 2, padT + plotH + 5);
  }
  if (opts.selectedIndex != null && opts.selectedIndex >= 0) {
    const x = xFor(opts.selectedIndex);
    ctx.strokeStyle = css('--accent', '#5ec2ff');
    ctx.lineWidth = 2;
    ctx.strokeRect(x + 0.5, padT, colW - 1, plotH);
  }

  return {
    cols: hours.length,
    hourAtX(px) {
      const i = Math.floor((px - padL) / colW);
      return Math.max(0, Math.min(hours.length - 1, i));
    },
  };
}

/**
 * Vertical wind profile (barbs) for one hour. Draws surface + pressure-level
 * winds up the height axis with a matching altitude scale.
 */
export function drawWindProfile(canvas, hr, terrain, opts = {}) {
  const wrapW = canvas.parentElement ? canvas.parentElement.clientWidth - 12 : 0;
  const cssW = wrapW > 30 ? wrapW : (canvas.clientWidth || 120);
  const cssH = opts.height || 260;
  const ctx = setupCanvas(canvas, cssW, cssH);
  ctx.clearRect(0, 0, cssW, cssH);

  const padT = 10, padB = 22, padR = 6, padL = 6;
  const plotH = cssH - padT - padB;
  const cx = cssW / 2;

  // Build a list of {z, spd, dir} surface→up, capped to the working range.
  const d = deriveHour(hr, terrain);
  const top = Math.max(terrain + 1000, d.thermalTop || 0, d.cloudBase || 0) + 400;
  const pts = [];
  if (hr.wind10 != null) pts.push({ z: terrain + 10, spd: hr.wind10, dir: hr.windDir10 });
  for (const lv of hr.levels) {
    if (lv.z >= terrain && lv.z <= top && lv.spd != null) {
      pts.push({ z: lv.z, spd: lv.spd, dir: lv.dir });
    }
  }
  const minAlt = Math.floor(terrain / 250) * 250;
  const maxAlt = Math.ceil(top / 250) * 250;
  const yFor = (m) => padT + plotH * (1 - (m - minAlt) / (maxAlt - minAlt));

  // Spine.
  ctx.strokeStyle = css('--grid', 'rgba(255,255,255,0.08)');
  ctx.beginPath(); ctx.moveTo(cx, padT); ctx.lineTo(cx, padT + plotH); ctx.stroke();

  for (const p of pts) {
    drawBarb(ctx, cx, yFor(p.z), p.spd, p.dir);
  }

  ctx.fillStyle = css('--muted', '#8a93a6');
  ctx.font = '10px system-ui, sans-serif';
  ctx.textAlign = 'center'; ctx.textBaseline = 'top';
  ctx.fillText('wind', cx, padT + plotH + 5);
}

/**
 * Draw a single wind barb centred at (x,y). Speed in km/h; converted to knots
 * for standard barb feathering. `dir` is the direction the wind comes FROM.
 */
function drawBarb(ctx, x, y, spdKmh, dir) {
  const kt = spdKmh * 0.539957;
  ctx.save();
  ctx.translate(x, y);
  // Point the shaft toward where the wind comes from (meteorological).
  ctx.rotate((dir ?? 0) * Math.PI / 180);
  ctx.strokeStyle = '#cdd6e6';
  ctx.lineWidth = 1.4;
  const L = 16;
  ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, -L); ctx.stroke();

  if (kt < 2) { // calm circle
    ctx.beginPath(); ctx.arc(0, 0, 3, 0, Math.PI * 2); ctx.stroke();
    ctx.restore(); return;
  }
  // Feather from the far end downward.
  let rem = Math.round(kt / 5) * 5;
  let yy = -L;
  const stepGap = 3.2;
  while (rem >= 50) { // pennant
    ctx.beginPath(); ctx.moveTo(0, yy); ctx.lineTo(6, yy + 2.5); ctx.lineTo(0, yy + 5); ctx.closePath();
    ctx.fillStyle = '#cdd6e6'; ctx.fill();
    rem -= 50; yy += 6;
  }
  while (rem >= 10) { // full barb
    ctx.beginPath(); ctx.moveTo(0, yy); ctx.lineTo(6, yy - 2.5); ctx.stroke();
    rem -= 10; yy += stepGap;
  }
  if (rem >= 5) { // half barb
    ctx.beginPath(); ctx.moveTo(0, yy + stepGap * 0.5); ctx.lineTo(3, yy + stepGap * 0.5 - 1.5); ctx.stroke();
  }
  ctx.restore();
}
