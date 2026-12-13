// The look: studio environment, material upgrades, view modes, stage (backdrop, floor, contact shadow), post chain.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { SMAAPass } from 'three/addons/postprocessing/SMAAPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { HorizontalBlurShader } from 'three/addons/shaders/HorizontalBlurShader.js';
import { VerticalBlurShader } from 'three/addons/shaders/VerticalBlurShader.js';

export const SECTIONS = ['inlet', 'fan', 'fan_case', 'booster', 'hpc', 'combustor_hpt', 'lpt', 'exhaust', 'nacelle', 'pylon', 'externals'];
const KEYS = new Set([...SECTIONS, 'booster_lp_rotor', 'hpc_hp_rotor', 'hpt_hp_rotor', 'lpt_lp_rotor', 'combustor_liner', 'tr_sleeve', 'tr_cascades',
  'tr_blocker_doors', 'sys_fuel', 'sys_electrical', 'sys_oil', 'sys_bleed', 'sys_hydraulic_pump']);
// shells: ghosted in X-ray. Rotors, liner and system lines stay solid.
const XRAY_SHELLS = new Set(['inlet', 'fan_case', 'booster', 'hpc', 'combustor_hpt', 'lpt', 'exhaust', 'nacelle', 'tr_sleeve', 'tr_cascades', 'tr_blocker_doors', 'pylon', 'externals']);
// shells ghosted by the Systems view
const SYS_SHELLS = new Set(['inlet', 'fan_case', 'nacelle', 'tr_sleeve', 'tr_cascades', 'tr_blocker_doors', 'pylon']);
export const LAYER_PICK = 1, LAYER_SHADOW = 2;

const NOISE = `
float lk_h(vec3 p){ p = fract(p*0.3183099+0.1); p *= 17.0; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
float lk_n(vec3 x){ vec3 i=floor(x); vec3 f=fract(x); f=f*f*(3.0-2.0*f);
  return mix(mix(mix(lk_h(i),lk_h(i+vec3(1,0,0)),f.x),mix(lk_h(i+vec3(0,1,0)),lk_h(i+vec3(1,1,0)),f.x),f.y),
             mix(mix(lk_h(i+vec3(0,0,1)),lk_h(i+vec3(1,0,1)),f.x),mix(lk_h(i+vec3(0,1,1)),lk_h(i+vec3(1,1,1)),f.x),f.y),f.z); }`;

export function createLook(c) {
  const { renderer, scene, camera, root, clipPlane, S } = c;
  const clip = [clipPlane];

  // ---------------- environment: a soft studio, PMREM-filtered ----------------
  function studio() {
    const env = new THREE.Scene();
    env.add(new THREE.Mesh(new THREE.SphereGeometry(40, 48, 24), new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false,
      vertexShader: 'varying vec3 vD; void main(){ vD = normalize(position); gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
      fragmentShader: `varying vec3 vD; void main(){ float h = vD.y;
        vec3 top = vec3(0.34,0.36,0.40), hor = vec3(0.12,0.125,0.135), gnd = vec3(0.03,0.031,0.034);
        vec3 c = h > 0.0 ? mix(hor, top, pow(h, 0.6)) : mix(hor, gnd, pow(-h, 0.45)); gl_FragColor = vec4(c, 1.0); }` })));
    const panel = (w, h, k, pos, col = 0xffffff) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(col).multiplyScalar(k), side: THREE.DoubleSide }));
      m.position.set(...pos); m.lookAt(0, 0, 0); env.add(m);
    };
    panel(16, 7, 4.5, [0, 15, 1]);              // overhead softbox
    panel(6, 9, 4.0, [-11, 5, 9], 0xfff1e4);    // key softbox, front left, warm
    panel(1.6, 13, 6.0, [12, 3, -8], 0xdde8ff); // tall rim strip, rear right, cool
    panel(11, 2.6, 1.6, [5, 1.0, 14]);          // low fill card
    panel(3, 3, 3.0, [-6, 9, -10], 0xe8eeff);   // back top kicker
    const pm = new THREE.PMREMGenerator(renderer);
    const t = pm.fromScene(env, 0.0).texture; pm.dispose();
    env.traverse((o) => { o.geometry?.dispose(); o.material?.dispose(); });
    return t;
  }
  scene.environment = studio();
  scene.environmentIntensity = 0.85;

  // ---------------- material patching ----------------
  const keyOf = (o) => { for (let p = o; p; p = p.parent) if (KEYS.has(p.name)) return p.name; return null; };
  const secOf = (o) => { for (let p = o; p; p = p.parent) if (SECTIONS.includes(p.name)) return p.name; return null; };
  const rootInv = new THREE.Matrix4().copy(root.matrixWorld).invert();

  // one onBeforeCompile per feature set; uniforms live on material.userData so programs are shared
  function patch(mat, flags) {
    const u = mat.userData.u = mat.userData.u || { uHL: { value: new THREE.Color(0) }, uDashT: c.dashU.uT, uDashRun: c.dashU.uRun, uDashOn: { value: 0 }, uM: { value: new THREE.Matrix4() } };
    const key = Object.keys(flags).filter((k) => flags[k]).sort().join(',');
    mat.customProgramCacheKey = () => 'lk:' + key;
    mat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, u);
      let vs = sh.vertexShader, fs = sh.fragmentShader;
      vs = 'uniform mat4 uM; varying vec3 vEng;\n' + vs.replace('#include <begin_vertex>', '#include <begin_vertex>\nvEng = (uM * vec4(transformed, 1.0)).xyz;');
      fs = 'uniform vec3 uHL; uniform float uDashT, uDashRun, uDashOn; varying vec3 vEng;\n' + NOISE + '\n' + fs;
      if (flags.paint) {
        fs = fs.replace('#include <color_fragment>', `#include <color_fragment>
          vec3 lkAO = vec3(1.0);
          #if defined( USE_COLOR_ALPHA ) || defined( USE_COLOR )
          lkAO = vColor.rgb;
          #endif
          float lkHeat = step(3.06, vEng.x) * (1.0 - smoothstep(0.60, 0.68, vEng.y));
          float lkPrimer = smoothstep(1.588, 1.598, vEng.y);
          float lkN = lk_n(vEng * 2.3) * 0.6 + lk_n(vEng * 9.0) * 0.4;
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.30, 0.25, 0.21) * (0.8 + 0.4 * lkN) * lkAO, lkHeat);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.16, 0.24, 0.09) * lkAO, lkPrimer);`)
          .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
          roughnessFactor = clamp(roughnessFactor + (lkN - 0.5) * 0.16, 0.08, 1.0);
          roughnessFactor = mix(roughnessFactor, 0.36, lkHeat); roughnessFactor = mix(roughnessFactor, 0.7, lkPrimer);`)
          .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>
          metalnessFactor = mix(metalnessFactor, 0.85, lkHeat);`);
      }
      if (flags.fanEdge) {
        fs = fs.replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>
          { float lum = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722));
            float e = smoothstep(0.10, 0.30, lum) * (1.0 - smoothstep(0.55, 0.75, lum));
            metalnessFactor = mix(metalnessFactor * 0.6, 1.0, e); }`)
          .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
          { float lum = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722));
            float e = smoothstep(0.10, 0.30, lum) * (1.0 - smoothstep(0.55, 0.75, lum));
            roughnessFactor = mix(clamp(roughnessFactor * 0.8, 0.18, 0.55), 0.2, e); }`);
      }
      let em = `totalEmissiveRadiance += uHL * (0.18 + 0.82 * pow(1.0 - abs(dot(normal, normalize(vViewPosition))), 2.0));`;
      if (flags.dash) em += `\n{ float th = atan(vEng.z, vEng.y); float d = step(0.55, fract(vEng.x * 6.0 + th * 0.9 - uDashT * 1.3));
          totalEmissiveRadiance *= mix(1.0, 0.45 + 1.4 * d, uDashOn * uDashRun); }`;
      fs = fs.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n' + em);
      sh.vertexShader = vs; sh.fragmentShader = fs;
    };
    mat.needsUpdate = true;
    return u;
  }
  const phys = (m, extra) => new THREE.MeshPhysicalMaterial({
    name: m.name, map: m.map, color: m.color.clone(), roughnessMap: m.roughnessMap, metalnessMap: m.metalnessMap, roughness: m.roughness,
    metalness: m.metalness, normalMap: m.normalMap, aoMap: m.aoMap, vertexColors: m.vertexColors, side: m.side, emissive: m.emissive?.clone() || new THREE.Color(0),
    emissiveMap: m.emissiveMap, emissiveIntensity: m.emissiveIntensity, ...extra });

  const entries = []; // { mesh, key, sec, real, ghost, sectionMat, bp }
  const realMats = new Set();
  const secColor = (id) => new THREE.Color(c.sectionColors[id] || '#9fb3c8');

  // view-mode materials (one instance per section so the hover highlight is per section)
  const ghostMat = (strength, col) => new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, clipping: true, clippingPlanes: clip,
    polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2,
    uniforms: { uC: { value: new THREE.Color(col) }, uS: { value: strength }, uHL: { value: new THREE.Color(0) } },
    vertexShader: `#include <common>
      #include <clipping_planes_pars_vertex>
      varying vec3 vN; varying vec3 vV;
      void main(){ vec4 mvPosition = modelViewMatrix * vec4(position, 1.0); vN = normalize(normalMatrix * normal); vV = -mvPosition.xyz;
        gl_Position = projectionMatrix * mvPosition;
        #include <clipping_planes_vertex>
      }`,
    fragmentShader: `#include <clipping_planes_pars_fragment>
      uniform vec3 uC; uniform float uS; uniform vec3 uHL; varying vec3 vN; varying vec3 vV;
      void main(){
        #include <clipping_planes_fragment>
        // degenerate triangles in the export have zero-length normals: normalize() would give NaN, and bloom smears a NaN into a black box
        float ln = length(vN), lv = length(vV);
        float f = (ln > 1e-6 && lv > 1e-6) ? 1.0 - abs(dot(vN / ln, vV / lv)) : 0.0;
        float a = (0.025 + 0.95 * pow(clamp(f, 0.0, 1.0), 3.2)) * uS;
        vec3 col = (uC + uHL * 3.0) * a;
        if (any(isnan(col)) || any(isinf(col))) col = vec3(0.0);
        gl_FragColor = vec4(col, 1.0);
      }` });
  const bpMat = () => new THREE.ShaderMaterial({
    side: THREE.DoubleSide, clipping: true, clippingPlanes: clip,
    uniforms: { uHL: { value: new THREE.Color(0) } },
    vertexShader: `#include <common>
      #include <clipping_planes_pars_vertex>
      varying vec3 vN; varying vec3 vV; varying vec3 vW;
      void main(){ vec4 mvPosition = modelViewMatrix * vec4(position, 1.0); vN = normalize(normalMatrix * normal); vV = -mvPosition.xyz;
        vW = (modelMatrix * vec4(position, 1.0)).xyz; gl_Position = projectionMatrix * mvPosition;
        #include <clipping_planes_vertex>
      }`,
    fragmentShader: `#include <clipping_planes_pars_fragment>
      uniform vec3 uHL; varying vec3 vN; varying vec3 vV; varying vec3 vW;
      float grid(float x, float k){ float v = x * k; float w = fwidth(v); return 1.0 - smoothstep(0.0, w * 1.3, abs(fract(v - 0.5) - 0.5)); }
      void main(){
        #include <clipping_planes_fragment>
        float ln = length(vN); vec3 n = ln > 1e-6 ? vN / ln : vec3(0.0, 0.0, 1.0); if (!gl_FrontFacing) n = -n;
        float f = clamp(1.0 - abs(dot(n, vV / max(length(vV), 1e-6))), 0.0, 1.0);
        float sh = 0.55 + 0.45 * max(dot(n, normalize(vec3(-0.35, 0.65, 0.7))), 0.0);
        vec3 fill = vec3(0.035, 0.12, 0.24) * sh;
        float edge = smoothstep(0.6, 0.97, f);
        float minor = grid(vW.x, 10.0) * 0.12, major = grid(vW.x, 2.0) * 0.35;
        vec3 ink = vec3(0.80, 0.92, 1.0);
        vec3 bc = fill + ink * (edge * 0.85 + minor + major) + uHL * 0.6;
        if (any(isnan(bc))) bc = fill;
        gl_FragColor = vec4(bc, 1.0);
      }` });

  const liner = [];
  root.traverse((m) => {
    if (!m.isMesh || m.userData.cap || m.userData.extra) return;
    const key = keyOf(m), sec = secOf(m);
    if (!sec) return;
    let mat = m.material;
    if (mat.isMeshStandardMaterial) {
      if (key === 'nacelle' || key === 'inlet' || key === 'tr_sleeve') {
        mat = phys(mat, { clearcoat: 1.0, clearcoatRoughness: 0.26, clearcoatMap: mat.map || null });
      } else if (key === 'fan') {
        mat = phys(mat, { clearcoat: 0.55, clearcoatRoughness: 0.3 });
      } else if (key === 'pylon') {
        mat = phys(mat, { clearcoat: 0.7, clearcoatRoughness: 0.28 });
        mat.map = null; mat.roughnessMap = null; mat.metalnessMap = null;
        mat.color.set(0xcfd3d8); mat.roughness = 0.42; mat.metalness = 0.0;
      } else mat = mat.clone();
      mat.clippingPlanes = clip; mat.side = THREE.FrontSide; // closed shells: back faces belong to the red cut caps
      if (mat.emissive && key !== 'combustor_liner') mat.emissiveIntensity = 1, mat.emissive.set(0);
      const u = patch(mat, { paint: key === 'pylon', fanEdge: key === 'fan', dash: !!key && key.startsWith('sys_') });
      u.uM.value.copy(rootInv).multiply(m.matrixWorld);
      if (key === 'combustor_liner') liner.push(mat);
      m.material = mat;
    } else { mat.clippingPlanes = clip; }
    realMats.add(mat);
    m.layers.enable(LAYER_PICK); m.layers.enable(LAYER_SHADOW);
    entries.push({ mesh: m, key, sec, real: mat, hasColor: !!m.geometry.attributes.color });
  });
  // per-section view-mode materials
  const VM = {};
  for (const id of SECTIONS) {
    const col = secColor(id);
    const mk = (vc) => { const s = new THREE.MeshStandardMaterial({ color: col, roughness: 0.55, metalness: 0.05, vertexColors: vc, clippingPlanes: clip }); patch(s, {}); return s; };
    VM[id] = { ghost: ghostMat(1.0, 0x9fd4ff), sysGhost: ghostMat(0.55, 0xa9c8e6), section: mk(true), sectionNC: mk(false), bp: bpMat() };
  }

  // ---------------- view modes ----------------
  const state = { mode: 'realistic', systems: false, peek: false };
  function isGhost(e) {
    if ((state.systems || state.peek) && SYS_SHELLS.has(e.key)) return 'sysGhost';
    if (state.mode === 'xray' && XRAY_SHELLS.has(e.key)) return 'ghost';
    return null;
  }
  function apply() {
    for (const e of entries) {
      const g = isGhost(e), v = VM[e.sec];
      let mat = e.real;
      if (g) mat = v[g];
      else if (state.systems && e.key && e.key.startsWith('sys_')) mat = e.real;
      else if (state.mode === 'section') mat = e.hasColor ? v.section : v.sectionNC;
      else if (state.mode === 'blueprint') mat = v.bp;
      e.mesh.material = mat;
      e.ghost = !!g;
      if (g) e.mesh.layers.disable(LAYER_PICK); else e.mesh.layers.enable(LAYER_PICK);
      e.mesh.children.forEach((k) => { if (k.userData.cap) k.userData.noCap = !!g; });
    }
    backU.uMode.value = { realistic: 0, xray: 1, section: 0, blueprint: 2 }[state.mode];
    floorU.uMode.value = backU.uMode.value;
    shadowMesh.visible = state.mode !== 'blueprint';
    c.onViewApplied?.();
  }
  function setMode(m) { state.mode = m; apply(); }
  function setSystems(on) { state.systems = on; apply(); }
  function setPeek(on) { if (state.peek !== on) { state.peek = on; apply(); } }

  // hover / focus highlight: per section
  const HL = new THREE.Color(0.22, 0.42, 0.75);
  const hl = {}; // sec -> amount (eased)
  const hlTarget = {};
  function setHighlight(sec) { for (const id of SECTIONS) hlTarget[id] = id === sec ? 1 : 0; }
  function stepHighlight(dt) {
    for (const id of SECTIONS) {
      const a0 = hl[id] || 0, a = a0 + ((hlTarget[id] || 0) - a0) * Math.min(1, dt * 10);
      hl[id] = a < 0.002 ? 0 : a;
    }
    for (const e of entries) {
      const u = e.mesh.material.userData?.u?.uHL || e.mesh.material.uniforms?.uHL;
      if (u) u.value.copy(HL).multiplyScalar((hl[e.sec] || 0) * 0.6);
    }
  }

  // ---------------- stage: backdrop, floor, contact shadow ----------------
  const floorY = c.floorY;
  const backU = { uMode: { value: 0 }, uHor: { value: new THREE.Color(0.0016, 0.0018, 0.0022) } };
  const backdrop = new THREE.Mesh(new THREE.SphereGeometry(90, 48, 24), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, uniforms: backU,
    vertexShader: 'varying vec3 vD; void main(){ vD = normalize(position); vec4 p = projectionMatrix*modelViewMatrix*vec4(position,1.0); gl_Position = p.xyww; }',
    fragmentShader: `uniform float uMode; uniform vec3 uHor; varying vec3 vD;
      float grid(vec2 p, float k){ vec2 v = p * k; vec2 w = fwidth(v); vec2 g = 1.0 - smoothstep(vec2(0.0), w * 1.2, abs(fract(v - 0.5) - 0.5)); return max(g.x, g.y); }
      void main(){
        float h = vD.y;
        vec3 top = vec3(0.0001, 0.00012, 0.00016), mid = vec3(0.0024, 0.0026, 0.0031);
        vec3 c = mix(uHor, mix(mid, top, smoothstep(0.25, 0.9, h)), smoothstep(-0.10, 0.35, h));
        // soft lift behind the engine (seen from the usual views) so dark smoke still reads against the stage
        float az = atan(vD.z, vD.x);
        c += vec3(0.006, 0.0065, 0.0076) * exp(-pow(az + 0.5, 2.0) * 1.2) * smoothstep(0.7, 0.0, h);
        c += vec3(0.0045, 0.0048, 0.0056) * exp(-pow(az + 1.57, 2.0) * 1.5) * smoothstep(0.7, 0.0, h);
        if (uMode > 0.5 && uMode < 1.5) c = mix(vec3(0.0002, 0.0005, 0.0012), vec3(0.002, 0.004, 0.009), smoothstep(0.6, -0.1, h));
        if (uMode > 1.5) { vec2 uv = vec2(atan(vD.z, vD.x) * 6.0, h * 6.0); c = vec3(0.03, 0.10, 0.20) + vec3(0.12, 0.2, 0.3) * grid(uv, 4.0) * 0.25; }
        gl_FragColor = vec4(c, 1.0);
      }` }));
  backdrop.renderOrder = -10; backdrop.frustumCulled = false; backdrop.position.copy(c.center);
  const floorU = { uMode: { value: 0 }, uHor: backU.uHor, uC: { value: new THREE.Vector2(c.center.x, 0) } };
  const floor = new THREE.Mesh(new THREE.CircleGeometry(60, 96), new THREE.ShaderMaterial({
    depthWrite: false, uniforms: floorU,
    vertexShader: 'varying vec3 vW; void main(){ vW = (modelMatrix*vec4(position,1.0)).xyz; gl_Position = projectionMatrix*viewMatrix*vec4(vW,1.0); }',
    fragmentShader: `uniform float uMode; uniform vec3 uHor; uniform vec2 uC; varying vec3 vW;
      float grid(vec2 p, float k){ vec2 v = p * k; vec2 w = fwidth(v); vec2 g = 1.0 - smoothstep(vec2(0.0), w * 1.2, abs(fract(v - 0.5) - 0.5)); return max(g.x, g.y); }
      void main(){
        float d = length(vW.xz - uC);
        vec3 c = mix(vec3(0.016, 0.017, 0.019), uHor, smoothstep(0.5, 13.0, d));
        c = mix(c, uHor, 0.0);
        if (uMode > 0.5 && uMode < 1.5) c = mix(vec3(0.006, 0.01, 0.018), vec3(0.002, 0.004, 0.009), smoothstep(1.0, 14.0, d));
        if (uMode > 1.5) { c = mix(vec3(0.04, 0.13, 0.25), vec3(0.03, 0.10, 0.20), smoothstep(2.0, 20.0, d));
          c += vec3(0.25, 0.4, 0.55) * (grid(vW.xz, 2.0) * 0.18 + grid(vW.xz, 10.0) * 0.05) * smoothstep(18.0, 3.0, d); }
        gl_FragColor = vec4(c, 1.0);
      }` }));
  floor.rotation.x = -Math.PI / 2; floor.position.y = floorY; floor.renderOrder = -9;

  // contact shadow (three.js webgl_shadow_contact technique), re-rendered only when the layout changes
  const SW = 16, SH = 6.5, CAM_H = 3.6;
  const shGroup = new THREE.Group(); shGroup.position.set(3.2, floorY + 0.004, 0);
  const rtS = new THREE.WebGLRenderTarget(1024, 416); rtS.texture.generateMipmaps = false;
  const rtB = new THREE.WebGLRenderTarget(1024, 416); rtB.texture.generateMipmaps = false;
  const plGeo = new THREE.PlaneGeometry(SW, SH).rotateX(Math.PI / 2);
  const shadowMesh = new THREE.Mesh(plGeo, new THREE.MeshBasicMaterial({ map: rtS.texture, opacity: 0.92, transparent: true, depthWrite: false }));
  shadowMesh.renderOrder = -8; shadowMesh.scale.y = -1; shGroup.add(shadowMesh);
  const blurPlane = new THREE.Mesh(plGeo); blurPlane.visible = false; blurPlane.layers.set(LAYER_SHADOW); shGroup.add(blurPlane);
  const shCam = new THREE.OrthographicCamera(-SW / 2, SW / 2, SH / 2, -SH / 2, 0, CAM_H); shCam.rotation.x = Math.PI / 2; shGroup.add(shCam);
  shCam.layers.set(LAYER_SHADOW);
  const depthMat = new THREE.MeshDepthMaterial(); depthMat.userData.darkness = { value: 1.25 };
  depthMat.onBeforeCompile = (sh) => { sh.uniforms.darkness = depthMat.userData.darkness;
    sh.fragmentShader = 'uniform float darkness;\n' + sh.fragmentShader.replace('gl_FragColor = vec4( vec3( 1.0 - fragCoordZ ), opacity );', 'gl_FragColor = vec4( vec3( 0.0 ), pow( 1.0 - fragCoordZ, 1.6 ) * darkness );'); };
  depthMat.depthTest = false; depthMat.depthWrite = false; depthMat.side = THREE.DoubleSide;
  const hBlur = new THREE.ShaderMaterial(HorizontalBlurShader); hBlur.depthTest = false;
  const vBlur = new THREE.ShaderMaterial(VerticalBlurShader); vBlur.depthTest = false;
  function blur(a) {
    blurPlane.visible = true;
    blurPlane.material = hBlur; hBlur.uniforms.tDiffuse.value = rtS.texture; hBlur.uniforms.h.value = a / 256;
    renderer.setRenderTarget(rtB); renderer.render(blurPlane, shCam);
    blurPlane.material = vBlur; vBlur.uniforms.tDiffuse.value = rtB.texture; vBlur.uniforms.v.value = a / 256;
    renderer.setRenderTarget(rtS); renderer.render(blurPlane, shCam);
    blurPlane.visible = false;
  }
  let shadowDirty = true;
  function renderShadow() {
    const ca = renderer.getClearAlpha(), cc = renderer.getClearColor(new THREE.Color());
    const bg = scene.background; scene.background = null;
    scene.overrideMaterial = depthMat; renderer.setClearColor(0x000000, 0);
    renderer.setRenderTarget(rtS); renderer.clear(); renderer.render(scene, shCam);
    scene.overrideMaterial = null; scene.background = bg;
    blur(2.2); blur(0.9);
    renderer.setRenderTarget(null); renderer.setClearColor(cc, ca);
    shadowDirty = false;
  }
  scene.add(backdrop, floor, shGroup);

  // ---------------- post ----------------
  const tmp = new THREE.Vector2();
  renderer.getDrawingBufferSize(tmp);
  const rt = new THREE.WebGLRenderTarget(tmp.x, tmp.y, { type: THREE.HalfFloatType, samples: c.samples ?? 4 });
  const composer = new EffectComposer(renderer, rt);
  const renderPass = new RenderPass(scene, camera);
  const bloom = new UnrealBloomPass(new THREE.Vector2(tmp.x, tmp.y), 0.3, 0.45, 16.0);
  const output = new OutputPass();
  const smaa = new SMAAPass(tmp.x, tmp.y);
  // a single NaN/Inf pixel (zero-length normals on a few exported triangles) would be smeared by bloom into a black square
  const scrub = new ShaderPass({ uniforms: { tDiffuse: { value: null } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: 'uniform sampler2D tDiffuse; varying vec2 vUv; void main(){ vec4 c = texture2D(tDiffuse, vUv); if (any(isnan(c)) || any(isinf(c))) c = vec4(0.0, 0.0, 0.0, 1.0); gl_FragColor = max(c, vec4(0.0)); }' });
  composer.addPass(renderPass); composer.addPass(scrub); composer.addPass(bloom); composer.addPass(output); composer.addPass(smaa);
  let haze = null;
  function addHaze(pass) { haze = pass; composer.insertPass(pass, 1); }
  function setSize(w, h, pr) {
    renderer.setPixelRatio(pr); renderer.setSize(w, h, false);
    composer.setPixelRatio(pr); composer.setSize(w, h);
    smaa.enabled = pr < 1.5; // MSAA x4 in the HDR target does the work at high density
  }
  function render() {
    if (shadowDirty) renderShadow();
    composer.render();
  }
  const passes = () => composer.passes.filter((p) => p.enabled).map((p) => p.constructor.name.replace(/Pass$/, '') || 'Pass');

  return { setMode, setSystems, setPeek, apply, state, setHighlight, stepHighlight, render, setSize, addHaze, passes, composer, bloom,
    markShadow: () => { shadowDirty = true; }, entries, liner, floor, backdrop, keyOf, secOf, get haze() { return haze; } };
}
