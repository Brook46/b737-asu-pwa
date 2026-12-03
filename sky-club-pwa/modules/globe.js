// globe.js — real textured spheres on a plain 2-D canvas (no WebGL).
//
// Each output pixel inside the disc is a point on the sphere's visible
// hemisphere. Its surface normal is rotated into the body's own frame (north
// pole = +y) to get a latitude/longitude, which picks a texel from the
// equirectangular texture; the same normal dotted with the Sun's direction
// lights it. So a planet shows a real day side and night side, a real soft
// terminator, crescent phases when the Sun is behind it, and its real axial
// tilt — the things that make a sphere read as a world rather than a sticker.
//
// Cost: the asin/atan2 per pixel only depend on the sphere's ORIENTATION, not
// its spin (spin about the pole is a pure longitude offset), so they live in
// tables rebuilt only when the orientation changes. A frame is then a table
// lookup, a texel fetch and a few multiplies per pixel.

const texCache = new Map();
// Solar palette, dark → bright (r,g,b triples).
const SUN_PAL = [140, 38, 6, 214, 78, 14, 248, 128, 28, 255, 172, 58, 255, 214, 120, 255, 240, 196];

/** Loads an equirectangular texture into readable pixels (cached per URL). */
export function loadTexture(src) {
  if (texCache.has(src)) return texCache.get(src);
  const tex = { src, ready: false, w: 0, h: 0, data: null };
  texCache.set(src, tex);
  const img = new Image();
  img.onload = () => {
    const c = document.createElement('canvas');
    c.width = img.width; c.height = img.height;
    const x = c.getContext('2d', { willReadFrequently: true });
    x.drawImage(img, 0, 0);
    tex.data = x.getImageData(0, 0, img.width, img.height).data;
    tex.w = img.width; tex.h = img.height;
    tex.ready = true;
  };
  img.src = src;
  return tex;
}

// Seamless (horizontally tileable) fractal value noise, 0..1 — clouds for
// Earth, granulation for the Sun. Deterministic, generated once.
export function makeNoiseMap(w, h, seed, octaves = 5, base = 8) {
  let s = seed >>> 0;
  const rnd = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
  const out = new Float32Array(w * h);
  let amp = 1, total = 0;
  for (let o = 0; o < octaves; o++) {
    const gw = base << o, gh = Math.max(2, (base << o) >> 1);
    const grid = new Float32Array(gw * (gh + 1));
    for (let i = 0; i < grid.length; i++) grid[i] = rnd();
    for (let y = 0; y < h; y++) {
      const fy = (y / h) * gh, y0 = Math.floor(fy), ty = fy - y0;
      const sy = ty * ty * (3 - 2 * ty);
      for (let x = 0; x < w; x++) {
        const fx = (x / w) * gw, x0 = Math.floor(fx), tx = fx - x0;
        const sx = tx * tx * (3 - 2 * tx);
        const x1 = (x0 + 1) % gw;
        const a = grid[y0 * gw + x0], b = grid[y0 * gw + x1];
        const c = grid[(y0 + 1) * gw + x0], d = grid[(y0 + 1) * gw + x1];
        out[y * w + x] += amp * ((a + (b - a) * sx) * (1 - sy) + (c + (d - c) * sx) * sy);
      }
    }
    total += amp;
    amp *= 0.5;
  }
  for (let i = 0; i < out.length; i++) out[i] /= total;
  return { w, h, v: out };
}

export class Globe {
  constructor(size) {
    this.canvas = document.createElement('canvas');
    this.ctx = this.canvas.getContext('2d');
    this.size = 0;
    this.orientKey = '';
    this.resize(size);
  }

  resize(size) {
    size = Math.max(4, Math.round(size));
    this.configure(size, size, -1, 1, 2 / size);
  }

  /**
   * A window onto the sphere: w×h pixels, whose top-left corner is the point
   * (x0, y0) of the unit disc (y up) and whose pixels are `step` apart. A close-up
   * renders only the part of the globe that is on screen, at screen resolution,
   * instead of the whole sphere into a small square that then gets stretched.
   */
  configure(w, h, x0, y0, step) {
    w = Math.max(4, Math.round(w)); h = Math.max(4, Math.round(h));
    const key = [w, h, x0.toFixed(5), y0.toFixed(5), step.toFixed(7)].join(',');
    if (key === this.winKey) return;
    this.winKey = key;
    this.size = w; // kept for callers that read it
    this.w = w; this.h = h; this.pxPerR = 1 / step;
    this.canvas.width = w; this.canvas.height = h;
    this.image = this.ctx.createImageData(w, h);
    const n = w * h, pr = 1 / step; // pr = pixels per unit radius
    this.nx = new Float32Array(n); this.ny = new Float32Array(n); this.nz = new Float32Array(n);
    this.cover = new Float32Array(n); // edge antialiasing
    this.inside = [];
    for (let j = 0; j < h; j++) {
      for (let i = 0; i < w; i++) {
        const x = x0 + (i + 0.5) * step, y = y0 - (j + 0.5) * step;
        const d = Math.sqrt(x * x + y * y);
        const cov = Math.max(0, Math.min(1, (1 - d) * pr + 0.5));
        const k = j * w + i;
        this.cover[k] = cov;
        if (cov <= 0) continue;
        const dd = Math.min(1, d);
        const z = Math.sqrt(Math.max(0, 1 - dd * dd));
        const s = d > 1 ? 1 / d : 1;
        this.nx[k] = x * s; this.ny[k] = y * s; this.nz[k] = z;
        this.inside.push(k);
      }
    }
    this.inside = Uint32Array.from(this.inside);
    this.uTab = new Float32Array(n);
    this.vTab = new Float32Array(n);
    this.orientKey = '';
  }

  /**
   * Orientation: the body's own axes (ex, ey = north pole, ez) expressed in
   * VIEW space (x right, y up, z toward the viewer). Rebuilds the lat/lon
   * tables only when it actually changed.
   */
  setOrientation(ex, ey, ez) {
    const key = [...ex, ...ey, ...ez].map((v) => v.toFixed(4)).join(',');
    this.pole = [ey[0], ey[1], ey[2]];
    if (key === this.orientKey) return;
    this.orientKey = key;
    const { nx, ny, nz, uTab, vTab, inside } = this;
    const TWO_PI = Math.PI * 2;
    for (let q = 0; q < inside.length; q++) {
      const k = inside[q];
      const x = nx[k], y = ny[k], z = nz[k];
      const bx = x * ex[0] + y * ex[1] + z * ex[2];
      const by = x * ey[0] + y * ey[1] + z * ey[2];
      const bz = x * ez[0] + y * ez[1] + z * ez[2];
      uTab[k] = Math.atan2(bx, bz) / TWO_PI + 0.5;
      vTab[k] = 0.5 - Math.asin(Math.max(-1, Math.min(1, by))) / Math.PI;
    }
  }

  /**
   * Paints the sphere. opts:
   *   tex          loaded texture (loadTexture)
   *   spin         rotation about the pole, in turns (0..1)
   *   light        unit vector to the Sun in view space, or null = self-luminous
   *   ambient      night-side floor, 0..1
   *   limb         limb darkening strength 0..1 (gas giants, the Sun)
   *   wash         [r,g,b,a] tint toward a colour (Venus's cloud deck)
   *   atmo         [r,g,b,strength] rim glow of an atmosphere
   *   clouds       { map, turns, alpha } Earth's cloud layer
   *   ocean        true → specular sun glint on water
   *   boil         { map, t } Sun granulation shimmer
   */
  render(o) {
    const relief = o.relief && o.relief.ready ? o.relief : null;
    const rocky = o.rocky || !!relief;
    const ringShadow = o.ringShadow;
    const night = o.night; // [r,g,b] share of the daytime colour still seen at night
    const pole = this.pole || [0, 1, 0];
    const tex = o.tex;
    if (!tex || !tex.ready) return false;
    const { nx, ny, nz, uTab, vTab, cover, inside } = this;
    const px = this.image.data;
    px.fill(0);
    const tw = tex.w, th = tex.h, td = tex.data;
    const spin = o.spin || 0;
    const L = o.light;
    const amb = o.ambient ?? 0.04;
    const limb = o.limb || 0;
    const wash = o.wash;
    const atmo = o.atmo;
    const clouds = o.clouds;
    const boil = o.boil;
    const smooth = !!o.smooth;
    const lift = o.oceanLift;
    // Half-vector for the ocean glint (viewer is +z).
    let hx = 0, hy = 0, hz = 1;
    if (L && o.ocean) {
      hx = L[0]; hy = L[1]; hz = L[2] + 1;
      const hn = Math.hypot(hx, hy, hz) || 1;
      hx /= hn; hy /= hn; hz /= hn;
    }
    for (let q = 0; q < inside.length; q++) {
      const k = inside[q];
      let u = uTab[k] + spin;
      u -= Math.floor(u);
      const v = vTab[k];
      let r, g, b;
      if (smooth) {
        // Bilinear: blend the four nearest texels, so magnifying never shows blocks.
        const fx = u * tw - 0.5, fy = Math.max(0, Math.min(th - 1.001, v * th - 0.5));
        const ix = Math.floor(fx), tx = fx - ix, iy = fy | 0, ty = fy - iy;
        const xa = ((ix % tw) + tw) % tw, xb = (xa + 1) % tw;
        const i00 = (iy * tw + xa) * 4, i10 = (iy * tw + xb) * 4;
        const i01 = ((iy + 1) * tw + xa) * 4, i11 = ((iy + 1) * tw + xb) * 4;
        const w00 = (1 - tx) * (1 - ty), w10 = tx * (1 - ty), w01 = (1 - tx) * ty, w11 = tx * ty;
        r = td[i00] * w00 + td[i10] * w10 + td[i01] * w01 + td[i11] * w11;
        g = td[i00 + 1] * w00 + td[i10 + 1] * w10 + td[i01 + 1] * w01 + td[i11 + 1] * w11;
        b = td[i00 + 2] * w00 + td[i10 + 2] * w10 + td[i01 + 2] * w01 + td[i11 + 2] * w11;
      } else {
        const ti = ((Math.min(th - 1, (v * th) | 0) * tw) + ((u * tw) | 0)) * 4;
        r = td[ti]; g = td[ti + 1]; b = td[ti + 2];
      }
      const z = nz[k];

      const td0r = r, td0g = g, td0b = b;
      if (wash) {
        r += (wash[0] - r) * wash[3]; g += (wash[1] - g) * wash[3]; b += (wash[2] - b) * wash[3];
      }
      let water = 0;
      if (o.ocean) water = b > r * 1.15 && b > g * 0.95 ? 1 : 0;
      // Deep ocean in some maps is nearly black; lift it to a real ocean blue.
      if (lift && water) { r += lift[0]; g += lift[1]; b += lift[2]; }
      if (clouds) {
        let cu = u + clouds.turns; cu -= Math.floor(cu);
        const m = clouds.map;
        const c = m.v[Math.min(m.h - 1, (v * m.h) | 0) * m.w + ((cu * m.w) | 0)];
        // Patchy, soft cloud: most of the surface stays clear. (At the old setting,
        // about a fifth of the surface was milky white, and the sunlit side looked
        // washed out, as if you could see through it.)
        const a = Math.max(0, Math.min(1, (c - 0.55) * 3)) * clouds.alpha * 0.7;
        r += (238 - r) * a; g += (242 - g) * a; b += (248 - b) * a;
        water *= 1 - a;
      }

      let shade;
      if (L) {
        const lam = nx[k] * L[0] + ny[k] * L[1] + z * L[2];
        // Soft terminator: the Sun is a disc, not a point, and air scatters.
        let tt = (lam + (rocky ? 0.035 : 0.08)) / (rocky ? 0.09 : 0.3);
        tt = tt < 0 ? 0 : tt > 1 ? 1 : tt * tt * (3 - 2 * tt);
        if (rocky) {
          // Bare rock and dust (Lommel–Seeliger, as on the Moon), with the ground
          // leaning the way its mountains and craters do where we know their shape.
          let mu0 = lam, seen = 1;
          if (relief && tt > 0) {
            const a = nx[k], b2 = ny[k];
            const ex = pole[1] * z - pole[2] * b2, ey = pole[2] * a - pole[0] * z, ez = pole[0] * b2 - pole[1] * a;
            const el = Math.hypot(ex, ey, ez) || 1;
            const eL = (ex * L[0] + ey * L[1] + ez * L[2]) / el;
            const nL = ((b2 * ez - z * ey) * L[0] + (z * ex - a * ez) * L[1] + (a * ey - b2 * ex) * L[2]) / el;
            const rw = relief.w, rh = relief.h;
            const ri = Math.min(rh - 1, (v * rh) | 0) * rw + Math.min(rw - 1, (u * rw) | 0);
            let ease = (z - 0.06) / 0.34;
            ease = ease < 0 ? 0 : ease > 1 ? 1 : ease;
            const f = (relief.strength * ease) / relief.slopeK;
            const se = (relief.se[ri] - 128) * f, sn = (relief.sn[ri] - 128) * f;
            mu0 = (lam - se * eL - sn * nL) / Math.sqrt(1 + se * se + sn * sn);
            const lh = Math.hypot(L[0], L[1]);
            if (lam < 0.3 && lam > -0.03 && lh > 0.05) {
              // Low Sun: look toward it for higher ground that would cast a shadow.
              const W = this.w, H = this.h, col = k % W, row = (k - col) / W;
              const stride = Math.max(1, Math.round(this.pxPerR / 240));
              const dx = L[0] / lh, dy = -L[1] / lh, mPerPx = relief.radius / this.pxPerR;
              const unit = relief.hSpan / 255, tanE = Math.max(0, lam) / Math.sqrt(1 - Math.min(0.9, lam * lam));
              const h0 = relief.ht[ri] * unit;
              for (let q2 = 1; q2 <= 12; q2++) {
                const c2 = col + Math.round(dx * q2 * stride), r2 = row + Math.round(dy * q2 * stride);
                if (c2 < 0 || r2 < 0 || c2 >= W || r2 >= H) break;
                const k2 = r2 * W + c2;
                if (cover[k2] <= 0) break;
                let u2 = uTab[k2] + spin; u2 -= Math.floor(u2);
                const h2 = relief.ht[Math.min(rh - 1, (vTab[k2] * rh) | 0) * rw + Math.min(rw - 1, (u2 * rw) | 0)] * unit;
                const dist = (q2 * stride * mPerPx) / Math.max(0.3, z);
                const over = h2 - (h0 + dist * tanE + (dist * dist) / (2 * relief.radius));
                if (over > 250) { const vis = 1 - (over - 250) / 900; if (vis < seen) seen = vis < 0 ? 0 : vis; if (!seen) break; }
              }
              seen = 0.18 + 0.82 * seen;
            }
          }
          const mu = z > 0.04 ? z : 0.04;
          const l = mu0 > 0 ? 0.7 * Math.min(1.35, (2 * mu0) / (mu0 + mu)) + 0.34 * mu0 : 0;
          shade = amb + (o.gain || 1.12) * l * tt * seen;
        } else {
          shade = amb + (1 - amb) * tt * (0.35 + 0.65 * (lam > 0 ? lam : 0));
        }
        if (ringShadow && lam > 0) {
          // Does the ray from this point to the Sun pass through the rings?
          const P = ringShadow.pole, lp = L[0] * P[0] + L[1] * P[1] + L[2] * P[2];
          if (Math.abs(lp) > 1e-4) {
            const s2 = -(nx[k] * P[0] + ny[k] * P[1] + z * P[2]) / lp;
            if (s2 > 0) {
              const r = Math.hypot(nx[k] + s2 * L[0], ny[k] + s2 * L[1], z + s2 * L[2]);
              const q3 = ((r - ringShadow.inner) / (ringShadow.outer - ringShadow.inner)) * (ringShadow.alpha.length - 1);
              if (q3 >= 0 && q3 < ringShadow.alpha.length) shade *= 1 - 0.78 * (ringShadow.alpha[q3 | 0] / 255);
            }
          }
        }
        if (water && lam > 0) {
          const sp = nx[k] * hx + ny[k] * hy + z * hz;
          if (sp > 0.9) {
            const g2 = Math.pow(sp, 60) * 180 * tt;
            r += g2; g += g2; b += g2 * 0.95;
          }
        }
        if (atmo) {
          const rim = (1 - z) * (1 - z) * atmo[3] * Math.max(0, Math.min(1, lam + 0.35));
          r = r * shade + atmo[0] * rim; g = g * shade + atmo[1] * rim; b = b * shade + atmo[2] * rim;
          shade = 1;
        }
      } else {
        shade = 1;
      }
      if (limb) shade *= 1 - limb + limb * Math.sqrt(z);
      if (boil) {
        // The Sun: brightness mapped onto a real solar palette (deep orange →
        // yellow → near-white). The raw texture's own hues included greens.
        // Contrast squeezed: the texture's big bright blotches read as cheese.
        const l = 0.34 + ((r + g + b) / 765) * 0.5;
        const pr = SUN_PAL, pi = Math.min(SUN_PAL.length / 3 - 2, Math.max(0, l * (SUN_PAL.length / 3 - 1)));
        const i0 = Math.floor(pi), f = pi - i0;
        r = pr[i0 * 3] + (pr[i0 * 3 + 3] - pr[i0 * 3]) * f;
        g = pr[i0 * 3 + 1] + (pr[i0 * 3 + 4] - pr[i0 * 3 + 1]) * f;
        b = pr[i0 * 3 + 2] + (pr[i0 * 3 + 5] - pr[i0 * 3 + 2]) * f;
        const m = boil.map;
        let bu = u * 3 + boil.t; bu -= Math.floor(bu);
        let bu2 = u * 3 - boil.t * 0.7 + 0.37; bu2 -= Math.floor(bu2);
        const row = Math.min(m.h - 1, (v * m.h) | 0) * m.w;
        const n = m.v[row + ((bu * m.w) | 0)] + m.v[row + ((bu2 * m.w) | 0)] - 1;
        shade *= 1 + n * 0.38;
        // The Sun's limb is not just darker but redder.
        g *= 0.82 + 0.18 * z; b *= 0.6 + 0.4 * z;
      }
      if (night && L) {
        // Moonlight on the night side, so land and sea can still be made out.
        const d0 = nx[k] * L[0] + ny[k] * L[1] + z * L[2];
        let n = (0.1 - d0) / 0.3;
        if (n > 0) {
          if (n > 1) n = 1;
          const q = (water ? 0.8 : 1) * n / (shade || 1);
          r += td0r * night[0] * q; g += td0g * night[1] * q; b += td0b * night[2] * q + 7 * n / (shade || 1);
        }
      }
      const o4 = k * 4;
      px[o4] = r * shade; px[o4 + 1] = g * shade; px[o4 + 2] = b * shade;
      px[o4 + 3] = 255 * cover[k];
    }
    this.ctx.putImageData(this.image, 0, 0);
    return true;
  }
}

// ---- small vector helpers shared by the 3-D code ----
export const v3 = {
  dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
  cross: (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
  norm: (a) => { const n = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / n, a[1] / n, a[2] / n]; },
  sub: (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
  add: (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]],
  scale: (a, s) => [a[0] * s, a[1] * s, a[2] * s],
};

/** An orthonormal body frame (ex, ey = pole, ez) around a given pole. */
export function frameFromPole(pole) {
  const ey = v3.norm(pole);
  const ref = Math.abs(ey[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
  const ex = v3.norm(v3.cross(ey, ref));
  const ez = v3.cross(ex, ey);
  return { ex, ey, ez };
}

// ---- Saturn's rings ----
// A square texture of Saturn's ring, built from the real radial profile (Solar
// System Scope's strip, inner C ring to outer A ring), so it can be drawn through
// any affine transform as a correctly projected ellipse in 3-D. `alpha` is the
// same profile on its own, for the shadow the rings throw on the planet.
let ringTex = null;
export const RING_INNER = 1.24, RING_OUTER = 2.27; // in planet radii (C ring to A ring)
export function saturnRingTexture() {
  if (ringTex) return ringTex;
  const img = new Image();
  ringTex = { ready: false, canvas: null, alpha: null };
  img.onload = () => {
    const c = document.createElement('canvas');
    c.width = img.width; c.height = img.height;
    const x = c.getContext('2d', { willReadFrequently: true });
    x.drawImage(img, 0, 0);
    const row = x.getImageData(0, Math.floor(img.height / 2), img.width, 1).data;
    const S = 1024, out = document.createElement('canvas');
    out.width = out.height = S;
    const ox = out.getContext('2d');
    const im = ox.createImageData(S, S);
    for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) {
      const r = (Math.hypot(i + 0.5 - S / 2, j + 0.5 - S / 2) / (S / 2)) * RING_OUTER; // planet radii
      if (r < RING_INNER || r > RING_OUTER) continue;
      const f = ((r - RING_INNER) / (RING_OUTER - RING_INNER)) * (img.width - 1);
      const i0 = f | 0, i1 = Math.min(img.width - 1, i0 + 1), t = f - i0;
      const q = (j * S + i) * 4;
      for (let ch = 0; ch < 4; ch++) im.data[q + ch] = row[i0 * 4 + ch] * (1 - t) + row[i1 * 4 + ch] * t;
    }
    ox.putImageData(im, 0, 0);
    ringTex.canvas = out;
    ringTex.alpha = new Uint8Array(img.width);
    for (let i = 0; i < img.width; i++) ringTex.alpha[i] = row[i * 4 + 3];
    ringTex.ready = true;
  };
  img.src = 'icons/textures/hd/saturn-ring-strip.png';
  return ringTex;
}

/**
 * Draws one half of a ring (back = the half farther from the viewer, drawn
 * before the globe; front after it). `su`/`sv` are the screen-space vectors of
 * the ring plane's two axes at the OUTER radius, `du`/`dv` their components
 * along the view direction (positive = away from the viewer).
 */
export function drawRingHalf(ctx, tex, cx, cy, su, sv, du, dv, back, alpha = 1) {
  if (!tex.ready) return;
  let n0 = du, n1 = dv;
  const nl = Math.hypot(n0, n1);
  if (nl < 1e-6) { n0 = 1; n1 = 0; } else { n0 /= nl; n1 /= nl; }
  if (!back) { n0 = -n0; n1 = -n1; }
  const t0 = -n1, t1 = n0;
  ctx.save();
  ctx.transform(su[0], su[1], sv[0], sv[1], cx, cy);
  ctx.beginPath();
  ctx.moveTo(t0 * 2, t1 * 2);
  ctx.lineTo(t0 * 2 + n0 * 2, t1 * 2 + n1 * 2);
  ctx.lineTo(-t0 * 2 + n0 * 2, -t1 * 2 + n1 * 2);
  ctx.lineTo(-t0 * 2, -t1 * 2);
  ctx.closePath();
  ctx.clip();
  ctx.globalAlpha *= alpha;
  ctx.drawImage(tex.canvas, -1, -1, 2, 2);
  ctx.restore();
}
