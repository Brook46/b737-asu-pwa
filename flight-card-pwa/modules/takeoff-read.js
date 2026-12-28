// takeoff-read.js — takeoff numbers from a picture of the OPT takeoff screen
// or of the FMC TAKEOFF REF page (a screenshot, or a photo of the cockpit).
//
// Reading the whole picture as text mixes up columns and lets a wrong digit
// through (a VR of 152 came out as 182). So: recognise the page by its
// labels, fit the page's known layout to them (place, size, tilt), then read
// each number alone in its own box, several times. A number counts as sure
// only when the readings agree and the speeds make sense together; anything
// else is marked, and every number comes with its piece of the picture.

// ---- layouts: label centres and value boxes, in the reference picture's px ----
const OPT = {
  id: 'opt', w: 1862, cap: 34, gap: 0.75,
  screen: [0, 0, 1862, 1397],
  labels: [
    ['PERFORMANCE', 847, 76], ['PROFILE', 95, 146], ['NOTAM', 584, 215], ['AIRPORT', 379, 215], ['OUTPUT', 1305, 215],
    ['ARPT', 106, 304], ['RWY', 112, 392], ['INTX', 111, 480], ['COND', 101, 568], ['WIND', 105, 656], ['OAT', 117, 744], ['QNH', 113, 832],
    ['RTG', 1002, 304], ['ATM', 1004, 392], ['IMCLB', 1021, 744], ['TOW', 1291, 311],
    ['FLAP', 64, 938], ['ACCEL', 454, 938], ['TRIM', 743, 938], ['TOGW', 76, 1178], ['DTO2', 447, 1178], ['TEMP', 782, 1178],
    ['V1', 1058, 960], ['VR', 1056, 1045], ['V2', 1055, 1129], ['VREF40', 1043, 1221],
  ],
  values: {
    v1: [1088, 932, 1190, 988, 'spd'], vr: [1088, 1016, 1190, 1072, 'spd'], v2: [1088, 1101, 1190, 1157, 'spd'],
    n1: [378, 1196, 500, 1246, 'n1'], flaps: [10, 958, 84, 1010, 'flap'], tail: [156, 124, 262, 168, 'tail'],
  },
};
const FMC = {
  id: 'fmc', w: 660, cap: 28, gap: 1.6, photo: true,
  screen: [370, 372, 1080, 960],
  rows: [436, 476, 548, 620, 692, 764, 837, 870],
  labels: [
    ['TAKEOFF', 666, 436], ['REF', 821, 436], ['FLAPS', 512, 476], ['QRH', 874, 475], ['V1', 1016, 475], ['N1', 576, 549],
    ['VR', 1015, 547], ['TRIM', 654, 621], ['V2', 1015, 620], ['TAKEOFF', 536, 692], ['DATA', 704, 692], ['GW', 833, 692], ['TOW', 1003, 693],
    ['REQUEST', 531, 723], ['INTERSECT', 562, 764], ['RWY', 829, 765], ['REMAIN', 964, 763], ['SELECT', 964, 836], ['INDEX', 511, 869], ['OFF', 980, 872],
  ],
  values: {
    v1: [940, 489, 1092, 527, 'spd'], vr: [940, 561, 1092, 599, 'spd'], v2: [940, 633, 1092, 672, 'spd'],
    n1: [584, 561, 732, 599, 'n1'], n1b: [424, 561, 556, 599, 'n1'], flaps: [424, 489, 530, 527, 'flap'],
  },
};
const KIND = {
  spd:  { n: [3, 3], chars: '0123456789', pick: (s) => (/^\d{3}$/.test(s) && +s >= 90 && +s <= 190 ? s : '') },
  n1:   { n: [3, 4], chars: '0123456789.', pick: (s) => { const m = /^(\d{2,3})\.?(\d)$/.exec(s); const v = m ? `${m[1]}.${m[2]}` : ''; return +v >= 70 && +v <= 105 ? v : ''; } },
  flap: { n: [1, 2], chars: '0123456789', pick: (s) => ((/^(1|5|10|15|25)$/.exec(s) || /^(1|5|10|15|25)[09]$/.exec(s)) || [])[1] || '' },
  tail: { n: [3, 3], chars: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ', pick: (s) => (/^E[A-Z]{2}$/.test(s) ? s : '') },
};

const make = (w, h) => { const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); return c; };
const ctx2d = (c) => { const x = c.getContext('2d', { willReadFrequently: true }); x.imageSmoothingEnabled = true; x.imageSmoothingQuality = 'high'; return x; };

// Black text on white, whichever way round the screen is. On a dark screen
// the text is white, so the pen's red or yellow counts as background (min of
// the three colours); a photo keeps the brightest (max).
function toInk(c, photo) {
  const x = ctx2d(c), im = x.getImageData(0, 0, c.width, c.height), d = im.data, n = d.length / 4;
  let sum = 0;
  for (let i = 0; i < d.length; i += 4) sum += (d[i] + d[i + 1] + d[i + 2]) / 3;
  const dark = photo || sum / n < 128;
  const hist = new Uint32Array(256), v8 = new Uint8Array(n);
  for (let i = 0, p = 0; i < d.length; i += 4, p++) {
    const hi = Math.max(d[i], d[i + 1], d[i + 2]), lo = Math.min(d[i], d[i + 1], d[i + 2]);
    v8[p] = dark ? 255 - (photo ? hi : lo) : hi;
    hist[v8[p]]++;
  }
  const at = (q) => { let s = 0; for (let i = 0; i < 256; i++) { s += hist[i]; if (s >= n * q) return i; } return 255; };
  const a = at(0.01), b = Math.max(a + 30, at(0.7));
  for (let i = 0, p = 0; i < d.length; i += 4, p++) d[i] = d[i + 1] = d[i + 2] = Math.max(0, Math.min(255, (v8[p] - a) * 255 / (b - a)));
  x.putImageData(im, 0, 0);
  return c;
}
function cut(img, r, outW, photo) {
  const c = make(outW, r.h * outW / r.w);
  ctx2d(c).drawImage(img, r.x, r.y, r.w, r.h, 0, 0, c.width, c.height);
  return toInk(c, photo);
}

// ---- the page's place in the picture ----
const norm = (t) => {
  const s = String(t).toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (/^V[1IL]$/.test(s)) return 'V1';
  if (/^V[2Z]$/.test(s)) return 'V2';
  if (/^D?T[O0][12]?$/.test(s)) return 'DTO2';
  if (/^V[RP]EF4D?[0O]$/.test(s)) return 'VREF40';
  if (/^(GHW?|GW)$/.test(s)) return 'GW';
  if (/^TO[MHW]$/.test(s)) return 'TOW';
  if (/^R[HWM]Y$/.test(s)) return 'RWY';
  return s;
};
export function fitLayout(words, layout) {
  const m = [];
  for (const w of words) for (const [t, x, y] of layout.labels) if (norm(w.text) === t) m.push({ x, y, X: (w.x0 + w.x1) / 2, Y: (w.y0 + w.y1) / 2 });
  let best = null;
  for (let i = 0; i < m.length; i++) for (let j = i + 1; j < m.length; j++) {
    const p = m[i], q = m[j], dx = q.x - p.x, dy = q.y - p.y, L2 = dx * dx + dy * dy;
    if (L2 < (layout.w * 0.12) ** 2) continue;
    const DX = q.X - p.X, DY = q.Y - p.Y, a = (DX * dx + DY * dy) / L2, b = (DY * dx - DX * dy) / L2;
    if (a <= 0 || Math.abs(b / a) > 0.25) continue;                       // no more than ~14° of tilt
    const T = { a, b: -b, c: p.X - a * p.x + b * p.y, d: b, e: a, f: p.Y - b * p.x - a * p.y };
    const tol = Math.hypot(a, b) * layout.w * 0.03, used = new Set();
    const inl = m.filter(k => { const g = put(T, k.x, k.y), key = `${k.x},${k.y}`; return Math.hypot(g[0] - k.X, g[1] - k.Y) < tol && !used.has(key) && used.add(key); });
    if (!best || inl.length > best.n) best = { T, n: inl.length, inl };
  }
  if (!best) return null;
  if (best.n >= 7) { const A = (layout.photo && best.n >= 9 && perspective(best.inl)) || affine(best.inl); if (A) best.T = A; }
  return best;
}
// Versions of the page shift a row or two: move a box by what its nearest
// labels are off by.
function local(fit, box) {
  const x = (box[0] + box[2]) / 2, y = (box[1] + box[3]) / 2; let W = 0, dx = 0, dy = 0;
  for (const k of fit.inl) {
    const g = put(fit.T, k.x, k.y), w = 1 / (((k.x - x) / 8) ** 2 + (k.y - y) ** 2 + 400) ** 2;
    W += w; dx += w * (k.X - g[0]); dy += w * (k.Y - g[1]);
  }
  const T = near(fit.T, box);
  return { ...T, c: T.c + dx / W, f: T.f + dy / W };
}
const put = (T, x, y) => { const w = 1 + (T.g || 0) * x + (T.h || 0) * y; return [(T.a * x + T.b * y + T.c) / w, (T.d * x + T.e * y + T.f) / w]; };
// Perspective (a photo taken from the side) from 4 or more points.
export function perspective(ps) {
  const n = ps.length; if (n < 4) return null;
  const mean = (f) => ps.reduce((t, p) => t + f(p), 0) / n;
  const cx = mean(p => p.x), cy = mean(p => p.y), CX = mean(p => p.X), CY = mean(p => p.Y);
  const k = 1 / (mean(p => Math.hypot(p.x - cx, p.y - cy)) || 1), K = 1 / (mean(p => Math.hypot(p.X - CX, p.Y - CY)) || 1);
  const M = Array.from({ length: 8 }, () => new Float64Array(9));
  const eq = (v, z) => { for (let i = 0; i < 8; i++) { for (let j = 0; j < 8; j++) M[i][j] += v[i] * v[j]; M[i][8] += v[i] * z; } };
  for (const p of ps) { const x = (p.x - cx) * k, y = (p.y - cy) * k, X = (p.X - CX) * K, Y = (p.Y - CY) * K; eq([x, y, 1, 0, 0, 0, -x * X, -y * X], X); eq([0, 0, 0, x, y, 1, -x * Y, -y * Y], Y); }
  if (n > 4) M[6][6] += 0.02 * n, M[7][7] += 0.02 * n;      // no wild perspective from a few labels
  for (let i = 0; i < 8; i++) {
    let m = i; for (let j = i + 1; j < 8; j++) if (Math.abs(M[j][i]) > Math.abs(M[m][i])) m = j;
    if (Math.abs(M[m][i]) < 1e-9) return null;
    [M[i], M[m]] = [M[m], M[i]];
    for (let j = 0; j < 8; j++) if (j !== i) { const q = M[j][i] / M[i][i]; for (let c = i; c < 9; c++) M[j][c] -= q * M[i][c]; }
  }
  const [a, b, c, d, e, f, g, h] = M.map((row, i) => row[8] / row[i]);
  // Undo the scaling: picture = C(norm(page)).
  const G = g * k, Q = h * k, w0 = 1 - G * cx - Q * cy; if (!(w0 > 0.2)) return null;
  const line = (p, q, z, C) => [(p * k / K + C * G) / w0, (q * k / K + C * Q) / w0, ((z - p * k * cx - q * k * cy) / K + C * w0) / w0];
  const [A, B, C1] = line(a, b, c, CX), [D, E, F] = line(d, e, f, CY);
  return { a: A, b: B, c: C1, d: D, e: E, f: F, g: G / w0, h: Q / w0 };
}
// Close to a box, a perspective is as good as a plain tilt and scale.
function near(T, [x0, y0, x1, y1]) {
  const xm = (x0 + x1) / 2, ym = (y0 + y1) / 2, l = put(T, x0, ym), r = put(T, x1, ym), t = put(T, xm, y0), u = put(T, xm, y1), o = put(T, xm, ym);
  const a = (r[0] - l[0]) / (x1 - x0), d = (r[1] - l[1]) / (x1 - x0), b = (u[0] - t[0]) / (y1 - y0), e = (u[1] - t[1]) / (y1 - y0);
  return { a, b, c: o[0] - a * xm - b * ym, d, e, f: o[1] - d * xm - e * ym };
}
function affine(ps) {
  const S = [[0, 0, 0], [0, 0, 0], [0, 0, 0]], bx = [0, 0, 0], by = [0, 0, 0];
  for (const p of ps) { const v = [p.x, p.y, 1]; for (let i = 0; i < 3; i++) { for (let j = 0; j < 3; j++) S[i][j] += v[i] * v[j]; bx[i] += v[i] * p.X; by[i] += v[i] * p.Y; } }
  const det = (M) => M[0][0] * (M[1][1] * M[2][2] - M[1][2] * M[2][1]) - M[0][1] * (M[1][0] * M[2][2] - M[1][2] * M[2][0]) + M[0][2] * (M[1][0] * M[2][1] - M[1][1] * M[2][0]);
  const D = det(S); if (!(Math.abs(D) > 1e-3)) return null;
  const sol = (b) => [0, 1, 2].map(k => det(S.map((r, i) => r.map((v, j) => (j === k ? b[i] : v)))) / D);
  const [a, b, c] = sol(bx), [d, e, f] = sol(by);
  return a > 0 && e > 0 && a / e > 0.75 && a / e < 1.33 ? { a, b, c, d, e, f } : null;
}

// Dark, text-filled rectangles: where an FMC screen can be in a cockpit photo.
export function darkPanels(img) {
  const W = 600, s = W / img.width, H = Math.round(img.height * s), c = make(W, H), x = ctx2d(c);
  x.drawImage(img, 0, 0, W, H);
  const d = x.getImageData(0, 0, W, H).data, L = new Uint8Array(W * H), R = new Uint8Array(W * H), E = new Uint8Array(W * H);
  for (let p = 0; p < W * H; p++) L[p] = Math.max(d[p * 4], d[p * 4 + 1], d[p * 4 + 2]);
  // A dim photo is brightened first, so "dark" means dark for this picture.
  const hist = new Uint32Array(256); for (const v of L) hist[v]++;
  let top99 = 255; for (let n = 0; top99 > 60 && (n += hist[top99]) < W * H * 0.01;) top99--;
  const up = 255 / top99; if (up > 1.1) for (let p = 0; p < L.length; p++) L[p] = Math.min(255, L[p] * up);
  // Darkest within 2 px each way: closes the text up into its dark screen.
  for (let y = 0; y < H; y++) for (let i = 0; i < W; i++) { let m = 255; for (let k = Math.max(0, i - 2); k <= Math.min(W - 1, i + 2); k++) m = Math.min(m, L[y * W + k]); R[y * W + i] = m; }
  for (let y = 0; y < H; y++) for (let i = 0; i < W; i++) { let m = 255; for (let k = Math.max(0, y - 2); k <= Math.min(H - 1, y + 2); k++) m = Math.min(m, R[k * W + i]); E[y * W + i] = m; }
  const out = [], stack = new Int32Array(W * H);
  for (const T of [30, 42, 56, 72, 92]) {
    const seen = new Uint8Array(W * H);
    for (let p0 = 0; p0 < W * H; p0++) {
      if (seen[p0] || E[p0] > T) continue;
      let top = 0, n = 0, x0 = W, x1 = 0, y0 = H, y1 = 0, tl = p0, tr = p0, br4 = p0, bl = p0; const sm = (q) => q % W + ((q / W) | 0), df = (q) => q % W - ((q / W) | 0); stack[top++] = p0; seen[p0] = 1;
      const go = (q) => { if (!seen[q] && E[q] <= T) { seen[q] = 1; stack[top++] = q; } };
      while (top) {
        const q = stack[--top], X = q % W, Y = (q / W) | 0; n++;
        if (X < x0) x0 = X; if (X > x1) x1 = X; if (Y < y0) y0 = Y; if (Y > y1) y1 = Y;
        if (X + Y < sm(tl)) tl = q; if (X + Y > sm(br4)) br4 = q; if (X - Y > df(tr)) tr = q; if (X - Y < df(bl)) bl = q;
        if (X) go(q - 1); if (X < W - 1) go(q + 1); if (Y) go(q - W); if (Y < H - 1) go(q + W);
      }
      const w = x1 - x0 + 1, h = y1 - y0 + 1, quad = [tl, tr, br4, bl].map(q => [q % W, (q / W) | 0]);
      const area = Math.abs(quad.reduce((t, [a, b], i) => { const [c1, d1] = quad[(i + 1) % 4]; return t + a * d1 - c1 * b; }, 0)) / 2 || 1, fill = Math.min(n / area, area / n), ar = w / h;
      if (w < 72 || fill < 0.55 || ar < 0.85 || ar > 1.8) continue;
      let br = 0; for (let Y = y0; Y <= y1; Y++) for (let X = x0; X <= x1; X++) if (L[Y * W + X] > 120) br++;
      br /= w * h; if (br < 0.04 || br > 0.5) continue;
      const r = { x: x0 / s, y: y0 / s, w: w / s, h: h / s, corners: [tl, tr, br4, bl].map(q => ({ X: (q % W) / s, Y: ((q / W) | 0) / s })), rank: Math.abs(Math.log(ar / 1.24)) + (1 - fill) };
      const same = out.find(o => Math.abs(o.x - r.x) + Math.abs(o.y - r.y) + Math.abs(o.w - r.w) + Math.abs(o.h - r.h) < 0.05 * (r.w + r.h));
      if (!same) out.push(r); else if (r.rank < same.rank) Object.assign(same, r);
    }
  }
  return out.sort((a, b) => a.rank - b.rank).slice(0, 9);
}

// The FMC's own way in: its screen is a dark rectangle with the lines always
// in the same places, so each label line is straightened and read alone.
async function byLines(img, panel, ocr) {
  const [sx0, sy0, sx1, sy1] = FMC.screen;
  let best = null;
  // Where it is, to start with: from its four corners (it can be tilted),
  // else as an upright rectangle.
  const upright = { a: panel.w / (sx1 - sx0), b: 0, d: 0, e: panel.h / (sy1 - sy0) };
  upright.c = panel.x - upright.a * sx0; upright.f = panel.y - upright.e * sy0;
  const at = [[sx0, sy0], [sx1, sy0], [sx1, sy1], [sx0, sy1]];
  const tilted = panel.corners && perspective(panel.corners.map((c, i) => ({ x: at[i][0], y: at[i][1], ...c })));
  for (const T0 of [tilted, upright]) if (T0 && !(best?.n >= 9)) {
    const f = await lines(img, T0, ocr);
    if (f && (!best || f.n > best.n)) best = f;
  }
  return best;
}
async function lines(img, T, ocr) {
  let best = null;
  for (let round = 0; round < 3; round++) {
    const words = [];
    for (const [i, y] of FMC.rows.entries()) {
      const box = [398, y - 21, 1060, y + 21], N = near(T, box), s = straight(img, N, box, 63, true, 0.12);
      const d = await ocr(s.ink, '7', '');
      for (const w of d.words || []) {
        const X = box[0] + (w.bbox.x0 + w.bbox.x1) / 2 / s.k, Y = box[1] - 42 * 0.12 + (w.bbox.y0 + w.bbox.y1) / 2 / s.k, g = put(N, X, Y);
        words.push({ text: w.text, x0: g[0], x1: g[0], y0: g[1], y1: g[1] });
      }
      if (!i && !words.some(w => /TAKEOFF|^REF$/.test(norm(w.text)))) return best;   // not the takeoff page
    }
    const f = fitLayout(words, FMC);
    if (f && f.n >= 4 && (!best || f.n >= best.n)) { best = f; T = f.T; } else break;
    if (best.n >= 15) break;
  }
  return best;
}

// ---- reading ----
async function wordsIn(img, r, outW, photo, ocr) {
  const k = r.w / outW;
  const data = await ocr(cut(img, r, outW, photo), '6', '');
  return { text: data.text || '', words: (data.words || []).map(w => ({ text: w.text, x0: r.x + w.bbox.x0 * k, x1: r.x + w.bbox.x1 * k, y0: r.y + w.bbox.y0 * k, y1: r.y + w.bbox.y1 * k })) };
}
const clip = (img, r) => { const x = Math.max(0, r.x), y = Math.max(0, r.y); return { x, y, w: Math.min(img.width, r.x + r.w) - x, h: Math.min(img.height, r.y + r.h) - y }; };

// A value's box, straightened to the page's tilt, with room above and below.
function straight(img, T, box, H, photo, room = 0.5) {
  const [x0, y0, x1, y1] = box, w = x1 - x0, h = y1 - y0, p = h * room, k = H / h;
  const D = T.a * T.e - T.b * T.d, ia = T.e / D, ib = -T.b / D, id = -T.d / D, ie = T.a / D;   // picture → page
  const c = make(w * k, (h + 2 * p) * k), y = ctx2d(c);
  y.setTransform(ia * k, id * k, ib * k, ie * k, (-(ia * T.c + ib * T.f) - x0) * k, (-(id * T.c + ie * T.f) - y0 + p) * k);
  y.drawImage(img, 0, 0);
  y.setTransform(1, 0, 0, 1, 0, 0);
  const raw = make(c.width, H); ctx2d(raw).drawImage(c, 0, -p * k);
  return { ink: toInk(c, photo), raw, k, mid: c.height / 2 };
}
// Only the number: its row (a label's edge above or below goes), without the
// degree sign, and without the unit beside it.
// Blurred digits can touch their neighbours: a stricter black parts them.
export function pieces(px, w, h, cap, mid, gap = 0.75, want = [1, 9]) {
  let first = null;
  for (const strict of [1, 0.75, 0.5]) {
    const g = piecesAt(px, w, h, cap, mid, gap, strict);
    if (g && g.even && g.n >= want[0] && g.n <= want[1]) return g;
    first ||= g;
  }
  return first;
}
function piecesAt(px, w, h, cap, mid, gap, strict) {
  const hist = new Uint32Array(256); let sum = 0; for (const v of px) { hist[v]++; sum += v; }
  let sB = 0, wB = 0, bestV = -1, T = 127;
  for (let t = 0; t < 256; t++) { wB += hist[t]; if (!wB) continue; const wF = px.length - wB; if (!wF) break; sB += t * hist[t]; const v = wB * wF * (sB / wB - (sum - sB) / wF) ** 2; if (v > bestV) { bestV = v; T = t; } }
  T *= strict;
  const seen = new Uint8Array(w * h), all = [];
  for (let s0 = 0; s0 < w * h; s0++) {
    if (seen[s0] || px[s0] > T) continue;
    const st = [s0]; seen[s0] = 1; const c = { x0: w, x1: 0, y0: h, y1: 0, n: 0 };
    while (st.length) {
      const q = st.pop(), X = q % w, Y = (q / w) | 0; c.n++;
      if (X < c.x0) c.x0 = X; if (X > c.x1) c.x1 = X; if (Y < c.y0) c.y0 = Y; if (Y > c.y1) c.y1 = Y;
      for (const [a, b] of [[X - 1, Y], [X + 1, Y], [X, Y - 1], [X, Y + 1]]) { const m = b * w + a; if (a >= 0 && b >= 0 && a < w && b < h && !seen[m] && px[m] <= T) { seen[m] = 1; st.push(m); } }
    }
    all.push(c);
  }
  const tall = all.filter(c => { const H = c.y1 - c.y0 + 1; return H > cap * 0.7 && H < cap * 1.45 && c.y0 > 0 && c.y1 < h - 1 && c.x0 > 0 && c.x1 < w - 1; });
  if (!tall.length) return null;
  const cy = (c) => (c.y0 + c.y1) / 2, seed = tall.reduce((a, c) => (Math.abs(cy(c) - mid) < Math.abs(cy(a) - mid) ? c : a));
  const row = tall.filter(c => Math.abs(cy(c) - cy(seed)) < cap * 0.3).sort((a, b) => a.x0 - b.x0);
  // Runs of characters: a wide gap ends the number.
  const runs = [[row[0]]];
  for (const c of row.slice(1)) { const l = runs[runs.length - 1]; (c.x0 - l[l.length - 1].x1 > cap * gap ? runs[runs.push([]) - 1] : l).push(c); }
  const run = runs.reduce((a, b) => (b.length > a.length ? b : a));
  const base = Math.max(...run.map(c => c.y1)), L = run[0].x0, R = run[run.length - 1].x1;
  const dots = all.filter(c => { const H = c.y1 - c.y0 + 1, W = c.x1 - c.x0 + 1; return H < cap * 0.4 && W < cap * 0.4 && H > cap * 0.08 && c.x0 > L && c.x1 < R && c.y1 > base - cap * 0.2 && c.y1 < base + cap * 0.15; });
  // Digits of one number are the same height; if not, something was cut or stuck.
  const hs = run.map(c => c.y1 - c.y0 + 1), even = Math.min(...hs) > Math.max(...hs) * 0.86;
  return { even, n: run.length, dots: dots.length, box: { x0: L, x1: R, y0: Math.min(...run.map(c => c.y0)), y1: base }, parts: [...run, ...dots] };
}
// One character as a 10×14 patch, its contrast evened out.
const GW = 10, GH = 14;
export function patch(px, w, c) {
  const v = new Float64Array(GW * GH), W = c.x1 - c.x0 + 1, H = c.y1 - c.y0 + 1; let m = 0;
  for (let j = 0; j < GH; j++) for (let i = 0; i < GW; i++) {
    const xa = c.x0 + W * i / GW, xb = c.x0 + W * (i + 1) / GW, ya = c.y0 + H * j / GH, yb = c.y0 + H * (j + 1) / GH; let t = 0, n = 0;
    for (let y = Math.floor(ya); y < Math.max(yb, Math.floor(ya) + 1); y++) for (let x = Math.floor(xa); x < Math.max(xb, Math.floor(xa) + 1); x++) { t += 255 - px[y * w + x]; n++; }
    v[j * GW + i] = t / n; m += t / n;
  }
  m /= v.length; let q = 0; for (let i = 0; i < v.length; i++) { v[i] -= m; q += v[i] * v[i]; } q = Math.sqrt(q) || 1;
  for (let i = 0; i < v.length; i++) v[i] /= q;
  return v;
}
// The FMC's own digits (the font is the same on every 737 NG), learned from
// photos: a second opinion beside Tesseract, which takes its slashed 0 for a
// 6 or an 8.
// Two of each: thin strokes and bold ones.
const CDU = [
  ['0', 'hpvfBwsKCAcC1ZPeFRsZGx0eGOPBEh4U7v0YHhLO5Bsc87vzGR0Z5fsdFdzYExwdHfn9HBLb/hwSFx38+BwS9RcdAhEd//caEg4eF+8QHPz3GxgZGwPjEh3+9RodHRPV5Bgc/OgZHhr0wvEbGe7cGB4Z++8SHQ7E7RodHBoaHBThm9b+BQYGBwTbn4o='],
  ['1', '19zqCRkV7tvX1t3vEyYrKATd19fvFygrKykI3dfX/SIoKispCN3X1uX8CSAqKQjc19bW2eUVKioI3dbW1tbhFSoqB93W1tbW3xIqKgnd19bW1t8SKioK39fW1tfgESoqCeDY19nd5xMqKgvn4NvyBw0fKioeDwj0FCgpKiorKyooFgkcHx4eHR4cGAQ='],
  ['2', '0eICFBgVAuDQy+URJCcnJyUU7NEJJCchFBglJxXeDyUi/N3mFycj8uYFAdvQ3BMmJvzO0tPP1vUfJyP3ysrM0usXJiYV5MrL0ucQJiYU487Lz+MKJCcd7s3Jztn/Iich/dTKydP2HiciCeXZ1M/rGCcmHhEKCgPoAyQnJyYmJiYkDecLGBgXFRYWFPs='],
  ['3', 'yuADFBkUCObOxeEPJCgoKCYZ8MsHJScbBxAkJxbiCyQe8tTdECck+eT99dfN1QYmJv/GytXt+AAcKCHwxMXjGSMmJyYS2sTF1wgYHiUnFuPJys3V3ucLJiUE4/bo08/S+CQoFAkjHPnc3wYlJxH5IicgDxAiJiL61QQgJSYmJiEI18bV9A0WGA/51cQ='],
  ['4', '0dHS093/FhPw2dLS0tbzHSUkAdzS0tTjEyUnJAXd0tPa/yImJyUF3tHW9B0nJiYlB9/T5RQmJB4lJgfe2QEjJhsTIyYK4PYbJyMUFCQmFuwRJCcmIyQnJyQMBxkfHx8jJichBt3l6urtCSQnE+XS0tLS2AEkJxDe0dHR0db/IyYP3dLS0dHV7hAX/dg='],
  ['5', '9g8TEhITFBYL5RAlJiYmJiYmIvgQJSQVCAYFAvrdDCUi/N7Y087JxgglJA4D++rVysUIJiclJSQdCOXOBSMlHxoeJSQQ4uP39+DW4w8lJATHysnHxsvwIiYTxcjHxsXK7iEnFdPo5tXO2QglJQr1Gx0K/gwiJh7v7hokJSUlJR380s7pBhUYFgjpz8U='],
  ['6', '0ugG5cvLy8vLy+APJBndy8vLy8v2ICQb7NDPzcvLDSMfBfHw69vPzRQkIhoeHhwJ6NQUJiUkIyMkJBHkECUkFwYDFiQh/AklIfXT0PIhJQwIJR7pzMzjHCQSByUf7dDP6yAlFQAjIgTe2gEkJBDnGiMgEw8fJR/50/0cIiQkJB7+1czT7Q0VFQvv0ss='],
  ['7', 'CBwfHx4eHyAdBRQoKywsLC4uLRnxBRAREBgoLisR2tze3+P/Ji0l/dnZ2dnjDystF+jZ2dnb8yEuKwnf2dna3wMpLiX53Nra2+gULSwV59va2t76Ji4oAt/a2trmEywtH+/b2trb8CItKxLk2tra3f8pLib/3dra2t8JKSwb7tvZ2drc+Rgc/t/a2dk='],
  ['8', 'rsbrAgsF7MuyqbrrFR0fHxr+07XmEx8eGxwfHgrVAx8fCvDxEiAd8QQeHffPzgEdH/f1HCAN8/UOHhnx4RUgHx0dHx8O1tkVISAcHB8hEdfyHSAQ8/MRIBrvAx8e+8vN/Bwe//geHwzn5gofHQDhDx4dFxcdHxLms94LGx8gHRjxvKKy1/MABQLwwaY='],
  ['9', 'ytj3DhUVC/HZ0NYEHiMjIyMd+tf1HiQfEBAfJB3uDiQjCeHdAyMkBxMkIfTU0fEfJRILIyMD3N3+ISUP6hoiHgkIGyMlEMzzGCIkJCQkJAnGz+gHExkgIyH6xcfN3fALICMW48XK1O4NISMc883J4f4YIyQd/NHGyPseIiMY9c/GxMXlDRYI5cvDw8U='],
  ['0', 'k5284vLz8enTtZi+7BAWFhUS98636hEcHB0fHAngzgcaFxcbIB0O6OcTGhETGx8dD+nzFhoSFBwfHhHr9RgdGBgZHB4S7vUYHxwWEBceE+30Fx8dEwwWHRDq7xYeHRUTGhwK4OoWHxwYGhwV/NXlEx0eHR0XBufH0wUQEREPA+rNtbnb7vD18OLPuKY='],
  ['1', 'wcbS7wcO/d/Kw8XS+RcgIRX01cbRAB0lJSMa+tjG5xUkJSUjGfrbyOYQHSMlIxn83cnS7AUcJSMY/N3Kw8rqFSUjFfrcysLE3hMlIhT228vCx+YVJSIT+ODQx9n6GyUiGAj14OcGGSQmIx8dFf4HHyQlJiYmJSALDB4gICEhIiAW/vEFCwwLDA0L/ec='],
  ['2', 'rrvoCRISDPTZvsjvFR8hIh4V/NjvFyMhHyEjIhX0AiAeEQcSICQcA/gOA+ng+hwkHwfR29TG1wIcIxr/tra2yvUYIx0L7q2uwfAWIh4P9t2xvuwTIh0O+ODOw+oSISEUA/Hey+0SIiQfGBIN+eAJICUlJCIhIBf0DBwgISEiIh8N6+3+BQgKDQ4I8tM='],
  ['3', 'orfjBw8OA/DLq8LwEx8hIR0V88vwGCEgHSAjIRDmAxwZCgALHCQb+vUI/O7t/hcjHADP1uT2BRIdIhb4s7LYDCAiIyER8bCt1ggZHiIjFvbH2Of0+QcaJB0A7A4N+en2FCQfAQYdIRcIDBwkGPn5GiQkIiAjHwvmx/0aICEhGwnqyafG7QMKBvfjx7E='],
  ['4', 'ysfIys7uCgfx18rJys3qER8aAOHMy8zgCyElHwrsy8vX/x0lJB8M8crP8BgkJSQeDPLO5g8gIiMjHgrx3QofIyAjJB8O9vscJSMiJCUjGgMOIyUlJCUmJB0HCR4fIB8kJSMZ/+v6AQMPICUiEvjR09Tb+x4lHwnvzsrHzfEZIBP34szKyMzgAwn44tU='],
  ['5', 'r8/t7uno6OLPscoLHRsbGhkYAdPyHSUjIiIjIQ3g/B8jGRQWFg7x0/4hIBYSEAr42MD8IyYjIiAZB+O9+yElISEkJRz/0ekREQQFFiIkFuu92OHc2/scJRv7ut7p4Nz6GiQa+eQRGRMPFyMiEen3HiUmIyUjF/nW4RAgJCMeEfbWvrnP8QIE+ubNtaU='],
  ['6', 'pKStxOb6/wLjv6e34QcUGxwY/NK64gwbHhweGf/S1QUcGxMQEAjkwu4WIBgUEg382b77HSEeHBwZDe/OAB8hHhweIR4N6QYhHxMJDRsiGwAJIRsG8vwUIB0ECCAdC/b9FCAa/QQeIRkREhwgDun2FyIhHx8fFvnN1PsWHRwZD/3cvK/M8gIE/enUv7A='],
  ['7', '4QYRERIOEQ4F8AYhJiYlJCYmHgYUJykqKikqKyIK+xQaGyAmKigaAdbk7vsUJyoiDPTNztTwFikoGf/ozc3V/CAqIw/13s3N3Q4oKh8G59fNzvIgKygX+uDXzdkLJSokDe/c1M3oGikpHQHl087P9CIqJA/x3NHO0fgbIhP44NTQzc/h/wf45NXQzs0='],
  ['8', 'jqXH7f386tCyn6nTBhYYGBYI5LjKBhsaGRweHQnd7BgcDQAHGB8W9fwcGATx+hUeF/f6HBwRBw4ZHRHv8RceHRwdHxsL5+4VHhoXGR8dD+v5GhsJ+wQXHhf2BRwX/+32Eh0a+QUcGxIGCxcdE/LwFB4eHBwdGALcwPIRGh0cFAHfv5G64PwDAe7VtaI='],
  ['9', 'qcHqAwoKAu3Rub/zEh0fHRoQ8tDrFR8fGhwgHgzsBB4cDwQNGiEY+w4gF//r9xMhHAMOIBoH9/wVIBsEAx8gGRMWHiEZAOQQHyAfISIhFPe36gkWHCAiHg3spsTrBhggIBcA36/W/BQeIBkG7NLKAxogIBoJ8NjD2hEgHhQC69HCtMj/DATz3cm7sqg='],
].map(([d, b]) => { const v = Float64Array.from(atob(b), c => (c.charCodeAt(0) << 24) >> 24), q = Math.hypot(...v); return [d, v.map(x => x / q)]; });
export function cduDigit(v) {
  const best = {};
  for (const [d, m] of CDU) { let t = 0; for (let i = 0; i < m.length; i++) t += m[i] * v[i]; if (!(best[d] > t)) best[d] = t; }
  const c = Object.entries(best).sort((a, b) => b[1] - a[1]);
  return c[0][1] > 0.7 && c[0][1] - c[1][1] > 0.04 ? c[0][0] : '?';
}
// The way across with the least ink between two lines of text: it bends
// round the characters, where a straight cut would slice the top off a 5.
export function gapPath(px, w, h, from, to) {
  const y0 = Math.max(0, Math.round(Math.min(from, to))), y1 = Math.min(h - 1, Math.round(Math.max(from, to))), n = y1 - y0 + 1;
  if (n < 2) return null;
  let cost = new Float64Array(n); const back = new Int8Array(w * n);
  for (let x = 0; x < w; x++) {
    const next = new Float64Array(n);
    for (let j = 0; j < n; j++) {
      let b = 0, c = cost[j];
      if (x) for (const d of [-1, 1]) if (j + d >= 0 && j + d < n && cost[j + d] + 3 < c) { c = cost[j + d] + 3; b = d; }
      back[x * n + j] = b; next[j] = c + (255 - px[(y0 + j) * w + x]);
    }
    cost = next;
  }
  let j = cost.indexOf(Math.min(...cost)); const path = new Int32Array(w);
  for (let x = w - 1; x >= 0; x--) { path[x] = y0 + j; j += back[x * n + j]; }
  return path;
}
function justNumber(s, { cap, gap }, want) {
  const { ink } = s, w = ink.width, h = ink.height, im = ctx2d(ink).getImageData(0, 0, w, h), im0 = im.data;
  let px = new Uint8Array(w * h);
  for (let p = 0; p < px.length; p++) px[p] = im0[p * 4];
  // The line above and the line below: cut where there's least ink between.
  // The box can be a little off: nudged until the number has its digits.
  const C = cap * s.k, all = px;
  let got = null;
  for (const off of [0, -0.22, 0.22, -0.4, 0.4]) {
    const mid = s.mid + off * C, cutPx = all.slice();
    for (const dir of [-1, 1]) {
      const seam = gapPath(all, w, h, mid + dir * C * 0.42, mid + dir * C * 1.0);
      if (seam) for (let x = 0; x < w; x++) for (let y = seam[x]; y >= 0 && y < h; y += dir) cutPx[y * w + x] = 255;
    }
    const g = pieces(cutPx, w, h, C, mid, gap, want), good = g && g.n >= want[0] && g.n <= want[1] && g.even;
    if (good || (!got && g)) { got = g; px = cutPx; }
    if (good) break;
  }
  if (!got) return null;
  const keep = new Uint8Array(w * h);
  for (const c of got.parts) for (let y = Math.max(0, c.y0 - 2); y <= Math.min(h - 1, c.y1 + 2); y++) for (let x = Math.max(0, c.x0 - 2); x <= Math.min(w - 1, c.x1 + 2); x++) keep[y * w + x] = 1;
  for (let p = 0; p < px.length; p++) if (!keep[p] || px[p] === 255) im.data[p * 4] = im.data[p * 4 + 1] = im.data[p * 4 + 2] = 255;
  ctx2d(ink).putImageData(im, 0, 0);
  const b = got.box, m = Math.round((b.y1 - b.y0) * 0.45), c = make(b.x1 - b.x0 + 1 + 2 * m, b.y1 - b.y0 + 1 + 2 * m), x = ctx2d(c);
  x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height);
  x.drawImage(ink, b.x0 - 3, b.y0 - 3, b.x1 - b.x0 + 7, b.y1 - b.y0 + 7, m - 3, m - 3, b.x1 - b.x0 + 7, b.y1 - b.y0 + 7);
  // The same with the digits set apart, for a pair of thin 1s.
  const add = Math.round((b.y1 - b.y0) * 0.22), parts = got.parts.slice().sort((p, q) => p.x0 - q.x0), wide = make(c.width + add * parts.length, c.height), z = ctx2d(wide);
  z.fillStyle = '#fff'; z.fillRect(0, 0, wide.width, wide.height);
  parts.forEach((p, i) => z.drawImage(ink, p.x0 - 1, p.y0 - 1, p.x1 - p.x0 + 3, p.y1 - p.y0 + 3, p.x0 - 1 - b.x0 + m + i * add, p.y0 - 1 - b.y0 + m, p.x1 - p.x0 + 3, p.y1 - p.y0 + 3));
  return { c, wide, n: got.n, even: got.even, glyphs: got.parts.slice(0, got.n).map(p => patch(px, w, p)) };
}
export function vote(reads) {
  const n = {}; for (const r of reads) if (r) n[r] = (n[r] || 0) + 1;
  const top = Object.entries(n).sort((a, b) => b[1] - a[1]);
  if (!top.length) return { v: '', sure: false };
  if (top[1] && top[1][1] === top[0][1]) return { v: '', sure: false };
  return { v: top[0][0], sure: top[0][1] >= 3 && top.length === 1 };
}
async function readBox(img, T, box, page, photo, ocr, dbg) {
  const kind = KIND[box[4]], reads = [], own = [];
  let shot = null;
  for (const H of [52, 70, 40, 96]) {
    const s = straight(img, T, box, H, photo);
    // The piece shown beside the number: a little taller on a photo, whose rows drift.
    if (H === 70) shot = photo ? straight(img, T, [box[0], box[1] - 7, box[2], box[3] + 9], 92, photo).raw : s.raw;
    const one = justNumber(s, page, kind.n);
    if (!one) { dbg?.push('-'); reads.push(''); continue; }
    let t = '', v = '';
    // As many digits as there are shapes, or it's read again another way.
    for (const [pic, psm] of [[one.c, '7'], [one.wide, '7'], [one.wide, '13']]) {
      t = String((await ocr(pic, psm, kind.chars)).text || '').replace(/\s+/g, '');
      v = kind.pick(t);
      if (v && v.replace('.', '').length === one.n) break;
      v = '';
    }
    if (!one.even) { dbg?.push(`${t}~`); reads.push(''); continue; }
    reads.push(v);
    const g = photo ? one.glyphs.map(cduDigit).join('') : '';
    if (photo) own.push(kind.pick(g));
    dbg?.push(`${t}/${one.n}${photo ? '=' + g : ''}`);
  }
  return { ...(photo ? agree(own, reads) : vote(reads)), shot };
}
// An FMC number is sure when its digit shapes and the text engine both say so.
export function agree(own, reads) {
  const a = vote(own), b = vote(reads), n = (l, v) => l.filter(x => x === v).length;
  if (!a.v) return { v: b.v, sure: false };
  return { v: a.v, sure: a.sure && n(reads, a.v) >= 1 && !reads.some(x => x && x !== a.v && n(reads, x) > n(reads, a.v)) };
}

// The speeds only make sense in order: V1 ≤ VR ≤ V2, and close together.
export function speedsOk(v1, vr, v2) {
  const a = +v1, b = +vr, c = +v2;
  return (!a || !b || (a <= b && b - a <= 40)) && (!b || !c || (b <= c && c - b <= 30)) && (!a || !c || a <= c);
}

// → { page:'opt'|'fmc', fields:{ v1:{v,sure,shot}, … } } or null when neither
// page is in the picture. `ocr(canvas, psm, chars)` returns Tesseract's data.
export async function readTakeoff(img, ocr, onStep = () => {}, dbg = null) {
  const all = { x: 0, y: 0, w: img.width, h: img.height };
  onStep('Looking for the page…', 0.3);
  let page = OPT, photo = false;
  let fit = fitLayout((await wordsIn(img, all, Math.min(2400, Math.max(1800, img.width)), false, ocr)).words, OPT);
  if (!fit || fit.n < 7) {
    page = FMC; photo = true; fit = null;
    for (const p of darkPanels(img)) {
      onStep('Looking for the FMC screen…', 0.45);
      const f = await byLines(img, p, ocr);
      if (f && (!fit || f.n > fit.n)) fit = f;
      if (fit && fit.n >= 9) break;
    }
    // A close-up whose screen runs off the picture: read it as a whole.
    if (!fit || fit.n < 7) { const f = fitLayout((await wordsIn(img, all, 1300, true, ocr)).words, FMC); if (f && (!fit || f.n > fit.n)) fit = f; }
    if (!fit || fit.n < 5) return null;
  }
  dbg && (dbg.fit = fit.n, dbg.page = page.id, dbg.reads = {});
  const fields = {}, keys = Object.keys(page.values);
  for (const [i, k] of keys.entries()) {
    onStep('Reading the numbers…', 0.6 + 0.35 * i / keys.length);
    const log = dbg ? (dbg.reads[k] = []) : null;
    fields[k] = await readBox(img, local(fit, page.values[k]), page.values[k], page, photo, ocr, log);
  }
  // Both engines' N1 are the same number: a second look at the digits.
  if (fields.n1b) { if (fields.n1b.v !== fields.n1.v) { fields.n1.sure = false; fields.n1.v ||= fields.n1b.v; } delete fields.n1b; }
  if (!speedsOk(fields.v1.v, fields.vr.v, fields.v2.v)) for (const k of ['v1', 'vr', 'v2']) fields[k].sure = false;
  return { page: page.id, fields };
}
