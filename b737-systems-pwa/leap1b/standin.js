// Stand-in engine built in code: same node names as the real GLB, axis = +X (aft), stations in metres.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const lathe = (pts, seg = 72) => {
  const g = new THREE.LatheGeometry(pts.map(([x, r]) => new THREE.Vector2(r, x)), seg);
  g.rotateZ(-Math.PI / 2); // lathe Y -> engine X
  return g;
};
// closed thin wall: outer line out, inner line back
const shell = (outer, t, seg) => {
  const inner = outer.map(([x, r]) => [x, r - t]).reverse();
  return lathe([...outer, ...inner, outer[0]], seg);
};
const solid = (pts) => lathe([...pts, pts[0]]);
function ring({ x, chord, r0, r1, n, thick = 0.014, pitch = 25, phase = 0 }) {
  const gs = [];
  for (let i = 0; i < n; i++) {
    const g = new THREE.BoxGeometry(chord, r1 - r0, thick);
    g.rotateY(THREE.MathUtils.degToRad(pitch));
    g.translate(x, (r0 + r1) / 2, 0);
    g.rotateX(((i + phase) / n) * Math.PI * 2);
    gs.push(g);
  }
  return mergeGeometries(gs);
}
const M = (o) => new THREE.MeshStandardMaterial(o);

export function buildStandIn() {
  const mat = {
    nac: new THREE.MeshPhysicalMaterial({ color: 0xcfd3d8, metalness: 0.15, roughness: 0.38, clearcoat: 0.5, clearcoatRoughness: 0.25 }),
    case: M({ color: 0x8b929b, metalness: 0.85, roughness: 0.38 }),
    dark: M({ color: 0x4a4e55, metalness: 0.9, roughness: 0.42 }),
    comp: M({ color: 0x2a2d33, metalness: 0.35, roughness: 0.45 }),
    steel: M({ color: 0xb4bac2, metalness: 1, roughness: 0.25 }),
    hot: M({ color: 0x6b5a46, metalness: 0.9, roughness: 0.4 }),
    liner: M({ color: 0x2b2522, metalness: 0.6, roughness: 0.5, emissive: 0x000000 }),
    exh: M({ color: 0x77716b, metalness: 0.9, roughness: 0.45 }),
    ext: M({ color: 0x9aa0a8, metalness: 0.8, roughness: 0.35 }),
    pyl: M({ color: 0xc4c8cd, metalness: 0.3, roughness: 0.45 }),
  };
  const mesh = (g, m, name) => { const o = new THREE.Mesh(g, m); if (name) o.name = name; return o; };
  const grp = (name, ...kids) => { const g = new THREE.Group(); g.name = name; kids.forEach((k) => k && g.add(k)); return g; };
  const root = new THREE.Group(); root.name = 'LEAP1B_WEB';

  // inlet -1.2..0
  const inlet = grp('inlet', mesh(shell([[-1.2, 0.95], [-1.1, 1.02], [-0.7, 1.09], [0, 1.12]], 0.035), mat.nac, '10_inlet_skin'));

  // fan 0.13..0.4 (spinner pokes forward)
  const fan = grp('fan',
    mesh(solid([[-0.15, 0], [-0.08, 0.08], [0.05, 0.16], [0.2, 0.2], [0.4, 0.22], [0.4, 0]]), mat.dark, '20_spinner'),
    mesh(ring({ x: 0.265, chord: 0.27, r0: 0.2, r1: 0.87, n: 18, thick: 0.022, pitch: 38 }), mat.comp, '20_fan_blades'));

  // fan case 0..1.13 with outlet guide vanes
  const fan_case = grp('fan_case',
    mesh(shell([[0, 0.93], [1.13, 0.93]], 0.04), mat.case, '25_case'),
    mesh(ring({ x: 0.95, chord: 0.12, r0: 0.5, r1: 0.9, n: 44, pitch: 20 }), mat.case, '25_ogv'));

  // booster 0.44..1.12
  const booster_lp_rotor = grp('booster_lp_rotor',
    mesh(shell([[0.44, 0.27], [1.12, 0.3]], 0.02), mat.dark, '30_drum'),
    ...[0.55, 0.7, 0.85, 1.0].map((x, i) => mesh(ring({ x, chord: 0.08, r0: 0.28, r1: 0.395, n: 56, phase: i * 0.5 }), mat.steel, '30_rotor_' + i)));
  const booster = grp('booster',
    mesh(shell([[0.44, 0.42], [1.12, 0.36]], 0.02), mat.case, '30_case'),
    ...[0.62, 0.77, 0.92, 1.06].map((x, i) => mesh(ring({ x, chord: 0.07, r0: 0.3, r1: 0.4, n: 60, pitch: -25 }), mat.dark, '30_stator_' + i)),
    booster_lp_rotor);

  // HPC 1.1..1.8
  const hpc_hp_rotor = grp('hpc_hp_rotor',
    mesh(shell([[1.1, 0.19], [1.8, 0.255]], 0.02), mat.dark, '40_drum'),
    ...Array.from({ length: 7 }, (_, i) => { const x = 1.17 + i * 0.1, rd = 0.19 + (x - 1.1) * 0.09;
      return mesh(ring({ x, chord: 0.05, r0: rd, r1: 0.335 - (x - 1.1) * 0.06, n: 64, thick: 0.01, phase: i * 0.4 }), mat.steel, '40_r' + i); }));
  const hpc = grp('hpc',
    mesh(shell([[1.1, 0.345], [1.8, 0.305]], 0.02), mat.case, '40_case'),
    ...Array.from({ length: 6 }, (_, i) => { const x = 1.22 + i * 0.1;
      return mesh(ring({ x, chord: 0.04, r0: 0.25 - i * 0.004, r1: 0.335 - (x - 1.1) * 0.06, n: 70, thick: 0.01, pitch: -20 }), mat.dark, '40_stator_' + i); }),
    hpc_hp_rotor);

  // combustor + HPT 1.8..2.42
  const combustor_liner = grp('combustor_liner',
    mesh(shell([[1.88, 0.43], [2.26, 0.43]], 0.02), mat.liner, '50_liner_out'),
    mesh(shell([[1.88, 0.29], [2.26, 0.29]], 0.02), mat.liner, '50_liner_in'),
    mesh(solid([[1.86, 0.27], [1.86, 0.44], [1.9, 0.44], [1.9, 0.27]]), mat.liner, '50_dome'));
  const hpt_hp_rotor = grp('hpt_hp_rotor',
    mesh(solid([[2.28, 0.12], [2.28, 0.34], [2.33, 0.34], [2.33, 0.12]]), mat.hot, '50_hpt_disk'),
    mesh(ring({ x: 2.305, chord: 0.09, r0: 0.34, r1: 0.46, n: 66, thick: 0.012, pitch: 30 }), mat.hot, '50_hpt_blade'));
  const combustor_hpt = grp('combustor_hpt',
    mesh(shell([[1.8, 0.32], [1.95, 0.52], [2.2, 0.53], [2.42, 0.46]], 0.025), mat.case, '50_case'),
    combustor_liner, hpt_hp_rotor);

  // LPT 2.4..3.15
  const lpt_lp_rotor = grp('lpt_lp_rotor',
    mesh(shell([[2.45, 0.29], [3.1, 0.37]], 0.02), mat.dark, '60_lpt_drum'),
    ...[2.55, 2.7, 2.85, 3.0].map((x, i) => mesh(ring({ x, chord: 0.07, r0: 0.3 + i * 0.02, r1: 0.485, n: 72, thick: 0.012, pitch: 28, phase: i * 0.3 }), mat.hot, '60_lpt_blade_' + i)));
  const lpt = grp('lpt',
    mesh(shell([[2.4, 0.5], [3.15, 0.53]], 0.02), mat.case, '60_case'),
    ...[2.62, 2.77, 2.92].map((x, i) => mesh(ring({ x, chord: 0.06, r0: 0.38, r1: 0.5, n: 70, pitch: -25 }), mat.dark, '60_vane_' + i)),
    lpt_lp_rotor);

  // exhaust 3.05..4.1
  const exhaust = grp('exhaust',
    mesh(shell([[3.05, 0.53], [3.6, 0.43], [4.1, 0.32]], 0.02), mat.exh, '65_nozzle'),
    mesh(solid([[3.1, 0], [3.1, 0.2], [3.7, 0.17], [4.1, 0]]), mat.exh, '65_plug'));

  // nacelle 0..3.05
  const nacelle = grp('nacelle', mesh(shell([[0, 1.1], [0.3, 1.12], [1.5, 1.12], [2.4, 1.0], [3.05, 0.86]], 0.035, 96), mat.nac, '70_skin'));

  // pylon above the nacelle
  const ps = new THREE.Shape(); ps.moveTo(1.0, 1.08); ps.lineTo(3.3, 0.98); ps.lineTo(3.7, 1.55); ps.lineTo(1.5, 1.6); ps.closePath();
  const pg = new THREE.ExtrudeGeometry(ps, { depth: 0.14, bevelEnabled: false }); pg.translate(0, 0, -0.07);
  const pylon = grp('pylon', mesh(pg, mat.pyl, '75_pylon'));

  // externals: gearbox and lines
  const tube = (x0, x1, r, y, z, rad = 0.018) => { const g = new THREE.CylinderGeometry(rad, rad, x1 - x0, 12); g.rotateZ(-Math.PI / 2); g.translate((x0 + x1) / 2, y, z); return g; };
  const gb = new THREE.BoxGeometry(0.42, 0.14, 0.2); gb.translate(1.05, -0.56, -0.1);
  const externals = grp('externals',
    mesh(gb, mat.ext, '78_gearbox'),
    mesh(mergeGeometries([tube(1.15, 2.3, 0, -0.5, -0.1), tube(1.2, 2.35, 0, 0.52, -0.25, 0.012), tube(1.2, 2.2, 0, 0.3, -0.5, 0.012)]), mat.ext, '78_lines'));

  root.add(inlet, fan, fan_case, booster, hpc, combustor_hpt, lpt, exhaust, nacelle, pylon, externals);
  return root;
}
