// web/fx.js - procedural real-time effects for the LEAP-1B page (contract: FX_API.md).
// Everything is procedural: a seeded tileable 3D noise texture (Perlin x3 + inverted Worley),
// a Planck/CIE blackbody ramp, raymarched volumes rendered at reduced resolution against a
// depth prepass (which honours the side-cut clipping planes), interleaved-gradient-noise jitter,
// and a screen-space refraction pass (HeatHazePass) for exhaust and flame shimmer.
import * as THREE from 'three';
import { Pass, FullScreenQuad } from 'three/addons/postprocessing/Pass.js';

// ------------------------------------------------------------------ shared state
const G = {
  ready: false, renderer: null, scene: null, camera: null, quality: 'high',
  noise: null, bb: null, depthRT: null, volRT: null, w: 1, h: 1,
  volScene: new THREE.Scene(), hazeScene: new THREE.Scene(),
  composite: null, clip: [], vols: new Set(), hazes: new Set(), fires: new Set(), smokes: new Set(),
  depthMat: null, t: 0,
};
const SH = { // uniforms shared by reference across every fx material
  uNoise: { value: null }, uDepth: { value: null }, uBB: { value: null },
  uRes: { value: new THREE.Vector2(1, 1) }, uProjInv: { value: new THREE.Matrix4() }, uFrame: { value: 0 },
};
const _inv = new THREE.Matrix4(), _pl = new THREE.Plane(), _v = new THREE.Vector3(), _c = new THREE.Vector3(), _sz = new THREE.Vector2();
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const smooth = (a, b, x) => { x = clamp((x - a) / (b - a)); return x * x * (3 - 2 * x); };
const hi = () => G.quality !== 'low';

// ------------------------------------------------------------------ procedural textures
function mulberry32(a) { return () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

function makeNoise(N = 64, seed = 9127) {
  const rnd = mulberry32(seed);
  const perm = new Uint8Array(512);
  const p = Array.from({ length: 256 }, (_, i) => i);
  for (let i = 255; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [p[i], p[j]] = [p[j], p[i]]; }
  for (let i = 0; i < 512; i++) perm[i] = p[i & 255];
  const GR = [[1,1,0],[-1,1,0],[1,-1,0],[-1,-1,0],[1,0,1],[-1,0,1],[1,0,-1],[-1,0,-1],[0,1,1],[0,-1,1],[0,1,-1],[0,-1,-1]];
  const fade = (t) => t * t * t * (t * (t * 6 - 15) + 10);
  const lerp = (a, b, t) => a + (b - a) * t;
  function perlin(x, y, z, P, off) {
    const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
    const xf = x - xi, yf = y - yi, zf = z - zi;
    const g = (i, j, k, dx, dy, dz) => {
      const h = perm[perm[perm[(((i % P) + P) % P + off) & 255] + ((j % P) + P) % P] + ((k % P) + P) % P] % 12;
      const v = GR[h]; return v[0] * dx + v[1] * dy + v[2] * dz;
    };
    const u = fade(xf), v = fade(yf), w = fade(zf);
    return lerp(
      lerp(lerp(g(xi, yi, zi, xf, yf, zf), g(xi + 1, yi, zi, xf - 1, yf, zf), u),
           lerp(g(xi, yi + 1, zi, xf, yf - 1, zf), g(xi + 1, yi + 1, zi, xf - 1, yf - 1, zf), u), v),
      lerp(lerp(g(xi, yi, zi + 1, xf, yf, zf - 1), g(xi + 1, yi, zi + 1, xf - 1, yf, zf - 1), u),
           lerp(g(xi, yi + 1, zi + 1, xf, yf - 1, zf - 1), g(xi + 1, yi + 1, zi + 1, xf - 1, yf - 1, zf - 1), u), v), w);
  }
  const WP = 4, pts = new Float32Array(WP * WP * WP * 3);
  for (let i = 0; i < pts.length; i++) pts[i] = rnd();
  function worley(x, y, z) {
    const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
    let d1 = 9;
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (let c = -1; c <= 1; c++) {
      const cx = xi + a, cy = yi + b, cz = zi + c;
      const id = ((((cx % WP) + WP) % WP) * WP + (((cy % WP) + WP) % WP)) * WP + (((cz % WP) + WP) % WP);
      const dx = cx + pts[id * 3] - x, dy = cy + pts[id * 3 + 1] - y, dz = cz + pts[id * 3 + 2] - z;
      const d = dx * dx + dy * dy + dz * dz; if (d < d1) d1 = d;
    }
    return Math.sqrt(d1);
  }
  const data = new Uint8Array(N * N * N * 4);
  const to8 = (v) => Math.max(0, Math.min(255, Math.round(v * 255)));
  let k = 0;
  for (let z = 0; z < N; z++) for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const fx = x / N, fy = y / N, fz = z / N;
    data[k++] = to8(0.5 + 0.72 * perlin(fx * 4, fy * 4, fz * 4, 4, 0));
    data[k++] = to8(0.5 + 0.72 * perlin(fx * 8, fy * 8, fz * 8, 8, 61));
    data[k++] = to8(0.5 + 0.72 * perlin(fx * 16, fy * 16, fz * 16, 16, 137));
    data[k++] = to8(1 - worley(fx * WP, fy * WP, fz * WP) / 0.9);
  }
  const tex = new THREE.Data3DTexture(data, N, N, N);
  tex.format = THREE.RGBAFormat; tex.type = THREE.UnsignedByteType;
  tex.minFilter = tex.magFilter = THREE.LinearFilter;
  tex.wrapS = tex.wrapT = tex.wrapR = THREE.RepeatWrapping;
  tex.unpackAlignment = 1; tex.generateMipmaps = false; tex.needsUpdate = true;
  return tex;
}

// Blackbody 800 K..3200 K: Planck's law integrated against the CIE 1931 observer
// (Wyman-Sloan-Shirley multi-lobe fit), XYZ -> linear sRGB, normalised to max component 1.
function makeBlackbody(n = 256) {
  const gs = (l, mu, s1, s2) => { const t = (l - mu) / (l < mu ? s1 : s2); return Math.exp(-0.5 * t * t); };
  const data = new Uint8Array(n * 4);
  for (let i = 0; i < n; i++) {
    const K = 800 + 2400 * i / (n - 1);
    let X = 0, Y = 0, Z = 0;
    for (let l = 380; l <= 780; l += 4) {
      const lm = l * 1e-9, B = 1 / (Math.pow(lm, 5) * (Math.exp(1.4388e-2 / (lm * K)) - 1));
      X += B * (1.056 * gs(l, 599.8, 37.9, 31.0) + 0.362 * gs(l, 442.0, 16.0, 26.7) - 0.065 * gs(l, 501.1, 20.4, 26.2));
      Y += B * (0.821 * gs(l, 568.8, 46.9, 40.5) + 0.286 * gs(l, 530.9, 16.3, 31.1));
      Z += B * (1.217 * gs(l, 437.0, 11.8, 36.0) + 0.681 * gs(l, 459.0, 26.0, 13.8));
    }
    let r = 3.2406 * X - 1.5372 * Y - 0.4986 * Z, g = -0.9689 * X + 1.8758 * Y + 0.0415 * Z, b = 0.0557 * X - 0.2040 * Y + 1.0570 * Z;
    r = Math.max(r, 0); g = Math.max(g, 0); b = Math.max(b, 0);
    const m = Math.max(r, g, b) || 1;
    data[i * 4] = Math.round(255 * r / m); data[i * 4 + 1] = Math.round(255 * g / m); data[i * 4 + 2] = Math.round(255 * b / m); data[i * 4 + 3] = 255;
  }
  const tex = new THREE.DataTexture(data, n, 1, THREE.RGBAFormat);
  tex.minFilter = tex.magFilter = THREE.LinearFilter; tex.needsUpdate = true;
  return tex;
}

// ------------------------------------------------------------------ GLSL
const VOL_VS = /* glsl */`
uniform vec3 uBMin; uniform vec3 uBMax; uniform mat4 uL2W;
varying vec3 vL;
void main() { vL = mix(uBMin, uBMax, position + 0.5); gl_Position = projectionMatrix * viewMatrix * uL2W * vec4(vL, 1.0); }`;

const COMMON = /* glsl */`
precision highp float;
precision highp sampler3D;
uniform sampler3D uNoise; uniform highp sampler2D uDepth; uniform sampler2D uBB;
uniform vec2 uRes; uniform mat4 uProjInv; uniform float uFrame;
uniform vec3 uCamL; uniform float uScale; uniform vec3 uBMin; uniform vec3 uBMax;
uniform vec4 uClip[2]; uniform int uNClip; uniform float uTime;
varying vec3 vL;

// interleaved gradient noise (Jimenez 2014), offset per frame: hides banding of the fixed step count
float ign(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
float sceneDist() {
  float d = texelFetch(uDepth, ivec2(gl_FragCoord.xy), 0).x;
  if (d >= 0.99999) return 1e6;
  vec4 v = uProjInv * vec4(gl_FragCoord.xy / uRes * 2.0 - 1.0, d * 2.0 - 1.0, 1.0);
  return length(v.xyz / v.w);
}
vec2 boxHit(vec3 ro, vec3 rd) {
  vec3 iv = 1.0 / rd, a = (uBMin - ro) * iv, b = (uBMax - ro) * iv;
  vec3 mn = min(a, b), mx = max(a, b);
  return vec2(max(max(mn.x, mn.y), mn.z), min(min(mx.x, mx.y), mx.z));
}
bool raySetup(out vec3 ro, out vec3 rd, out float t0, out float t1) {
  ro = uCamL; rd = normalize(vL - uCamL);
  vec2 h = boxHit(ro, rd); t0 = max(h.x, 0.0); t1 = min(h.y, sceneDist() / uScale);
  for (int i = 0; i < 2; i++) {
    if (i >= uNClip) break;
    float dn = dot(uClip[i].xyz, rd), d0 = dot(uClip[i].xyz, ro) + uClip[i].w;
    if (abs(dn) < 1e-6) { if (d0 < 0.0) return false; }
    else { float tc = -d0 / dn; if (dn > 0.0) t0 = max(t0, tc); else t1 = min(t1, tc); }
  }
  return t1 > t0;
}
// 6 octaves from 2 fetches (RGB = Perlin at 4, 8, 16 cells/unit), plus a low-frequency domain warp
float fbm(vec3 q) {
  vec4 a = texture(uNoise, q), b = texture(uNoise, q * 2.63 + vec3(0.31, 0.17, 0.73));
  return dot(a.rgb - 0.5, vec3(1.0, 0.5, 0.25)) + dot(b.rgb - 0.5, vec3(0.14, 0.07, 0.035));
}
vec3 warp(vec3 q, float k) { return q + (texture(uNoise, q * 0.29 + vec3(0.13, 0.71, 0.37)).rgb - 0.5) * k; }
float lin3(float x, float x0, float y0, float x1, float y1) { return mix(y0, y1, clamp((x - x0) / (x1 - x0), 0.0, 1.0)); }
// geometry from FX_API.md (engine-local metres, +X aft)
float skinR(float x) { // core nozzle outer skin, then the free core jet boundary
  if (x < 3.40) return lin3(x, 3.06, 0.545, 3.40, 0.49);
  if (x < 3.72) return lin3(x, 3.40, 0.49, 3.72, 0.392);
  return 0.392;
}
float cowlR(float x) { // IFS outer
  if (x < 1.40) return lin3(x, 1.12, 0.55, 1.40, 0.595);
  if (x < 1.90) return lin3(x, 1.40, 0.595, 1.90, 0.60);
  if (x < 2.40) return lin3(x, 1.90, 0.60, 2.40, 0.585);
  if (x < 2.75) return lin3(x, 2.40, 0.585, 2.75, 0.575);
  return lin3(x, 2.75, 0.575, 3.05, 0.545);
}
float plugR(float x) {
  if (x < 3.45) return lin3(x, 3.147, 0.29, 3.45, 0.27);
  if (x < 3.72) return lin3(x, 3.45, 0.27, 3.72, 0.215);
  if (x < 3.95) return lin3(x, 3.72, 0.215, 3.95, 0.12);
  return lin3(x, 3.95, 0.12, 4.10, 0.0);
}
float caseR(float x) { // core cases (inner wall of the fire zone)
  if (x < 2.14) return lin3(x, 1.80, 0.30, 1.86, 0.39) + 0.01 * step(1.86, x);
  if (x < 2.40) return 0.385;
  return lin3(x, 2.40, 0.385, 3.05, 0.47);
}
`;

// ---------- fire: emission + soot absorption, blackbody colour
const FIRE_FS = /* glsl */`
uniform float uI, uI0, uSurge, uGain, uAbsF, uAbsS, uMinStep; uniform vec3 uWind;

// Coherent turbulent displacement: two warp octaves advected with the flow. Displacing the
// coordinates (instead of adding noise to the field) keeps flames as connected licking tongues.
vec3 turb(vec3 q) {
  vec3 a = texture(uNoise, q * vec3(0.5, 0.42, 0.5) + vec3(0.11, 0.31, 0.71)).rgb - 0.5;
  vec3 b = texture(uNoise, q * vec3(1.25, 1.0, 1.25) + vec3(0.63, 0.27, 0.41)).gbr - 0.5;
  return a * vec3(1.0, 1.4, 1.0) + b * 0.75;
}

float fieldTail(vec3 p, out float trav) {
  float wx = max(uWind.x, 0.0);
  float U = 3.2 + wx * 0.9;               // exit velocity of the motoring flow + wind (m/s)
  float B = 9.5;                          // buoyant acceleration of the hot column (m/s^2)
  vec3 q = p - vec3(U * 0.65, 1.9, uWind.z * 0.5) * uTime;
  float dx0 = p.x - 3.72;
  vec3 pd = p + turb(q) * (0.18 + 0.55 * clamp(dx0 * 0.45, 0.0, 1.0));
  float dx = pd.x - 3.72;
  float tau = max(dx, 0.0) / U;
  float slope = B * tau / U;
  float yc = 0.5 * B * tau * tau, zc = uWind.z * tau;
  float s = max(dx, 0.0) + yc * 0.65;
  float L = max(uI * (1.1 + 2.7 * uSurge) * (1.0 + wx * 0.03), 0.05);
  float r = length(pd.yz);
  float rp = plugR(p.x);
  float rm = 0.5 * (rp + 0.385), hw = max(0.5 * (0.385 - rp), 0.03);
  float ring = 1.0 - abs(length(p.yz) - rm) / hw;
  float rad = 0.30 + 0.30 * pow(s + 0.01, 0.75);
  float d = length(vec2((pd.y - yc) / sqrt(1.0 + slope * slope), pd.z - zc)) / rad;
  float shape = mix(ring, 1.0 - d, smoothstep(-0.05, 0.45, dx0));
  shape = dx0 < -0.5 ? -2.0 : shape;
  trav = clamp(s / L, 0.0, 1.3);
  float n = fbm(q * vec3(2.2, 2.8, 2.8));
  return shape * 0.9 - trav * 1.05 + 0.26 + n * 0.55 - (1.0 - uI) * 0.35;
}

float fieldNac(vec3 p, out float trav) {
  float wx = max(uWind.x, 0.0);
  vec3 q = p - vec3(0.35 + wx * 0.4, 2.8, uWind.z * 0.3) * uTime;
  vec3 pd = p + turb(q * 1.5) * vec3(0.16, 0.12, 0.16) * (0.6 + 0.8 * clamp(p.y, 0.0, 1.5));
  float n = fbm(q * vec3(3.4, 1.05, 3.4));   // stretched upward: licking tongues rather than puffs
  float x = pd.x, r = length(pd.yz), up = pd.y / max(r, 1e-3);
  float F = -3.0; trav = 1.0;
  // 1) inside the core compartment (fire zone x 1.6-2.6, venting aft to the gap at 3.05)
  if (p.x > 1.5 && p.x < 3.1 && length(p.yz) > 0.30 && length(p.yz) < 0.62) {
    float rr = length(p.yz), rin = caseR(p.x), rout = cowlR(p.x) - 0.03;
    float b = min(min((p.x - 1.6) / 0.25, (3.06 - p.x) / 0.06), min((rr - rin) / 0.04, (rout - rr) / 0.03));
    float zone = 1.0 - smoothstep(2.6, 3.05, p.x) * 0.5;
    float fl = fbm(warp(q * vec3(2.4, 1.5, 2.4), 0.8));
    float f = clamp(b, -1.0, 1.0) * 0.45 + 0.1 * zone + fl * 1.0 - (1.0 - uI) * 0.75;
    if (f > F) { F = f; trav = 0.35 + 0.25 * clamp((p.x - 2.6) / 0.45, 0.0, 1.0); }
  }
  // 2) sheet licking out of the core cowl aft gap, hugging the core nozzle skin
  {
    float sx = x - 3.05;
    float h = r - skinR(x);
    float Lx = 0.3 + 0.55 * uI + 0.05 * wx;
    float th = 0.06 + 0.42 * max(sx, 0.0) + 0.08 * max(up + 0.3, 0.0);
    float ang = mix(0.5, 1.0, 0.5 + 0.5 * up);
    float f = (1.0 - max(h, 0.0) / th - max(-h, 0.0) / 0.015) * ang - max(sx, 0.0) / Lx * 1.05 + 0.1 + n * 0.35 - (1.0 - uI) * 0.55;
    f = p.x < 3.03 ? -3.0 : f;
    if (f > F) { F = f; trav = clamp(sx / Lx, 0.0, 1.0) * 0.8; }
  }
  // 3) buoyant column rising over the top of the core nozzle (bent aft by the wind)
  {
    float hgt = pd.y - 0.42;
    float lean = clamp(wx / 2.2, 0.0, 6.0);
    float xc = 3.28 + max(hgt, 0.0) * lean * 0.55;
    float Lc = (0.5 + 1.3 * uI) / (1.0 + 0.12 * wx);
    float wxr = 0.32 + 0.25 * max(hgt, 0.0);
    float wz = mix(0.62, 0.42, smoothstep(0.0, 1.0, hgt));   // stays wide: wraps past the 0.34 m pylon
    float d = length(vec2((x - xc) / wxr, pd.z / wz));
    float f = 1.0 - d - max(hgt, 0.0) / Lc * 1.05 + 0.1 + n * 0.38 - (1.0 - uI) * 0.45 - max(-hgt - 0.12, 0.0) * 4.0;
    if (f > F) { F = f; trav = clamp(max(hgt, 0.0) / Lc, 0.0, 1.2); }
  }
  // 4) lower bifurcation (theta 180): tongues into the fan duct and out of the fan nozzle bottom
  if (pd.y < -0.45) {
    float sb = x - 2.25;
    float Lb = 0.45 + 0.3 * uI + 0.05 * wx;
    float f = 1.0 - abs(pd.z) / (0.04 + 0.16 * max(sb, 0.0)) - abs(r - 0.66) / (0.06 + 0.12 * clamp(sb + 0.3, 0.0, 1.0))
            - max(sb, 0.0) / Lb - max(-sb - 0.1, 0.0) * 2.5 + 0.05 + n * 0.4 - (1.0 - uI) * 0.6;
    f = (x < 1.15 || x > 2.25 + Lb + 0.4) ? -3.0 : f;
    if (f > F) { F = f; trav = clamp(sb / Lb, 0.0, 1.0) * 0.7 + 0.15; }
  }
  return F;
}

void main() {
  vec3 ro, rd; float t0, t1;
  if (!raySetup(ro, rd, t0, t1)) discard;
  int n = clamp(int(ceil((t1 - t0) / uMinStep)), 8, STEPS);
  float dt = (t1 - t0) / float(n), dtw = dt * uScale;
  float t = t0 + dt * ign(gl_FragCoord.xy + 5.588238 * uFrame);
  vec3 col = vec3(0.0); float T = 1.0;
  for (int i = 0; i < STEPS; i++) {
    if (i >= n || t > t1) break;
    vec3 p = ro + rd * t; t += dt;
    float trav; float F = FIELD(p, trav);
    if (F < -0.4) { t += dt * clamp(-F - 0.4, 0.0, 1.5); continue; }   // empty-space skip
    float em = smoothstep(0.0, 0.13, F);
    float temp = clamp(F * 1.2 + 0.08 + 0.22 * (1.0 - smoothstep(0.0, 0.35, trav)), 0.0, 1.0) * (1.0 - 0.55 * min(trav, 1.0)) * em;
    float soot = (1.0 - em) * smoothstep(-0.4, 0.0, F) * smoothstep(0.25, 0.85, trav) + em * smoothstep(0.6, 1.1, trav) * 0.5;
    float K = 900.0 + 1750.0 * temp;   // dull red at the edges up to yellow-white in the hottest tongues
    vec3 bb = texture(uBB, vec2(clamp((K - 800.0) / 2400.0, 0.0, 1.0), 0.5)).rgb;
    // saturated flame ramp (deep red -> orange -> yellow), blended with the blackbody only in the hottest cores, so tone mapping
    // does not wash the whole flame to beige
    // (AgX tone mapping pulls bright colours toward white, so the ramp is pushed well past orange to land on orange)
    vec3 ramp = mix(vec3(1.0, 0.04, 0.0), vec3(1.0, 0.2, 0.005), smoothstep(0.05, 0.45, temp));
    ramp = mix(ramp, vec3(1.0, 0.42, 0.04), smoothstep(0.45, 0.85, temp));
    ramp = mix(ramp, bb, smoothstep(0.85, 1.0, temp) * 0.5);
    vec3 E = ramp * uGain * pow(temp, 2.6);
    float sig = (em * uAbsF + soot * uAbsS);
    float a = exp(-sig * dtw);
    col += T * E * (sig > 1e-3 ? (1.0 - a) / sig : dtw);
    T *= a;
    if (T < 0.01) break;
  }
  gl_FragColor = vec4(col * uI0, mix(1.0, T, uI0));
}`;

// ---------- scattering media (smoke, agent): single scattering with a one-tap shadow
const SCATTER_FS = /* glsl */`
uniform float uSigma, uAlbedo, uMinStep, uGlow, uGlowR, uShadowD; uniform vec3 uKey, uAmb, uLightL, uGlowCol, uGlowPos, uWind;
// smoke
uniform vec3 uSrc, uVn, uE1, uE2; uniform float uR0, uSpread, uLife, uRate, uSpeed, uLen;
// agent
uniform float uAge, uEnv, uNozA, uNozB;

float smokeD(vec3 p) {
  vec3 rel = p - uSrc; float a = dot(rel, uVn);
  if (a < -uR0 || a > uLen) return 0.0;
  float aa = max(a, 0.0), r = uR0 + uSpread * aa;
  vec3 perp = rel - uVn * a; float pr = length(perp) / r;
  if (pr > 1.3) return 0.0;
  float s = uR0 / r, sg = (uR0 / uSpread) * log(r / uR0);
  vec3 q = vec3(dot(perp, uE1) * s, dot(perp, uE2) * s, sg - uTime * uSpeed) * 1.5;
  q = warp(q, 1.2);
  vec4 A = texture(uNoise, q), B = texture(uNoise, q * 2.45 + vec3(0.5, 0.2, 0.9));
  float bil = A.a * 0.6 + B.a * 0.3 + (A.r - 0.5) * 0.5 + (B.g - 0.5) * 0.25;
  float d = (1.0 - pr) * 1.15 - (1.0 - bil) * 0.85 + 0.25;
  float fade = exp(-aa / uLife) * smoothstep(-uR0, 0.25, a) * (1.0 - smoothstep(uLen * 0.8, uLen, a));
  return clamp(d * 2.2, 0.0, 1.0) * fade * uRate;
}
float angD(float a, float b) { float d = abs(a - b); return min(d, 6.2831853 - d); }
float agentD(vec3 p) {
  float x = p.x, r = length(p.yz), th = atan(-p.z, p.y);
  float D = 0.0;
  // fills the compartment from two nozzles at x 1.75
  float rin = caseR(x), rout = cowlR(x) - 0.025;
  float inside = smoothstep(-0.015, 0.015, min(r - rin, rout - r)) * smoothstep(1.55, 1.62, x) * (1.0 - smoothstep(3.0, 3.08, x));
  float sp = min(3.3, uAge * 7.0);
  float da = min(angD(th, uNozA), angD(th, uNozB));
  float front = 1.0 - smoothstep(sp - 0.7, sp, da);
  float ax = 1.0 - smoothstep(uAge * 3.2, uAge * 3.2 + 0.25, abs(x - 1.75));
  float jet = exp(-da * da * 30.0) * exp(-abs(x - 1.75) * 6.0) * smoothstep(1.2, 0.0, uAge) * 3.0;
  D += inside * (front * ax + jet);
  // puffs out of the aft gap, then the lower bifurcation
  float ap = max(uAge - 0.25, 0.0);
  float wx = max(uWind.x, 0.0);
  float px = x - (3.1 + ap * (0.35 + 0.35 * wx) - ap * ap * 0.03 * wx);
  float pr = r - (0.58 + 0.42 * (1.0 - exp(-ap * 1.5)));
  float rad = 0.07 + 0.35 * (1.0 - exp(-ap * 0.9));
  float ring = 1.0 - length(vec2(px * 0.75, pr)) / rad;
  D += ap > 0.0 ? smoothstep(0.0, 0.7, ring) * 1.1 * exp(-ap * 0.25) : 0.0;
  float bx = x - (2.75 + ap * (0.25 + 0.3 * wx));
  float br = length(vec2(bx * 0.7, (p.y + 0.72 + ap * 0.08) * 1.0)) ;
  float bz = abs(p.z) / (0.12 + ap * 0.35);
  D += ap > 0.0 ? smoothstep(0.0, 0.6, 1.0 - length(vec2(br / (0.1 + 0.3 * (1.0 - exp(-ap))), bz))) * 0.8 : 0.0;
  vec3 q = (p - vec3(0.25 + wx * 0.3, 0.25, 0.0) * uTime) * 2.3;
  q = warp(q, 1.0);
  float n = fbm(q);
  return clamp(D * (0.6 + n * 1.6), 0.0, 2.0) * uEnv;
}

void main() {
  vec3 ro, rd; float t0, t1;
  if (!raySetup(ro, rd, t0, t1)) discard;
  int n = clamp(int(ceil((t1 - t0) / uMinStep)), 8, STEPS);
  float dt = (t1 - t0) / float(n), dtw = dt * uScale;
  float t = t0 + dt * ign(gl_FragCoord.xy + 5.588238 * uFrame);
  vec3 col = vec3(0.0); float T = 1.0;
  float mu = dot(rd, uLightL);
  float phase = 0.6 + 0.8 * pow(max(mu, 0.0), 3.0); // mild forward lobe
  for (int i = 0; i < STEPS; i++) {
    if (i >= n) break;
    vec3 p = ro + rd * t; t += dt;
    float D = FIELD(p);
    if (D < 0.002) continue;
    float Ds = FIELD(p + uLightL * uShadowD);
    float Tl = exp(-Ds * uSigma * uShadowD * uScale * 1.3);
    float gd = length(p - uGlowPos);
    vec3 glow = uGlowCol * uGlow * exp(-gd * gd / (uGlowR * uGlowR)) * (uAlbedo + 0.12);
    vec3 Li = uAlbedo * (uKey * Tl * phase + uAmb * (0.45 + 0.55 * Tl)) + glow;
    float sig = D * uSigma;
    float a = exp(-sig * dtw);
    col += T * Li * (1.0 - a);
    T *= a;
    if (T < 0.01) break;
  }
  gl_FragColor = vec4(col, T);
}`;

// ---------- exhaust visualisation: emissive temperature field, colour map blue -> amber -> white
const VIS_FS = /* glsl */`
uniform float uCore, uFan, uRev, uMinStep, uGainV;
vec3 cmap(float t) {
  vec3 c0 = vec3(0.01, 0.03, 0.22), c1 = vec3(0.03, 0.18, 0.85), c2 = vec3(0.95, 0.38, 0.05), c3 = vec3(1.0, 0.72, 0.3), c4 = vec3(1.0, 0.96, 0.88);
  return t < 0.25 ? mix(c0, c1, t / 0.25) : t < 0.5 ? mix(c1, c2, (t - 0.25) / 0.25) : t < 0.75 ? mix(c2, c3, (t - 0.5) / 0.25) : mix(c3, c4, (t - 0.75) / 0.25);
}
void main() {
  vec3 ro, rd; float t0, t1;
  if (!raySetup(ro, rd, t0, t1)) discard;
  int n = clamp(int(ceil((t1 - t0) / uMinStep)), 8, STEPS);
  float dt = (t1 - t0) / float(n), dtw = dt * uScale;
  float t = t0 + dt * ign(gl_FragCoord.xy + 5.588238 * uFrame);
  vec3 col = vec3(0.0); float T = 1.0;
  for (int i = 0; i < STEPS; i++) {
    if (i >= n) break;
    vec3 p = ro + rd * t; t += dt;
    float x = p.x, r = length(p.yz);
    vec3 q = (p - vec3(9.0, 0.0, 0.0) * uTime) * vec3(0.7, 1.6, 1.6);
    float nz = fbm(warp(q, 0.8));
    // core jet: annulus at the exit, merging into a spreading hot column
    float dx = x - 3.72;
    float rc = 0.30 + 0.085 * max(dx, 0.0);
    float ringC = 1.0 - smoothstep(0.0, 0.09, abs(r - 0.5 * (plugR(x) + 0.385)) - 0.5 * (0.385 - plugR(x)));
    float colC = exp(-pow(r / rc, 2.0) * 2.2);
    float core = mix(ringC * step(3.2, x), colC, smoothstep(0.0, 0.6, dx)) * exp(-max(dx, 0.0) / 4.5) * step(3.2, x);
    core *= 1.0 + nz * 0.8;
    // fan stream: annulus between the core cowl / nozzle skin and r 0.80, mixing outwards
    float fx = x - 2.8;
    float rj = 0.80 + 0.07 * max(fx, 0.0);
    float rIn = x < 3.72 ? skinR(x) : 0.0;
    float fan = smoothstep(rj + 0.12, rj - 0.1, r) * smoothstep(rIn - 0.01, rIn + 0.04, r) * smoothstep(2.6, 2.85, x) * exp(-max(fx, 0.0) / 6.0);
    fan *= (1.0 - uRev) * (1.0 + nz * 0.9);
    // reverse: fan air blown forward and out through the cascades (parts.json: x 1.10-1.60, r 0.93-1.06)
    float rv = 0.0;
    if (uRev > 0.0) {
      vec2 d2 = vec2(x - 1.38, r - 1.08);
      float al = dot(d2, vec2(-0.6, 0.8)), pe = dot(d2, vec2(0.8, 0.6));
      rv = uRev * exp(-max(al, 0.0) / 1.0) * smoothstep(0.0, 0.1, al + 0.05) * exp(-pe * pe / pow(0.18 + 0.35 * max(al, 0.0), 2.0)) * (1.0 + nz);
    }
    float coreT = clamp(core * uCore * 1.25, 0.0, 1.2);
    float fanP = clamp((fan + rv) * uFan, 0.0, 2.0) * (1.0 - smoothstep(0.04, 0.35, coreT));
    float temp = max(coreT, 0.18 * fanP);
    float dens = fanP * 0.3 + coreT * 0.75;
    vec3 E = cmap(clamp(temp, 0.0, 1.0)) * dens * uGainV;
    float sig = dens * 0.35;
    float a = exp(-sig * dtw);
    col += T * E * dtw;
    T *= a;
  }
  gl_FragColor = vec4(col, T);
}`;

// ---------- heat haze: integrate refractive "hot gas" along the ray, output a screen offset
const HAZE_FS = /* glsl */`
uniform float uKCore, uKFan, uMinStep, uMode, uSpeed;
uniform vec3 uSrc, uFlow; uniform float uRad, uLen, uK;
float hazeD(vec3 p, out vec3 v) {
  if (uMode < 0.5) { // exhaust jets
    float x = p.x, r = length(p.yz);
    float dx = x - 3.72;
    float rc = 0.34 + 0.11 * max(dx, 0.0);
    float core = uKCore * smoothstep(-0.1, 0.15, dx) * exp(-max(dx, 0.0) / 2.6) * exp(-pow(r / rc, 2.0) * 1.6);
    float fx = x - 2.8;
    float rj = 0.80 + 0.06 * max(fx, 0.0), rIn = x < 3.72 ? skinR(x) : 0.0;
    float fan = uKFan * smoothstep(rj + 0.1, rj - 0.12, r) * smoothstep(rIn, rIn + 0.05, r) * smoothstep(2.7, 2.95, x) * exp(-max(fx, 0.0) / 3.0);
    v = vec3(1.0, 0.0, 0.0) * uSpeed;
    return core + fan * 0.6;
  }
  // buoyant plume above a fire
  vec3 rel = p - uSrc; vec3 fn = normalize(uFlow);
  float a = dot(rel, fn); vec3 pe = rel - fn * a;
  float rad = uRad + 0.3 * max(a, 0.0);
  v = uFlow;
  return uK * smoothstep(-0.2, 0.2, a) * exp(-max(a, 0.0) / uLen) * exp(-dot(pe, pe) / (rad * rad) * 1.5);
}
void main() {
  vec3 ro, rd; float t0, t1;
  if (!raySetup(ro, rd, t0, t1)) discard;
  int n = clamp(int(ceil((t1 - t0) / uMinStep)), 4, STEPS);
  float dt = (t1 - t0) / float(n), dtw = dt * uScale;
  float t = t0 + dt * 0.5;   // no jitter: the offset field must stay smooth or edges tear
  vec2 off = vec2(0.0); float w = 0.0, dist = 0.0;
  for (int i = 0; i < STEPS; i++) {
    if (i >= n) break;
    vec3 p = ro + rd * t;
    vec3 v; float d = hazeD(p, v);
    if (d > 1e-4) {
      // streaky turbulence: stretched along the flow, scrolled with it, boiled by a second octave
      vec3 q = (p - v * uTime) * vec3(0.55, 1.5, 1.5);
      vec4 A = texture(uNoise, q), B = texture(uNoise, q * 1.7 + vec3(0.0, 0.0, uTime * 0.9));
      vec2 nv = (A.rg - 0.5) + (B.rg - 0.5) * 0.5;
      off += nv * d * dtw; w += d * dtw; dist += t * uScale * d * dtw;
    }
    t += dt;
  }
  gl_FragColor = vec4(off, dist, w);
}`;

// ------------------------------------------------------------------ volume plumbing
const BOX = new THREE.BoxGeometry(1, 1, 1);
const BLEND_VOL = { blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.SrcAlphaFactor,
  blendEquationAlpha: THREE.AddEquation, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.SrcAlphaFactor };
const BLEND_ADD = { blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
  blendEquationAlpha: THREE.AddEquation, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneFactor };

class Volume {
  constructor(anchor, fs, uniforms, defines, { haze = false, clipped = true } = {}) {
    this.anchor = anchor; this.active = false; this.clipped = clipped; this.haze = haze; this.dist = 0;
    this.mat = new THREE.ShaderMaterial({
      vertexShader: VOL_VS, fragmentShader: COMMON + fs, defines,
      uniforms: { ...SH, uL2W: { value: new THREE.Matrix4() }, uCamL: { value: new THREE.Vector3() }, uScale: { value: 1 },
        uBMin: { value: new THREE.Vector3(-1, -1, -1) }, uBMax: { value: new THREE.Vector3(1, 1, 1) },
        uClip: { value: [new THREE.Vector4(), new THREE.Vector4()] }, uNClip: { value: 0 }, uTime: { value: 0 }, ...uniforms },
      side: THREE.BackSide, transparent: true, depthTest: false, depthWrite: false, ...(haze ? BLEND_ADD : BLEND_VOL),
    });
    this.u = this.mat.uniforms;
    this.mesh = new THREE.Mesh(BOX, this.mat);
    this.mesh.frustumCulled = false; this.mesh.matrixAutoUpdate = false; this.mesh.visible = false;
    (haze ? G.hazeScene : G.volScene).add(this.mesh);
    (haze ? G.hazes : G.vols).add(this);
  }
  setBounds(x0, y0, z0, x1, y1, z1) { this.u.uBMin.value.set(x0, y0, z0); this.u.uBMax.value.set(x1, y1, z1); }
  prepare(camera) {
    this.mesh.visible = this.active;
    if (!this.active) return;
    const u = this.u, M = this.anchor.matrixWorld;
    u.uL2W.value.copy(M); _inv.copy(M).invert();
    u.uCamL.value.setFromMatrixPosition(camera.matrixWorld).applyMatrix4(_inv);
    u.uScale.value = M.getMaxScaleOnAxis();
    let n = 0;
    if (this.clipped) for (const pl of G.clip) { if (n >= 2) break; _pl.copy(pl).applyMatrix4(_inv); u.uClip.value[n++].set(_pl.normal.x, _pl.normal.y, _pl.normal.z, _pl.constant); }
    u.uNClip.value = n;
    _c.addVectors(u.uBMin.value, u.uBMax.value).multiplyScalar(0.5).applyMatrix4(M);
    this.dist = _c.distanceTo(_v.setFromMatrixPosition(camera.matrixWorld));
  }
  dispose() { this.mesh.removeFromParent(); this.mat.dispose(); G.vols.delete(this); G.hazes.delete(this); }
}

function anchorOn(parent) { const a = new THREE.Object3D(); a.name = 'fx-anchor'; parent.add(a); return a; }
function lightDirLocal(anchor) { // a fixed key from above-front, in anchor space
  return _v.set(-0.35, 1, 0.45).normalize().transformDirection(_inv.copy(anchor.matrixWorld).invert()).clone();
}
// smooth deterministic 1D noise for flicker / surge
function n1(t, s = 0) { const i = Math.floor(t), f = t - i, h = (k) => { const x = Math.sin((k + s * 57.31) * 127.1) * 43758.5453; return x - Math.floor(x); }; const u = f * f * (3 - 2 * f); return h(i) * (1 - u) + h(i + 1) * u; }
function flicker(t, s) { return 0.62 + 0.22 * n1(t * 9.0, s) + 0.12 * n1(t * 23.0, s + 3) + 0.08 * Math.sin(t * 41 + s); }

// ------------------------------------------------------------------ public: init / frame / clipping
export function init({ renderer, scene, camera, quality = 'high' }) {
  if (G.ready) return;
  Object.assign(G, { renderer, scene, camera, quality });
  G.noise = makeNoise(64); G.bb = makeBlackbody();
  SH.uNoise.value = G.noise; SH.uBB.value = G.bb;
  const dt = new THREE.DepthTexture(1, 1); dt.type = THREE.UnsignedIntType;
  G.depthRT = new THREE.WebGLRenderTarget(1, 1, { depthTexture: dt, depthBuffer: true });
  G.volRT = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false });
  G.volRT.texture.minFilter = G.volRT.texture.magFilter = THREE.LinearFilter;
  SH.uDepth.value = dt;
  G.depthMat = new THREE.MeshBasicMaterial({ colorWrite: false, side: THREE.DoubleSide });
  // fullscreen composite, drawn last inside the page's own render pass
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
  G.composite = new THREE.Mesh(geo, new THREE.ShaderMaterial({
    uniforms: { tVol: { value: G.volRT.texture } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: `uniform sampler2D tVol; varying vec2 vUv;
      void main(){
        // 5-tap rotated-grid filter while upsampling: removes the per-pixel jitter grain of the march
        vec2 px = 1.0 / vec2(textureSize(tVol, 0));
        vec4 v = texture2D(tVol, vUv) * 0.36 + 0.16 * (texture2D(tVol, vUv + px * vec2(0.95, 0.4)) + texture2D(tVol, vUv + px * vec2(-0.4, 0.95))
               + texture2D(tVol, vUv + px * vec2(-0.95, -0.4)) + texture2D(tVol, vUv + px * vec2(0.4, -0.95)));
        if (v.a > 0.999 && dot(v.rgb, vec3(1.0)) < 1e-4) discard;
        gl_FragColor = vec4(v.rgb, v.a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
    transparent: true, depthTest: false, depthWrite: false, ...BLEND_VOL, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
  }));
  G.composite.frustumCulled = false; G.composite.renderOrder = 1e6; G.composite.visible = false;
  G.composite.userData.fxNoDepth = true; G.composite.name = 'fx-composite';
  scene.add(G.composite);
  G.ready = true;
}

export function setClipping(planes) {
  G.clip.length = 0; for (const p of planes || []) G.clip.push(p);
  G.depthMat.clippingPlanes = G.clip.length ? G.clip.slice() : null; G.depthMat.needsUpdate = true;
  for (const m of glowMats) { m.clippingPlanes = G.clip.length ? G.clip.slice() : null; m.needsUpdate = true; }
}

const _hidden = [], _cc = new THREE.Color();
export function beginFrame(renderer = G.renderer, scene = G.scene, camera = G.camera) {
  if (!G.ready) return;
  renderer.getSize(_sz);
  const k = hi() ? 0.5 : 0.34;
  const w = Math.max(1, Math.round(_sz.x * k)), h = Math.max(1, Math.round(_sz.y * k));
  if (w !== G.w || h !== G.h) { G.w = w; G.h = h; G.depthRT.setSize(w, h); G.volRT.setSize(w, h); }
  SH.uRes.value.set(w, h);
  scene.updateMatrixWorld(); camera.updateMatrixWorld();
  SH.uProjInv.value.copy(camera.projectionMatrixInverse);
  SH.uFrame.value = Math.floor(G.t * 60) % 64;

  let anyVol = false; for (const v of G.vols) if (v.active) { anyVol = true; break; }
  let anyHaze = false; for (const v of G.hazes) if (v.active) { anyHaze = true; break; }
  G.composite.visible = false;
  if (!anyVol && !anyHaze) return;

  const prevRT = renderer.getRenderTarget(), prevAuto = renderer.autoClear, prevBg = scene.background, prevOv = scene.overrideMaterial;
  renderer.getClearColor(_cc); const prevA = renderer.getClearAlpha(); const prevSh = renderer.shadowMap.autoUpdate;
  // 1) depth prepass at reduced resolution (honours clipping, skips non-depth-writing things)
  _hidden.length = 0;
  scene.traverseVisible((o) => {
    if (!(o.isMesh || o.isSprite || o.isPoints || o.isLine)) return;
    const m = Array.isArray(o.material) ? o.material[0] : o.material;
    if (o.isSprite || o.isPoints || o.isLine || o.userData.fxNoDepth || (m && ((m.transparent && !m.depthWrite) || m.colorWrite === false || m.visible === false))) _hidden.push(o);
  });
  for (const o of _hidden) o.visible = false;
  scene.background = null; scene.overrideMaterial = G.depthMat; renderer.shadowMap.autoUpdate = false; renderer.autoClear = false;
  renderer.setRenderTarget(G.depthRT); renderer.setClearColor(0x000000, 0); renderer.clear(true, true, false);
  renderer.render(scene, camera);
  scene.overrideMaterial = prevOv; scene.background = prevBg;
  for (const o of _hidden) o.visible = true;
  // 2) volumes, sorted back to front, at the same resolution
  if (anyVol) {
    const list = [...G.vols].filter((v) => { v.prepare(camera); return v.active; }).sort((a, b) => b.dist - a.dist);
    list.forEach((v, i) => { v.mesh.renderOrder = i; });
    renderer.setRenderTarget(G.volRT); renderer.setClearColor(0x000000, 1); renderer.clear(true, false, false);
    renderer.render(G.volScene, camera);
    G.composite.visible = true;
  }
  renderer.setRenderTarget(prevRT); renderer.setClearColor(_cc, prevA); renderer.autoClear = prevAuto; renderer.shadowMap.autoUpdate = prevSh;
}

function tick(t) { if (t > G.t || t < G.t - 1) G.t = t; }
function need() { if (!G.ready) throw new Error('FX.init() first'); }

// ------------------------------------------------------------------ fire
export function createFire({ parent, kind = 'nacelle' }) {
  need();
  const anchor = anchorOn(parent);
  const tail = kind === 'tailpipe';
  const vol = new Volume(anchor, FIRE_FS, {
    uI: { value: 0 }, uI0: { value: 0 }, uSurge: { value: 0.5 }, uGain: { value: tail ? 28 : 40 }, uAbsF: { value: 3.2 }, uAbsS: { value: tail ? 7.0 : 4.5 },
    uMinStep: { value: 0.03 }, uWind: { value: new THREE.Vector3() },
  }, { STEPS: hi() ? 48 : 24, FIELD: tail ? 'fieldTail' : 'fieldNac' });
  const haze = new Volume(anchor, HAZE_FS, {
    uKCore: { value: 0 }, uKFan: { value: 0 }, uMinStep: { value: 0.12 }, uMode: { value: 1 }, uSpeed: { value: 0 },
    uSrc: { value: new THREE.Vector3() }, uFlow: { value: new THREE.Vector3(0, 2, 0) }, uRad: { value: 0.4 }, uLen: { value: 1.5 }, uK: { value: 0 },
  }, { STEPS: hi() ? 12 : 7 }, { haze: true, clipped: false });
  const spots = tail ? [[4.35, 0.3, 0, 0xff8a3a, 5], [5.2, 1.1, 0, 0xff7a2a, 5]] : [[3.5, 0.75, 0.95, 0xff8236, 2.0], [2.15, 0.47, 0, 0xff7030, 0.6], [3.5, 0.75, -0.95, 0xff8236, 2.0]];
  const lights = spots.map(([x, y, z, c, base], i) => {
    const L = new THREE.PointLight(c, 0, i === 1 && !tail ? 0.9 : 6, 2); L.position.set(x, y, z); L.userData.base = base; L.userData.p0 = [x, y, z]; parent.add(L); return L;
  });
  let I = 0; const wind = new THREE.Vector3();
  const fire = {
    kind, lights, anchor, _haze: haze,
    get intensity() { return I; },
    setIntensity(v) { I = clamp(v); },
    setWind(w) { wind.set(w[0] || 0, w[1] || 0, w[2] || 0); },
    update(dt, t) {
      tick(t);
      const on = I > 0.002;
      vol.active = on; haze.active = on;
      const wx = Math.max(wind.x, 0);
      for (const [i, L] of lights.entries()) {
        L.intensity = on ? L.userData.base * I * flicker(t, i * 1.7 + (tail ? 5 : 0)) : 0;
        const p = L.userData.p0; L.position.set(p[0] + (i === 1 && !tail ? 0 : Math.min(wx * 0.04, 1.2)), p[1], p[2]);
      }
      if (!on) return;
      const u = vol.u;
      u.uI.value = I; u.uI0.value = smooth(0.0, 0.08, I); u.uTime.value = t; u.uWind.value.copy(wind);
      u.uSurge.value = tail ? 0.35 + 0.65 * n1(t * 0.9, 11) : 0.5;
      if (tail) {
        const U = 3.2 + wx * 0.9, L = I * (1.1 + 2.7) * (1 + wx * 0.03), tau = L / U;
        const rise = Math.min(0.5 * 9.5 * tau * tau, 3.4);
        vol.setBounds(3.15, -0.6, -1.1 + Math.min(0, wind.z), 3.72 + L + 1.0, 0.8 + rise + 0.6, 1.1 + Math.max(0, wind.z));
        haze.u.uSrc.value.set(3.72 + Math.min(L, 1.5) * 0.7, 0.4 + rise * 0.6, 0); haze.u.uRad.value = 0.55;
      } else {
        const Lc = (0.4 + 1.25 * I) / (1 + 0.12 * wx), Lx = 0.22 + 0.5 * I + 0.05 * wx;
        vol.setBounds(1.5, -1.05, -0.78, Math.max(3.05 + Lx + 0.45, 3.24 + (0.42 + Lc) * Math.min(wx / 2.2, 6) * 0.55 + 0.9), 0.42 + Lc + 0.55, 0.78);
        haze.u.uSrc.value.set(3.3 + Math.min(wx * 0.05, 1), 0.55 + Lc * 0.8, 0); haze.u.uRad.value = 0.4;
      }
      haze.u.uK.value = 1.3 * I; haze.u.uTime.value = t; haze.u.uLen.value = 1.4;
      haze.u.uFlow.value.set(wx * 0.8 + 0.1, 2.2, wind.z * 0.8);
      const s = haze.u.uSrc.value, fl = haze.u.uFlow.value.clone().normalize();
      const e = s.clone().addScaledVector(fl, 4);
      haze.setBounds(Math.min(s.x, e.x) - 1.2, s.y - 0.4, -1.4, Math.max(s.x, e.x) + 1.2, e.y + 1.0, 1.4);
    },
    dispose() { vol.dispose(); haze.dispose(); lights.forEach((L) => L.removeFromParent()); anchor.removeFromParent(); G.fires.delete(fire); },
  };
  G.fires.add(fire);
  return fire;
}

// ------------------------------------------------------------------ smoke
const TONES = { soot: [0.022, 1.0], grey: [0.2, 0.8], white: [0.72, 0.55] }; // albedo, extinction scale
export function createSmoke({ parent, source = 'nacelle' }) {
  need();
  const anchor = anchorOn(parent);
  const tail = source === 'tailpipe';
  const vol = new Volume(anchor, SCATTER_FS, {
    uSigma: { value: 9 }, uAlbedo: { value: 0.07 }, uMinStep: { value: 0.06 }, uGlow: { value: 0 }, uGlowR: { value: 0.7 }, uShadowD: { value: 0.35 },
    uKey: { value: new THREE.Vector3(1.2, 1.17, 1.12) }, uAmb: { value: new THREE.Vector3(0.1, 0.115, 0.14) }, uLightL: { value: new THREE.Vector3(0, 1, 0) },
    uGlowCol: { value: new THREE.Vector3(1.0, 0.42, 0.12) }, uGlowPos: { value: new THREE.Vector3() }, uWind: { value: new THREE.Vector3() },
    uSrc: { value: new THREE.Vector3() }, uVn: { value: new THREE.Vector3(0, 1, 0) }, uE1: { value: new THREE.Vector3(1, 0, 0) }, uE2: { value: new THREE.Vector3(0, 0, 1) },
    uR0: { value: 0.3 }, uSpread: { value: 0.3 }, uLife: { value: 3.5 }, uRate: { value: 0 }, uSpeed: { value: 0.6 }, uLen: { value: 7 },
    uAge: { value: 0 }, uEnv: { value: 0 }, uNozA: { value: 0 }, uNozB: { value: 0 },
  }, { STEPS: hi() ? 40 : 20, FIELD: 'smokeD' });
  let rate = 0, tone = 'soot'; const wind = new THREE.Vector3();
  const smoke = {
    source, anchor,
    setRate(v) { rate = clamp(v); }, setTone(t) { if (TONES[t]) tone = t; }, setWind(w) { wind.set(w[0] || 0, w[1] || 0, w[2] || 0); },
    update(dt, t) {
      tick(t);
      vol.active = rate > 0.003;
      if (!vol.active) return;
      const u = vol.u, [alb, ext] = TONES[tone];
      u.uTime.value = t; u.uRate.value = rate; u.uAlbedo.value = alb; u.uSigma.value = 12 * ext; u.uWind.value.copy(wind);
      // source and travel direction: buoyant rise plus the wind
      let fireI = 0; for (const f of G.fires) if (f.anchor.parent === anchor.parent && (f.kind === 'tailpipe') === tail) fireI = Math.max(fireI, f.intensity);
      const rise = 1.6;
      const src = tail ? new THREE.Vector3(4.3 + Math.max(wind.x, 0) * 0.08, 0.55, 0) : new THREE.Vector3(3.3 + Math.max(wind.x, 0) * 0.04, 0.62, 0);
      const vel = new THREE.Vector3(wind.x * 0.85, rise + 0.4 * fireI, wind.z * 0.85);
      const vn = vel.clone().normalize();
      const e1 = new THREE.Vector3(0, 0, 1).cross(vn); if (e1.lengthSq() < 1e-4) e1.set(1, 0, 0); e1.normalize();
      const e2 = vn.clone().cross(e1).normalize();
      const r0 = tail ? 0.4 : 0.42, spread = 0.33, len = Math.min(9, 5.5 + vel.length() * 0.25);
      u.uSrc.value.copy(src); u.uVn.value.copy(vn); u.uE1.value.copy(e1); u.uE2.value.copy(e2);
      u.uR0.value = r0; u.uSpread.value = spread; u.uLen.value = len; u.uLife.value = 3.2 + vel.length() * 0.15;
      u.uSpeed.value = 0.35 + vel.length() * 0.12;
      u.uLightL.value.copy(lightDirLocal(anchor));
      u.uGlow.value = 2.2 * fireI; u.uGlowPos.value.copy(src).addScaledVector(vn, -0.2); u.uGlowR.value = 0.55 + 0.25 * fireI;
      const end = src.clone().addScaledVector(vn, len), R = r0 + spread * len;
      vol.setBounds(Math.min(src.x, end.x) - R, Math.min(src.y, end.y) - r0 - 0.1, Math.min(src.z, end.z) - R, Math.max(src.x, end.x) + R, Math.max(src.y, end.y) + R, Math.max(src.z, end.z) + R);
    },
    dispose() { vol.dispose(); anchor.removeFromParent(); G.smokes.delete(smoke); },
  };
  G.smokes.add(smoke);
  return smoke;
}

// ------------------------------------------------------------------ agent discharge
export function createAgentDischarge({ parent }) {
  need();
  const anchor = anchorOn(parent);
  const vol = new Volume(anchor, SCATTER_FS, {
    uSigma: { value: 14 }, uAlbedo: { value: 0.9 }, uMinStep: { value: 0.025 }, uGlow: { value: 0 }, uGlowR: { value: 0.5 }, uShadowD: { value: 0.18 },
    uKey: { value: new THREE.Vector3(1.4, 1.4, 1.45) }, uAmb: { value: new THREE.Vector3(0.22, 0.24, 0.28) }, uLightL: { value: new THREE.Vector3(0, 1, 0) },
    uGlowCol: { value: new THREE.Vector3(1.0, 0.45, 0.15) }, uGlowPos: { value: new THREE.Vector3(2.2, 0.5, 0) }, uWind: { value: new THREE.Vector3() },
    uSrc: { value: new THREE.Vector3() }, uVn: { value: new THREE.Vector3(0, 1, 0) }, uE1: { value: new THREE.Vector3() }, uE2: { value: new THREE.Vector3() },
    uR0: { value: 1 }, uSpread: { value: 1 }, uLife: { value: 1 }, uRate: { value: 0 }, uSpeed: { value: 0 }, uLen: { value: 1 },
    uAge: { value: 0 }, uEnv: { value: 0 }, uNozA: { value: 0.8 }, uNozB: { value: -0.8 },
  }, { STEPS: hi() ? 40 : 20, FIELD: 'agentD' });
  let age = 1e9, bottle = 1; const wind = new THREE.Vector3();
  const agent = {
    anchor,
    get active() { return age < 9; },
    discharge(n = 1) { bottle = n === 2 ? 2 : 1; age = 0; },
    setWind(w) { wind.set(w[0] || 0, w[1] || 0, w[2] || 0); },
    update(dt, t) {
      tick(t);
      if (age < 1e8) age += dt;
      vol.active = age < 9;
      if (!vol.active) return;
      const u = vol.u;
      const env = smooth(0, 0.12, age) * (0.35 + 0.65 * Math.exp(-age / 1.6)) * Math.exp(-age / 4.5) * (1 - smooth(7, 9, age)); // a hard burst, then a cloud that hangs and thins
      u.uAge.value = age; u.uEnv.value = env; u.uTime.value = t; u.uWind.value.copy(wind);
      u.uNozA.value = bottle === 1 ? 0.85 : 1.15; u.uNozB.value = bottle === 1 ? -0.85 : -1.15;
      u.uLightL.value.copy(lightDirLocal(anchor));
      let fireI = 0; for (const f of G.fires) if (f.anchor.parent === anchor.parent && f.kind === 'nacelle') fireI = Math.max(fireI, f.intensity);
      u.uGlow.value = 2.0 * fireI;
      const ap = Math.max(age - 0.25, 0), wx = Math.max(wind.x, 0);
      vol.setBounds(1.5, -1.25, -1.2, 3.6 + ap * (0.4 + 0.35 * wx) + 0.8, 1.25, 1.2);
    },
    dispose() { vol.dispose(); anchor.removeFromParent(); },
  };
  return agent;
}

// ------------------------------------------------------------------ exhaust
const glowMats = new Set();
function glowMaterial(fs) {
  const m = new THREE.ShaderMaterial({
    uniforms: { uK: { value: 0 } },
    vertexShader: `varying vec3 vP; varying vec3 vN; varying vec3 vV;
      #include <clipping_planes_pars_vertex>
      void main(){ vP = position; vec4 mvPosition = modelViewMatrix * vec4(position,1.0); vN = normalize(normalMatrix*normal); vV = -mvPosition.xyz;
        gl_Position = projectionMatrix * mvPosition;
        #include <clipping_planes_vertex>
      }`,
    fragmentShader: `uniform float uK; varying vec3 vP; varying vec3 vN; varying vec3 vV;
      #include <clipping_planes_pars_fragment>
      void main(){
        #include <clipping_planes_fragment>
        ${fs}
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4,
  });
  m.clipping = true;
  glowMats.add(m); return m;
}
export function createExhaust({ parent }) {
  need();
  const anchor = anchorOn(parent);
  const vis = new Volume(anchor, VIS_FS, { uCore: { value: 0 }, uFan: { value: 0 }, uRev: { value: 0 }, uMinStep: { value: 0.08 }, uGainV: { value: 1.2 } },
    { STEPS: hi() ? 40 : 20 });
  const haze = new Volume(anchor, HAZE_FS, {
    uKCore: { value: 0 }, uKFan: { value: 0 }, uMinStep: { value: 0.15 }, uMode: { value: 0 }, uSpeed: { value: 0 },
    uSrc: { value: new THREE.Vector3() }, uFlow: { value: new THREE.Vector3(1, 0, 0) }, uRad: { value: 0.4 }, uLen: { value: 1 }, uK: { value: 0 },
  }, { STEPS: hi() ? 14 : 8 }, { haze: true, clipped: false });
  haze.setBounds(2.7, -1.6, -1.6, 10.5, 1.6, 1.6);
  // faint hot-metal glow: last LPT stage seen through the core nozzle, and the plug skin
  const lpt = new THREE.Mesh(new THREE.RingGeometry(0.27, 0.47, 72, 1), glowMaterial(`
    float r = length(vP.xy); float g = smoothstep(0.27, 0.31, r) * smoothstep(0.47, 0.42, r);
    gl_FragColor = vec4(vec3(1.0, 0.22, 0.05) * uK * g * 0.9, 1.0);`));
  lpt.rotation.y = Math.PI / 2; lpt.position.x = 3.16; lpt.userData.fxNoDepth = true;
  const prof = [[3.147, 0.29], [3.45, 0.27], [3.72, 0.215], [3.95, 0.12], [4.08, 0.035], [4.10, 0.0]].map(([x, r]) => new THREE.Vector2(r + 0.014, x));
  const plugGeo = new THREE.LatheGeometry(prof, 72);
  plugGeo.rotateZ(-Math.PI / 2); // lathe axis Y -> +X
  const plug = new THREE.Mesh(plugGeo, glowMaterial(`
    float f = smoothstep(4.0, 3.2, vP.x);
    gl_FragColor = vec4(vec3(1.0, 0.25, 0.06) * uK * f * 0.55, 1.0);`));
  plug.userData.fxNoDepth = true;
  // LatheGeometry builds around +Y with points (radius, y). After rotateZ(-90deg), y -> x: check sign
  plugGeo.computeBoundingBox(); if (plugGeo.boundingBox.max.x < 0) plugGeo.scale(-1, 1, 1);
  anchor.add(lpt, plug);
  let st = { n1: 0, n2: 0, egt: 25, reverse: 0 }, visual = false, attached = false;
  const exhaust = {
    anchor, _haze: haze,
    setState(s) { st = { ...st, ...s }; },
    setVisualise(v) { visual = !!v; },
    get visualise() { return visual; },
    update(dt, t) {
      tick(t);
      const n1v = clamp(st.n1), egt = st.egt ?? 25, rev = clamp(st.reverse || 0);
      const hot = clamp((egt - 60) / 800);
      const kCore = smooth(0.18, 1.0, n1v) * hot * 1.0 + 0.04 * hot * smooth(0.4, 0.6, st.n2 || 0);
      const kFan = smooth(0.3, 1.0, n1v) * 0.22 * (1 - rev);
      haze.active = attached && kCore + kFan > 0.004;
      haze.u.uKCore.value = kCore; haze.u.uKFan.value = kFan; haze.u.uTime.value = t; haze.u.uSpeed.value = 2 + 10 * n1v;
      const gk = visual ? 0 : smooth(450, 950, egt) * 0.22;   // very faint: dull red on the hottest metal only
      for (const m of [lpt.material, plug.material]) m.uniforms.uK.value = gk;
      lpt.visible = plug.visible = gk > 0.002;
      vis.active = visual && (n1v > 0.01 || egt > 80);
      if (vis.active) {
        const u = vis.u; u.uTime.value = t; u.uRev.value = rev;
        u.uCore.value = clamp((egt - 25) / 860) * (0.45 + 0.55 * n1v); u.uFan.value = clamp(n1v * 1.3);
        if (rev > 0.01) vis.setBounds(0.3, -2.4, -2.4, 10, 2.4, 2.4); else vis.setBounds(2.6, -1.6, -1.6, 10, 1.6, 1.6);
      }
    },
    _attach() { attached = true; },
    dispose() { vis.dispose(); haze.dispose(); anchor.removeFromParent(); glowMats.delete(lpt.material); glowMats.delete(plug.material); },
  };
  return exhaust;
}

// ------------------------------------------------------------------ heat haze pass
const HAZE_COMP_FS = /* glsl */`
uniform sampler2D tDiffuse; uniform sampler2D tHaze; uniform highp sampler2D tDepth;
uniform mat4 uProjInv; uniform float uStrength; uniform float uAspect;
varying vec2 vUv;
float viewDist(vec2 uv) {
  float d = texture2D(tDepth, uv).x;
  if (d >= 0.99999) return 1e6;
  vec4 v = uProjInv * vec4(uv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0);
  return length(v.xyz / v.w);
}
void main() {
  vec4 h = texture2D(tHaze, vUv);
  if (h.w < 1e-5) { gl_FragColor = texture2D(tDiffuse, vUv); return; }
  float hz = h.z / h.w;
  float d0 = viewDist(vUv);
  float m = smoothstep(hz - 0.5, hz - 0.1, d0);       // never bend what is in front of the gas
  vec2 off = h.xy * uStrength * m * vec2(1.0, uAspect) / max(1.0, hz * 0.12);
  vec2 uv2 = clamp(vUv + off, vec2(0.001), vec2(0.999));
  if (viewDist(uv2) < hz - 0.3) uv2 = vUv;            // do not pull foreground pixels into the gas
  gl_FragColor = texture2D(tDiffuse, uv2);
}`;

// Compile every effect shader up front (fire, smoke, agent, exhaust, haze, depth prepass, composite).
// Safari on iPad can take seconds per big ray-march shader; compiled on first use, that froze the page mid-start.
export function prewarm(renderer, camera, hazePass, sceneTarget = null) {
  if (!G.ready) return;
  const all = [...G.vols, ...G.hazes];
  const was = all.map((v) => v.mesh.visible), cw = G.composite.visible;
  try {
    for (const v of all) v.mesh.visible = true;
    G.composite.visible = true;
    // three.js keys a shader on its render target (tone mapping, colour space), so compile each scene against the target it is really drawn into
    const prevRT = renderer.getRenderTarget(), ov = G.scene.overrideMaterial;
    renderer.setRenderTarget(G.volRT); renderer.compile(G.volScene, camera); renderer.compile(G.hazeScene, camera);
    renderer.setRenderTarget(sceneTarget); renderer.compile(G.scene, camera);
    G.scene.overrideMaterial = G.depthMat; renderer.setRenderTarget(G.depthRT); renderer.render(G.scene, camera);
    G.scene.overrideMaterial = ov;
    if (hazePass?.quad) { // drawn into the volume target, which neither material reads (no feedback loop)
      const td = hazePass.mat.uniforms.tDiffuse.value, tc = hazePass.copy.uniforms.tDiffuse.value;
      hazePass.mat.uniforms.tDiffuse.value = null; hazePass.copy.uniforms.tDiffuse.value = null;
      renderer.setRenderTarget(G.volRT); hazePass.quad.material = hazePass.mat; hazePass.quad.render(renderer); hazePass.quad.material = hazePass.copy; hazePass.quad.render(renderer);
      hazePass.mat.uniforms.tDiffuse.value = td; hazePass.copy.uniforms.tDiffuse.value = tc; }
    renderer.setRenderTarget(prevRT);
  } catch (e) { console.warn('fx prewarm', e); }
  finally { all.forEach((v, i) => { v.mesh.visible = was[i]; }); G.composite.visible = cw; }
}

export class HeatHazePass extends Pass {
  constructor(renderer, scene, camera) {
    super();
    this.renderer = renderer; this.scene = scene; this.camera = camera; this.strength = 1; this.sources = [];
    this.rt = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false });
    this.rt.texture.minFilter = this.rt.texture.magFilter = THREE.LinearFilter;
    this.mat = new THREE.ShaderMaterial({
      uniforms: { tDiffuse: { value: null }, tHaze: { value: this.rt.texture }, tDepth: { value: null }, uProjInv: { value: new THREE.Matrix4() }, uStrength: { value: 0.05 }, uAspect: { value: 1 } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: HAZE_COMP_FS, depthTest: false, depthWrite: false,
    });
    this.copy = new THREE.ShaderMaterial({ uniforms: { tDiffuse: { value: null } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: 'uniform sampler2D tDiffuse; varying vec2 vUv; void main(){ gl_FragColor = texture2D(tDiffuse, vUv); }', depthTest: false, depthWrite: false });
    this.quad = new FullScreenQuad(this.mat);
  }
  addSource(src) { if (src && !this.sources.includes(src)) { this.sources.push(src); src._attach?.(); } }
  render(renderer, writeBuffer, readBuffer) {
    const out = this.renderToScreen ? null : writeBuffer;
    let any = false;
    if (G.ready && this.strength > 0) for (const v of G.hazes) if (v.active) { any = true; break; }
    if (!any) { this.copy.uniforms.tDiffuse.value = readBuffer.texture; this.quad.material = this.copy; renderer.setRenderTarget(out); this.quad.render(renderer); return; }
    if (this.rt.width !== G.w || this.rt.height !== G.h) this.rt.setSize(G.w, G.h);
    for (const v of G.hazes) v.prepare(this.camera);
    const prevA = renderer.getClearAlpha(); renderer.getClearColor(_cc);
    renderer.setRenderTarget(this.rt); renderer.setClearColor(0x000000, 0); renderer.clear(true, false, false);
    renderer.render(G.hazeScene, this.camera);
    renderer.setClearColor(_cc, prevA);
    const u = this.mat.uniforms;
    u.tDiffuse.value = readBuffer.texture; u.tDepth.value = G.depthRT.depthTexture; u.uProjInv.value.copy(this.camera.projectionMatrixInverse);
    u.uStrength.value = 0.032 * this.strength; u.uAspect.value = readBuffer.width / Math.max(1, readBuffer.height);
    this.quad.material = this.mat; renderer.setRenderTarget(out); this.quad.render(renderer);
  }
  setSize() {}
  dispose() { this.rt.dispose(); this.mat.dispose(); this.copy.dispose(); this.quad.dispose(); }
}
