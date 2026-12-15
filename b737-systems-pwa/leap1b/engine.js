import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js';
import { buildStandIn } from './standin.js?v=7';
import { createLook, SECTIONS, LAYER_PICK } from './look.js?v=7';
import { initFeatures } from './features.js?v=7';
import { createAudio } from './audio.js?v=7';

const $ = (id) => document.getElementById(id);
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const smooth = (x) => { x = clamp(x); return x * x * (3 - 2 * x); };
const ease = (x) => { x = clamp(x); return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2; };
function mulberry32(a) { return () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const rng = mulberry32(1737);

const NAMES = { inlet: 'Inlet', fan: 'Fan', fan_case: 'Fan case', booster: 'Booster (LP compressor)', hpc: 'High-pressure compressor',
  combustor_hpt: 'Combustor and HP turbine', lpt: 'Low-pressure turbine', exhaust: 'Exhaust nozzle', nacelle: 'Nacelle and thrust reverser', pylon: 'Pylon', externals: 'Externals' };
const SHORT = { ...NAMES, booster: 'Booster', combustor_hpt: 'Combustor + HPT', nacelle: 'Nacelle' };
const INTERNAL = ['booster', 'hpc', 'combustor_hpt', 'lpt'];
const STACK = ['inlet', 'fan', 'fan_case', 'booster', 'hpc', 'combustor_hpt', 'lpt', 'exhaust'];
const EXTRA = ['nacelle', 'pylon', 'externals'];
// station spans (parts.json stations / envelopes): the explode spaces sections by these, not by bounding box
// (the lpt node carries the LP shaft forward to x 0.60, the fan node its shaft cone)
const SPAN = { inlet: [-1.2, 0], fan: [-0.41, 0.46], fan_case: [0, 1.13], booster: [0.42, 1.12], hpc: [1.1, 1.82], combustor_hpt: [1.79, 2.42], lpt: [2.4, 3.15], exhaust: [3.05, 4.11] };
const FOCUS = { inlet: [-1.2, 0, 0, 1.125], fan: [-0.41, 0.62, 0, 0.88], fan_case: [0, 1.13, 0, 1.0], booster: [0.42, 1.12, 0, 0.5], hpc: [1.1, 1.82, 0, 0.39],
  combustor_hpt: [1.79, 2.42, 0, 0.445], lpt: [2.4, 3.15, 0, 0.53], exhaust: [3.05, 4.11, 0, 0.55], nacelle: [0, 3.06, 0, 1.125], pylon: [0.4, 4.36, 0.98, 0.7], externals: [0.05, 2.7, -0.3, 1.09] };
const EXTRA_OFFSET = { nacelle: [0, 2.45, 0], pylon: [0, 4.1, 0], externals: [6.0, 2.45, 0] };
const PARTS_KEY = { inlet: '10_inlet', fan: '20_fan_rotor', fan_case: '25_fan_case', booster: '30_booster', hpc: '40_hpc', combustor_hpt: '50_combustor_hpt',
  lpt: '60_lpt_trf', exhaust: '65_exhaust', nacelle: '70_nacelle', pylon: '75_pylon', externals: '78_externals' };
// key numbers, all from parts.json (published figures are in its "source"; the rest it marks as estimates)
const FACTS = {
  inlet: [['Length', '1.20 m'], ['Highlight radius', '0.860 m (est.)'], ['Throat radius', '0.815 m (est.)'], ['Inside', 'anti-ice piccolo tube, acoustic barrel']],
  fan: [['Fan diameter', '69.4 in (1.763 m)'], ['Blades', '18, 3D-woven carbon, titanium leading edge'], ['N1 max', '4,586 rpm'], ['Blade tip radius', '0.880 m']],
  fan_case: [['Outlet guide vanes', '44 (est.)'], ['Containment wrap', 'x 0.10 to 0.60 m'], ['Hub-frame struts', '8'], ['Bleed valve doors', '8']],
  booster: [['Stages', '3, plus inlet guide vanes'], ['Rotor blades', '64, 72, 76 (est.)'], ['Stator vanes', '96, 100, 104 (est.)']],
  hpc: [['Stages', '10'], ['Variable rows', 'inlet guide vane + 3 stator rows'], ['N2 max', '20,171 rpm'], ['Bleed ports', 'stage 4 and stage 7']],
  combustor_hpt: [['Combustor', 'TAPS II lean-burn, annular'], ['Fuel nozzles', '18'], ['Igniters', '2'], ['HP turbine', '2 stages, 80 and 76 blades (est.)']],
  lpt: [['Stages', '5'], ['Turbine rear frame', '16 struts'], ['LP shaft', 'x 0.60 to 3.08 m, drives the fan'], ['Clearance control', '5 cooling-air rings']],
  exhaust: [['Core nozzle exit', 'x 3.72 m, lip radius 0.385 m'], ['Plug tip', 'x 4.10 m'], ['Plug', 'perforated acoustic band']],
  nacelle: [['Thrust reverser', 'cascade type, 2 translating sleeves'], ['Blocker doors', '16'], ['Actuators', '6'], ['Fan nozzle exit', 'x 2.80 m, radius 0.800 m'], ['Note', 'plain nozzle; the real one has chevrons']],
  pylon: [['Primary box', 'x 0.95 to 3.60 m'], ['Mounts', 'forward on the fan frame, aft on the turbine rear frame'], ['Thrust links', '2']],
  externals: [['Gearbox', 'on the fan case, 150 to 215 deg'], ['Accessories', 'starter, IDG, fuel pump/HMU, lube unit, hydraulic pump'], ['Also', 'oil tank, ECU (FADEC), bleed ducts, fuel line, harnesses']],
};

// ---------- renderer / scene ----------
const canvas = $('c');
// iPad / iPhone Safari: a tab past its memory limit is killed and reloaded ("a problem repeatedly occurred"). Keep it light there.
const IOS = /iP(ad|hone|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', stencil: false });
renderer.toneMapping = THREE.AgXToneMapping;
renderer.toneMappingExposure = 1.05;
renderer.localClippingEnabled = true;
renderer.info.autoReset = false;
renderer.setClearColor(0x000000, 1);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(30, innerWidth / innerHeight, 0.1, 300);
const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true; controls.dampingFactor = 0.08;
controls.minDistance = 2.0; controls.maxDistance = 34; controls.maxPolarAngle = Math.PI * 0.53;
controls.rotateSpeed = 0.7;

const key = new THREE.DirectionalLight(0xfff0e2, 2.6); key.position.set(-5, 8, 7);
const rim = new THREE.DirectionalLight(0xa8c8ff, 1.4); rim.position.set(8, 3.5, -7);
const fill = new THREE.DirectionalLight(0x7183b0, 0.45); fill.position.set(3, -1.5, 6);
scene.add(key, rim, fill);

// effects module: optional, written by another builder against FX_API.md
let FXm = null;
try { FXm = await import('./fx.js?v=7'); if (!FXm?.createExhaust) throw new Error('fx.js has no createExhaust'); }
catch (e) { FXm = null; console.info('fx.js not available, using built-in effects:', e?.message || e); }

// ---------- state ----------
const S = { model: null, secs: {}, box: new THREE.Box3(), center: new THREE.Vector3(), exploded: false, cut: false, exK: 0, tweens: [], engine: 'off',
  tl: 0, sd: 0, N1: 0, N2: 0, time: 0, phase: 'Engine off', webSrc: 'stand-in', manifest: null, view: 'realistic', manual: false, scrubbing: false, info: null };
const EGT0 = 0; // EGT shown with the engine cold and stopped (as the owner's display reads)
const cur = { N1: 0, N2: 0, fuel: 0, glow: 0, egt: EGT0, plume: 0 };
const clipPlane = new THREE.Plane(new THREE.Vector3(0, 0, -1), 1e4); // far away = no clipping
const redMat = new THREE.MeshBasicMaterial({ color: 0xb0412b, side: THREE.BackSide, clippingPlanes: [clipPlane] });
const caps = [];
const dashU = { uT: { value: 0 }, uRun: { value: 0 } };

// ---------- loading ----------
async function loadModel() {
  let manifest = null;
  try { const r = await fetch('data/manifest.json', { cache: 'no-store' }); if (r.ok) manifest = await r.json(); } catch {}
  const qp = new URLSearchParams(location.search);
  const weak = !qp.has('heavy') && (qp.has('light') || IOS || (navigator.hardwareConcurrency || 8) < 6 || (navigator.deviceMemory || 8) < 4);
  const order = weak ? ['light', 'heavy'] : ['heavy', 'light'];
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  loader.setKTX2Loader(new KTX2Loader().setTranscoderPath('https://cdn.jsdelivr.net/npm/three@0.170.0/examples/jsm/libs/basis/').detectSupport(renderer));
  for (const n of order) {
    try {
      const g = await loader.loadAsync(`data/leap1b_${n}.glb?v=1`, (e) => { const ls = $('loading')?.querySelector('span'); if (ls) ls.textContent = `Loading engine  ${(e.loaded / 1048576).toFixed(1)} MB`; });
      return { root: g.scene, src: n, manifest, weak };
    } catch (e) { /* not there: try the next, then the stand-in */ }
  }
  return { root: buildStandIn(), src: 'stand-in', manifest, weak };
}
const { root, src, manifest, weak } = await loadModel();
S.model = root; S.webSrc = src; S.manifest = manifest;
const findNode = (name) => { let f = null; root.traverse((o) => { if (!f && o.name === name) f = o; }); return f; };
const sectionColors = {};
let partsData = null;
try { Object.assign(sectionColors, (await (await fetch('data/web.json')).json()).page.section_colors); } catch {}
fetch('data/parts.json').then((r) => r.json()).then((d) => { partsData = d; }).catch(() => {});
scene.add(root);
root.updateMatrixWorld(true);
const engineRoot = findNode('LEAP1B_WEB') || root;
// The light model's simplification left a few stray triangles on the pylon that stick up as a green spike (it reaches 2.57 m;
// the real pylon tops out at 1.60 m, as in the detailed model). Collapse every pylon triangle with a corner above 1.62 m.
if (S.webSrc === 'light') root.traverse((o) => {
  if (!o.isMesh || !/pylon/i.test(o.name) || !o.geometry.index) return;
  const g = o.geometry, p = g.attributes.position, idx = g.index, m = o.matrixWorld.elements;
  const wy = (i) => m[1] * p.getX(i) + m[5] * p.getY(i) + m[9] * p.getZ(i) + m[13];
  let n = 0;
  for (let t = 0; t < idx.count; t += 3) {
    const a = idx.getX(t), b = idx.getX(t + 1), c = idx.getX(t + 2);
    if (wy(a) > 1.62 || wy(b) > 1.62 || wy(c) > 1.62) { idx.setX(t + 1, a); idx.setX(t + 2, a); n++; }
  }
  if (n) { idx.needsUpdate = true; g.computeBoundingBox(); g.computeBoundingSphere(); console.info('removed', n, 'stray pylon triangles from the light model'); }
});

for (const id of SECTIONS) { const n = findNode(id); if (n) S.secs[id] = n; else console.warn('missing section node', id); }
const stack = STACK.filter((s) => S.secs[s]);
const secP0 = {};
for (const id in S.secs) { secP0[id] = S.secs[id].position.clone(); S.box.union(new THREE.Box3().setFromObject(S.secs[id])); }
if (S.box.isEmpty()) S.box.setFromObject(root);
S.box.getCenter(S.center);
const size = S.box.getSize(new THREE.Vector3());
const floorY = -1.55; // parts.json origin_height: the axis sits 1.55 m above the floor

// ---------- look ----------
const look = createLook({ samples: IOS ? 2 : 4, renderer, scene, camera, root, clipPlane, S, dashU, sectionColors, floorY, center: S.center, onViewApplied: () => refreshCaps() });
// cut faces: the inside of each part, lit as darker metal of its own colour (not flat red), with a thin machined edge where it meets the cut
const cutU = { uPlane: { value: new THREE.Vector4() } };
function capMaterial(src, tint = 0.5) {
  const m = new THREE.MeshStandardMaterial({ color: (src?.color ? src.color.clone() : new THREE.Color(0x8a9097)).multiplyScalar(tint),
    map: src?.map || null, aoMap: src?.aoMap || null, roughnessMap: src?.roughnessMap || null, metalnessMap: src?.metalnessMap || null,
    roughness: Math.max(0.45, src?.roughness ?? 0.5), metalness: src?.metalness ?? 0.6, vertexColors: !!src?.vertexColors,
    side: THREE.BackSide, clippingPlanes: [clipPlane] });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uPlane = cutU.uPlane;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vCutW;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvCutW = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vCutW; uniform vec4 uPlane;')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        { float d = abs(dot(uPlane.xyz, vCutW) + uPlane.w); float w = fwidth(d) * 1.5 + 0.0015;
          float e = 1.0 - smoothstep(w, w * 2.5, d); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.78, 0.80, 0.83), e * 0.85); }`);
  };
  return m;
}
const capCache = new Map();
const capFor = (src, tint) => { const k = (src?.uuid || 'none') + tint; if (!capCache.has(k)) capCache.set(k, capMaterial(src, tint)); return capCache.get(k); };
function addCap(m, src) { const cap = new THREE.Mesh(m.geometry, capFor(src ?? (Array.isArray(m.material) ? m.material[0] : m.material), 0.5)); cap.userData.cap = true; cap.visible = false; cap.frustumCulled = m.frustumCulled; m.add(cap); caps.push(cap); return cap; }
for (const e of look.entries) { const k = addCap(e.mesh, e.real); k.userData.entry = e; }
// Some triangles in the exported model face the wrong way (single-sided they vanish: see-through spots, and rotors that blink
// as they spin, most visible in X-ray). So parts are drawn double-sided, except in the side cut, where back faces must be
// left to the cut-face caps.
const sideSet = new Set();
function setSides(side) {
  for (const e of look.entries) for (const m of [e.real, e.mesh.material]) {
    if (!m || !m.isMaterial || m.transparent || sideSet.has(m)) continue; sideSet.add(m);
    if (m.side !== side) { m.side = side; m.needsUpdate = true; }
  }
  sideSet.clear();
}
function refreshCaps() {
  cutU.uPlane.value.set(clipPlane.normal.x, clipPlane.normal.y, clipPlane.normal.z, clipPlane.constant);
  const mode = look.state.mode;
  setSides(S.cut && mode !== 'blueprint' ? THREE.FrontSide : THREE.DoubleSide);
  caps.forEach((k) => {
    const e = k.userData.entry;
    if (e) k.material = mode === 'section' ? capFor(e.mesh.material, 0.55) : capFor(e.real, 0.5);
    k.visible = S.cut && mode !== 'blueprint' && !k.userData.noCap && !k.parent.userData.capOff;
  });
}
refreshCaps();

// ---------- spools ----------
const spinOf = (objs) => objs.filter(Boolean).map((o) => ({ o, q0: o.quaternion.clone(), p0: o.position.clone() }));
const lpSpool = spinOf([...(S.secs.fan ? S.secs.fan.children.filter((o) => o.isMesh || o.isGroup) : []), findNode('booster_lp_rotor'), findNode('lpt_lp_rotor')]);
const hpSpool = spinOf([findNode('hpc_hp_rotor'), findNode('hpt_hp_rotor')]);
const qx = new THREE.Quaternion(), AX = new THREE.Vector3(1, 0, 0);
let angLP = 0, angHP = 0;
function applySpin() { // about the engine axis (each rotor mesh has its own offset origin, so rotate its position too)
  qx.setFromAxisAngle(AX, angLP); lpSpool.forEach((s) => { s.o.quaternion.copy(qx).multiply(s.q0); s.o.position.copy(s.p0).applyQuaternion(qx); });
  qx.setFromAxisAngle(AX, angHP); hpSpool.forEach((s) => { s.o.quaternion.copy(qx).multiply(s.q0); s.o.position.copy(s.p0).applyQuaternion(qx); });
}

// ---------- combustor glow and igniters ----------
function radialTexture(stops, sz = 128) {
  const cv = document.createElement('canvas'); cv.width = cv.height = sz;
  const x = cv.getContext('2d'); const g = x.createRadialGradient(sz / 2, sz / 2, 0, sz / 2, sz / 2, sz / 2);
  stops.forEach(([o, col]) => g.addColorStop(o, col)); x.fillStyle = g; x.fillRect(0, 0, sz, sz);
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; return t;
}
const glowTex = radialTexture([[0, 'rgba(255,255,255,1)'], [0.25, 'rgba(255,190,120,0.7)'], [1, 'rgba(255,120,30,0)']]);
const chSec = S.secs.combustor_hpt || engineRoot;
const P = (x, r, deg) => new THREE.Vector3(x, r * Math.cos(THREE.MathUtils.degToRad(deg)), -r * Math.sin(THREE.MathUtils.degToRad(deg)));
const linerLight = new THREE.PointLight(0xff7a2a, 0, 3.0, 1.6); linerLight.position.copy(chSec.worldToLocal(new THREE.Vector3(2.0, 0, 0)));
const linerHalo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, opacity: 0 }));
linerHalo.position.copy(chSec.worldToLocal(P(2.0, 0.3, 20)));
chSec.add(linerLight, linerHalo);
const igniters = [100, 260].map((deg) => { // parts.json: 2 igniters at x 1.96, angles 100 and 260
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: 0xcfe6ff, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, depthTest: false, opacity: 0 }));
  s.position.copy(chSec.worldToLocal(P(1.96, 0.40, deg))); s.scale.setScalar(0.2); s.renderOrder = 10; chSec.add(s); return s;
});

// ---------- camera framing with a safe area (panels never cover the engine) ----------
const safe = { l: 40, r: 40, t: 110, b: 150 }, safeT = { ...safe };
const view = { x: 0, y: 0 };
function computeSafe() {
  // measured from the panels on screen, so the engine is framed in the space they leave free
  const W = innerWidth, H = innerHeight;
  let l = 24, r = 24, t = 70, b = 90;
  for (const id of ['gauges', 'legend', 'thr', 'card', 'proc', 'dock', 'timeline', 'topbar', 'scenarios']) {
    const e = $(id); if (!e || e.hidden || !e.offsetParent && getComputedStyle(e).position !== 'fixed') continue;
    const q = e.getBoundingClientRect(); if (!q.width || !q.height) continue;
    const cx = (q.left + q.right) / 2, tall = q.height > H * 0.25;
    if (id === 'topbar') t = Math.max(t, q.bottom + 10);
    else if (tall && cx < W * 0.4) l = Math.max(l, q.right + 14);
    else if (tall && cx > W * 0.6) r = Math.max(r, W - q.left + 14);
    else if (q.top > H * 0.5) b = Math.max(b, H - q.top + 10);
  }
  // never squeeze the engine into less than 40% of the window
  const k = (W - l - r) < W * 0.4 ? (W * 0.6) / (l + r) : 1; safeT.l = l * k; safeT.r = r * k;
  safeT.t = Math.min(t, H * 0.25); safeT.b = Math.min(b, H * 0.4);
}
function applyView(dt) {
  const k = dt == null ? 1 : Math.min(1, dt * 5);
  for (const q of ['l', 'r', 't', 'b']) safe[q] += (safeT[q] - safe[q]) * k;
  const W = innerWidth, H = innerHeight;
  view.x = -(((safe.l + W - safe.r) / 2) - W / 2); view.y = -(((safe.t + H - safe.b) / 2) - H / 2);
  camera.setViewOffset(W, H, view.x, view.y, W, H);
}
function fitDist(halfW, halfH, s = safeT) {
  const W = innerWidth, H = innerHeight, v = THREE.MathUtils.degToRad(camera.fov) / 2;
  const th = Math.tan(v) * Math.max(0.25, (H - s.t - s.b) / H), tw = Math.tan(v) * (W / H) * Math.max(0.25, (W - s.l - s.r) / W);
  return Math.max(halfW / tw, halfH / th);
}
function addTween(dur, fn, done, cam) { S.tweens.push({ t: 0, dur, fn, done, cam }); }
function flyTo(pos, target, dur = 1.5) {
  const p0 = camera.position.clone(), t0 = controls.target.clone();
  S.tweens = S.tweens.filter((w) => !w.cam);
  addTween(dur, (k) => { const e = ease(k); camera.position.lerpVectors(p0, pos, e); controls.target.lerpVectors(t0, target, e); }, null, true);
}
const R = size.length() / 2;
const heroDir = new THREE.Vector3(-1.0, 0.22, 0.6).normalize();
function heroPose() { const t = S.center.clone().add(new THREE.Vector3(-0.25, -0.1, 0)); return { pos: t.clone().addScaledVector(heroDir, fitDist(R * 0.82, R * 0.82)), target: t }; }
function axisPose(dir, halfW, halfH, tx = S.center.x) {
  const t = new THREE.Vector3(tx, 0, 0); const d = fitDist(halfW, halfH) + 1.2;
  return { pos: t.clone().addScaledVector(dir.clone().normalize(), d), target: t };
}
const sidePose = () => axisPose(new THREE.Vector3(0, 0, 1), 3.2, 1.35, 1.75);
const PRESETS = {
  front: () => axisPose(new THREE.Vector3(-1, 0.1, 0.03), 1.25, 1.5, 0.3),
  side: sidePose,
  rear: () => axisPose(new THREE.Vector3(1, 0.1, 0.03), 1.25, 1.5, 3.2),
  top: () => axisPose(new THREE.Vector3(0.0, 1, 0.025), 3.0, 1.3, 1.6),
  fire: () => { const p = axisPose(new THREE.Vector3(0.62, 0.32, 1), 1.7, 1.5, 2.9); p.target.y += 0.25; p.pos.y += 0.25; return p; }, // aft quarter: the core cowl vents and the column over the nozzle
};
function camPreset(name) { const p = PRESETS[name](); flyTo(p.pos, p.target, 1.3); }

// ---------- explode: equal gaps by station ----------
const exOff = {};
(function layout() {
  const GAP = 0.34; let cursor = null;
  stack.forEach((id) => {
    const [a, b] = SPAN[id];
    const off = cursor == null ? 0 : cursor + GAP - a;
    exOff[id] = new THREE.Vector3(off, 0, 0); cursor = b + off;
  });
  EXTRA.forEach((id) => { if (S.secs[id]) exOff[id] = new THREE.Vector3(...EXTRA_OFFSET[id]); });
})();
const exploded = new THREE.Box3();
stack.forEach((id) => { const [a, b] = SPAN[id]; const r = FOCUS[id][3]; exploded.union(new THREE.Box3(new THREE.Vector3(a, -r, -r), new THREE.Vector3(b, r, r)).translate(exOff[id])); });
EXTRA.forEach((id) => { if (S.secs[id]) exploded.union(new THREE.Box3().setFromObject(S.secs[id]).translate(exOff[id])); });
function applyExplode() {
  const n = stack.length, st = 0.06;
  stack.forEach((id, i) => { const kk = clamp(S.exK * (1 + st * (n - 1)) - (n - 1 - i) * st); S.secs[id].position.copy(secP0[id]).addScaledVector(exOff[id], ease(kk)); });
  EXTRA.forEach((id) => { if (S.secs[id]) S.secs[id].position.copy(secP0[id]).addScaledVector(exOff[id], ease(clamp(S.exK * 1.25 - 0.25))); });
  look.markShadow();
}
function explodedPose() {
  const c = exploded.getCenter(new THREE.Vector3()), sz = exploded.getSize(new THREE.Vector3());
  const dir = new THREE.Vector3(-0.12, 0.3, 1).normalize();
  return { pos: c.clone().addScaledVector(dir, fitDist(sz.x / 2 * 1.04, sz.y / 2 * 1.06) + sz.z * 0.35), target: c };
}
function canExplode() { return S.engine === 'off' && S.N2 < 0.01 && !features.busy(); }
function setExploded(on) {
  if (on && !canExplode()) return;
  S.exploded = on; if (on) look.setPeek(false);
  const a = S.exK, b = on ? 1 : 0;
  addTween(2.0, (k) => { S.exK = a + (b - a) * k; applyExplode(); });
  if (on) { const p = explodedPose(); flyTo(p.pos, p.target, 2.0); }
  else { const p = S.cut ? sidePose() : heroPose(); flyTo(p.pos, p.target, 2.0); }
}

// section labels in the exploded view
const labelEls = {};
for (const id in S.secs) {
  const d = document.createElement('div'); d.className = 'label';
  d.innerHTML = `<i style="background:${sectionColors[id] || '#9fb3c8'}"></i>${SHORT[id]}`; $('labels').appendChild(d); labelEls[id] = d;
}
const tmpV = new THREE.Vector3();
const uiRects = () => ['title', 'dock', 'gauges', 'thr', 'card', 'proc', 'legend', 'topbar', 'timeline'].map((i) => $(i)).filter((e) => e && !e.hidden).map((e) => e.getBoundingClientRect());
function updateLabels() {
  const w = innerWidth, h = innerHeight, show = S.exK > 0.9;
  if (!show) { for (const id in labelEls) labelEls[id].style.opacity = 0; return; }
  const ui = uiRects(), placed = [];
  for (const id in labelEls) {
    const el = labelEls[id], f = FOCUS[id];
    tmpV.set((f[0] + f[1]) / 2, f[2], 0).add(S.secs[id].position).sub(secP0[id]);
    if (stack.includes(id)) tmpV.y -= f[3] + 0.12;
    else tmpV.y -= f[3] + 0.15;
    tmpV.project(camera);
    const x = (tmpV.x + 1) / 2 * w, y = (1 - tmpV.y) / 2 * h + (stack.includes(id) ? (stack.indexOf(id) % 2) * 22 : 0);
    const bw = el.offsetWidth || 120, bh = el.offsetHeight || 22, r = { l: x - bw / 2, r: x + bw / 2, t: y - bh / 2, b: y + bh / 2 };
    const hit = (q) => r.l < q.right + 6 && r.r > q.left - 6 && r.t < q.bottom + 6 && r.b > q.top - 6;
    const bad = r.l < 4 || r.r > w - 4 || r.t < 4 || r.b > h - 4 || ui.some(hit) || placed.some((p) => r.l < p.r && r.r > p.l && r.t < p.b && r.b > p.t);
    el.style.opacity = bad ? 0 : 1;
    el.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px) translate(-50%,-50%)`;
    if (!bad) placed.push(r);
  }
}

// ---------- side cut ----------
function setCut(on, quiet) {
  S.cut = on; clipPlane.constant = on ? 0 : 1e4; refreshCaps(); if (on) look.setPeek(false);
  try { FXm?.setClipping(on ? [clipPlane] : []); } catch (e) { console.warn(e); }
  if (quiet) return;
  if (on) { const p = S.exploded ? explodedPose() : sidePose(); if (!S.exploded) flyTo(p.pos, p.target, 1.6); }
  else if (!S.exploded) { const h = heroPose(); flyTo(h.pos, h.target, 1.6); }
}

// ---------- start sequence: one timeline ----------
// 737 MAX ground start: start switch GRD opens the start valve and the starter spins N2; at 25% N2 the start lever goes to IDLE
// (fuel flow and igniters); light-off follows about 2 s later and EGT rises; the start valve closes at about 56% N2 (starter cutout).
const KF = {
  N2: [[0, 0], [1, 0], [7, .21], [9, .25], [11, .265], [15, .40], [21, .60], [26, .60], [33, .97], [35, 1]],
  N1: [[0, 0], [8, 0], [9, .015], [11, .03], [14, .07], [21, .20], [26, .20], [33, .97], [35, 1]],
  fuel: [[0, 0], [9.4, 0], [9.8, .07], [11, .09], [14, .12], [21, .16], [26, .16], [35, 1]],
  glow: [[0, 0], [10.8, 0], [11.3, .35], [13, .55], [16, .6], [26, .66], [35, 1]],
  egt: [[0, 0], [9, 0], [11, 8], [12, 230], [13.5, 520], [15, 490], [21, 430], [26, 430], [33, 830], [35, 860]],
  plume: [[0, 0], [11, 0], [12.5, .08], [21, .2], [26, .2], [34, 1], [35, 1]],
};
const T_FUEL = 9.4, T_LIGHT = 11.4; // start lever IDLE the moment N2 reads 25% (the needle lags the spool a little); light-off about 2 s later
const T_END = 26; // the automatic start ends at stable idle; from there the thrust lever sets the power
function sample(a, t) {
  if (t <= a[0][0]) return a[0][1];
  for (let i = 1; i < a.length; i++) if (t <= a[i][0]) { const [t0, v0] = a[i - 1], [t1, v1] = a[i]; return v0 + (v1 - v0) * (t - t0) / (t1 - t0); }
  return a[a.length - 1][1];
}
const phaseAt = (t) => t < 9 ? 'Start valve open: starter spinning N2 to 25%' : t < 11 ? 'Start lever IDLE: fuel on, igniters firing'
  : t < 14 ? 'Light-off: EGT rising' : S.N2 < 0.56 ? 'Accelerating, starter engaged' : t < 21 ? 'Starter cutout: start valve closed' : t < 26 ? 'Stable idle'
  : 'Stable idle';
// ---------- thrust lever: L 0 = idle .. 1 = TO/GA; below idle the reverse detents -1/3 idle reverse, -2/3 partial, -1 maximum ----------
const thr = { L: 0, pw: 0.2 };
// Fuel flow shown on the display (kg/h x 1000). On the start it climbs to about 0.48 as the engine accelerates to starter cutout,
// then falls back and settles at 0.33-0.34 at idle; above idle it follows the thrust lever up to about 4.5 at takeoff.
const FF_IDLE = 0.335, FF_TO = 4.5;
const FFK = [[0, 0], [9.4, 0], [9.8, 0.12], [11.4, 0.17], [15, 0.30], [19, 0.43], [21, 0.48], [22.5, 0.44], [24, 0.37], [25.5, 0.34], [26, FF_IDLE]];
function ffShown() {
  if (cur.fuel <= 0.0005) return 0;
  if (S.engine === 'start' && S.tl < T_END && thr.pw <= 0.2005) return sample(FFK, S.tl);
  if (cur.fuel >= 0.16) return FF_IDLE + (FF_TO - FF_IDLE) * (cur.fuel - 0.16) / (1 - 0.16);
  return FF_IDLE * cur.fuel / 0.16;   // scenarios that run below idle fuel
}
const sampleAll = (t) => { const o = {}; for (const k in KF) o[k] = sample(KF[k], t); return o; };
const teqN1 = (pw) => pw <= 0.97 ? 26 + clamp((pw - 0.2) / 0.77) * 7 : 33 + (pw - 0.97) / 0.03 * 2; // invert the N1 keyframes
const leverOK = () => S.engine === 'start' && S.tl >= 21;
function setLever(L) {
  if (!leverOK()) return;
  L = clamp(L, -1, 1);
  if (L < -0.08) { const lv = L < -0.83 ? 3 : L < -0.5 ? 2 : 1; thr.L = 0; features.setRev(lv); }
  else { thr.L = Math.max(0, L); if (features.rev.target > 0) features.setRev(0); }
}
const leverPos = () => features.rev.target > 0 ? -features.revLevel() / 3 : thr.L;
let shutStart = null, spark = 0;
// EGT model. On the start it is driven by N2 once the fuel lights (no light, no rise), then lags it by about a second and a half,
// so the EGT needle visibly trails the N2 needle up to idle. Above idle it follows the power with the same lag.
// On shutdown the fuel is cut: the gas temperature falls fast for a few seconds, then the hot metal cools slowly.
const EGT_IDLE = 430, egtM = { v: EGT0, snap: true };
const egtFromN2 = (n2) => EGT0 + (EGT_IDLE - EGT0) * Math.pow(clamp((n2 - 0.22) / (0.60 - 0.22)), 0.7);
function egtTarget() {
  if (S.engine === 'start') {
    const t = S.tl;
    if (t < T_LIGHT) return EGT0 + (t > T_FUEL ? 4 * (t - T_FUEL) : 0);   // fuel on, not yet lit: barely moves
    if (t < 21) return egtFromN2(cur.N2);
    // nacelle fire with the engine still running: the fire heats the core and EGT climbs past the 1038 redline as the fire grows.
    // (A tailpipe fire is a wet start, not this: its EGT stays as the start model has it.)
    const F = features.F, boost = F && F.state === 'warn' ? 720 * smooth(clamp(F.fi)) : 0;
    return cur.egt + boost;                                             // idle and above: the power keyframes
  }
  if (S.engine === 'shutdown') return EGT0 + Math.max(0, shutStart.egt - EGT0) * 0.42 * Math.exp(-S.sd / 11);
  return cur.egt;
}
function stepEGT(dt) {
  if (S.engine === 'off') { egtM.v += (EGT0 - egtM.v) * (1 - Math.exp(-dt / 8)); cur.egt = egtM.v; return; } // a stopped engine keeps cooling to ambient
  if (S.engine !== 'start' && S.engine !== 'shutdown') { egtM.v = cur.egt; return; }
  const tgt = egtTarget();
  if (egtM.snap || S.scrubbing) { egtM.v = tgt; egtM.snap = false; }
  else {
    const tau = tgt > egtM.v ? (S.engine === 'start' && S.tl < 21 ? 1.5 : 2.2) : (S.engine === 'shutdown' ? 1.4 : 2.0);
    egtM.v += (tgt - egtM.v) * (1 - Math.exp(-dt / tau));
  }
  cur.egt = egtM.v;
}
function stepEngine(dt) {
  if (S.engine === 'start') {
    if (!S.scrubbing) S.tl = Math.min(S.tl + dt, T_END);
    const t = S.tl; for (const k in KF) cur[k] = sample(KF[k], t);
    S.phase = phaseAt(t);
    spark = (t > T_FUEL && t < T_LIGHT + 1.5) ? 1 : 0;
    if (t >= 21) {
      const revOn = features.rev.target > 0 || features.revK() > 0.01;
      if (features.rev.target > 0) thr.L = 0;
      const tgt = revOn ? 0.2 : 0.2 + 0.8 * thr.L;
      thr.pw += clamp(tgt - thr.pw, -dt * 0.16, dt * 0.12); // spool: about 7 s idle to takeoff, as on the real engine
      if (thr.pw > 0.2005) { Object.assign(cur, sampleAll(teqN1(thr.pw))); S.phase = thr.pw > 0.95 ? 'Takeoff power' : `Thrust lever ${Math.round(thr.L * 100)}%`; }
    } else { thr.pw = 0.2; thr.L = 0; }
  } else if (S.engine === 'shutdown') {
    S.sd += dt; const s = S.sd, z = shutStart;
    cur.fuel = 0; cur.N1 = z.N1 * Math.exp(-s / 6); cur.N2 = z.N2 * Math.exp(-s / 5); cur.glow = z.glow * Math.exp(-s / 2.5);
    cur.plume = z.plume * Math.exp(-s / 1.6); spark = 0;
    S.phase = cur.N2 > 0.02 ? 'Shutdown: fuel off, spooling down' : 'Engine off';
    if (cur.N1 < 0.003 && cur.N2 < 0.003 && cur.glow < 0.01) { S.engine = 'off'; Object.assign(cur, { N1: 0, N2: 0, glow: 0, plume: 0, fuel: 0 }); S.phase = 'Engine off'; }
  } else if (S.engine === 'wet' || S.engine === 'fault') spark = 0;
  features.hook();
  stepEGT(dt);
}
function resetAll() { // back to a cold, stopped engine at once, without waiting for the spool-down
  features.reset();
  Object.assign(S, { engine: 'off', tl: 0, sd: 0, N1: 0, N2: 0, phase: 'Engine off' });
  thr.L = 0; thr.pw = 0.2; spark = 0; shutStart = null; egtM.v = EGT0; egtM.snap = false;
  Object.assign(cur, { N1: 0, N2: 0, fuel: 0, glow: 0, egt: EGT0, plume: 0 });
  Object.assign(eis, { ot: 20, oq: 18, vib: 0, svSeen: false, svClosedAt: 0 });
}
function canStart() { return (S.engine === 'off' || S.engine === 'shutdown') && !S.exploded && S.exK < 0.01 && !features.busy(); }
// N2 -> the start-timeline time with that N2 (the N2 keyframes rise monotonically up to idle at t 21)
function tlForN2(n2) { const a = KF.N2; for (let i = 1; i < a.length; i++) { const [t0, v0] = a[i - 1], [t1, v1] = a[i]; if (t0 >= 21) break; if (n2 <= v1 && v1 > v0) return Math.max(t0 + (t1 - t0) * (n2 - v0) / (v1 - v0), 1); } return 1; }
function shutdown() { if (S.engine === 'start') { shutStart = { ...cur, egt: egtM.v }; S.sd = 0; S.engine = 'shutdown'; thr.L = 0; thr.pw = 0.2; } }
function startEngine() {
  if (S.engine === 'start') { shutdown(); return; }
  if (!canStart()) return;
  // from a spool-down the starter re-engages at the current N2 (below 25% the normal sequence; above, fuel and ignition come back on)
  S.tl = S.engine === 'shutdown' ? Math.min(tlForN2(cur.N2), 20) : 0;
  S.engine = 'start'; egtM.snap = false; // a warm engine starts from where its EGT is
}
function seek(t) {
  if (S.engine !== 'start') { if (!canStart()) return; S.engine = 'start'; }
  S.tl = clamp(t, 0, T_END); for (const k in KF) cur[k] = sample(KF[k], S.tl); S.N1 = cur.N1; S.N2 = cur.N2; egtM.snap = true;
}

// ---------- features, audio ----------
const audio = createAudio();
// fx.js must be initialised before any effect is created (it adds one fullscreen 'fx-composite' mesh on layer 0 only,
// so picking (layer 1), the contact shadow (layer 2), view modes and explode never see it)
if (FXm) { try { FXm.init({ renderer, scene, camera, quality: weak ? 'low' : 'high' }); } catch (e) { console.error('fx.js init failed; built-in effects', e); FXm = null; } }
const ctx = { get FXready() { return !!FXm; }, THREE, scene, camera, renderer, S, cur, clipPlane, redMat, $, audio, look, rng, ease, engineRoot, secs: S.secs, findNode, dashU, FX: FXm,
  sampleKF: sampleAll,
  addCap, uiRects, shutdown, startEngine: () => startEngine(), camFire: () => camPreset('fire'), layoutDirty: () => computeSafe(), onFxFail: () => { if (look.haze) look.haze.enabled = false; FXm = null; } };
const features = initFeatures(ctx);

// fx.js: init + heat haze in the post chain
if (FXm && features.fxReal) {
  try {
    const haze = new FXm.HeatHazePass(renderer, scene, camera);
    haze.addSource(features.exhaust); // fires feed their shimmer automatically
    haze.strength = 1; look.addHaze(haze);
  } catch (e) { console.error('fx.js init failed; built-in effects stay', e); FXm = null; }
}

// ---------- section hover / click (GPU picking: one pixel, engine meshes only) ----------
const pickRT = new THREE.WebGLRenderTarget(1, 1);
const pickCam = new THREE.PerspectiveCamera();
const pickMat = new THREE.ShaderMaterial({ side: THREE.DoubleSide, clipping: true, clippingPlanes: [clipPlane], uniforms: { uId: { value: 0 } },
  vertexShader: `#include <common>
    #include <clipping_planes_pars_vertex>
    void main(){ vec4 mvPosition = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * mvPosition;
      #include <clipping_planes_vertex>
    }`,
  fragmentShader: `#include <clipping_planes_pars_fragment>
    uniform float uId; void main(){
      #include <clipping_planes_fragment>
      gl_FragColor = vec4(uId / 255.0, 0.0, 0.0, 1.0); }` });
const pickBuf = new Uint8Array(4);
look.entries.forEach((e) => { e.mesh.userData.pickId = SECTIONS.indexOf(e.sec) + 1; });
function setPickId() { pickMat.uniforms.uId.value = this.userData.pickId; pickMat.uniformsNeedUpdate = true; }
const noop = () => {};
function pickAt(x, y) {
  pickCam.copy(camera); pickCam.layers.set(LAYER_PICK);
  pickCam.setViewOffset(innerWidth, innerHeight, view.x + x, view.y + y, 1, 1);
  look.entries.forEach((e) => { e.mesh.onBeforeRender = setPickId; });
  const cc = renderer.getClearColor(new THREE.Color()), ca = renderer.getClearAlpha();
  scene.overrideMaterial = pickMat; renderer.setRenderTarget(pickRT); renderer.setClearColor(0, 0); renderer.clear();
  renderer.render(scene, pickCam);
  scene.overrideMaterial = null; renderer.setRenderTarget(null); renderer.setClearColor(cc, ca);
  look.entries.forEach((e) => { e.mesh.onBeforeRender = noop; });
  renderer.readRenderTargetPixels(pickRT, 0, 0, 1, 1, pickBuf);
  return SECTIONS[pickBuf[0] - 1] || null;
}
const mouse = { x: 0, y: 0, in: false, moved: false, down: null, hover: null, lastPick: 0 };
canvas.addEventListener('pointermove', (e) => { mouse.x = e.clientX; mouse.y = e.clientY; mouse.in = true; mouse.moved = true; });
canvas.addEventListener('pointerleave', () => { mouse.in = false; setHover(null); });
canvas.addEventListener('pointerdown', (e) => { mouse.down = { x: e.clientX, y: e.clientY, t: performance.now() }; });
canvas.addEventListener('pointerup', (e) => {
  const d = mouse.down; mouse.down = null;
  if (!d || Math.hypot(e.clientX - d.x, e.clientY - d.y) > 5 || performance.now() - d.t > 500) return;
  const sec = pickAt(e.clientX, e.clientY);
  if (sec) openInfo(sec); else closeInfo();
});
function setHover(sec) {
  mouse.hover = sec; const tag = $('hovertag');
  if (!sec || sec === S.info) { tag.hidden = true; look.setHighlight(S.info); canvas.style.cursor = ''; return; }
  look.setHighlight(sec); canvas.style.cursor = 'pointer';
  tag.hidden = false; tag.innerHTML = `<i style="background:${sectionColors[sec] || '#9fb3c8'}"></i>${NAMES[sec]}<small>Click for details</small>`;
}
function hoverFrame() {
  if (!mouse.in || mouse.down || !mouse.moved) return;
  const now = performance.now(); if (now - mouse.lastPick < 90) return;
  mouse.lastPick = now; mouse.moved = false;
  const sec = pickAt(mouse.x, mouse.y);
  if (sec !== mouse.hover) setHover(sec);
  const tag = $('hovertag'); if (!tag.hidden) tag.style.transform = `translate(${mouse.x + 16}px, ${mouse.y + 14}px)`;
}

// ---------- info card ----------
function openInfo(sec) {
  S.info = sec; const card = $('card');
  const p = partsData?.parts?.[PARTS_KEY[sec]];
  $('card-dot').style.background = sectionColors[sec] || '#9fb3c8';
  $('card-name').textContent = NAMES[sec];
  $('card-what').textContent = p?.what || '';
  $('card-facts').innerHTML = (FACTS[sec] || []).map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('');
  card.hidden = false; computeSafe(); setHover(null); look.setHighlight(sec);
  // a core section sits inside the nacelle: ghost the outer shells while its card is open (unless cut or exploded already show it)
  look.setPeek(INTERNAL.includes(sec) && !S.cut && !S.exploded);
  // focus the camera on the section, keeping the current viewing direction
  const f = FOCUS[sec], off = S.secs[sec].position.clone().sub(secP0[sec]);
  const c = new THREE.Vector3((f[0] + f[1]) / 2, f[2], 0).add(off);
  const half = Math.max((f[1] - f[0]) / 2, f[3]);
  const dir = camera.position.clone().sub(controls.target).normalize();
  if (S.cut) dir.set(0, 0, 1);
  else if (INTERNAL.includes(sec) && !S.exploded) dir.set(-0.3, 0.32, 1).normalize(); // from the side: the fan would block a front view
  flyTo(c.clone().addScaledVector(dir, Math.max(INTERNAL.includes(sec) ? 3.6 : 3.0, fitDist(half * 1.2, half * 1.2) + f[3])), c, 1.2);
}
function closeInfo() { if (!S.info) return; S.info = null; $('card').hidden = true; look.setPeek(false); computeSafe(); look.setHighlight(mouse.hover); }
$('card-close').onclick = closeInfo;

// ---------- view modes ----------
function setView(m) {
  S.view = m; look.setMode(m);
  document.querySelectorAll('#views button').forEach((b) => { const on = b.dataset.view === m; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
}
document.querySelectorAll('#views button').forEach((b) => { b.onclick = () => setView(b.dataset.view); });
document.querySelectorAll('#cams button').forEach((b) => { b.onclick = () => (b.dataset.cam === 'reset' ? resetView() : camPreset(b.dataset.cam)); });

// ---------- ui wiring ----------
function resetView() {
  if (S.exploded) setExploded(false);
  if (S.cut) setCut(false, true);
  closeInfo();
  const h = heroPose(); flyTo(h.pos, h.target, 1.4);
}
function toggleSystems() { features.setSystems(!features.sys.on); computeSafe(); }
function toggleSound() { const on = audio.toggle(); $('b-sound').title = on ? 'Sound on (M)' : 'Sound off (M)'; $('b-sound').setAttribute('aria-pressed', on); $('b-sound').classList.toggle('on', on); }
function toggleScen(force) { const p = $('scenarios'), open = force != null ? force : p.hidden; p.hidden = !open; $('b-scen').classList.toggle('on', open); $('b-scen').setAttribute('aria-expanded', open); computeSafe(); }
$('b-scen').onclick = (e) => { e.stopPropagation(); toggleScen(); };
$('scen-close').onclick = () => toggleScen(false);
// picking a scenario closes the menu (its own click handler, set in features.js, runs first)
$('scenarios').addEventListener('click', (e) => { if (e.target.closest('.scen-grid button')) setTimeout(() => toggleScen(false), 0); });
addEventListener('pointerdown', (e) => { if (!$('scenarios').hidden && !e.target.closest('#scenarios, #b-scen')) toggleScen(false); });
function toggleFull() { if (document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen?.().catch(() => {}); }
function toggleHelp(force) { const h = $('help'); h.hidden = force != null ? !force : !h.hidden; }
// "How the start works" (not linked from the page for now, owner's call 2026-12-15; figs/start-system.html opens on its own): the Anatomy figure of the start system, loaded on first open (it runs its own start; the 3D sleeps behind it)
function toggleFig(force) {
  const f = $('fig'), open = force != null ? force : f.hidden; f.hidden = !open;
  const fr = f.querySelector('iframe'); if (open && !fr.src) fr.src = fr.dataset.src;
  if (open) setTimeout(() => { try { fr.contentWindow?.focus(); fr.contentDocument?.querySelector('.iso-stage')?.focus(); } catch {} }, 60);
}
$('b-explode').onclick = () => setExploded(!S.exploded);
$('b-cut').onclick = () => setCut(!S.cut);
$('b-reset').onclick = () => resetAll();
$('b-systems').onclick = toggleSystems;
$('b-start').onclick = startEngine;
$('b-sound').onclick = toggleSound;
$('b-full').onclick = toggleFull;
$('b-help').onclick = () => toggleHelp();
$('fig-close').onclick = () => toggleFig(false);
$('fig').addEventListener('click', (e) => { if (e.target.id === 'fig') toggleFig(false); });
$('help-close').onclick = () => toggleHelp(false);
$('b-hot').onchange = (e) => features.setHotGas(e.target.checked);
const scrub = $('scrub');
scrub.addEventListener('pointerdown', () => { S.scrubbing = true; });
addEventListener('pointerup', () => { S.scrubbing = false; });
scrub.addEventListener('input', () => { seek(+scrub.value); });
scrub.addEventListener('change', () => { S.scrubbing = false; });
{ // thrust lever input
  const tr = $('thr-track');
  const fromY = (e) => { const b = tr.getBoundingClientRect(), y = clamp((e.clientY - b.top) / b.height); return y <= 0.62 ? 1 - y / 0.62 : -(y - 0.62) / 0.38; };
  tr.addEventListener('pointerdown', (e) => { tr.setPointerCapture(e.pointerId); tr.dataset.drag = 1; setLever(fromY(e)); e.preventDefault(); });
  tr.addEventListener('pointermove', (e) => { if (tr.dataset.drag) setLever(fromY(e)); });
  const end = () => { delete tr.dataset.drag; }; tr.addEventListener('pointerup', end); tr.addEventListener('pointercancel', end);
  tr.addEventListener('keydown', (e) => {
    const L = leverPos(), up = e.key === 'ArrowUp' || e.key === 'ArrowRight', dn = e.key === 'ArrowDown' || e.key === 'ArrowLeft';
    if (up) setLever(L < 0 ? L + 1 / 3 + 0.01 : L + 0.05); else if (dn) setLever(L <= 0.001 ? L - 1 / 3 - 0.01 : Math.max(0, L - 0.05));
    else if (e.key === 'PageUp' || e.key === 'End') setLever(1); else if (e.key === 'PageDown' || e.key === 'Home') setLever(0); else return;
    e.preventDefault(); e.stopPropagation();
  });
}
addEventListener('keydown', (e) => {
  if (e.target.closest?.('input[type=range]') && (e.key.startsWith('Arrow') || e.key === 'Home' || e.key === 'End')) return;
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
  if (!$('fig').hidden && k !== 'Escape' && k !== 'g') return;   // the figure has the keys while it is open
  const act = {
    Backspace: () => resetAll(),
    Escape: () => { if (!$('fig').hidden) toggleFig(false); else if (!$('help').hidden) toggleHelp(false); else if (!$('scenarios').hidden) toggleScen(false); else closeInfo(); },
    s: () => toggleScen(),
    '?': () => toggleHelp(), '/': () => toggleHelp(),
    ' ': () => startEngine(), e: () => setExploded(!S.exploded), c: () => setCut(!S.cut), y: () => toggleSystems(),
    r: () => features.cycleRev(), h: () => { const b = $('b-hot'); b.checked = !b.checked; features.setHotGas(b.checked); },
    n: () => features.startNacelleFire(), t: () => features.startTailpipe(), x: () => features.nextAction(),
    1: () => setView('realistic'), 2: () => setView('xray'), 3: () => setView('section'), 4: () => setView('blueprint'),
    5: () => camPreset('front'), 6: () => camPreset('side'), 7: () => camPreset('rear'), 8: () => camPreset('top'), 0: () => resetView(),
    f: () => toggleFull(), m: () => toggleSound(),
    ']': () => setLever(leverPos() < 0 ? leverPos() + 1 / 3 + 0.01 : leverPos() + 0.1), '[': () => setLever(leverPos() <= 0.001 ? leverPos() - 1 / 3 - 0.01 : Math.max(0, leverPos() - 0.1)),
  }[k];
  if (act) { act(); if (k === ' ') e.preventDefault(); }
});

// ---------- per-frame UI ----------
const dis = (id, v, title) => { const b = $(id); if (b.disabled !== v) b.disabled = v; if (title != null) b.title = title; };
const setArc = () => {};
// ---- engine display dials (737 MAX style: white arc, radial needle, grey swept sector, digital box upper right) ----
// 737 MAX style round dial: thin white scale arc, short inward ticks, grey swept sector, thin needle, red (and amber) limit
// radials, digital readout in a box upper right, and a thin command sector outside the arc (where the thrust lever is asking).
// Strokes are in screen pixels (non-scaling), so the lines stay hairline at any size.
// ---------- engine display, drawn like the 737 engine pages ----------
// Round dials: zero at 3 o'clock, the needle sweeps clockwise through 6 and 9 to 100% near 10 o'clock (210 deg); a filled
// sector behind the needle; the digital readout in a box in the empty upper-right quarter; a cyan label beside it.
// Vertical scales (secondary page): readout box, a thin line, a pointer triangle riding it, red/amber limit marks.
const EC = { w: '#f2f4f6', cy: '#46c8e8', am: '#ffb22e', rd: '#ff3b30', gn: '#45e07a', fill: '#4f4658' };
const NS = 'vector-effect="non-scaling-stroke"';
const f2 = (v) => v.toFixed(2);
function dialIn(svg, { cx, cy, r, max, red, amber, labels = [], label, dec = 1, box = 1 }) {
  const P = (f, rr = r) => { const t = clamp(f, -0.02, 1.08) * 7 * Math.PI / 6; return [cx + rr * Math.cos(t), cy + rr * Math.sin(t)]; };
  const arc = (f0, f1, rr = r) => { const [x0, y0] = P(f0, rr), [x1, y1] = P(f1, rr); return `M${f2(x0)} ${f2(y0)} A${rr} ${rr} 0 ${(f1 - f0) * 210 > 180 ? 1 : 0} 1 ${f2(x1)} ${f2(y1)}`; };
  const tk = (f, r0, r1, w, col) => { const [a, b] = P(f, r0), [c2, d] = P(f, r1); return `<path d="M${f2(a)} ${f2(b)}L${f2(c2)} ${f2(d)}" stroke="${col}" stroke-width="${w}" ${NS}/>`; };
  const fr = (v) => v / max, bw = r * 1.75 * box, bh = r * 0.62;
  let g = `<path class="sw" fill="${EC.fill}"/><path d="${arc(0, fr(red))}" fill="none" stroke="${EC.w}" stroke-width="1.2" ${NS}/>`;
  labels.forEach(([v, t]) => { g += tk(fr(v), r - 2.5, r, 1, EC.w); if (t) { const [x, y] = P(fr(v), r - 6.5); g += `<text x="${f2(x)}" y="${f2(y + 2)}" font-size="${(r * 0.21).toFixed(1)}" fill="${EC.w}" text-anchor="middle">${t}</text>`; } });
  if (amber) g += tk(fr(amber), r - 3, r + 2, 1.5, EC.am);
  g += tk(fr(red), r - 3, r + 3.5, 1.8, EC.rd);
  g += `<path class="cmd" fill="none" stroke="${EC.w}" stroke-width="1" ${NS}/>`;
  g += `<line class="nd" x1="${cx}" y1="${cy}" x2="${cx + r}" y2="${cy}" stroke="${EC.w}" stroke-width="1.8" ${NS}/>`;
  const bx0 = cx + 2, by0 = cy - r - 1;
  g += `<rect class="bx" x="${bx0}" y="${by0}" width="${f2(bw)}" height="${f2(bh)}" fill="#000" stroke="${EC.w}" stroke-width="1.2" ${NS}/>`;
  g += `<text class="tx" x="${f2(bx0 + bw - 2)}" y="${f2(by0 + bh * 0.8)}" font-size="${f2(bh * 0.86)}" fill="${EC.w}" text-anchor="end">0</text>`;
  if (label) g += `<text x="${f2(cx + r + 10)}" y="${f2(cy + r * 0.55)}" font-size="${f2(Math.max(8, r * 0.34))}" fill="${EC.cy}">${label}</text>`;
  const grp = document.createElementNS('http://www.w3.org/2000/svg', 'g'); grp.innerHTML = g; svg.appendChild(grp);
  const sw = grp.querySelector('.sw'), nd = grp.querySelector('.nd'), bx = grp.querySelector('.bx'), tx = grp.querySelector('.tx'), cm = grp.querySelector('.cmd');
  return (v, state, cmd) => {
    const f = clamp(v / max, 0, 1.08), [x, y] = P(f, r - 1);
    nd.setAttribute('x2', f2(x)); nd.setAttribute('y2', f2(y));
    sw.setAttribute('d', f > 0.002 ? `M${cx} ${cy}L${P(0).map(f2).join(' ')}${arc(0, f).replace(/^M[^A]+/, '')}Z` : '');
    if (cmd != null && Math.abs(cmd / max - f) > 0.01) { const c0 = Math.min(f, cmd / max), c1 = Math.max(f, cmd / max); cm.setAttribute('d', arc(c0, c1, r + 2.5)); } else cm.setAttribute('d', '');
    tx.textContent = v.toFixed(dec); const col = state === 'r' ? EC.rd : state === 'w' ? EC.am : EC.w;
    tx.setAttribute('fill', col); bx.setAttribute('stroke', col); nd.setAttribute('stroke', state === 'r' ? EC.rd : EC.w);
    sw.setAttribute('fill', state === 'r' ? '#6a2a2a' : state === 'w' ? '#6a5320' : EC.fill);
  };
}
function boxIn(svg, { x, y, w, h, label, lx, ly, dec = 0 }) {
  const grp = document.createElementNS('http://www.w3.org/2000/svg', 'g');
  grp.innerHTML = `<rect class="bx" x="${x}" y="${y}" width="${w}" height="${h}" fill="#000" stroke="${EC.w}" stroke-width="1.2" ${NS}/>` +
    `<text class="tx" x="${x + w - 2}" y="${f2(y + h * 0.8)}" font-size="${f2(h * 0.86)}" fill="${EC.w}" text-anchor="end">0</text>` +
    (label ? `<text x="${lx}" y="${ly}" font-size="8" fill="${EC.cy}">${label}</text>` : '');
  svg.appendChild(grp); const tx = grp.querySelector('.tx'), bx = grp.querySelector('.bx');
  return (v, state) => { tx.textContent = v.toFixed(dec); const col = state === 'r' ? EC.rd : state === 'w' ? EC.am : EC.w; tx.setAttribute('fill', col); bx.setAttribute('stroke', col); };
}
// vertical scale: box at left, line, pointer triangle pointing at the line; marks: [value, colour, 'top'|'bot' side]
function vScaleIn(svg, { x, y0, y1, min, max, marks = [], label, dec = 0 }) {
  const lx = x + 34, Y = (v) => y1 - (y1 - y0) * clamp((v - min) / (max - min), 0, 1);
  let g = `<rect class="bx" x="${x}" y="${f2((y0 + y1) / 2 - 8)}" width="30" height="16" fill="#000" stroke="${EC.w}" stroke-width="1.2" ${NS}/>`;
  g += `<text class="tx" x="${x + 28}" y="${f2((y0 + y1) / 2 + 5)}" font-size="13.5" fill="${EC.w}" text-anchor="end">0</text>`;
  g += `<path d="M${lx} ${y0}L${lx} ${y1}" stroke="${EC.w}" stroke-width="1.2" ${NS}/>`;
  marks.forEach(([v, col]) => { g += `<path d="M${lx - 4} ${f2(Y(v))}L${lx + 3} ${f2(Y(v))}" stroke="${col}" stroke-width="1.6" ${NS}/>`; });
  g += `<path class="pt" d="M0 0L7 -4L7 4Z" fill="${EC.w}"/>`;
  if (label) label.split('\n').forEach((t, i, arr) => { g += `<text x="${lx + 14}" y="${f2((y0 + y1) / 2 + 3 + (i - (arr.length - 1) / 2) * 9)}" font-size="8" fill="${EC.cy}">${t}</text>`; });
  const grp = document.createElementNS('http://www.w3.org/2000/svg', 'g'); grp.innerHTML = g; svg.appendChild(grp);
  const tx = grp.querySelector('.tx'), bx = grp.querySelector('.bx'), pt = grp.querySelector('.pt');
  return (v, state) => {
    pt.setAttribute('transform', `translate(${lx + 1.5} ${f2(Y(v))})`);
    tx.textContent = v.toFixed(dec); const col = state === 'r' ? EC.rd : state === 'w' ? EC.am : EC.w;
    tx.setAttribute('fill', col); bx.setAttribute('stroke', col); pt.setAttribute('fill', col);
  };
}
const svgUp = $('eis-up'), svgLo = $('eis-lo');
const N1L = [[0, '0'], [10], [20, '2'], [30], [40, '4'], [50], [60, '6'], [70], [80, '8'], [90], [100, '10']];
const dN1 = dialIn(svgUp, { cx: 46, cy: 50, r: 27, max: 110, red: 104, labels: N1L, label: 'N1' });
const dEGT = dialIn(svgUp, { cx: 46, cy: 116, r: 27, max: 1100, red: 1038, amber: 1013, labels: [[0], [200], [400], [600], [800], [1000]], label: 'EGT', dec: 0 });
const dN2 = dialIn(svgLo, { cx: 34, cy: 36, r: 23, max: 110, red: 105, labels: [[0], [20], [40], [60], [80], [100]], label: 'N2' });
const dFF = boxIn(svgLo, { x: 12, y: 78, w: 44, h: 17, label: 'FF', lx: 62, ly: 90, dec: 2 });
const dOQ = boxIn(svgLo, { x: 26, y: 110, w: 30, h: 16, label: 'OIL QTY', lx: 62, ly: 121 });
const dOP = vScaleIn(svgLo, { x: 104, y0: 6, y1: 42, min: 0, max: 100, marks: [[13, EC.rd], [20, EC.am]], label: 'OIL\nPRESS' });
const dOT = vScaleIn(svgLo, { x: 104, y0: 52, y1: 88, min: 0, max: 175, marks: [[165, EC.rd], [155, EC.am]], label: 'OIL\nTEMP' });
const dVB = vScaleIn(svgLo, { x: 104, y0: 98, y1: 134, min: 0, max: 5, marks: [[4, EC.w]], label: 'VIB', dec: 1 });
// alert boxes beside N1 (amber, shown only when active) and the REV annunciation above the N1 readout
const alerts = ['START VALVE\nOPEN', 'OIL FILTER\nBYPASS', 'LOW OIL\nPRESSURE'].map((t, i) => {
  const grp = document.createElementNS('http://www.w3.org/2000/svg', 'g'), y = 22 + i * 22;
  grp.innerHTML = `<rect x="126" y="${y}" width="70" height="19" fill="none" stroke="${EC.am}" stroke-width="1.2" ${NS}/>` +
    t.split('\n').map((l, k) => `<text x="161" y="${y + 8 + k * 8}" font-size="7" fill="${EC.am}" text-anchor="middle">${l}</text>`).join('');
  grp.style.display = 'none'; svgUp.appendChild(grp); return grp;
});
svgUp.insertAdjacentHTML('beforeend', `<text x="161" y="16" font-size="8" fill="${EC.cy}" text-anchor="middle">ENG 1</text>` +
  `<text id="e-tat" x="2" y="10" font-size="8.5" fill="${EC.w}">TAT +15c</text><text id="e-mode" x="58" y="10" font-size="8.5" fill="${EC.gn}"></text>` +
  `<text id="e-rev" x="70" y="18" font-size="7.5" fill="${EC.am}" text-anchor="middle"></text>`);
const eis = { ot: 20, oq: 18.0, vib: 0 };
const tape = (id, f, cls) => { const u = $(id); u.style.width = (clamp(f) * 100).toFixed(1) + '%'; u.className = cls || ''; };
function syncUI() {
  const busy = features.busy();
  dis('b-explode', !(S.exploded || canExplode()), S.exploded || canExplode() ? 'Take the engine apart along its axis (E)' : 'Stop the engine first');
  $('b-explode').textContent = S.exploded ? 'Reassemble' : 'Explode'; $('b-explode').classList.toggle('on', S.exploded);
  $('b-cut').textContent = S.cut ? 'Full view' : 'Side cut'; $('b-cut').classList.toggle('on', S.cut);
  dis('b-reset', !(S.engine !== 'off' || busy || S.N2 > 0.002 || features.revK() > 0.001));
  const running = S.engine === 'start';
  dis('b-start', !(running || canStart()), running || canStart() ? '' : S.exploded ? 'Reassemble first' : busy ? 'A scenario is running' : 'Spooling down');
  $('b-start').textContent = running ? 'Shut down' : 'Start engine'; $('b-start').classList.toggle('on', running);
  const showG = S.engine !== 'off' || S.N2 > 0.002;
  if ($('gauges').hidden === showG) { $('gauges').hidden = !showG; computeSafe(); }
  if ($('thr').hidden === showG) { $('thr').hidden = !showG; computeSafe(); }
  if (showG) {
    const L = leverPos(), y = L >= 0 ? 0.62 * (1 - L) : 0.62 + 0.38 * -L, ok = leverOK();
    $('thr-knob').style.top = (y * 100).toFixed(2) + '%';
    $('thr').classList.toggle('off', !ok);
    $('thr-val').textContent = !ok ? (S.engine === 'start' ? 'Starting' : '--') : features.rev.target > 0 ? ['', 'Idle reverse', 'Partial reverse', 'Max reverse'][features.revLevel()] : L >= 0.99 ? 'TO/GA' : L < 0.01 ? 'Idle' : Math.round(L * 100) + '%';
    $('thr-track').setAttribute('aria-valuenow', Math.round(L * 100));
  }
  const showT = S.engine === 'start';
  if ($('timeline').hidden === showT) { $('timeline').hidden = !showT; computeSafe(); }
  if (showT && !S.scrubbing) scrub.value = S.tl.toFixed(2);
  $('tl-t').textContent = `${S.tl.toFixed(1)} s`;
  if (showG) {
    $('phase').textContent = S.phase || 'Engine off';
    $('phase').classList.toggle('alarm', /FIRE/.test(S.phase || ''));
    const ff = ffShown() * 1000, n1 = S.N1 * 100, n2 = S.N2 * 100, egt = cur.egt;
    const n1cmd = !leverOK() ? null : features.rev.target > 0 ? [0, 22, 55, 84][features.revLevel()] : (0.2 + 0.8 * thr.L) * 100;
    dN1(n1, n1 > 104 ? 'r' : '', n1cmd);
    const startPh = S.engine === 'fault' || S.engine === 'wet' || (S.engine === 'start' && S.tl < 21); // on the ground start the 750 C start limit applies
    dEGT(egt, startPh ? (egt > 750 ? 'r' : '') : egt > 1038 ? 'r' : egt > 1013 ? 'w' : '');
    dFF(ff / 1000); dN2(n2, n2 > 105 ? 'r' : '');
    // secondary: oil pressure follows N2, oil temperature warms with time running, quantity drops as oil fills the sumps
    const op = S.N2 < 0.02 ? 0 : 6 + 45 * clamp(S.N2 / 0.6) + 40 * clamp((S.N2 - 0.6) / 0.4);
    const dtS = 1 / 30; eis.ot += ((S.N2 > 0.15 ? 75 + 35 * S.N1 : 20) - eis.ot) * dtS * 0.04; eis.oq += ((S.N2 > 0.15 ? 15.2 : 18.0) - eis.oq) * dtS * 0.08;
    eis.vib += ((S.N2 > 0.05 ? 0.12 + 0.75 * S.N1 + 0.05 * Math.sin(S.time * 7.3) : 0) - eis.vib) * 0.2;
    dOP(op, op < 13 && S.N2 > 0.02 ? 'r' : op < 20 && S.N2 > 0.3 ? 'w' : ''); dOT(eis.ot, eis.ot > 165 ? 'r' : eis.ot > 155 ? 'w' : ''); dVB(Math.max(0, eis.vib), eis.vib > 4 ? 'w' : '');
    dOQ(Math.round(eis.oq / 20 * 100));
    const rk = features.revK ? features.revK() : 0, revLv = features.revLevel ? features.revLevel() : 0;
    const ea = $('e-rev'); ea.textContent = rk > 0.01 ? 'REV' : ''; ea.setAttribute('fill', rk > 0.95 ? EC.gn : EC.am);
    $('e-mode').textContent = rk > 0.01 ? ['', 'REV IDLE', 'REV PART', 'REV MAX'][revLv] || 'REV' : leverOK() ? (thr.pw > 0.95 ? 'TO/GA' : thr.pw > 0.21 || thr.L > 0.01 ? 'MAN' : 'IDLE') : S.engine === 'start' ? 'START' : '--';
    const msg = [];
    const svOpen = (S.engine === 'start' && S.tl > 0.3 && S.tl < 30 && S.N2 < 0.56) || (S.engine === 'start' && features.SV.open) || (S.engine === 'fault' && features.SF.starter) || (S.engine === 'wet' && features.TP.starter);
    if (svOpen) eis.svSeen = true; else if (eis.svSeen && S.engine === 'start' && !eis.svClosedAt) eis.svClosedAt = S.time;
    if (S.engine !== 'start') { eis.svSeen = false; eis.svClosedAt = 0; }
    $('sv').className = 'sv ' + (svOpen ? 'open' : 'shut'); $('sv-t').textContent = svOpen ? 'OPEN' : 'CLOSED';
    $('fl').className = 'sv ' + (cur.fuel > 0.005 ? 'on' : 'shut'); $('fl-t').textContent = cur.fuel > 0.005 ? 'IDLE' : 'CUTOFF';
    alerts[0].style.display = svOpen ? '' : 'none';
    alerts[2].style.display = op < 13 && S.N2 > 0.02 ? '' : 'none';
    if (false) {}
    else if (eis.svClosedAt && S.time - eis.svClosedAt < 6) msg.push(['g', 'START VALVE CLOSED']);
    if (/FIRE/.test(S.phase || '')) msg.push(['r', 'ENG 1 FIRE']);
    if (rk > 0.01 && rk < 0.95) msg.push(['w', 'REVERSER']);
    const mh = msg.map(([c2, t]) => `<b class="${c2}">${t}</b>`).join('');
    if ($('eis-msg').innerHTML !== mh) $('eis-msg').innerHTML = mh;
  }
}

// ---------- loop ----------
let pr = Math.min(devicePixelRatio || 1, IOS ? 1.5 : 2);
function resize() { look.setSize(innerWidth, innerHeight, pr); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); computeSafe(); applyView(); }
addEventListener('resize', resize); resize();
computeSafe(); for (const q in safeT) safe[q] = safeT[q];
const h0 = heroPose(); camera.position.copy(h0.pos); controls.target.copy(h0.target); controls.update();

const stats = { calls: 0, tris: 0, sceneCalls: 0, sceneTris: 0, ms: 0, frames: 0 };
{ const rp = look.composer.passes[0], orig = rp.render.bind(rp);
  rp.render = (...a) => { const c0 = renderer.info.render.calls, t0 = renderer.info.render.triangles; orig(...a); stats.sceneCalls = renderer.info.render.calls - c0; stats.sceneTris = renderer.info.render.triangles - t0; }; }

function step(dt) {
  S.time += dt;
  for (let i = S.tweens.length - 1; i >= 0; i--) { const w = S.tweens[i]; w.t += dt; w.fn(Math.min(1, w.t / w.dur)); if (w.t >= w.dur) { S.tweens.splice(i, 1); w.done?.(); } }
  features.preEngine(dt);
  stepEngine(dt);
  S.N1 += (cur.N1 - S.N1) * Math.min(1, dt * 5); S.N2 += (cur.N2 - S.N2) * Math.min(1, dt * 5);
  angLP += S.N1 * 3.0 * dt; angHP += S.N2 * 6.0 * dt; applySpin();
  const g = cur.glow;
  const hot = new THREE.Color(1, 0.2, 0.03).lerp(new THREE.Color(1, 0.72, 0.36), smooth((g - 0.5) / 0.5));
  look.liner.forEach((m) => { m.emissive.copy(hot); m.emissiveIntensity = g * (2.5 + 5 * g * g); });
  linerLight.color.copy(hot); linerLight.intensity = g * 8; linerHalo.material.color.copy(hot); linerHalo.material.opacity = g * 0.22; linerHalo.scale.setScalar(0.45 + 0.4 * g);
  igniters.forEach((s) => { const on = spark && rng() < 0.55; s.material.opacity = on ? 0.6 + rng() * 0.4 : 0; s.scale.setScalar(0.12 + rng() * 0.12); });
  dashU.uT.value += dt; dashU.uRun.value += ((cur.N2 > 0.15 ? 1 : 0) - dashU.uRun.value) * Math.min(1, dt * 3);
  features.step(dt);
  look.stepHighlight(dt);
  applyView(dt);
  controls.update();
}
function renderFrame() {
  syncUI(); features.sync(); updateLabels(); hoverFrame();
  renderer.info.reset();
  if (FXm) { try { FXm.beginFrame(renderer, scene, camera); } catch (e) { console.error('fx beginFrame failed', e); FXm = null; if (look.haze) look.haze.enabled = false; } }
  look.render();
  stats.calls = renderer.info.render.calls; stats.tris = renderer.info.render.triangles;
}

const clock = new THREE.Clock(); let raf = 0, onScreen = true, tabOn = !document.hidden, lost = false, slow = 0;
// Battery: draw only while something moves. With the engine stopped and nothing animating, the loop stops a few seconds
// after the last touch and starts again on the next one. On iPhone and iPad it also draws at most 30 frames a second.
const FPS_CAP = IOS ? 1000 / 30 - 2 : 0;
let awakeUntil = performance.now() + 4000, lastDraw = 0;
function idleNow(now) {
  return now > awakeUntil && S.engine === 'off' && S.N2 < 0.001 && cur.N1 < 0.001 && cur.egt < 2 && cur.glow < 0.01
    && !S.tweens.length && !S.scrubbing && !features.busy() && features.revK() < 0.001 && Math.abs(S.exK - (S.exploded ? 1 : 0)) < 0.002;
}
function wake(sec = 3) {
  awakeUntil = Math.max(awakeUntil, performance.now() + sec * 1000);
  if (!raf && onScreen && tabOn && !lost) { clock.getDelta(); raf = requestAnimationFrame(frame); }
}
for (const ev of ['pointerdown', 'pointermove', 'wheel', 'keydown', 'touchstart', 'click', 'input', 'change']) addEventListener(ev, () => wake(), { passive: true, capture: true });
controls.addEventListener('change', () => wake());
addEventListener('resize', () => wake(1));
function frame(now = performance.now()) {
  raf = requestAnimationFrame(frame);
  if (FPS_CAP && now - lastDraw < FPS_CAP) return;
  lastDraw = now;
  // real time even on a slow device: a long frame is simulated in small steps instead of being cut short
  // (capping it at 0.1 s made a start crawl, and look stuck, whenever the frame rate fell below 10)
  const dtAll = Math.min(clock.getDelta(), 0.5), nSub = Math.ceil(dtAll / 0.05), dt = dtAll / Math.max(1, nSub);
  const t0 = performance.now();
  if (!S.manual) for (let i = 0; i < nSub; i++) step(dt);
  renderFrame();
  // adaptive resolution: step the pixel ratio down if frames stay slow
  const ms = performance.now() - t0; stats.ms = stats.ms * 0.95 + ms * 0.05; stats.frames++;
  if (!S.manual && stats.frames > 90 && dtAll > (FPS_CAP ? 0.045 : 0.019) && pr > 1) { if (++slow > 45) { pr = Math.max(1, pr - 0.25); slow = 0; resize(); } } else slow = Math.max(0, slow - 1);
  if (!S.manual && idleNow(performance.now())) { cancelAnimationFrame(raf); raf = 0; } // the last frame is on screen; sleep until a touch
}
function sync() {
  const go = onScreen && tabOn && !lost;
  if (go && !raf) { clock.getDelta(); wake(1); audio.suspend(false); }
  else if (!go && raf) { cancelAnimationFrame(raf); raf = 0; audio.suspend(true); }
}
document.addEventListener('visibilitychange', () => { tabOn = !document.hidden; sync(); });
new IntersectionObserver(([e]) => { onScreen = e.isIntersecting; sync(); }).observe(canvas);
canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); lost = true; sync(); const n = $('notice'); n.hidden = false; n.textContent = 'Graphics context lost. Waiting for the browser to restore it...'; });
canvas.addEventListener('webglcontextrestored', () => { lost = false; $('notice').hidden = true; location.reload(); });

// Compile every shader now, behind the loading screen: parts hidden until a start (fuel, igniters, glow), all four view modes and the effects.
// On an iPad each first-time compile could stall the page for seconds in the middle of a start.
{ const ls = $('loading')?.querySelector('span'); if (ls) ls.textContent = 'Preparing shaders';
  await new Promise((r) => { requestAnimationFrame(() => setTimeout(r, 0)); setTimeout(r, 150); }); // let the text paint, never wait on a hidden tab
  const t0 = performance.now();
  const hid = []; scene.traverse((o) => { if (!o.visible) { hid.push(o); o.visible = true; } });
  // compiled against the composer's buffer, where the scene is really drawn (a shader compiled for the screen is a different program)
  renderer.setRenderTarget(look.composer.renderTarget1);
  try {
    for (const m of ['xray', 'section', 'blueprint', 'realistic']) { look.setMode(m); renderer.compile(scene, camera); }
    // side cut (clipping changes every program) and the systems colouring
    setCut(true, true); scene.traverse((o) => { if (!o.visible) { hid.push(o); o.visible = true; } });
    for (const m of ['realistic', 'xray']) { look.setMode(m); renderer.compile(scene, camera); renderer.render(scene, camera); } // a real draw: compile() skips the clipping set-up
    setCut(false, true);
    look.setMode('realistic'); look.setSystems(true); renderer.compile(scene, camera); look.setSystems(false);
  } catch (e) { console.warn('prewarm', e); }
  renderer.setRenderTarget(null);
  for (const o of hid) o.visible = false;
  look.setMode(S.view);
  if (FXm?.prewarm) FXm.prewarm(renderer, camera, look.haze, look.composer.renderTarget1);
  renderer.setRenderTarget(null);
  console.info('shaders compiled in', Math.round(performance.now() - t0), 'ms, programs', renderer.info.programs?.length);
}
$('dock').hidden = false; $('topbar').hidden = false; $('loading').remove();
$('srcnote').textContent = (S.webSrc === 'stand-in' ? 'Model: stand-in geometry (GLB not found)'
  : `Model: ${S.webSrc} GLB` + (manifest?.files?.[`${S.webSrc}.glb`]?.triangles ? `, ${Number(manifest.files[`${S.webSrc}.glb`].triangles).toLocaleString()} triangles` : ''))
  + (features.fxReal ? ' · effects: fx.js' : ' · effects: built-in');
setView('realistic');
sync();


// ---------- test hook ----------
window.leap = {
  S, cur, camera, controls, look, features, src: S.webSrc,
  advance(seconds) { S.manual = true; document.body.classList.add('manual'); const n = Math.max(0, Math.round(seconds * 60)); for (let i = 0; i < n; i++) step(1 / 60); renderFrame(); return S.time; },
  resume() { S.manual = false; document.body.classList.remove('manual'); clock.getDelta(); },
  seek, setLever, thr, resetAll, setExploded, setCut, startEngine, shutdown, resetView, setView, camPreset, openInfo, closeInfo, toggleSystems, pickAt,
  setHotGas: (on) => { $('b-hot').checked = on; features.setHotGas(on); },
  reverse: (on) => features.setRev(on === true ? 1 : on ? +on : 0),
  stats: () => ({ ...stats, pixelRatio: pr, passes: look.passes(), fx: features.fxReal, programs: renderer.info.programs?.length }),
  get FX() { return FXm; },
};
