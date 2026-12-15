// The tellurion's moving parts, shared by build.mjs (rest pose, recorded for the audit) and the live page
// (rebuilt every frame). Everything that turns is drawn from one state: d, days since J2000.0 (2000-01-01 12:00 UT).
//
// Orbit maths is done in a right-handed frame (X east-ish, Y, Z up: seen from above, positive turns are
// anticlockwise, as the Earth and Moon really go round seen from above the north pole). The kit's floor is
// mirrored on screen, so every point and direction goes through K() on its way to the kit.
export function makeTellurion(k, G, TB, P, W) {
  const V = G.viewOf(P);
  const S = (paths, style) => k.solidSvg(paths, style);
  const Ln = (d, style) => k.lineSvg(d, style);
  const Dots = (pts, style) => k.dotsSvg(pts, style);
  const at = (p) => k.iso(p, P);
  const depth = (p) => G.dot3(p, V);
  const K = (p) => [p[0], -p[1], p[2]];
  const RAD = Math.PI / 180;
  const KS = G.scaleOf(P);
  const { H, R_ORB, R_E, RM, RT, R_MOON, R_MO, EPS, DTILT } = W;

  // ---------- truth: mean motions (the gearing of a real tellurion is uniform too) ----------
  const frac = (x) => x - Math.floor(x);
  const wrap = (deg) => ((deg % 360) + 360) % 360;
  const sunLon = (d) => wrap(280.460 + 0.9856474 * d);                 // Sun's mean longitude, seen from Earth
  const elong = (d) => wrap(297.8502 + 12.19074912 * d);               // Moon's mean elongation: 0 New, 180 Full
  const THETA_J = Math.atan2(-DTILT[1], -DTILT[0]);                    // Earth's place at the June solstice: the axis leans toward the lamp
  const earthAngle = (d) => THETA_J + (sunLon(d) - 90) * RAD;
  const A_RH = [Math.sin(EPS) * DTILT[0], Math.sin(EPS) * DTILT[1], Math.cos(EPS)];   // Earth's axis, fixed in space all year

  function stateOf(d, home) {
    const th = earthAngle(d);
    const eDir = [Math.cos(th), Math.sin(th), 0];
    const s = [-eDir[0], -eDir[1], 0];                                 // sunlight direction at the Earth (toward the lamp)
    const e = elong(d) * RAD;
    const m = [s[0] * Math.cos(e) - s[1] * Math.sin(e), s[0] * Math.sin(e) + s[1] * Math.cos(e), 0];
    // the home meridian: hour angle from local noon, spun eastward about the axis
    const ha = 2 * Math.PI * (frac(d + 0.5) - 0.5) + home.lon * RAD;
    const es = G.unit3(G.sub3(s, G.mul3(A_RH, G.dot3(s, A_RH))));       // the sub-solar meridian's direction in the equator plane
    const et = G.cross3(A_RH, es);                                     // 90° east of it
    return { d, th, eDir, s, m, e, ha, es, et, crank: 2 * Math.PI * frac(d), lsun: sunLon(d), elong: elong(d) };
  }

  // ---------- small builders: each returns { name, key, svg, shp } ----------
  const item = (name, key, svg, shp = []) => ({ name, key, svg, shp });
  const cyl = (name, x, y, r, z, h, style, { steps = 28, bevel = 0, extra = "", inner = "", key } = {}) =>
    item(name, key ?? depth([x, y, z + h / 2]), S(k.cylinder(x, y, r, z, h, P, steps, bevel), { ...style, inner }) + extra, [["cyl", x, y, r, z, h]]);
  const ball = (name, c, r, style, { extra = "", inner = "", key } = {}) =>
    item(name, key ?? depth(c), S(G.sphereOf(c, r, P, { steps: 40 }), { ...style, inner }) + extra, [["ball", c, r]]);
  const disc = (name, F, s0, s1, r, style, { extra = "", key } = {}) =>
    item(name, key ?? depth(G.add3(F.o, G.mul3(F.a, (s0 + s1) / 2))), S(G.disc(s0, s1, r, F, P), style) + extra, [["disc", F, s0, s1, r]]);
  const prism = (name, F, poly, s0, s1, style, { extra = "", key } = {}) => {
    const c = poly.reduce((a, p) => [a[0] + p[0] / poly.length, a[1] + p[1] / poly.length], [0, 0]);
    const mid = G.add3(G.add3(F.o, G.mul3(F.u, c[0])), G.add3(G.mul3(F.v, c[1]), G.mul3(F.a, (s0 + s1) / 2)));
    return item(name, key ?? depth(mid), S(G.prismOf(F, poly, s0, s1, P), style) + extra, [["prism", F, poly, s0, s1]]);
  };
  const roundEnd = (x0, x1, half, steps = 10) => {                     // a bar with a round end at x1
    const pts = [[x0, -half], [x1, -half]];
    for (let i = 1; i < steps; i++) { const a = -Math.PI / 2 + (Math.PI * i) / steps; pts.push([x1 + half * Math.cos(a), half * Math.sin(a)]); }
    return [...pts, [x1, half], [x0, half]];
  };
  const horizFrame = (o, dirK) => G.frameOf(o, [0, 0, 1], dirK, [-dirK[1], dirK[0], 0]);

  // ---------- the night side of a ball lit by parallel light from s (kit units) ----------
  // Orthographic: the terminator is an ellipse, half of it seen, closed by the limb on the dark side.
  const o0 = at([0, 0, 0]);
  const scr = (v) => { const p = at(v); return [p[0] - o0[0], p[1] - o0[1]]; };
  // side = -1: the night side (limb away from the light); side = +1: the day side. Both share the terminator.
  function sidePath(c, r, sK, side) {
    const cs = at(c), R = r * KS;
    const sv = scr(sK); const n = Math.hypot(sv[0], sv[1]);
    const cosv = G.dot3(sK, V);
    const whole = `M${(cs[0] - R).toFixed(1)} ${cs[1].toFixed(1)}a${R.toFixed(2)} ${R.toFixed(2)} 0 1 0 ${(2 * R).toFixed(2)} 0a${R.toFixed(2)} ${R.toFixed(2)} 0 1 0 ${(-2 * R).toFixed(2)} 0Z`;
    if (n < 1e-6) return side * cosv > 0 ? whole : "";
    const u = [sv[0] / n, sv[1] / n], w = [-u[1], u[0]];
    const pts = [];
    const N = 40;
    for (let i = 0; i <= N; i++) { const f = (Math.PI * i) / N; pts.push([cs[0] + R * (w[0] * Math.cos(f) + side * u[0] * Math.sin(f)), cs[1] + R * (w[1] * Math.cos(f) + side * u[1] * Math.sin(f))]); }
    for (let i = N; i >= 0; i--) { const f = (Math.PI * i) / N; pts.push([cs[0] + R * (w[0] * Math.cos(f) - u[0] * cosv * Math.sin(f)), cs[1] + R * (w[1] * Math.cos(f) - u[1] * cosv * Math.sin(f))]); }
    return k.pathOf(pts, true);
  }
  const nightPath = (c, r, sK) => sidePath(c, r, sK, -1);
  const night = (c, r, sK) => `<path class="tl-day" d="${sidePath(c, r, sK, 1)}"/><path class="tl-night" d="${sidePath(c, r, sK, -1)}"/>`;

  // ---------- the central stack (coaxial: drawn once, the same at every angle) ----------
  const SUN_C = [0, 0, H];
  const CUP_S0 = W.COLUMN_TOP, CUP_S1 = H - Math.sqrt(W.SUN_R ** 2 - W.CUP_RIM ** 2);
  // a turned cup whose top is a dish that fits the lamp, so the lamp sits in it face to face
  const dish = Array.from({ length: 9 }, (_, i) => { const r = W.CUP_RIM * (1 - i / 8); return [H - Math.sqrt(W.SUN_R ** 2 - r * r) - CUP_S0, r]; });
  const CUP = [[0, 0], [0, 4], [1.2, 4.6], [2, 4.6], [CUP_S1 - CUP_S0 - 0.6, W.CUP_RIM + 0.4], [CUP_S1 - CUP_S0, W.CUP_RIM], ...dish.slice(1)];
  const UPZ = G.frameOf([0, 0, CUP_S0], [0, 0, 1], [1, 0, 0], [0, 1, 0]);
  function centreItems() {
    const out = [];
    out.push(cyl("hub.collar", 0, 0, 12, W.COLLAR_Z, W.COLLAR_H, { tone: "mid" }, { steps: 48, bevel: 0.6,
      inner: Ln(k.sideArc(0, 0, 12, W.COLLAR_Z + W.COLLAR_H / 2, P, 40), { tone: "faint" }),
      extra: Ln(k.ring(0, 0, 7.5, W.COLLAR_Z + W.COLLAR_H, P, 32), { tone: "lo" }) }));
    out.push(cyl("hub.washer", 0, 0, 6, W.ARM_Z + W.ARM_H, 1.5, { tone: "hi" }, { steps: 32, extra: Dots([at([4.6, 0, W.ARM_Z + W.ARM_H + 1.5]), at([-4.6, 0, W.ARM_Z + W.ARM_H + 1.5])], { size: 0.42 }) }));
    out.push(cyl("hub.column", 0, 0, 4, W.ARM_Z + W.ARM_H + 1.5, W.COLUMN_TOP - W.ARM_Z - W.ARM_H - 1.5, { tone: "mid", crease: "none" }, { steps: 24,
      inner: Ln(k.sideArc(0, 0, 4, 24, P, 16) + k.sideArc(0, 0, 4, 36, P, 16), { tone: "faint" }) }));
    out.push(item("lamp.cup", depth([0, 0, (CUP_S0 + CUP_S1) / 2]), S(G.lathe(CUP, UPZ, P, { smooth: false }), { tone: "hi" }), [["lathe", UPZ, CUP]]));
    out.push(item("lamp.glow", depth(SUN_C) - 0.01, `<circle class="tl-glow" cx="${at(SUN_C)[0].toFixed(1)}" cy="${at(SUN_C)[1].toFixed(1)}" r="${(W.SUN_R * KS * 2.1).toFixed(1)}"/>`));
    const sc = at(SUN_C);
    out.push(ball("lamp.sun", SUN_C, W.SUN_R, { tone: "hi", lit: true }, { inner: `<circle class="tl-sunface" cx="${sc[0].toFixed(1)}" cy="${sc[1].toFixed(1)}" r="${(W.SUN_R * KS - 0.2).toFixed(2)}"/>` }));
    return out;
  }
  const CENTRE = centreItems();
  const CENTRE_SVG = CENTRE.map((it) => it.svg).join("");

  // ---------- the arm, the Earth on its meridian, the Moon on its arm ----------
  function carriage(st, home) {
    const dirE = K(st.eDir);
    const E = G.mul3(dirE, R_ORB);
    const Ec = [E[0], E[1], H];
    const sK = K(st.s), mK = K(st.m), AK = K(A_RH);
    const front = [], back = [];

    // main arm (Earth side) with the date pointer, and the counter arm with its weight
    const FA = horizFrame([0, 0, W.ARM_Z], dirE);
    const armPoly = [...Array.from({ length: 11 }, (_, i) => { const t = Math.PI / 2 + (Math.PI * i) / 10; return [-38 + 3.5 * Math.cos(t), 3.5 * Math.sin(t)]; }), [96, -3.5], [113, -0.8], [113, 0.8], [96, 3.5]];
    const rivets = [-16, 20, 28, 36, 44, 52, 88, 96].map((x) => at([dirE[0] * x, dirE[1] * x, W.ARM_Z + W.ARM_H]));
    const arm = prism("arm.main", FA, armPoly, 0, W.ARM_H, { tone: "mid" }, { extra: Dots(rivets, { size: 0.45 }) });
    const FB = G.frameOf([0, 0, 0], FA.v, dirE, [0, 0, 1]);
    const pointer = (prism("arm.pointer", FB, [[W.TICK_R0 + 3.6, W.DECK_TOP + 1.2], [W.TICK_R0 + 8.6, W.ARM_Z], [W.TICK_R0 - 1.4, W.ARM_Z]], -0.6, 0.6, { tone: "hi" }));
    const dirC = [-dirE[0], -dirE[1], 0];
    const CW = G.mul3(dirC, 30);
    back.push(cyl("arm.weight", CW[0], CW[1], 6.5, W.ARM_Z + W.ARM_H, 9, { tone: "mid" }, { steps: 36, bevel: 0.5,
      inner: Ln(k.sideArc(CW[0], CW[1], 6.5, W.ARM_Z + W.ARM_H + 4.5, P, 28), { tone: "faint" }),
      extra: Ln(k.ring(CW[0], CW[1], 4.2, W.ARM_Z + W.ARM_H + 9, P, 24), { tone: "lo" }) + Dots([at([CW[0], CW[1], W.ARM_Z + W.ARM_H + 9])], { size: 0.5 }) }));

    // turret (the gearbox that keeps the axis parallel), moon sleeve, Earth stem
    const TZ = W.ARM_Z + W.ARM_H;
    front.push(cyl("earth.turret", E[0], E[1], 10, TZ, W.TURRET_H, { tone: "mid" }, { steps: 40, bevel: 0.5,
      extra: Ln(k.knurl(E[0], E[1], 10, TZ, TZ + W.TURRET_H, 44, P, 0.3), { tone: "lo" }) + Ln(k.ring(E[0], E[1], 7.4, TZ + W.TURRET_H, P, 32), { tone: "faint" }) }));
    const SZ = TZ + W.TURRET_H;
    const sleeve = cyl("earth.sleeve", E[0], E[1], 5, SZ, W.SLEEVE_H, { tone: "hi" }, { steps: 28,
      inner: Ln(k.sideArc(E[0], E[1], 5, SZ + 1.2, P, 20), { tone: "faint" }) });
    const MZ = SZ + W.SLEEVE_H;                                        // the Moon's arm rides on the sleeve; the stem comes up through it
    const washer = cyl("earth.washer", E[0], E[1], 2.8, MZ + W.MARM_H, 1, { tone: "hi" }, { steps: 20 });
    const STEM0 = MZ + W.MARM_H + 1, SOCK = [Ec[0], Ec[1], H - RM];
    const STEM1 = SOCK[2] - Math.sqrt(W.SOCK_R ** 2 - 1.4 ** 2);
    const stem = cyl("earth.stem", E[0], E[1], 1.4, STEM0, STEM1 - STEM0, { tone: "mid", crease: "none" }, { steps: 18 });
    const sock = ball("earth.socket", SOCK, W.SOCK_R, { tone: "mid" });

    // the meridian half ring, in the plane of the axis and the vertical (kept parallel by the turret gearing)
    const DK = K([DTILT[0], DTILT[1], 0]);
    const ringPt = (t) => G.add3(Ec, G.add3(G.mul3(DK, RM * Math.cos(t)), [0, 0, RM * Math.sin(t)]));
    const tS = Math.atan2(-Math.cos(EPS), -Math.sin(EPS)), tN = Math.atan2(Math.cos(EPS), Math.sin(EPS)), tB = -Math.PI / 2;
    const dP = Math.sqrt(W.POLE_R ** 2 - RT ** 2) / RM, dB = Math.sqrt(W.SOCK_R ** 2 - RT ** 2) / RM;
    const arcPts = (t0, t1) => { const n = Math.max(3, Math.ceil(Math.abs(t1 - t0) * RM / 1.6)); return Array.from({ length: n + 1 }, (_, i) => ringPt(t0 + ((t1 - t0) * i) / n)); };
    const ring = [];
    const ROUTES = [["ring.south", arcPts(tS + dP, tB - dB)], ["ring.north", arcPts(tB + dB, tN - dP)]];
    for (const [name, pts] of ROUTES) {
      TB.tubePieces(pts, RT, P, { maxLength: 6 }).forEach((part, i) =>
        ring.push({ name: `${name}:${i}`, key: depth(part.mid), svg: TB.tubeSvg(part, { tone: "hi" }), shp: [["tube", part.points, part.radii]], route: name }));
    }
    // pole pins (rim on the globe, rim on the pole ball) and pole balls
    const poles = [];
    for (const sgn of [1, -1]) {
      const a = G.mul3(AK, sgn);
      const F = G.frameAlong(Ec, a);
      const s0 = Math.sqrt(R_E ** 2 - 0.9 ** 2), s1 = RM - Math.sqrt(W.POLE_R ** 2 - 0.9 ** 2);
      poles.push(disc(sgn > 0 ? "earth.pin-n" : "earth.pin-s", F, s0, s1, 0.9, { tone: "hi", crease: "none" }));
      poles.push(ball(sgn > 0 ? "earth.pole-n" : "earth.pole-s", G.add3(Ec, G.mul3(a, RM)), W.POLE_R, { tone: "mid" }, { key: depth(G.add3(Ec, G.mul3(a, RM))) + 0.3 }));
    }
    // the globe: equator, six great circles through the poles (twelve meridians), home, and its night side
    const esK = K(st.es), etK = K(st.et);
    const lonDir = (a) => G.add3(G.mul3(esK, Math.cos(a)), G.mul3(etK, Math.sin(a)));
    let lines = G.arcOf(G.frameAlong(Ec, AK), 0, R_E, P);
    for (let i = 0; i < 6; i++) lines += G.arcOf(G.frameAlong(Ec, G.cross3(AK, lonDir(st.ha + (i * Math.PI) / 6))), 0, R_E, P);
    const lat = home.lat * RAD;
    const homeN = G.add3(G.mul3(AK, Math.sin(lat)), G.mul3(lonDir(st.ha), Math.cos(lat)));
    const homeP = G.add3(Ec, G.mul3(homeN, R_E));
    const homeSeen = G.dot3(homeN, V) > 0.08;
    const globe = ball("earth.globe", Ec, R_E, { tone: "hi" }, {
      inner: night(Ec, R_E, sK) + Ln(lines, { tone: "faint" }),
      extra: homeSeen ? (() => { const h = at(homeP); return `<circle class="tl-homering" cx="${h[0].toFixed(1)}" cy="${h[1].toFixed(1)}" r="2.6"/><circle class="tl-homedot" cx="${h[0].toFixed(1)}" cy="${h[1].toFixed(1)}" r="1.5"/>`; })() : "",
    });

    // the Moon's arm, stem and ball
    const FM = horizFrame([Ec[0], Ec[1], MZ], mK);
    const Mc = [Ec[0] + mK[0] * R_MO, Ec[1] + mK[1] * R_MO, H];
    const MSTEM1 = H - Math.sqrt(R_MOON ** 2 - 1.5 ** 2);
    const moon = [
      prism("moon.arm", FM, G.stadium(4.6, 2, R_MO, 24), 0, W.MARM_H, { tone: "mid" }, { extra: Dots([at([Ec[0] + mK[0] * 12, Ec[1] + mK[1] * 12, MZ + W.MARM_H]), at([Ec[0] + mK[0] * 22, Ec[1] + mK[1] * 22, MZ + W.MARM_H])], { size: 0.42 }) }),
      cyl("moon.stem", Mc[0], Mc[1], 1.5, MZ + W.MARM_H, MSTEM1 - MZ - W.MARM_H, { tone: "mid", crease: "none" }, { steps: 16 }),
      ball("moon.ball", Mc, R_MOON, { tone: "hi" }, { inner: night(Mc, R_MOON, sK) }),
    ];

    // order: the globe's fittings by depth around the globe, the Moon before or after the Earth's stack
    const around = [...ring, ...poles, globe].sort((a, b) => a.key - b.key);
    const earthStack = [washer, stem, sock, ...around];
    const moonBehind = depth(Mc) < depth(Ec);
    const [marm, ...moonUp] = moon;
    const eSide = [...front, sleeve, marm, ...(moonBehind ? [...moonUp, ...earthStack] : [...earthStack, ...moonUp])];
    const earthBehind = depth(Ec) < depth([0, 0, H]);
    const [collar, ...stack] = CENTRE;
    const order = earthBehind ? [collar, pointer, arm, ...eSide, ...stack, ...back] : [collar, pointer, arm, ...back, ...stack, ...eSide];
    return { order, routes: ROUTES, homeSeen, homeLit: G.dot3(homeN, sK) > 0, Ec, Mc };
  }

  // ---------- the crank: one turn is one day ----------
  const CD = W.CRANK_DIR;
  function crankItems(st) {
    const a = st.crank;
    const side = [-CD[1], CD[0], 0];
    const up = [0, 0, 1];
    const uA = G.add3(G.mul3(up, Math.cos(a)), G.mul3(side, Math.sin(a)));
    const vA = G.cross3([CD[0], CD[1], 0], uA);
    const F = G.frameOf([0, 0, W.CRANK_Z], [CD[0], CD[1], 0], uA, vA);
    const out = [];
    out.push(prism("crank.arm", F, G.stadium(3.4, 2.5, 12, 28), W.SHAFT_S1, W.SHAFT_S1 + 1.8, { tone: "mid" }));
    const HF = G.frameOf(G.add3([0, 0, W.CRANK_Z], G.mul3(uA, 12)), [CD[0], CD[1], 0], uA, vA);
    out.push(disc("crank.pin", HF, W.SHAFT_S1 + 1.8, W.SHAFT_S1 + 3.4, 1.1, { tone: "mid", crease: "none" }));
    // a barrel-shaped wooden knob: r(s) = 1.5 + 0.9 sin(pi s / L), turned analytically
    const K0 = W.SHAFT_S1 + 3.4, KL = 8.5;
    const kr = (s) => 1.7 + 1.2 * Math.sin((Math.PI * Math.min(KL, Math.max(0, s - K0))) / KL);
    const ks = (s) => (s <= K0 || s >= K0 + KL ? 0 : ((1.2 * Math.PI) / KL) * Math.cos((Math.PI * (s - K0)) / KL));
    const KNOB = [[K0, 0], ...Array.from({ length: 21 }, (_, i) => { const s = K0 + (KL * i) / 20; return [s, kr(s), i > 0 && i < 20 ? 1 : 0]; }), [K0 + KL, 0]];
    out.push(item("crank.knob", depth(G.pointOf(HF, K0 + KL / 2, 0, 0)), S(G.lathe(KNOB, HF, P, { smooth: { slope: ks, rows: 3 } }), { tone: "hi" }), [["solid", HF, KNOB, kr]]));
    const face = G.dot3([CD[0], CD[1], 0], V) > 0;
    if (face) out[0].svg += Dots([at(G.pointOf(F, W.SHAFT_S1 + 1.8, 0, 0))], { size: 0.6, tone: "hi" });
    return face ? out : out.reverse();
  }

  // ---------- the Moon as seen from the Earth, for the phase window ----------
  // Local coordinates: x to the right on the window, y toward the viewer; north is away from the viewer.
  function phasePath(e, r) {
    const c = Math.cos(e);
    const pts = [];
    const N = 36, waxing = Math.sin(e) >= 0;
    const sx = waxing ? 1 : -1;                                       // lit limb: right while waxing (from the north)
    for (let i = 0; i <= N; i++) { const f = -Math.PI / 2 + (Math.PI * i) / N; pts.push([sx * r * Math.cos(f), r * Math.sin(f)]); }
    for (let i = N; i >= 0; i--) { const f = -Math.PI / 2 + (Math.PI * i) / N; pts.push([sx * r * c * Math.cos(f), r * Math.sin(f)]); }
    return k.pathOf(pts, true);
  }

  return { stateOf, carriage, crankItems, phasePath, CENTRE, CENTRE_SVG, nightPath, sunLon, elong, earthAngle, A_RH, K };
}
