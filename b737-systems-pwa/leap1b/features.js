// Reverse thrust, systems view, the two fire scenarios, and the effects adapter (web/fx.js through FX_API.md, or built-in fallbacks).
// Coded against node names; degrades (warns, never throws) when nodes are missing.
import * as THREE from 'three';

export function initFeatures(c) {
  const { scene, camera, renderer, S, cur, clipPlane, $, audio, look } = c;
  const clip = [clipPlane];
  const rad = THREE.MathUtils.degToRad;
  const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
  const smooth = (x) => { x = clamp(x); return x * x * (3 - 2 * x); };
  const ease = c.ease;
  const R = c.rng, rnd = (a, b) => a + (b - a) * R();
  const P = (x, r, deg) => new THREE.Vector3(x, r * Math.cos(rad(deg)), -r * Math.sin(rad(deg))); // parts.json angle (0 = top) to glTF
  const missing = [];
  const node = (n) => { const o = c.findNode(n); if (!o) missing.push(n); return o; };
  const eng = c.engineRoot;
  const nac = c.secs.nacelle || eng, fcase = c.secs.fan_case || eng, ext = c.secs.externals;
  const loc = (sec, v) => sec.worldToLocal(v.clone());
  const prof = (pts, x) => { if (x <= pts[0][0]) return pts[0][1]; for (let i = 1; i < pts.length; i++) if (x <= pts[i][0]) { const [x0, r0] = pts[i - 1], [x1, r1] = pts[i]; return r0 + (r1 - r0) * (x - x0) / (x1 - x0); } return pts[pts.length - 1][1]; };
  const IFS = [[1.12, 0.55], [1.4, 0.595], [1.9, 0.6], [2.4, 0.585], [2.75, 0.575], [3.05, 0.545]]; // core cowl outer, parts.json 70_nacelle
  const extra = (o) => { o.userData.extra = true; return o; };

  // ================= REVERSE THRUST =================
  const STROKE = 0.55; // sleeve travel: opens the full cascade length (x 1.10-1.60)
  const trSleeve = node('tr_sleeve'), trDoors = node('tr_blocker_doors'), trCasc = node('tr_cascades');
  const sp0 = trSleeve?.position.clone(), dp0 = trDoors?.position.clone();
  const rev = { k: 0, target: 0, ks: 0, level: 1, pw: 0.2 };
  const REV_N1 = [0, 0.22, 0.55, 0.84]; // idle reverse, partial, max reverse (N1 fraction)
  // blocker doors: 16, hinged on their forward edge at the sleeve inner wall (stowed x 1.62, r 0.90); deployed, each swings in until its
  // tip sits on the core cowl. Length and angle are solved from the duct so the doors close it exactly.
  const HX0 = 1.62, HR = 0.90, XH1 = HX0 + STROKE, AF = rad(106);
  const ductH = HR - prof(IFS, XH1) - 0.004, DL = ductH / Math.sin(AF);
  const tipR = HR - DL * Math.sin(AF);
  const wH = 2 * HR * Math.sin(rad(10)) * 0.985, wT = 2 * tipR * Math.sin(rad(10)) * 0.985;
  const dShape = new THREE.Shape([new THREE.Vector2(0, -wH / 2), new THREE.Vector2(DL, -wT / 2), new THREE.Vector2(DL, wT / 2), new THREE.Vector2(0, wH / 2)]);
  const doorGeo = new THREE.ExtrudeGeometry(dShape, { depth: 0.012, bevelEnabled: false }); doorGeo.rotateX(-Math.PI / 2);
  const doorMat = new THREE.MeshStandardMaterial({ color: 0x5d636b, metalness: 0.75, roughness: 0.42, side: THREE.DoubleSide, clippingPlanes: clip });
  const doors = [];
  for (let k = 0; k < 8; k++) for (const a of [22 + 20 * k, 338 - 20 * k]) {
    const piv = extra(new THREE.Group()); piv.rotation.x = -rad(a); piv.visible = false;
    const h = new THREE.Group(); h.position.y = HR; piv.add(h);
    const m = extra(new THREE.Mesh(doorGeo, doorMat)); h.add(m); c.addCap(m); m.layers.enable(2);
    nac.add(piv); doors.push({ piv, h, i: k });
  }
  // flow streaks: fan air runs aft down the duct, meets the doors, turns out through the cascades and leaves forward
  // lanes follow parts.json: duct between core cowl (r ~0.55-0.60) and sleeve inner wall (r 0.90); cascades x 1.10-1.60, r 0.93-1.06.
  // Outer streamlines turn early and leave through the front of the cascades, inner ones run back to the doors and leave through the rear.
  // Out of the vanes the air is thrown forward and outward at about 45 deg, in a fan of angles.
  const RL = 7, ANG = [36, 47, 58], LS = 72;
  const lanes = [];
  for (let l = 0; l < RL; l++) for (const phi of ANG) {
    const lf = l / (RL - 1), r0 = 0.62 + 0.25 * lf, ex = 1.15 + 0.42 * (1 - lf);
    const back = ex + 0.12 + 0.36 * (1 - lf);
    const cph = Math.cos(rad(phi)), sph = Math.sin(rad(phi)), x1 = ex - 0.06, r1 = 1.07;
    const ctrl = [[0.62, r0], [0.95, r0], [back - 0.18, r0], [back, r0 + 0.35 * (0.92 - r0)], [ex + 0.03, 0.935], [x1, r1],
      [x1 - 0.35 * cph, r1 + 0.35 * sph], [x1 - 0.9 * cph, r1 + 0.9 * sph], [x1 - 1.7 * cph, r1 + 1.7 * sph]].map(([x, r]) => new THREE.Vector3(x, r, 0));
    const curve = new THREE.CatmullRomCurve3(ctrl, false, 'centripetal', 0.5);
    const pts = curve.getSpacedPoints(LS - 1), L = curve.getLength();
    let uExit = 0; for (let i = 0; i < LS; i++) if (pts[i].y < 1.07) uExit = i / (LS - 1);
    lanes.push({ pts, L, uExit });
  }
  const LANES = lanes.length;
  const NS = 1400;
  const sGeo = new THREE.InstancedBufferGeometry();
  sGeo.setAttribute('position', new THREE.Float32BufferAttribute([0, -1, 0, 0, 1, 0, -1, -1, 0, -1, 1, 0], 3));
  sGeo.setIndex([0, 2, 1, 2, 3, 1]);
  const iPos = new THREE.InstancedBufferAttribute(new Float32Array(NS * 3), 3), iDir = new THREE.InstancedBufferAttribute(new Float32Array(NS * 3), 3), iA = new THREE.InstancedBufferAttribute(new Float32Array(NS), 1);
  [iPos, iDir, iA].forEach((a) => a.setUsage(THREE.DynamicDrawUsage));
  sGeo.setAttribute('iPos', iPos); sGeo.setAttribute('iDir', iDir); sGeo.setAttribute('iA', iA); sGeo.instanceCount = NS;
  const streakMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, clipping: true, clippingPlanes: clip,
    uniforms: { uSp: { value: 1 }, uW: { value: 0.0055 }, uL: { value: 0.16 }, uC: { value: new THREE.Color(0.6, 0.84, 1.0).multiplyScalar(0.9) } },
    vertexShader: `#include <common>
      #include <clipping_planes_pars_vertex>
      attribute vec3 iPos; attribute vec3 iDir; attribute float iA; uniform float uW, uL; uniform float uSp; varying float vA; varying vec2 vUv;
      void main(){
        vA = iA; vUv = vec2(position.x + 1.0, position.y);
        if (iA < 0.003 || dot(iDir, iDir) < 1e-12) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; } // unused instance: off screen (no NaN)
        vec3 wp = (modelMatrix * vec4(iPos, 1.0)).xyz; vec3 wd = normalize(mat3(modelMatrix) * iDir);
        vec3 cr = cross(wd, normalize(cameraPosition - wp)); vec3 side = cr / max(length(cr), 1e-4);
        vec3 p = wp + wd * position.x * uL * uSp + side * position.y * uW;
        vec4 mvPosition = viewMatrix * vec4(p, 1.0); gl_Position = projectionMatrix * mvPosition;
        #include <clipping_planes_vertex>
      }`,
    fragmentShader: `#include <clipping_planes_pars_fragment>
      uniform vec3 uC; varying float vA; varying vec2 vUv;
      void main(){
        #include <clipping_planes_fragment>
        float a = vA * pow(clamp(vUv.x, 0.0, 1.0), 1.6) * max(0.0, 1.0 - vUv.y * vUv.y);
        if (a < 0.003) discard;
        gl_FragColor = vec4(uC * a, 1.0);
      }` });
  const streaks = extra(new THREE.Mesh(sGeo, streakMat)); streaks.frustumCulled = false; streaks.visible = false; streaks.renderOrder = 6; nac.add(streaks);
  const sp = Array.from({ length: NS }, () => ({ l: 0, th: 0, u: R(), v: rnd(0.8, 1.2), j: rnd(-0.012, 0.012) }));
  const pickTh = () => S.cut ? (R() < 0.5 ? rnd(15, 44) : rnd(136, 166)) : (R() < 0.5 ? rnd(13, 171) : rnd(189, 347));
  sp.forEach((p) => { p.l = (R() * LANES) | 0; p.th = pickTh(); });
  let lastCut = false;
  function stepStreaks(dt, ke) {
    const pw = clamp((rev.pw - 0.15) / 0.7); // 0 at idle reverse, 1 at max
    const dens = clamp((rev.ks - 0.6) / 0.35) * (0.45 + 0.55 * pw) * clamp(S.N1 / 0.12);
    streaks.visible = dens > 0.01 && S.exK < 0.02;
    if (!streaks.visible) return;
    if (S.cut !== lastCut) { lastCut = S.cut; sp.forEach((p) => { p.th = pickTh(); }); }
    const speed = 0.9 + 2.6 * pw;
    streakMat.uniforms.uSp.value = 0.9 + 0.9 * pw;
    const show = Math.floor(NS * dens * 0.7);
    for (let i = 0; i < NS; i++) {
      const p = sp[i];
      if (i >= show) { iA.array[i] = 0; continue; }
      const ln = lanes[p.l];
      const out = p.u > ln.uExit;
      p.u += dt * speed * p.v * (out ? 0.75 : 1) / ln.L;
      if (p.u >= 1) { p.u -= 1; p.l = (R() * LANES) | 0; p.th = pickTh(); p.j = rnd(-0.012, 0.012); }
      const f = p.u * (LS - 1), k0 = Math.min(LS - 2, Math.floor(f)), t = f - k0;
      const a = ln.pts[k0], b = ln.pts[k0 + 1];
      const spread = out ? (p.u - ln.uExit) * 0.5 : 0; // the jet widens as it leaves
      const x = a.x + (b.x - a.x) * t, r = a.y + (b.y - a.y) * t + p.j * (1 + 12 * spread);
      const th = p.th + p.j * 300 * spread;
      const cs = Math.cos(rad(th)), sn = Math.sin(rad(th));
      iPos.array.set([x, r * cs, -r * sn], i * 3);
      iDir.array.set([b.x - a.x, (b.y - a.y) * cs, -(b.y - a.y) * sn], i * 3);
      iA.array[i] = (out ? 0.75 * Math.exp(-(p.u - ln.uExit) * 3.2) : (S.cut ? 0.8 : 0.0)) * smooth(p.u / 0.06) * (0.55 + 0.45 * pw);
    }
    iPos.needsUpdate = iDir.needsUpdate = iA.needsUpdate = true;
  }
  // TR actuators (schematic, shown with the systems view)
  const ACT_ANG = [45, 90, 135, 225, 270, 315];
  const actMat = new THREE.MeshStandardMaterial({ color: 0x2f8cff, emissive: 0x1a60c0, emissiveIntensity: 0.6, metalness: 0.6, roughness: 0.4, clippingPlanes: clip });
  const cyl = (r, x0, x1) => { const g = new THREE.CylinderGeometry(r, r, x1 - x0, 14); g.rotateZ(-Math.PI / 2); g.translate((x0 + x1) / 2, 0, 0); return g; };
  const actBodyG = cyl(0.022, 1.10, 1.36), actRodG = cyl(0.012, 1.36, 1.62);
  const acts = ACT_ANG.map((a) => {
    const g = extra(new THREE.Group()); g.position.copy(loc(nac, P(0, 1.0, a))); g.visible = false;
    const rod = extra(new THREE.Mesh(actRodG, actMat)); g.add(extra(new THREE.Mesh(actBodyG, actMat)), rod); nac.add(g); return { g, rod };
  });

  // ================= SYSTEMS VIEW =================
  const SYS = [
    { id: 'fuel', label: 'Fuel', col: 0xff3b2f, nodes: ['sys_fuel'] },
    { id: 'hyd', label: 'Hydraulic', col: 0x2f8cff, nodes: ['sys_hydraulic_pump'] },
    { id: 'elec', label: 'Electrical', col: 0xff9a1f, nodes: ['sys_electrical'] },
    { id: 'oil', label: 'Oil', col: 0xd0a030, nodes: ['sys_oil'] },
    { id: 'bleed', label: 'Bleed air', col: 0xdfe6ee, nodes: ['sys_bleed'] },
  ];
  SYS.forEach((s) => { s.objs = s.nodes.map(node).filter(Boolean); s.on = true; s.extras = []; s.labels = []; });
  const sysById = Object.fromEntries(SYS.map((s) => [s.id, s]));
  const sys = { on: false, k: 0, run: 0 };
  const tint = [];
  for (const e of look.entries) if (e.key && e.key.startsWith('sys_')) {
    const s = SYS.find((q) => q.nodes.includes(e.key)); if (!s) continue;
    tint.push({ e, s, col0: e.real.color.clone(), tc: new THREE.Color(s.col) });
  }
  function dashMat(color, dir) {
    return new THREE.ShaderMaterial({ transparent: true, depthWrite: false, clipping: true, clippingPlanes: clip,
      uniforms: { uT: c.dashU.uT, uRun: c.dashU.uRun, uC: { value: new THREE.Color(color) }, uDir: { value: dir }, uLen: { value: 1 }, uFade: { value: 0 } },
      vertexShader: `#include <common>
        #include <clipping_planes_pars_vertex>
        varying vec2 vUv; varying vec3 vN; varying vec3 vV;
        void main(){ vUv = uv; vec4 mvPosition = modelViewMatrix * vec4(position, 1.0); vN = normalize(normalMatrix * normal); vV = -mvPosition.xyz;
          gl_Position = projectionMatrix * mvPosition;
          #include <clipping_planes_vertex>
        }`,
      fragmentShader: `#include <clipping_planes_pars_fragment>
        uniform float uT, uRun, uDir, uLen, uFade; uniform vec3 uC; varying vec2 vUv; varying vec3 vN; varying vec3 vV;
        void main(){
          #include <clipping_planes_fragment>
          float d = step(0.5, fract(vUv.x * uLen * 8.0 - uT * uDir * 1.4));
          float sh = 0.55 + 0.45 * abs(dot(normalize(vN), normalize(vV)));
          gl_FragColor = vec4(uC * sh * (0.7 + 1.1 * d * uRun), (0.75 + 0.25 * d * uRun) * uFade);
        }` });
  }
  const tubes = [];
  function addTube(parent, pts, color, dir, closed = false, r = 0.016) {
    const curve = new THREE.CatmullRomCurve3(pts.map((p) => loc(parent, p)), closed);
    const g = new THREE.TubeGeometry(curve, Math.max(32, pts.length * 10), r, 10, closed);
    const m = dashMat(color, dir); m.uniforms.uLen.value = curve.getLength();
    const mesh = extra(new THREE.Mesh(g, m)); mesh.visible = false; mesh.renderOrder = 4; parent.add(mesh); tubes.push(mesh); sysById.hyd.extras.push(mesh); return mesh;
  }
  const sweep = (x0, x1, r) => [195, 175, 150, 120, 90, 60, 30, 0].map((a, i, A) => P(x0 + (x1 - x0) * i / (A.length - 1), r, a));
  addTube(fcase, sweep(0.93, 1.02, 1.035), 0x2f8cff, 1);    // pressure: pump to the TR manifold
  addTube(fcase, sweep(0.95, 1.04, 1.07), 0x1d5fbf, -1);    // return
  addTube(fcase, sweep(0.97, 1.06, 1.105), 0x86bbff, -1, false, 0.011); // case drain
  addTube(nac, Array.from({ length: 24 }, (_, i) => P(1.10, 1.0, i * 15)), 0x2f8cff, 1, true); // torque-box ring feeding the 6 actuators
  addTube(nac, [P(1.02, 1.035, 0), P(1.06, 1.02, 0), P(1.10, 1.0, 0)], 0x2f8cff, 1);
  const manifold = extra(new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.06, 0.08), new THREE.MeshStandardMaterial({ color: 0x2f8cff, emissive: 0x2f8cff, emissiveIntensity: 0.5, clippingPlanes: clip })));
  manifold.position.copy(loc(fcase, P(1.02, 1.05, 0))); manifold.visible = false; fcase.add(manifold); sysById.hyd.extras.push(manifold);
  acts.forEach((a) => sysById.hyd.extras.push(a.g));
  // ================= FUEL FLOW (start lever IDLE onward) =================
  // Drawn path, from parts.json: HMU on the fan case gearbox (185 deg) -> down the lower bifurcation (182) -> aft at r 0.50 over the
  // core to x 1.88 -> the manifold ring round the combustor case -> 18 nozzle stems (10 + 20k deg) into the dome -> spray.
  // Fills front to back when the start lever goes to IDLE; dash speed follows fuel flow; drains away on CUTOFF. Seen in X-ray and in the cut.
  const fuelU = { uT: { value: 0 } };
  function fuelMat(color, r) {
    return new THREE.ShaderMaterial({ transparent: true, depthWrite: false, clipping: true, clippingPlanes: clip,
      uniforms: { uT: fuelU.uT, uC: { value: new THREE.Color(color) }, uLen: { value: 1 }, uFill: { value: 0 }, uFade: { value: 0 } },
      vertexShader: `#include <common>
        #include <clipping_planes_pars_vertex>
        varying vec2 vUv; varying vec3 vN; varying vec3 vV;
        void main(){ vUv = uv; vec4 mvPosition = modelViewMatrix * vec4(position, 1.0); vN = normalize(normalMatrix * normal); vV = -mvPosition.xyz;
          gl_Position = projectionMatrix * mvPosition;
          #include <clipping_planes_vertex>
        }`,
      fragmentShader: `#include <clipping_planes_pars_fragment>
        uniform float uT, uLen, uFill, uFade; uniform vec3 uC; varying vec2 vUv; varying vec3 vN; varying vec3 vV;
        void main(){
          #include <clipping_planes_fragment>
          float front = smoothstep(uFill + 0.02, uFill - 0.02, vUv.x);
          if (front < 0.01) discard;
          float d = smoothstep(0.35, 0.5, fract(vUv.x * uLen * ${r < 0.01 ? '18.0' : '7.0'} - uT));
          float rim = abs(dot(normalize(vN), normalize(vV)));
          vec3 col = uC * (0.55 + 0.9 * d) * (0.6 + 0.6 * rim) + vec3(1.0, 0.95, 0.8) * pow(rim, 6.0) * 0.35;
          gl_FragColor = vec4(col, (0.8 + 0.2 * d) * uFade * front);
        }` });
  }
  const fuelSegs = [];
  const fuelRoot = extra(new THREE.Group()); fuelRoot.visible = false; eng.add(fuelRoot);
  function fuelTube(pts, r, t0, t1, closed = false, col = 0xffb21e) {
    const curve = new THREE.CatmullRomCurve3(pts.map((p) => loc(eng, p)), closed, 'centripetal');
    const m = fuelMat(col, r); m.uniforms.uLen.value = curve.getLength();
    const mesh = extra(new THREE.Mesh(new THREE.TubeGeometry(curve, Math.max(24, pts.length * 12), r, 8, closed), m));
    mesh.renderOrder = 6; fuelRoot.add(mesh); fuelSegs.push({ m, t0, t1 }); return mesh;
  }
  fuelTube([P(0.93, 1.0, 186), P(1.02, 0.86, 184), P(1.12, 0.66, 182), P(1.2, 0.53, 182), P(1.5, 0.50, 182), P(1.80, 0.50, 182), P(1.88, 0.47, 181), P(1.88, 0.42, 180)], 0.014, 0, 0.45);
  fuelTube(Array.from({ length: 36 }, (_, i) => P(1.87, 0.415, 180 + i * 10)), 0.011, 0.42, 0.75, true);
  const NOZ = Array.from({ length: 18 }, (_, k) => 10 + 20 * k);
  NOZ.forEach((a) => fuelTube([P(1.86, 0.41, a), P(1.86, 0.36, a), P(1.865, 0.31, a), P(1.91, 0.295, a)], 0.0065, 0.72, 0.9));
  // spray cones at the nozzle tips, pointing aft into the dome (additive: they read as an atomised mist)
  const sprayGeo = new THREE.ConeGeometry(0.03, 0.09, 12, 1, true); sprayGeo.translate(0, -0.045, 0); sprayGeo.rotateZ(Math.PI / 2); // tip at origin, opening +x
  const sprayMat = new THREE.MeshBasicMaterial({ color: 0xffd27a, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, clippingPlanes: clip });
  const sprays = NOZ.map((a) => { const m = extra(new THREE.Mesh(sprayGeo, sprayMat)); m.position.copy(loc(eng, P(1.915, 0.295, a))); m.renderOrder = 7; fuelRoot.add(m); return m; });
  const fuelS = { fill: 0, fade: 0, was: false };
  function stepFuel(dt) {
    const flow = S.exK > 0.01 ? 0 : cur.fuel;
    const on = flow > 0.003;
    if (on && !fuelS.was) fuelS.fill = Math.min(fuelS.fill, 0);
    fuelS.was = on;
    fuelS.fill = on ? Math.min(1.2, fuelS.fill + dt / 1.4) : fuelS.fill;     // the lines prime in about 1.4 s
    fuelS.fade += ((on ? 1 : 0) - fuelS.fade) * (1 - Math.exp(-dt * (on ? 6 : 1.2)));
    if (!on && fuelS.fade < 0.02) fuelS.fill = 0;
    fuelRoot.visible = fuelS.fade > 0.01;
    if (!fuelRoot.visible) return;
    fuelU.uT.value += dt * (0.6 + 6 * Math.sqrt(flow));
    for (const g of fuelSegs) { g.m.uniforms.uFill.value = clamp((fuelS.fill - g.t0) / (g.t1 - g.t0)) * 1.04; g.m.uniforms.uFade.value = fuelS.fade; }
    const sp = clamp((fuelS.fill - 0.9) / 0.1) * fuelS.fade * (on ? 1 : 0);
    sprayMat.opacity = sp * (0.35 + 0.35 * Math.sqrt(flow)) * (0.85 + 0.15 * Math.sin(S.time * 40));
    sprays.forEach((m) => { m.scale.setScalar(0.7 + 0.6 * Math.sqrt(flow)); });
  }

  // labels
  const labels = [];
  const hex = (n) => '#' + n.toString(16).padStart(6, '0');
  const mkLabel = (s, text, getPos) => { const d = document.createElement('div'); d.className = 'label sys'; d.innerHTML = `<i style="background:${hex(s.col)}"></i>${text}`; $('labels').appendChild(d); const L = { d, getPos, s }; labels.push(L); return L; };
  const eBase = ext ? ext.position.clone() : null;
  SYS.forEach((s) => s.objs.forEach((o) => { const ctr = new THREE.Box3().setFromObject(o).getCenter(new THREE.Vector3()); mkLabel(s, s.label, () => (ext ? ctr.clone().add(ext.position).sub(eBase) : ctr)); }));
  mkLabel(sysById.hyd, 'Hydraulic lines (schematic)', () => P(1.0, 1.12, 100).add(fcase.position));
  mkLabel(sysById.hyd, 'TR actuators', () => P(1.4, 1.1, 45).add(nac.position));
  // legend with per-system show/hide
  const legend = $('legend');
  legend.innerHTML = '<h3>Systems</h3>' + SYS.map((s) => `<label><input type="checkbox" data-sys="${s.id}" checked><i style="background:${hex(s.col)}"></i>${s.label}</label>`).join('')
    + '<p>Dashes show flow direction when the engine turns. Hydraulic routing is schematic: the model has no hydraulic lines, so they are drawn as tubes.</p>';
  legend.querySelectorAll('input').forEach((inp) => { inp.onchange = () => { sysById[inp.dataset.sys].on = inp.checked; }; });

  // ================= EFFECTS: fx.js or built-in =================
  class PS {
    constructor(max, blending, order, parent) {
      this.max = max; this.pos = new Float32Array(max * 3); this.col = new Float32Array(max * 3); this.al = new Float32Array(max); this.sz = new Float32Array(max);
      this.age = new Float32Array(max).fill(1e9); this.life = new Float32Array(max).fill(1); this.vel = new Float32Array(max * 3); this.cur = 0; this.acc = [0, 0, 0];
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3)); g.setAttribute('aCol', new THREE.BufferAttribute(this.col, 3));
      g.setAttribute('aAlpha', new THREE.BufferAttribute(this.al, 1)); g.setAttribute('aSize', new THREE.BufferAttribute(this.sz, 1));
      this.mat = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending, clipping: true, clippingPlanes: clip, uniforms: { uScale: { value: 500 } },
        vertexShader: `#include <common>
          #include <clipping_planes_pars_vertex>
          attribute vec3 aCol; attribute float aAlpha; attribute float aSize; uniform float uScale; varying vec3 vC; varying float vA;
          void main(){ vC = aCol; vA = aAlpha; vec4 mvPosition = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * mvPosition;
            gl_PointSize = aSize * uScale / max(0.1, -mvPosition.z);
            #include <clipping_planes_vertex>
          }`,
        fragmentShader: `#include <clipping_planes_pars_fragment>
          varying vec3 vC; varying float vA;
          void main(){
            #include <clipping_planes_fragment>
            float d = length(gl_PointCoord - 0.5); float a = smoothstep(0.5, 0.0, d) * vA; if (a < 0.004) discard; gl_FragColor = vec4(vC, a);
          }` });
      this.obj = extra(new THREE.Points(g, this.mat)); this.obj.frustumCulled = false; this.obj.renderOrder = order; parent.add(this.obj);
    }
    emit(p, v, life) { const i = this.cur; this.cur = (this.cur + 1) % this.max; this.age[i] = 0; this.pos.set([p.x, p.y, p.z], i * 3); this.vel.set([v.x, v.y, v.z], i * 3); this.life[i] = life; }
    update(dt, style) {
      let any = false;
      for (let i = 0; i < this.max; i++) {
        if (this.age[i] >= this.life[i]) { this.al[i] = 0; continue; }
        any = true; this.age[i] += dt; const t = this.age[i] / this.life[i];
        for (let k = 0; k < 3; k++) { this.vel[i * 3 + k] += this.acc[k] * dt; this.pos[i * 3 + k] += this.vel[i * 3 + k] * dt; }
        style(i, t, this);
      }
      this.obj.visible = any;
      const g = this.obj.geometry; ['position', 'aCol', 'aAlpha', 'aSize'].forEach((n) => { g.attributes[n].needsUpdate = true; });
      this.mat.uniforms.uScale.value = renderer.domElement.height / (2 * Math.tan(rad(camera.fov) / 2));
    }
  }
  const tP = new THREE.Vector3(), tV = new THREE.Vector3();
  function legacyEffects() {
    // exhaust plume: only drawn in the "hot gas (visualisation)" mode; the built-in path has no heat haze
    const plumeMat = (alpha) => new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      uniforms: { uT: { value: 0 }, uP: { value: 0 }, uL: { value: 1 }, uA: { value: alpha }, uHot: { value: 1 } },
      vertexShader: `uniform float uL; varying vec3 vN; varying vec3 vV; varying float vA; varying float vAng;
        void main(){ vA = position.x / uL; vAng = atan(position.z, position.y); vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `uniform float uT, uP, uA, uHot; varying vec3 vN; varying vec3 vV; varying float vA; varying float vAng;
        void main(){
          float n = (sin(vA * 34.0 - uT * 9.0 + vAng * 3.0) * 0.5 + 0.5) * (sin(vA * 15.0 + uT * 6.0 - vAng * 5.0) * 0.5 + 0.5);
          float edge = pow(abs(dot(vN, vV)), 1.3);
          float fade = pow(clamp(1.0 - vA, 0.0, 1.0), 1.5) * smoothstep(0.0, 0.04, vA);
          vec3 hot = mix(vec3(1.0, 0.85, 0.6), vec3(1.0, 0.45, 0.12), smoothstep(0.0, 0.5, vA));
          vec3 col = mix(vec3(0.2, 0.45, 1.0), hot, uHot);
          float a = clamp(edge * fade * (0.45 + 0.55 * n) * uP * uA, 0.0, 1.0);
          gl_FragColor = vec4(col * a, 1.0); }` });
    const mkPlume = (x, r0, r1, L, alpha, hot) => {
      const g = new THREE.CylinderGeometry(r1, r0, L, 48, 24, true); g.rotateZ(-Math.PI / 2); g.translate(L / 2, 0, 0);
      const m = extra(new THREE.Mesh(g, plumeMat(alpha))); m.material.uniforms.uL.value = L; m.material.uniforms.uHot.value = hot;
      m.visible = false; m.frustumCulled = false; m.renderOrder = 5; m.position.set(x, 0, 0); eng.add(m); return m;
    };
    const plumes = [mkPlume(3.70, 0.36, 0.62, 4.2, 2.2, 1), mkPlume(2.78, 0.79, 0.66, 3.0, 0.7, 0)];
    let vis = false, st = { n1: 0, n2: 0, egt: 0, reverse: 0 };
    const exhaust = {
      setState(s) { st = s; }, setVisualise(v) { vis = v; },
      update(dt, t) { const p = clamp(st.n1 * 0.9 + st.n2 * 0.15); plumes.forEach((m, i) => { const pp = i === 1 ? p * (1 - st.reverse) : p; m.visible = vis && pp > 0.01; m.material.uniforms.uP.value = pp; m.material.uniforms.uT.value = t; m.scale.set(0.25 + 0.75 * pp, 0.6 + 0.4 * pp, 0.6 + 0.4 * pp); }); },
    };
    const flameCol = (i, t, p, k) => { const c3 = t < 0.35 ? [1, 0.82 - t, 0.38 - t * 0.8] : [Math.max(0.15, 1 - (t - 0.35) * 1.3), Math.max(0.03, 0.47 - (t - 0.35) * 0.8), 0.06]; p.col.set(c3.map((v) => v * 1.8), i * 3); p.al[i] = 0.75 * Math.pow(1 - t, 1.3) * Math.min(1, t / 0.08) * (0.4 + 0.6 * k); };
    function fire(kind) {
      const ps = new PS(kind === 'tailpipe' ? 900 : 700, THREE.AdditiveBlending, 7, eng);
      const light = new THREE.PointLight(0xff7a2a, 0, kind === 'tailpipe' ? 6 : 4, 1.5); light.position.set(kind === 'tailpipe' ? 4.4 : 2.1, kind === 'tailpipe' ? 0.1 : 0.55, -0.3); eng.add(light);
      let k = 0, wind = [0, 0, 0];
      ps.acc = [0, kind === 'tailpipe' ? 2.2 : 1.2, 0];
      return { lights: [light], setIntensity(v) { k = v; }, setWind(w) { wind = w; },
        update(dt) {
          const n = k * (kind === 'tailpipe' ? 420 : 330) * dt;
          for (let q = n + R(); q >= 1; q--) {
            if (kind === 'tailpipe') { const th = rnd(0, 360), r = rnd(0.2, 0.36); tP.copy(P(rnd(3.72, 3.85), r, th)); tV.set(rnd(1.4, 3.2) + wind[0] * 0.5, rnd(-0.1, 0.5), rnd(-0.25, 0.25)); ps.emit(tP, tV, rnd(0.5, 1.0)); }
            else { const exit = R() < 0.3, th = R() < 0.85 ? (R() < 0.5 ? rnd(0, 34) : rnd(146, 180)) : rnd(0, 360);
              if (exit) { tP.copy(P(rnd(3.04, 3.12), rnd(0.55, 0.62), th)); tV.set(rnd(1.0, 2.0) + wind[0] * 0.3, rnd(0.1, 0.4), rnd(-0.1, 0.1)); ps.emit(tP, tV, rnd(0.35, 0.7)); }
              else { tP.copy(P(rnd(1.65, 2.5), rnd(0.42, 0.56), th)); tV.set(rnd(0.2, 0.6) + wind[0] * 0.1, rnd(0.2, 0.6), rnd(-0.12, 0.12)); ps.emit(tP, tV, rnd(0.45, 0.9)); } }
          }
          ps.update(dt, (i, t, p) => { flameCol(i, t, p, k); p.sz[i] = (kind === 'tailpipe' ? 0.16 + 0.5 * t : 0.1 + 0.22 * t) * (0.6 + 0.4 * k); });
          light.intensity = k * (kind === 'tailpipe' ? 9 : 5) * (0.8 + 0.4 * R());
        } };
    }
    function smoke(source) {
      const ps = new PS(600, THREE.NormalBlending, 6, eng); ps.acc = [0, 0.25, 0];
      let rate = 0, tone = [0.12, 0.12, 0.13], wind = [0, 0, 0];
      return { setRate(v) { rate = v; }, setTone(t) { tone = t === 'soot' ? [0.10, 0.10, 0.11] : t === 'grey' ? [0.35, 0.36, 0.38] : [0.78, 0.8, 0.84]; }, setWind(w) { wind = w; },
        update(dt) {
          for (let q = rate * 90 * dt + R(); q >= 1; q--) {
            if (source === 'tailpipe') { tP.copy(P(rnd(4.0, 4.6), rnd(0.1, 0.4), rnd(0, 360))); tV.set(rnd(0.8, 1.6) + wind[0] * 0.3, rnd(0.4, 0.8), rnd(-0.15, 0.15)); }
            else { const ex = R() < 0.4; tP.copy(ex ? P(rnd(3.05, 3.2), rnd(0.55, 0.65), rnd(20, 170)) : P(rnd(1.7, 2.5), rnd(0.56, 0.7), R() < 0.5 ? rnd(0, 34) : rnd(146, 180))); tV.set(rnd(0.3, 0.8) + wind[0] * 0.2, rnd(0.25, 0.6), rnd(-0.1, 0.1)); }
            ps.emit(tP, tV, rnd(2.5, 4));
          }
          ps.update(dt, (i, t, p) => { p.col.set(tone, i * 3); p.al[i] = 0.5 * Math.sin(Math.PI * Math.min(1, t * 1.1)); p.sz[i] = 0.25 + 0.9 * t; });
        } };
    }
    function agent() {
      const ps = new PS(600, THREE.NormalBlending, 8, eng); const NOZ = [P(1.9, 0.5, 60), P(1.9, 0.5, 130)];
      let left = 0;
      return { get active() { return left > 0; }, discharge() { left = 2.4; },
        update(dt) {
          if (left > 0) { left -= dt; for (let q = 0; q < 8; q++) { const n = NOZ[(R() * 2) | 0]; tV.set(rnd(-0.3, 0.3), -n.y, -n.z).normalize().multiplyScalar(rnd(1.0, 1.8)); tV.x += rnd(-0.5, 0.8); ps.emit(n, tV, rnd(0.9, 1.6)); } }
          ps.update(dt, (i, t, p) => { p.col.set([0.92, 0.95, 1], i * 3); p.al[i] = 0.7 * (1 - t); p.sz[i] = 0.12 + 0.35 * t; });
        } };
    }
    return { real: false, exhaust, nFire: fire('nacelle'), tFire: fire('tailpipe'), nSmoke: smoke('nacelle'), tSmoke: smoke('tailpipe'), agent: agent(),
      dispose() {} };
  }
  function realEffects(FXm) {
    const o = {
      real: true,
      exhaust: FXm.createExhaust({ parent: eng }),
      nFire: FXm.createFire({ parent: eng, kind: 'nacelle' }),
      tFire: FXm.createFire({ parent: eng, kind: 'tailpipe' }),
      nSmoke: FXm.createSmoke({ parent: eng, source: 'nacelle' }),
      tSmoke: FXm.createSmoke({ parent: eng, source: 'tailpipe' }),
      agent: FXm.createAgentDischarge({ parent: eng }),
    };
    o.dispose = () => { for (const k of ['exhaust', 'nFire', 'tFire', 'nSmoke', 'tSmoke', 'agent']) try { o[k]?.dispose?.(); } catch {} };
    return o;
  }
  let fx;
  try { fx = (c.FX && c.FXready) ? realEffects(c.FX) : legacyEffects(); }
  catch (e) { console.error('fx.js effects failed to create; using built-in effects', e); fx = legacyEffects(); c.onFxFail?.(); }
  function fxGuard(fn) {
    try { fn(); }
    catch (e) {
      if (!fx.real) throw e;
      console.error('fx.js failed at runtime; switching to built-in effects', e);
      try { fx.dispose(); } catch {}
      fx = legacyEffects(); fx.exhaust.setVisualise(hot.on); c.onFxFail?.();
    }
  }
  const hot = { on: false };
  function setHotGas(on) { hot.on = on; fxGuard(() => fx.exhaust.setVisualise(on)); }
  setHotGas(false);

  // ================= SCENARIO UI =================
  const proc = $('proc'), pSteps = $('proc-steps'), pAct = $('proc-actions'), pNote = $('proc-note'), alertEl = $('alert');
  let scen = null; // { kind, steps: [...], states: [] }
  function openProc(kind, title, steps, actions, note) {
    scen = { kind, steps };
    $('proc-title').textContent = title;
    pSteps.innerHTML = steps.map((s) => `<li>${s}</li>`).join('');
    pAct.innerHTML = actions.map(([id, label, cls]) => `<button id="${id}" class="${cls || ''}" disabled>${label}</button>`).join('');
    pNote.textContent = note; proc.hidden = false; proc.classList.remove('done');
    actions.forEach(([id, , , fn]) => { $(id).onclick = fn; });
    c.layoutDirty();
  }
  function setStep(idx, skipped = []) { [...pSteps.children].forEach((li, i) => { li.className = skipped.includes(i) ? 'skip' : i < idx ? 'done' : i === idx ? 'now' : ''; }); }
  function closeProc() { proc.hidden = true; scen = null; c.layoutDirty(); }
  $('proc-close').onclick = () => { if (idleF() && (TP.state === 'off' || TP.state === 'done')) { if (F.state === 'done') F.state = 'off'; if (TP.state === 'done') TP.state = 'off'; closeProc(); } };

  // ================= NACELLE FIRE =================
  // It starts small (a leak lighting off on the hot core cases) and grows over several seconds. Pulling the switch cuts fuel, so it drops
  // a little; each bottle floods the compartment and the flames gutter and collapse. Either bottle can be fired once, in any order.
  // If the switch was pulled late (more than 8 s of burning) one bottle knocks it down but it re-flashes, and the second puts it out.
  const F = { state: 'off', t: 0, tgt: 0, fi: 0, smoke: 0, tone: 'soot', needB2: false, tB: 0, outT: 0, used: [false, false, false], gutter: 0 };
  const N_STEPS = ['Fire warning: bell, master warning, fire switch lit', 'Thrust lever idle, start lever CUTOFF',
    'Engine fire switch PULL: fuel and hydraulic shutoff valves close, bleed and generator trip', 'Rotate the switch: one bottle discharges into the nacelle',
    'Warning still on after 30 s: rotate the other way, the other bottle', 'Fire out: warning clears, smoke clears'];
  const idleF = () => F.state === 'off' || F.state === 'done', idleT = () => (TP.state === 'off' || TP.state === 'done') && S.engine !== 'wet' && S.engine !== 'fault' && (SF.state === 'off' || SF.state === 'done') && (SV.state === 'off' || SV.state === 'done');
  const bottlesUsed = () => (F.used[1] ? 1 : 0) + (F.used[2] ? 1 : 0);
  const canBottle = (n) => !F.used[n] && ['pulled', 'knock', 'kill', 'reflash', 'out'].includes(F.state);
  function canNacelleFire() { return S.engine === 'start' && S.tl >= 21 && idleF() && idleT() && rev.k < 0.01 && S.exK < 0.01; }
  function startNacelleFire() {
    if (!canNacelleFire()) return;
    Object.assign(F, { state: 'warn', t: 0, tgt: 0.15, fi: 0, smoke: 1, tone: 'soot', needB2: false, tB: 0, outT: 0, used: [false, false, false], gutter: 0 });
    openProc('nacelle', 'Engine fire (nacelle)', N_STEPS, [
      ['pa-pull', 'Cutoff + pull fire switch', 'warn', pull], ['pa-b1', 'Discharge bottle 1', '', () => bottle(1)], ['pa-b2', 'Discharge bottle 2', '', () => bottle(2)]],
      'Condensed from the 737 engine fire checklist, with times shortened. The engine bottles flood the nacelle compartment around the core. Either bottle can go first; each fires once.');
    setStep(0); audio.bell = true; c.camFire?.();
  }
  function pull() { if (F.state !== 'warn') return; F.needB2 = F.t > 8; F.state = 'pulled'; F.tB = 0; audio.bell = false; c.shutdown(); setStep(3); }
  function bottle(n) {
    if (!canBottle(n)) return;
    F.used[n] = true; F.tB = 0; F.gutter = 1; F.tone = 'white';
    fxGuard(() => fx.agent.discharge(n)); audio.discharge();
    if (F.state === 'out') { setStep(5); return; }                      // fired into an already-out fire: just more agent
    const last = !F.needB2 || bottlesUsed() >= 2;
    F.state = last ? 'kill' : 'knock';
    setStep(last ? 5 : 4, last && bottlesUsed() === 1 ? [4] : []);
  }
  const bottle1 = () => bottle(1), bottle2 = () => bottle(2);
  function stepNacelle(dt) {
    if (F.state === 'off') return;
    F.t += dt; F.tB += dt;
    if (F.state === 'warn') F.tgt = Math.min(1, 0.15 + 0.85 * smooth(F.t / 7));          // grows from a lick to a full fire
    if (F.state === 'pulled') F.tgt = Math.max(0.7, 1 - 0.3 * smooth(F.tB / 3));         // fuel off: it settles back a little
    if (F.state === 'knock') {
      F.tgt = F.tB < 0.4 ? F.fi : 0.1;
      if (F.tB > 4.5) { F.state = 'reflash'; F.tgt = 0.6; F.tone = 'soot'; F.tB = 0; pNote.textContent = 'The bottle knocked the fire down but it re-flashed (it burned longer before the switch was pulled). Fire the other bottle.'; }
    }
    if (F.state === 'reflash') F.tgt = Math.min(0.75, 0.6 + 0.15 * smooth(F.tB / 4));
    if (F.state === 'kill') { F.tgt = F.tB < 0.4 ? F.fi : 0; if (F.fi < 0.015 && F.tB > 2) { F.state = 'out'; F.outT = 0; } }
    if (F.state === 'out') {
      F.outT += dt; F.smoke = Math.max(0, 1 - F.outT / 7); F.tone = F.outT < 2.5 ? 'white' : 'grey';
      if (F.outT > 7) { F.state = 'done'; setStep(6); proc.classList.add('done'); pNote.textContent = bottlesUsed() === 2 ? (F.needB2 ? 'Fire out after the second bottle.' : 'Fire out; both bottles used.') : 'Fire out with one bottle.'; }
    }
    if (F.tone === 'white' && (F.state === 'knock' || F.state === 'kill') && F.tB > 3.5) F.tone = 'grey';
    // agent hitting the flames: they gutter (fast irregular dips) while collapsing
    F.gutter = Math.max(0, F.gutter - dt / 2.2);
    const k = F.tgt > F.fi ? (F.state === 'warn' ? 0.6 : 1.4) : (F.state === 'kill' || F.state === 'knock' ? 2.4 : 1.2);
    F.fi += (F.tgt - F.fi) * (1 - Math.exp(-dt * k));
    if (F.fi < 0.002 && F.tgt === 0) F.fi = 0;
  }
  const fireShown = () => F.fi * (F.gutter > 0 ? 1 - F.gutter * (0.35 + 0.35 * Math.sin(S.time * 31) * Math.sin(S.time * 13.7)) : 1);

  // ================= TAILPIPE FIRE (wet start) =================
  const TP = { state: 'off', t: 0, tgt: 0, fi: 0, starter: false, motor: false, fuel: false, pool: 0, tCut: 0, tOut: 0, n2: 0, egt: 0, smoke: 0 };
  const T_STEPS = ['Starter engaged: N2 rising', 'Start lever to IDLE: fuel on, but no light-off (igniter fault). Fuel pools in the turbine',
    'Late light-off: the pooled fuel torches from the tailpipe', 'Start lever CUTOFF: fuel and ignition off', 'Keep motoring with the starter: the airflow blows the fire out',
    'Fire out: motor a little longer to purge, then starter off'];
  function canTailpipe() { return S.engine === 'off' && S.N2 < 0.01 && idleF() && idleT() && S.exK < 0.01; }
  function startTailpipe() {
    if (!canTailpipe()) return;
    Object.assign(TP, { state: 'crank', t: 0, tgt: 0, fi: 0, starter: true, motor: false, fuel: false, pool: 0, tCut: 0, tOut: 0, n2: 0, egt: 0, smoke: 0 });
    S.engine = 'wet';
    openProc('tailpipe', 'Tailpipe fire (wet start)', T_STEPS, [['pa-cut', 'Start lever: CUTOFF', 'warn', tpCutoff], ['pa-motor', 'Keep motoring (starter)', '', tpMotor]],
      'Do not discharge a fire bottle: the engine bottles flood the nacelle around the core, not the gas path, so they cannot reach a tailpipe fire.');
    setStep(0);
  }
  function tpCutoff() { if (TP.state !== 'torch') return; TP.state = 'cutoff'; TP.fuel = false; TP.tCut = 0; TP.tgt = 0.8; setStep(4); }
  function tpMotor() { if (TP.state !== 'cutoff' && TP.state !== 'coast') return; TP.state = 'motor'; TP.starter = true; TP.motor = true; TP.tCut = 0; setStep(4); }
  // ================= START FAULTS: hot, hung, wet =================
  // One ground start that goes wrong after the start lever reaches IDLE. Times are shortened. The crew action is the same for all three:
  // start lever CUTOFF (fuel and ignition off), keep the starter motoring to cool or purge the engine, then starter off.
  // EGT start limit shown here: 750 C (the start-limit value used for the LEAP-1B; check the FCOM limitations page for your fleet).
  const START_LIM = 750;
  const SF = { kind: null, state: 'off', t: 0, n2: 0, egt: 0, fuel: false, lit: false, starter: false, tCut: 0, warned: false, peak: 0, mist: 0 };
  const SF_TXT = {
    hot: { title: 'Hot start', steps: ['Starter engaged: N2 rising', 'Start lever IDLE at 25% N2: fuel and ignition on', 'Light-off, but EGT climbs far too fast toward the start limit',
      'Start lever CUTOFF before the limit: fuel off, EGT falls', 'Keep motoring with the starter to cool the turbine', 'Starter off: the engine spools down'],
      note: 'Too much fuel for the airflow (a fuel-scheduling fault or a weak start). Watch EGT from light-off: abort before it reaches the start limit.' },
    hung: { title: 'Hung start', steps: ['Starter engaged: N2 rising', 'Start lever IDLE at 25% N2: fuel and ignition on', 'Light-off, EGT normal, N2 accelerating',
      'N2 stops rising below starter cutout and EGT keeps creeping up', 'Start lever CUTOFF: fuel off, EGT falls; keep motoring', 'Starter off: the engine spools down'],
      note: 'The engine lit but cannot accelerate to self-sustaining speed (weak bleed air for the starter, or a fuel or compressor problem). N2 hangs; EGT creeps toward the limit.' },
    wet: { title: 'Wet start (no light-off)', steps: ['Starter engaged: N2 rising', 'Start lever IDLE at 25% N2: fuel flows, igniters fire', 'No light-off: fuel flow shows but EGT does not rise',
      'Start lever CUTOFF: fuel and ignition off', 'Keep motoring with the starter to blow the unburnt fuel out of the engine', 'Starter off: the engine spools down'],
      note: 'Fuel without ignition (an igniter or ignition fault). Raw fuel collects in the combustor and turbine: abort and motor to purge it, or a late light-off can torch from the tailpipe.' },
  };
  function canFault() { return S.engine === 'off' && S.N2 < 0.01 && idleF() && idleT() && SF.state === 'off' && S.exK < 0.01; }
  function startFault(kind) {
    if (!canFault()) return;
    Object.assign(SF, { kind, state: 'crank', t: 0, n2: 0, egt: cur.egt ?? 0, fuel: false, lit: false, starter: true, tCut: 0, warned: false, over: false, peak: cur.egt ?? 0, mist: 0 });
    S.engine = 'fault';
    const T = SF_TXT[kind];
    openProc('fault', T.title, T.steps, [['pa-scut', 'Start lever: CUTOFF', 'warn', sfCutoff], ['pa-soff', 'Starter: OFF', '', sfStarterOff]], T.note);
    setStep(0);
  }
  function sfCutoff() { if (!['lit', 'hang', 'wet'].includes(SF.state)) return; SF.state = 'motor'; SF.fuel = false; SF.lit = false; SF.tCut = 0; setStep(4); }
  function sfStarterOff() { if (SF.state !== 'motor' || SF.tCut < 4) return; SF.state = 'done'; SF.starter = false; setStep(6); proc.classList.add('done');
    pNote.textContent = SF.peak > START_LIM ? `Aborted, but EGT peaked at ${Math.round(SF.peak)} C, over the ${START_LIM} C start limit: write it up; the engine needs an inspection.` : `Aborted in time: EGT peaked at ${Math.round(SF.peak)} C. Write up the failed start.`; }
  function stepSF(dt) {
    SF.t += dt; SF.tCut += dt; const t = SF.t, k = SF.kind;
    if (SF.state === 'crank' && S.N2 >= 0.25) { SF.state = k === 'wet' ? 'wet' : 'fuel'; SF.fuel = true; SF.tFuel = t; setStep(1); }   // start lever IDLE at 25% N2
    if (SF.state === 'fuel' && t > SF.tFuel + 2) { SF.state = 'lit'; SF.lit = true; setStep(2); audio.whump?.(); }
    if (SF.state === 'lit' && k === 'hung' && t > SF.tFuel + 8.5) { SF.state = 'hang'; setStep(3); }
    if (SF.state === 'wet' && t > SF.tFuel + 6) setStep(2);
    if (SF.state === 'motor' && SF.tCut > 4) setStep(5);
    if (!SF.warned && ((k === 'hot' && SF.egt > 600) || (k === 'hung' && SF.state === 'hang' && t > SF.tFuel + 11) || (k === 'wet' && t > SF.tFuel + 7))) {
      SF.warned = true; pNote.textContent = k === 'hot' ? 'EGT is racing up: start lever to CUTOFF now.' : k === 'hung' ? 'N2 is hung below starter cutout: abort the start.' : 'Fuel on for several seconds and no EGT rise: abort the start.'; }
    if (SF.egt > START_LIM && SF.state === 'lit' && k === 'hot' && !SF.over) { SF.over = true; pNote.textContent = `EGT is past the ${START_LIM} C start limit: CUTOFF now.`; }
    // N2: starter to 25%, then (lit) acceleration; hot starts accelerate sluggishly, hung starts stall at 43%; motoring holds ~22%
    let n2t = 0;
    if (SF.starter) {
      if (SF.state === 'crank' || SF.state === 'fuel' || SF.state === 'wet') n2t = 0.29 * smooth(t / 10);
      else if (SF.state === 'lit') n2t = k === 'hot' ? 0.36 : 0.45;
      else if (SF.state === 'hang') n2t = 0.43;
      else if (SF.state === 'motor') n2t = 0.22;
    }
    const rate = SF.state === 'lit' ? (k === 'hot' ? 0.12 : 0.22) : SF.starter ? 0.5 : 0.4;
    SF.n2 += (n2t - SF.n2) * (1 - Math.exp(-dt * rate));
    // EGT: lit -> follows N2 (hung) or runs away (hot); hung creeps once N2 stalls; no fire -> cools toward the motoring airflow
    let et = 0, tau = 4;
    if (SF.lit) {
      if (k === 'hot') { et = 980; tau = 4.2; }
      else { et = 405 * Math.pow(clamp((SF.n2 - 0.22) / 0.38), 0.7) + (SF.state === 'hang' ? Math.min(400, (t - SF.tFuel - 8.5) * 22) : 0); tau = 1.5; }
    } else if (SF.state === 'motor' || SF.state === 'done') { et = Math.min(SF.egt, 60); tau = 2.4; }  // motoring air only cools
    else if (SF.fuel) { et = 6; tau = 3; }   // raw fuel, no fire: EGT barely moves
    SF.egt += (et - SF.egt) * (1 - Math.exp(-dt / tau));
    SF.peak = Math.max(SF.peak, SF.egt);
    SF.mist = k === 'wet' ? clamp(SF.mist + dt * ((SF.state === 'wet' ? 0.12 : SF.state === 'motor' ? -0.08 : -0.2))) : 0;
    cur.N2 = SF.n2; cur.N1 = Math.max(0, SF.n2 - 0.06) * 0.42; cur.fuel = SF.fuel ? (SF.lit && k === 'hot' ? 0.16 : 0.1) : 0; cur.egt = SF.egt;
    cur.glow = SF.lit ? (k === 'hot' ? 0.75 : 0.5) : 0; cur.plume = SF.lit ? 0.1 : 0;
    S.phase = { crank: 'Starter: N2 rising', fuel: 'Start lever IDLE: fuel and ignition', wet: 'Fuel on: no light-off', lit: k === 'hot' ? (SF.egt > START_LIM ? 'HOT START: EGT over the start limit' : 'Light-off: EGT rising fast') : 'Light-off: accelerating',
      hang: 'HUNG START: N2 not accelerating', motor: 'Fuel cutoff: motoring', done: 'Starter off: spooling down' }[SF.state];
    if (SF.state === 'done' && SF.n2 < 0.01) { SF.state = 'off'; S.engine = 'off'; Object.assign(cur, { N1: 0, N2: 0, fuel: 0, glow: 0, plume: 0 }); S.phase = 'Engine off'; }
  }

  // ================= START VALVE STUCK OPEN =================
  // A normal start, but at starter cutout (56% N2) the start valve does not close: START VALVE OPEN stays lit and bleed air keeps
  // driving the starter on a running engine (it can overspeed and fail). Crew: start switch OFF; if the alert stays, take the air
  // away from the valve (APU bleed off or ground air off, isolation valve closed, the other engine's bleed off). Condensed, own words.
  const SV = { state: 'off', t: 0, open: false };
  const SV_STEPS = ['Normal start: starter spinning N2, start lever IDLE at 25%', 'Starter cutout at 56% N2: the start valve does not close. START VALVE OPEN stays lit',
    'Engine start switch OFF: the valve should close. It does not', 'Remove the air: APU bleed (or ground air) OFF, isolation valve CLOSE, other engine bleed OFF',
    'No air to the starter: it stops driving. Engine at idle; write it up'];
  function startValveStuck() {
    if (!canFault()) return;
    c.startEngine();                                   // start first: an armed scenario counts as busy, which blocks Start
    if (S.engine !== 'start') return;
    Object.assign(SV, { state: 'armed', t: 0, open: false });
    openProc('valve', 'Start valve fails to close', SV_STEPS, [['pa-sw', 'Start switch: OFF', 'warn', svSwitchOff], ['pa-air', 'Air source: OFF', '', svAirOff]],
      'Times shortened. The valve is stuck open, so the switch cannot close it; only removing its air supply stops the starter.');
    setStep(0);
  }
  function svSwitchOff() { if (SV.state !== 'stuck') return; SV.state = 'switch'; SV.t = 0; setStep(3); pNote.textContent = 'START VALVE OPEN is still lit: the valve is stuck. Take its air away.'; }
  function svAirOff() { if (SV.state !== 'switch') return; SV.state = 'done'; setStep(5); proc.classList.add('done');
    pNote.textContent = 'Air removed: the starter is no longer driven. The valve is still open, so START VALVE OPEN may stay lit. No dispatch until it is fixed.'; }
  function stepSV(dt) {
    if (SV.state === 'off') return;
    SV.t += dt;
    if (S.engine !== 'start') { SV.state = 'off'; SV.open = false; return; }     // shut down (or reset): the scenario ends with the engine
    if (SV.state === 'armed' && S.N2 >= 0.555) { SV.state = 'stuck'; SV.t = 0; setStep(1); audio.bell = false; }
    if (SV.state === 'stuck' && SV.t > 8) pNote.textContent = 'The starter is being driven on a running engine: it can overspeed. Start switch OFF.';
    SV.open = SV.state === 'stuck' || SV.state === 'switch' || SV.state === 'done';
  }

  function preEngine(dt) { // runs before the main engine step; owns cur.* in the wet-start and start-fault scenarios
    stepSV(dt);
    if (S.engine === 'fault') { stepSF(dt); return; }
    if (S.engine !== 'wet') return;
    TP.t += dt; TP.tCut += dt;
    const t = TP.t;
    if (TP.state === 'crank' && S.N2 >= 0.25) {   // start lever IDLE at 25% N2
       TP.state = 'wet'; TP.fuel = true; TP.tFuel = t; setStep(1); }
    if (TP.state === 'wet') { TP.pool = Math.min(1, TP.pool + dt * 0.18); if (t > TP.tFuel + 5.5) { TP.state = 'torch'; TP.tgt = 1; audio.whump(); setStep(2); TP.tCut = 0; } }
    if (TP.state === 'torch') { TP.tgt = 0.82 + 0.18 * Math.sin(t * 2.3) * Math.sin(t * 0.7 + 1); if (TP.tCut > 6) pNote.textContent = 'Act now: start lever to CUTOFF.'; }
    if (TP.state === 'cutoff') { TP.tgt = 0.72 * TP.pool + 0.08; if (TP.tCut > 3) { TP.state = 'coast'; TP.starter = false; pNote.textContent = 'The starter dropped out and the fire keeps burning the pooled fuel. Keep motoring.'; } }
    if (TP.state === 'coast') { TP.pool = Math.max(0, TP.pool - dt * 0.02); TP.tgt = 0.65 * TP.pool + 0.1; }
    if (TP.state === 'motor') { TP.pool = Math.max(0, TP.pool - dt * 0.12); TP.tgt = 0; if (TP.fi < 0.03 && TP.tCut > 2) { TP.state = 'purge'; TP.tOut = 0; setStep(5); } }
    if (TP.state === 'purge') { TP.tOut += dt; if (TP.tOut > 6) { TP.state = 'done'; TP.starter = false; setStep(6); proc.classList.add('done'); pNote.textContent = 'Fire out without a bottle: fuel off, airflow on. Starter off; the engine spools down.'; } }
    // spool: starter holds N2 near the motoring speed; otherwise it winds down
    const n2t = TP.starter ? (TP.state === 'crank' ? 0.29 * smooth(t / 10) : 0.22 + (TP.motor ? 0.02 : 0)) : 0;
    TP.n2 += (n2t - TP.n2) * (1 - Math.exp(-dt * (TP.starter ? 0.6 : 0.25)));
    const burning = TP.fi;
    TP.egt += ((640 * burning + (TP.fuel ? 15 : 0)) - TP.egt) * (1 - Math.exp(-dt * (burning > TP.egt / 700 ? 1.2 : 0.35)));
    const k = TP.tgt > TP.fi ? 2.2 : (TP.state === 'motor' ? 0.9 : 0.5);
    TP.fi += (TP.tgt - TP.fi) * (1 - Math.exp(-dt * k)); if (TP.fi < 0.002 && TP.tgt === 0) TP.fi = 0;
    TP.smoke = Math.max(TP.fi, TP.state === 'purge' ? Math.max(0, 0.6 - TP.tOut * 0.1) : 0, TP.state === 'wet' ? 0.15 * TP.pool : 0);
    cur.N2 = TP.n2; cur.N1 = TP.n2 * 0.18; cur.fuel = TP.fuel ? 0.1 : 0; cur.egt = TP.egt; cur.glow = burning * 0.25; cur.plume = 0;
    S.phase = { crank: 'Starter: HP spool cranking', wet: 'Fuel on: no light-off', torch: 'TAILPIPE FIRE: torching', cutoff: 'Fuel cutoff', coast: 'Fuel cutoff: starter dropped out',
      motor: 'Motoring: blowing the fire out', purge: 'Motoring: purge', done: 'Starter off' }[TP.state];
    if (TP.state === 'done' && TP.n2 < 0.004) { S.engine = 'off'; Object.assign(cur, { N1: 0, N2: 0, fuel: 0, glow: 0, egt: 0 }); S.phase = 'Engine off'; }
  }

  // ================= per-step =================
  const tint0 = new THREE.Color();
  function step(dt) {
    const t = S.time;
    // ---- reverse ----
    const runOK = S.engine === 'start' && S.tl >= 21;
    if (!runOK) rev.target = 0;
    rev.k += clamp(rev.target - rev.k, -dt / 2.2, dt / 2.2);
    const ke = ease(rev.k);
    rev.ks = clamp(ke * 1.25);
    const ks = ease(rev.ks);
    if (trSleeve) trSleeve.position.set(sp0.x + STROKE * ks, sp0.y, sp0.z);
    if (trDoors) { trDoors.position.set(dp0.x + STROKE * ks, dp0.y, dp0.z); trDoors.visible = ks < 0.01; }
    if (trCasc) trCasc.visible = true;
    const da = AF * smooth((ks - 0.12) / 0.88);
    doors.forEach((d) => { d.piv.visible = ks >= 0.01; d.piv.position.set(HX0 + STROKE * ks, 0, 0); d.h.rotation.z = -da; });
    if (rev.k !== rev.prev) { look.markShadow(); rev.prev = rev.k; }
    stepStreaks(dt, ke);
    acts.forEach((a) => { a.rod.position.x = STROKE * ks; });

    // ---- systems ----
    sys.k = clamp(sys.k + (sys.on ? dt : -dt) / 0.6);
    sys.run += ((cur.N2 > 0.15 ? 1 : 0) - sys.run) * Math.min(1, dt * 3);
    const sk = ease(sys.k), on = sk > 0.005;
    tint.forEach((q) => {
      const m = q.e.real; m.color.copy(q.col0).lerp(q.tc, 0.6 * sk); m.emissive.copy(q.tc); m.emissiveIntensity = 0.7 * sk;
      if (m.userData.u) m.userData.u.uDashOn.value = sk;
    });
    SYS.forEach((s) => { const vis = !sys.on || s.on; s.objs.forEach((o) => { o.visible = vis; }); s.extras.forEach((o) => { o.visible = on && s.on; }); });
    tubes.forEach((m) => { m.material.uniforms.uFade.value = sk; });
    stepFuel(dt);

    // ---- nacelle fire ----
    stepNacelle(dt);
    // ---- effects ----
    const windN = [1 + 6 * S.N2, 0, 0], windT = [1 + 30 * S.N2 + 20 * S.N1, 0, 0];
    fxGuard(() => {
      fx.exhaust.setState({ n1: S.N1, n2: S.N2, egt: cur.egt, reverse: ke });
      fx.exhaust.update(dt, t);
      fx.nFire.setIntensity(fireShown()); fx.nFire.setWind(windN); fx.nFire.update(dt, t);
      fx.nSmoke.setRate(F.state === 'off' ? 0 : clamp(F.smoke * (0.25 + 0.75 * Math.max(F.fi, F.state === 'out' ? 0.4 : 0)))); fx.nSmoke.setTone(F.tone); fx.nSmoke.setWind(windN); fx.nSmoke.update(dt, t);
      fx.agent.update(dt, t);
      fx.tFire.setIntensity(TP.fi); fx.tFire.setWind(windT); fx.tFire.update(dt, t);
      fx.tSmoke.setRate(TP.state === 'off' ? clamp(SF.mist * 0.5) : clamp(TP.smoke)); fx.tSmoke.setTone(TP.state === 'off' ? 'white' : TP.state === 'purge' || TP.state === 'done' ? 'grey' : 'soot'); // wet start: white fuel vapour fx.tSmoke.setWind(windT); fx.tSmoke.update(dt, t);
    });
  }
  // reverse power and REV annunciation inside the engine timeline
  // the engine only spools above idle once the sleeves are fully open (the real interlock); power follows the selected stage
  function hook() {
    const ke = ease(rev.k), dt = 1 / 60;
    const want = rev.target > 0 && rev.k > 0.97 ? REV_N1[rev.level] : 0.22;
    rev.pw += clamp(want - rev.pw, -dt * 0.16, dt * 0.13);
    if (S.engine === 'start' && ke > 0) {
      const teq = rev.pw <= 0.97 ? 26 + clamp((rev.pw - 0.2) / 0.77) * 7 : 33 + (rev.pw - 0.97) / 0.03 * 2, eq = c.sampleKF(teq); // invert the N1 keyframes
      for (const k in eq) cur[k] = cur[k] * (1 - ke) + eq[k] * ke;
      S.phase = ke < 0.95 ? (rev.target > 0 ? 'Reverser deploying' : 'Reverser stowing') : ['', 'Idle reverse', 'Partial reverse', 'Maximum reverse'][rev.level];
    }
  }
  function setRev(lv) { // 0 = stow, 1 idle, 2 partial, 3 max
    if (lv <= 0) { rev.target = 0; rev.level = 1; return; }
    if (!(S.engine === 'start' && S.tl >= 21)) return;
    rev.target = 1; rev.level = lv;
  }

  // ================= per-frame UI sync =================
  const dis = (id, v) => { const b = $(id); if (b && b.disabled !== v) b.disabled = v; };
  function sync() {
    const ke = ease(rev.k);
    const canRev = (S.engine === 'start' && S.tl >= 21 && idleF()) || rev.k > 0.01;
    dis('b-rev', !canRev);
    $('b-rev').textContent = rev.target > 0 ? 'Stow' : 'Reverse thrust'; $('b-rev').classList.toggle('on', rev.target > 0);
    const rs = $('revseg'); if (rs.hidden === (rev.target > 0)) { rs.hidden = !(rev.target > 0); c.layoutDirty?.(); }
    rs.querySelectorAll('button').forEach((b) => b.classList.toggle('on', rev.target > 0 && +b.dataset.lv === rev.level));
    dis('b-nfire', !canNacelleFire());
    dis('b-tfire', !canTailpipe());
    for (const k of ['hot', 'hung', 'wet']) { dis('sc-' + k, !canFault()); const b = $('sc-' + k); if (b) b.title = canFault() ? SF_TXT[k].title + ' scenario' : 'Needs the engine stopped and assembled'; }
    dis('sc-valve', !canFault()); if ($('sc-valve')) $('sc-valve').title = canFault() ? 'Normal start, but the start valve fails to close at starter cutout' : 'Needs the engine stopped and assembled';
    $('b-nfire').title = canNacelleFire() ? 'Start a nacelle fire' : 'Needs the engine running at idle or above, reverser stowed, engine assembled';
    $('b-tfire').title = canTailpipe() ? 'Wet start with a tailpipe fire' : 'Needs the engine stopped and assembled';
    $('b-systems').classList.toggle('on', sys.on);
    legend.hidden = !(sys.k > 0.01);
    // labels
    const sk = ease(sys.k), ui = c.uiRects();
    labels.forEach((l) => {
      const ok = sk > 0.8 && S.exK < 0.02 && l.s.on; if (!ok) { l.d.style.opacity = 0; return; }
      const p = l.getPos().clone().project(camera), x = (p.x + 1) / 2 * innerWidth, y = (1 - p.y) / 2 * innerHeight - 22;
      const bad = ui.some((q) => x > q.left - 40 && x < q.right + 40 && y > q.top - 10 && y < q.bottom + 10) || p.z > 1;
      l.d.style.opacity = bad ? 0 : 1; l.d.style.transform = `translate(${x}px,${y}px) translate(-50%,-50%)`;
    });
    // procedure actions
    if (scen?.kind === 'nacelle') { dis('pa-pull', F.state !== 'warn'); dis('pa-b1', !canBottle(1)); dis('pa-b2', !canBottle(2)); }
    if (scen?.kind === 'valve') { dis('pa-sw', SV.state !== 'stuck'); dis('pa-air', SV.state !== 'switch'); }
    $('pa-sw')?.classList.toggle('pulse', SV.state === 'stuck'); $('pa-air')?.classList.toggle('pulse', SV.state === 'switch');
    if (scen?.kind === 'fault') { dis('pa-scut', !['lit', 'hang', 'wet'].includes(SF.state)); dis('pa-soff', !(SF.state === 'motor' && SF.tCut >= 4)); }
    $('pa-scut')?.classList.toggle('pulse', SF.warned && ['lit', 'hang', 'wet'].includes(SF.state));
    $('pa-soff')?.classList.toggle('pulse', SF.state === 'motor' && SF.tCut >= 4);
    if (scen?.kind === 'tailpipe') { dis('pa-cut', TP.state !== 'torch'); dis('pa-motor', !(TP.state === 'cutoff' || TP.state === 'coast')); }
    $('pa-pull')?.classList.toggle('pulse', F.state === 'warn' && F.t > 2);
    $('pa-b1')?.classList.toggle('pulse', canBottle(1) && (F.state === 'pulled' || F.state === 'reflash'));
    $('pa-b2')?.classList.toggle('pulse', canBottle(2) && F.state === 'reflash');
    $('pa-cut')?.classList.toggle('pulse', TP.state === 'torch');
    $('pa-motor')?.classList.toggle('pulse', TP.state === 'cutoff' || TP.state === 'coast');
    // master warning
    const warn = (F.state !== 'off' && F.state !== 'done' && F.state !== 'out' && F.fi > 0.03) || (TP.fi > 0.05);
    alertEl.hidden = !warn;
    if (warn) { $('alert-t').textContent = TP.fi > 0.05 ? 'TAILPIPE FIRE' : 'ENG 1 FIRE'; alertEl.classList.toggle('blink', Math.floor(S.time * 2.5) % 2 === 0); }
    audio.update({ N1: S.N1, N2: S.N2, fire: Math.max(F.fi, TP.fi) });
  }

  if (missing.length) console.warn('features: nodes missing in this GLB (feature degrades):', missing.join(', '));
  $('b-rev').onclick = () => setRev(rev.target > 0 ? 0 : 1);
  $('revseg').querySelectorAll('button').forEach((b) => { b.onclick = () => setRev(+b.dataset.lv); });
  $('b-nfire').onclick = startNacelleFire;
  $('b-tfire').onclick = startTailpipe;
  for (const k of ['hot', 'hung', 'wet']) { const b = $('sc-' + k); if (b) b.onclick = () => startFault(k); }
  if ($('sc-valve')) $('sc-valve').onclick = startValveStuck;
  return {
    step, sync, hook, preEngine, rev, sys, F, TP, hot, missing, setHotGas, setRev,
    revK: () => ease(rev.k), revLevel: () => rev.level, revPower: () => rev.pw,
    cycleRev() { setRev(rev.target > 0 ? (rev.level >= 3 ? 0 : rev.level + 1) : 1); },
    setSystems(on) { sys.on = on; look.setSystems(on); },
    startNacelleFire, pull, bottle1, bottle2, startTailpipe, tpCutoff, tpMotor, closeProc, startFault, sfCutoff, sfStarterOff, SF, SV, startValveStuck, svSwitchOff, svAirOff,
    nextAction() { // keyboard X: the next step of whichever procedure is running
      if (F.state === 'warn') pull(); else if (F.state === 'pulled' || F.state === 'reflash') bottle(canBottle(1) ? 1 : 2);
      else if (TP.state === 'torch') tpCutoff(); else if (TP.state === 'cutoff' || TP.state === 'coast') tpMotor();
      else if (['lit', 'hang', 'wet'].includes(SF.state)) sfCutoff(); else if (SF.state === 'motor') sfStarterOff();
      else if (SV.state === 'stuck') svSwitchOff(); else if (SV.state === 'switch') svAirOff();
    },
    busy: () => !idleF() || !idleT(),
    reset() { // instant: scenarios cleared, reverser stowed, procedure closed (smoke left in the air thins out by itself)
      Object.assign(F, { state: 'off', t: 0, tgt: 0, fi: 0, smoke: 0, tone: 'soot', needB2: false, tB: 0, outT: 0 });
      Object.assign(TP, { state: 'off', t: 0, tgt: 0, fi: 0, starter: false, motor: false, fuel: false, pool: 0, tCut: 0, tOut: 0, n2: 0, egt: 0, smoke: 0 });
      Object.assign(SF, { kind: null, state: 'off', t: 0, n2: 0, egt: 0, fuel: false, lit: false, starter: false, tCut: 0, warned: false, over: false, peak: 0, mist: 0 });
      Object.assign(SV, { state: 'off', t: 0, open: false });
      Object.assign(rev, { k: 0, target: 0, ks: 0, level: 1, pw: 0.2 });
      audio.bell = false; proc.classList.remove('done'); closeProc(); alertEl.hidden = true;
    },
    get fx() { return fx; }, get fxReal() { return fx.real; },
    get exhaust() { return fx.exhaust; },
    hazeSources: () => [fx.exhaust, fx.nFire, fx.tFire],
  };
}
