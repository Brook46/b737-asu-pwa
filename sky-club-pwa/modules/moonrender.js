// moonrender.js — a photographic Moon: NASA's own surface colour and crater heights,
// lit from the true direction of the Sun. Plain 2-D canvas, per pixel (no WebGL).
//
// Maps (NASA SVS "CGI Moon Kit", public domain, Lunar Reconnaissance Orbiter):
//   icons/textures/moon_2k.jpg      surface colour, 2048×1024
//   icons/textures/moon_relief.jpg  2048×3072 grey, three panels stacked:
//                                   slope east, slope north, height
//                                   (built from the 5760×2880 16-bit elevation map)
//
// What makes it read as the real thing:
//   • RELIEF: every pixel's surface leans the way the crater walls lean, so craters
//     stand out along the day/night line.
//   • CAST SHADOWS: near that line, where the Sun is low, mountains and crater rims
//     throw real shadows (marched through the height map).
//   • MOON LIGHT, not plaster light: Lommel–Seeliger, so a Full Moon is bright right
//     to its edge instead of darkening like a painted ball.
//   • EARTHSHINE: the night side is faintly lit by the Earth, most when the Moon is
//     a thin crescent (because then the Earth in its sky is full).
//   • LIBRATION: the slight nod and wobble of the face over a month.

const DEG = Math.PI / 180;
const MOON_R = 1737400;             // metres
const TW = 2048, TH = 1024;
const SLOPE_K = 220;                // how the slope panels were encoded
const H_MIN = -9200, H_SPAN = 20000; // how the height panel was encoded
const RELIEF = 1.35;                // a little stronger than life, so it reads on a phone

let maps = null, loading = null;
const waiting = new Set();

function pixelsOf(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const c = document.createElement('canvas');
      c.width = img.width; c.height = img.height;
      const x = c.getContext('2d', { willReadFrequently: true });
      x.drawImage(img, 0, 0);
      const data = x.getImageData(0, 0, img.width, img.height).data;
      c.width = c.height = 1; // give the memory back at once (iOS counts canvases)
      resolve({ w: img.width, h: img.height, data });
    };
    img.onerror = reject;
    img.src = src;
  });
}

export const moonMapsReady = () => !!maps;

/** Loads the maps once. `then` runs when they are ready (at once if they are). */
export function whenMoonReady(then) {
  if (maps) { then(); return; }
  waiting.add(then);
  if (loading) return;
  loading = Promise.all([pixelsOf('icons/textures/moon_2k.jpg'), pixelsOf('icons/textures/moon_relief.jpg')])
    .then(([col, rel]) => {
      const n = TW * TH;
      const se = new Uint8Array(n), sn = new Uint8Array(n), ht = new Uint8Array(n);
      for (let i = 0; i < n; i++) { se[i] = rel.data[i * 4]; sn[i] = rel.data[(n + i) * 4]; ht[i] = rel.data[(2 * n + i) * 4]; }
      maps = { col: col.data, se, sn, ht };
      const run = [...waiting]; waiting.clear();
      run.forEach((f) => f());
    })
    .catch(() => { loading = null; }); // offline on first use: try again next time
}

// ---- per-size geometry: which bit of the Moon each pixel shows -----------------
// Rebuilt only when the size or the libration changes; the light changes freely.
const tables = new Map();

function buildTable(size, elat, elon) {
  const n = size * size, R = size / 2 - 0.5;
  const t = {
    size, R,
    cover: new Float32Array(n), sz: new Float32Array(n), sx: new Float32Array(n), sy: new Float32Array(n),
    nx: new Float32Array(n), ny: new Float32Array(n), nz: new Float32Array(n),
    h: new Float32Array(n), r: new Float32Array(n), g: new Float32Array(n), b: new Float32Array(n),
    inside: [],
  };
  const b0 = elat * DEG, l0 = elon * DEG;
  // The view's own axes, in Moon coordinates (x east, y north, z toward lon 0).
  const F = [Math.cos(b0) * Math.sin(l0), Math.sin(b0), Math.cos(b0) * Math.cos(l0)];
  const U = [-Math.sin(b0) * Math.sin(l0), Math.cos(b0), -Math.sin(b0) * Math.cos(l0)];
  const Rt = [Math.cos(l0), 0, -Math.sin(l0)];
  const { col, se, sn, ht } = maps;
  for (let j = 0; j < size; j++) {
    for (let i = 0; i < size; i++) {
      let x = (i + 0.5 - size / 2) / R, y = (size / 2 - (j + 0.5)) / R;
      const d = Math.hypot(x, y);
      const cov = Math.max(0, Math.min(1, (1 - d) * R + 0.5));
      if (cov <= 0) continue;
      if (d > 0.9995) { x *= 0.9995 / d; y *= 0.9995 / d; }
      const z = Math.sqrt(Math.max(0, 1 - x * x - y * y));
      const k = j * size + i;
      const px = x * Rt[0] + y * U[0] + z * F[0];
      const py = x * Rt[1] + y * U[1] + z * F[1];
      const pz = x * Rt[2] + y * U[2] + z * F[2];
      const lat = Math.asin(Math.max(-1, Math.min(1, py))), lon = Math.atan2(px, pz);
      // Bilinear sample, wrapping round in longitude.
      const fu = (lon / (2 * Math.PI) + 0.5) * TW - 0.5;
      const fv = Math.max(0, Math.min(TH - 1.001, (0.5 - lat / Math.PI) * TH - 0.5));
      const iu = Math.floor(fu), tx = fu - iu, iv = fv | 0, ty = fv - iv;
      const ua = (iu + TW) % TW, ub = (ua + 1) % TW;
      const a = iv * TW + ua, bb = iv * TW + ub, c = a + TW, e = bb + TW;
      const w0 = (1 - tx) * (1 - ty), w1 = tx * (1 - ty), w2 = (1 - tx) * ty, w3 = tx * ty;
      const mix = (m) => m[a] * w0 + m[bb] * w1 + m[c] * w2 + m[e] * w3;
      // A little more contrast than the map, so the dark seas read clearly.
      t.r[k] = Math.max(0, (col[a * 4] * w0 + col[bb * 4] * w1 + col[c * 4] * w2 + col[e * 4] * w3 - 128) * 1.16 + 120);
      t.g[k] = Math.max(0, (col[a * 4 + 1] * w0 + col[bb * 4 + 1] * w1 + col[c * 4 + 1] * w2 + col[e * 4 + 1] * w3 - 128) * 1.16 + 119);
      t.b[k] = Math.max(0, (col[a * 4 + 2] * w0 + col[bb * 4 + 2] * w1 + col[c * 4 + 2] * w2 + col[e * 4 + 2] * w3 - 128) * 1.16 + 117);
      const sEast = ((mix(se) - 128) / SLOPE_K) * RELIEF, sNorth = ((mix(sn) - 128) / SLOPE_K) * RELIEF;
      // Lean the surface normal down-slope, in Moon coordinates.
      const ex = Math.cos(lon), ez = -Math.sin(lon);
      const qx = -Math.sin(lat) * Math.sin(lon), qy = Math.cos(lat), qz = -Math.sin(lat) * Math.cos(lon);
      let mx = px - sEast * ex - sNorth * qx;
      let my = py - sNorth * qy;
      let mz = pz - sEast * ez - sNorth * qz;
      const ml = Math.hypot(mx, my, mz);
      mx /= ml; my /= ml; mz /= ml;
      // Right at the rim we look along the ground, where leaning normals can turn
      // away from us and leave black speckles: ease back to the smooth sphere there.
      let w = (z - 0.06) / 0.34;
      w = w < 0 ? 0 : w > 1 ? 1 : w * w * (3 - 2 * w);
      const vx = x * (1 - w) + (mx * Rt[0] + my * Rt[1] + mz * Rt[2]) * w;
      const vy = y * (1 - w) + (mx * U[0] + my * U[1] + mz * U[2]) * w;
      const vz = z * (1 - w) + (mx * F[0] + my * F[1] + mz * F[2]) * w;
      const vl = Math.hypot(vx, vy, vz) || 1;
      t.nx[k] = vx / vl; t.ny[k] = vy / vl; t.nz[k] = vz / vl;
      t.sx[k] = x; t.sy[k] = y; t.sz[k] = z;
      t.h[k] = H_MIN + (mix(ht) / 255) * H_SPAN;
      t.cover[k] = cov;
      t.inside.push(k);
    }
  }
  t.inside = Uint32Array.from(t.inside);
  return t;
}

function tableFor(size, elat, elon) {
  // Libration to the nearest 0.4°: finer than the eye, coarse enough to reuse.
  const qa = Math.round(elat / 0.4) * 0.4, qo = Math.round(elon / 0.4) * 0.4;
  const key = `${size}|${qa.toFixed(1)}|${qo.toFixed(1)}`;
  let t = tables.get(key);
  if (t) { tables.delete(key); tables.set(key, t); return t; }
  t = buildTable(size, qa, qo);
  tables.set(key, t);
  while (tables.size > 3) tables.delete(tables.keys().next().value);
  return t;
}

// ---- light ------------------------------------------------------------------
// Like film: the brightest rays are eased in rather than clipped to flat white.
const shoulder = (v) => (v > 178 ? 178 + 74 * (1 - Math.exp((178 - v) / 92)) : v);
const buffers = new Map();

/**
 * Paints the Moon into a square canvas (its width is the size in pixels).
 *   phaseDeg  0 = New, 90 = First Quarter, 180 = Full, 270 = Last Quarter
 *   libration { elat, elon } in degrees, optional
 * Returns false until the maps have loaded.
 */
export function renderMoon(canvas, phaseDeg, libration = null) {
  if (!maps) return false;
  const size = Math.max(16, canvas.width | 0);
  if (canvas.height !== size) canvas.height = size;
  const t = tableFor(size, libration?.elat || 0, libration?.elon || 0);
  const ctx = canvas.getContext('2d');
  let image = buffers.get(size);
  if (!image) {
    image = ctx.createImageData(size, size);
    buffers.set(size, image);
    while (buffers.size > 3) buffers.delete(buffers.keys().next().value);
  }
  const out = image.data;
  out.fill(0);
  const p = phaseDeg * DEG;
  const Lx = Math.sin(p), Lz = -Math.cos(p);           // toward the Sun, in view space
  const earthLit = (1 + Math.cos(p)) / 2;              // how full the Earth is, seen from the Moon
  const dir = Lx >= 0 ? 1 : -1;
  const stride = Math.max(1, Math.round(t.R / 260));
  const mPerPx = MOON_R / t.R;
  const { inside, cover, sx, sz, nx, ny, nz, h, r, g, b } = t;
  for (let q = 0; q < inside.length; q++) {
    const k = inside[q];
    const flat = sx[k] * Lx + sz[k] * Lz;              // Sun height on the smooth sphere
    let light = 0;
    if (flat > -0.05) {
      const mu0 = nx[k] * Lx + nz[k] * Lz;
      if (mu0 > 0) {
        const mu = nz[k] > 0.04 ? nz[k] : 0.04;
        light = 0.74 * Math.min(1.35, (2 * mu0) / (mu0 + mu)) + 0.3 * mu0;
        let tt = (flat + 0.035) / 0.075;               // the soft edge of day
        tt = tt < 0 ? 0 : tt > 1 ? 1 : tt;
        light *= tt * tt * (3 - 2 * tt);
        if (flat < 0.3) {                              // low Sun: look toward it for higher ground
          const tanE = Math.max(0, flat) / Math.sqrt(1 - flat * flat);
          const row = k - (k % size), col = k % size;
          let seen = 1;
          for (let s = 1; s <= 16; s++) {
            const c2 = col + dir * s * stride;
            if (c2 < 0 || c2 >= size) break;
            const k2 = row + c2;
            if (cover[k2] <= 0) break;
            const dist = (s * stride * mPerPx) / Math.max(0.3, sz[k]);
            const ray = h[k] + dist * tanE + (dist * dist) / (2 * MOON_R);
            const over = h[k2] - ray;
            if (over > 40) { const v = 1 - (over - 40) / 260; if (v < seen) seen = v < 0 ? 0 : v; if (!seen) break; }
          }
          light *= 0.06 + 0.94 * seen;
        }
      }
    }
    // The night side is never lost in the black: even a New Moon shows its seas.
    const shine = 0.05 + 0.1 * earthLit * (0.35 + 0.65 * sz[k]);
    const lit = light * 1.24;
    const o = k * 4;
    out[o] = shoulder(r[k] * (lit + shine * 0.82));
    out[o + 1] = shoulder(g[k] * (lit + shine * 0.95));
    out[o + 2] = shoulder(b[k] * (lit * 0.985 + shine * 1.28));
    out[o + 3] = 255 * cover[k];
  }
  ctx.putImageData(image, 0, 0);
  return true;
}
