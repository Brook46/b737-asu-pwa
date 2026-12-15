// Fig 1 · The tellurion: a brass desk machine with a lamp for the Sun, the Earth on a long arm and the Moon on
// a small one. One turn of the crank is one day: the Earth spins once, the Moon's arm creeps 1/29.5 of the way
// round, and the long arm 1/365 of a year. The Earth's axis leans 23.4° and keeps pointing the same way all year
// (the turret's gearing turns the meridian back as the arm turns), which is why the seasons happen.
//   node build.mjs            dark page   (tellurion.html, the one Sky Club opens)
//   node build.mjs --light    light page  (tellurion-light.html, for checking only)
//   node build.mjs --audit    geometry audit, at rest and in 24 poses round the year, in the page's own draw order
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { homedir } from "node:os";
const KIT = join(homedir(), ".claude/skills/anatomy");
const k = await import(`${KIT}/kit/iso-kit.mjs`);
const G = await import(`${KIT}/kit/lathe.mjs`);
const A = await import(`${KIT}/kit/audit.mjs`);
const TB = await import(`${KIT}/kit/tube.mjs`);
const { kitScript } = await import(`${KIT}/scripts/inline-kit.mjs`);
const { makeTellurion } = await import("./parts.mjs");

const HERE = dirname(fileURLToPath(import.meta.url));
const theme = process.argv.includes("--light") ? "light" : "dark";
const AUDIT = process.argv.includes("--audit");
const WIDTH = 640, HEIGHT = 400;

// ---------- world (kit units, z up) ----------
const BASE_R = 118, PLINTH_R = 122, DECK_R = 114;
const W = {
  H: 76,                        // height of the lamp's, the Earth's and the Moon's centres
  R_ORB: 76, R_E: 20, RM: 23.5, RT: 1.2, R_MOON: 7.5, R_MO: 40, SUN_R: 22, CUP_RIM: 12,
  EPS: 23.44 * Math.PI / 180,   // the Earth's axial tilt
  DTILT: [Math.SQRT1_2, Math.SQRT1_2],   // the way the axis leans, right-handed: across the screen, so the lean reads
  DECK_TOP: 3, TICK_R0: 102, TICK_R1: 112,
  COLLAR_Z: 9, COLLAR_H: 6, COLUMN_TOP: 51,
  ARM_Z: 15, ARM_H: 3,
  TURRET_H: 7.5, SLEEVE_H: 6, MARM_Z: 27, MARM_H: 2.5, SOCK_R: 2.6, POLE_R: 2.1,
  CRANK_Z: -5, SHAFT_S1: 125,
};
const AZ = 45, EL = 32;
const P = k.fitProjection(
  [...Array.from({ length: 48 }, (_, i) => { const a = (i * Math.PI) / 24; return [[PLINTH_R * Math.cos(a), PLINTH_R * Math.sin(a), -21], [PLINTH_R * Math.cos(a), PLINTH_R * Math.sin(a), -12], [88 * Math.cos(a), 88 * Math.sin(a), W.H + W.RM + 2.5], [123 * Math.cos(a), 123 * Math.sin(a), W.H + W.R_MOON]]; }).flat(), [0, 0, W.H + W.SUN_R + 3]],
  WIDTH, HEIGHT, { pad: 22, azimuth: AZ, elevation: EL },
);
{
  const tv = k.towardViewer(P), right = [tv[1], -tv[0]];
  const c = [tv[0] + 0.8 * right[0], tv[1] + 0.8 * right[1]], n = Math.hypot(...c);
  W.CRANK_DIR = [c[0] / n, c[1] / n];
  W.WINDOW = [tv[0] * 64, tv[1] * 64];
}
const HOME = { lat: 32.08, lon: 34.78 };
const T = makeTellurion(k, G, TB, P, W);
const V = G.viewOf(P);
const at = (p) => k.iso(p, P);
const S = (paths, style) => k.solidSvg(paths, style);
const Ln = (d, style) => k.lineSvg(d, style);
const Dots = (pts, style) => k.dotsSvg(pts, style);
const JD_UNIX = (ms) => ms / 86400000 + 2440587.5 - 2451545.0;
const D_REST = JD_UNIX(Date.UTC(2027, 2, 6, 9));                  // a rest pose for the audit: early March, mid morning

// ---------- recorder ----------
const shapeOf = (spec, name) => {
  const [kind, ...a] = spec;
  if (kind === "cyl") return A.cylinder(a[0], a[1], a[2], a[3], a[4], { name });
  if (kind === "ball") return A.ball(a[0], a[1], { name });
  if (kind === "disc") return A.disc(a[0], a[1], a[2], a[3], { name });
  if (kind === "prism") return A.prism(a[0], a[1], a[2], a[3], { name });
  if (kind === "solid") return A.solid(a[0], a[1], { name, radius: a[2], curve: a[1].some((p) => p[2]) ? a[1] : undefined });
  if (kind === "lathe") return A.lathe(a[0], a[1], { name });
  if (kind === "tube") return A.tube(a[0], a[1], { name });
  throw new Error(kind);
};
function recordAll(R, d, { live = true } = {}) {
  const put = (name, ref, svg, shapes, extra = {}) => R.put({ piece: "rig", at: ref, svg, shapes, name, ...extra });
  const rec = (s) => R.solid(s);
  const back = [];
  // ---------- stand: plinth on four feet, the base drum, the calendar deck ----------
  const PL = { x: -PLINTH_R, y: -PLINTH_R, w: 2 * PLINTH_R, d: 2 * PLINTH_R, r: PLINTH_R };
  back.push(`<path class="iso-halo" d="${k.haloOf(PL, -21, 5, P)}"/>`);
  const feet = [0, 1, 2, 3].map((i) => { const a = Math.PI / 4 + (i * Math.PI) / 2; return [98 * Math.cos(a), 98 * Math.sin(a)]; })
    .sort((p, q) => k.depthOf([p[0], p[1], 0], P) - k.depthOf([q[0], q[1], 0], P));
  for (const [x, y] of feet) {
    back.push(S(k.cylinder(x, y, 7.5, -21, 1.6, P, 28), { tone: "lo" }), S(k.cylinder(x, y, 5.8, -19.4, 3.4, P, 28, 0.3), { tone: "mid" }));
    rec(A.cylinder(x, y, 7.5, -21, 5, { name: R.nameFor("stand.foot") }));
  }
  put("stand.plinth", [0, 0, -14], S(k.cylinder(0, 0, PLINTH_R, -16, 4, P, 160, 0.8), { tone: "lo" }), [rec(A.cylinder(0, 0, PLINTH_R, -16, 4, { name: "stand.plinth" }))]);
  put("stand.base", [0, 0, -6], S(k.cylinder(0, 0, BASE_R, -12, 12, P, 160, 1.2), { tone: "mid", inner: Ln(k.sideArc(0, 0, BASE_R, -3, P, 120), { tone: "faint" }) })
    + Dots(Array.from({ length: 12 }, (_, i) => { const a = (i * Math.PI) / 6 + 0.13; return at([116 * Math.cos(a), 116 * Math.sin(a), 0]); }), { size: 0.5 }),
    [rec(A.cylinder(0, 0, BASE_R, -12, 12, { name: "stand.base" }))]);
  // the calendar deck: month starts, every fifth day, and the four seasons, all where the arm really points on those dates
  const deck = [];
  const RH = (r, ang, z) => T.K([r * Math.cos(ang), r * Math.sin(ang), z]);
  const tick = (ang, r0, r1) => k.pathOf([at(RH(r0, ang, W.DECK_TOP)), at(RH(r1, ang, W.DECK_TOP))]);
  const D0 = JD_UNIX(Date.UTC(2027, 0, 1));
  const MONTH = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334, 365];
  const minor = [], major = [], season = [];
  for (let mo = 0; mo < 12; mo++) {
    major.push(tick(T.earthAngle(D0 + MONTH[mo]), W.TICK_R0, W.TICK_R1));
    for (let dd = 5; dd < MONTH[mo + 1] - MONTH[mo]; dd += 5) minor.push(tick(T.earthAngle(D0 + MONTH[mo] + dd - 1 + 0.5), W.TICK_R0, W.TICK_R0 + 3.2));
  }
  const THJ = T.earthAngle(D0) - (T.sunLon(D0) - 90) * Math.PI / 180;
  for (const L of [0, 90, 180, 270]) season.push(tick(THJ + (L - 90) * Math.PI / 180, W.TICK_R0, W.TICK_R1));
  deck.push(Ln(k.ring(0, 0, W.TICK_R0, W.DECK_TOP, P, 160) + k.ring(0, 0, W.TICK_R1, W.DECK_TOP, P, 160), { tone: "lo" }));
  deck.push(Ln(minor.join(""), { tone: "lo" }), Ln(major.join(""), { tone: "mid" }), Ln(season.join(""), { tone: "hi" }));
  deck.push(Ln(k.ring(0, 0, 30, W.DECK_TOP, P, 96), { tone: "faint" }));
  put("stand.deck", [0, 0, 1.5], S(k.cylinder(0, 0, DECK_R, 0, W.DECK_TOP, P, 160, 0.8), { tone: "mid" }) + deck.join(""), [rec(A.cylinder(0, 0, DECK_R, 0, W.DECK_TOP, { name: "stand.deck" }))]);
  // the four season studs inside the calendar ring, on the solstice and equinox lines (June's is the largest)
  for (const L of [0, 90, 180, 270]) {
    const [x, y] = RH(95, THJ + (L - 90) * Math.PI / 180, 0);
    const r = L === 90 || L === 270 ? 3.4 : 2.6;
    put(R.nameFor("stand.stud"), [x, y, W.DECK_TOP + 0.4], S(k.cylinder(x, y, r, W.DECK_TOP, 0.8, P, 32, 0.3), { tone: L === 90 ? "hi" : "mid" }) + Ln(k.ring(x, y, r * 0.55, W.DECK_TOP + 0.8, P, 20), { tone: "lo" }),
      [rec(A.cylinder(x, y, r, W.DECK_TOP, 0.8, { name: R.nameFor("stand.stud.s") }))]);
  }
  // the drum (the gear housing under the arm's collar)
  put("stand.drum", [0, 0, 6], S(k.cylinder(0, 0, 20, W.DECK_TOP, W.COLLAR_Z - W.DECK_TOP, P, 64, 0.6), { tone: "mid" })
    + Ln(k.knurl(0, 0, 20, W.DECK_TOP, W.COLLAR_Z, 72, P, 0.3), { tone: "lo" }) + Ln(k.ring(0, 0, 14.6, W.COLLAR_Z, P, 48), { tone: "lo" })
    + Dots(Array.from({ length: 6 }, (_, i) => { const a = (i * Math.PI) / 3 + 0.5; return at([17.3 * Math.cos(a), 17.3 * Math.sin(a), W.COLLAR_Z]); }), { size: 0.5 }),
    [rec(A.cylinder(0, 0, 20, W.DECK_TOP, W.COLLAR_Z - W.DECK_TOP, { name: "stand.drum" }))]);
  // the Moon's phase window, set into the deck at the front
  const [wx, wy] = W.WINDOW;
  put("stand.window", [wx, wy, 3.6], S(k.cylinder(wx, wy, 10, W.DECK_TOP, 1.2, P, 56, 0.4), { tone: "hi" })
    + Ln(k.ring(wx, wy, 8.4, W.DECK_TOP + 1.2, P, 48), { tone: "lo" }) + Dots([0, 1, 2, 3].map((i) => { const a = Math.PI / 4 + (i * Math.PI) / 2; return at([wx + 9.2 * Math.cos(a), wy + 9.2 * Math.sin(a), W.DECK_TOP + 1.2]); }), { size: 0.4 }),
    [rec(A.cylinder(wx, wy, 10, W.DECK_TOP, 1.2, { name: "stand.window" }))]);
  // the crank's boss and shaft on the base's side
  const CD = [W.CRANK_DIR[0], W.CRANK_DIR[1], 0];
  const CF = G.frameAlong([0, 0, W.CRANK_Z], CD);
  const B0 = Math.sqrt(BASE_R ** 2 - 4.2 ** 2) - 0.05;
  put("stand.crank-boss", G.pointOf(CF, B0 + 1.3, 0, 0), S(G.disc(B0, BASE_R + 2.6, 4.2, CF, P), { tone: "mid" }), [rec(A.disc(CF, B0, BASE_R + 2.6, 4.2, { name: "stand.crank-boss" }))], { crank: true });
  put("stand.crank-shaft", G.pointOf(CF, (BASE_R + 2.6 + W.SHAFT_S1) / 2, 0, 0), S(G.disc(BASE_R + 2.6, W.SHAFT_S1, 1.3, CF, P), { tone: "hi", crease: "none" }), [rec(A.disc(CF, BASE_R + 2.6, W.SHAFT_S1, 1.3, { name: "stand.crank-shaft" }))], { crank: true });

  if (!live) return back;
  // ---------- the moving parts, at this date ----------
  const st = T.stateOf(d, HOME);
  const car = T.carriage(st, HOME);
  for (const [name, pts] of car.routes) R.route(name, pts, W.RT, { owner: "earth.ring", piece: "rig" });
  for (const it of car.order) {
    if (it.name === "lamp.glow") continue;
    const owner = it.route ? "earth.ring" : undefined;
    put(it.name, null, it.svg, it.shp.map((s) => rec(Object.assign(shapeOf(s, it.name), owner ? { owner } : {}))), { live: true, key: it.key });
  }
  for (const it of T.crankItems(st)) put(it.name, null, it.svg, it.shp.map((s) => rec(shapeOf(s, it.name))), { live: true, crank: true, key: it.key });
  return back;
}

// ---------- audit: the rest pose, then 24 dates round the year with the Moon in different places ----------
const R = A.recorder(P, {});
const BACK = recordAll(R, D_REST);
A.settle(R, P);
R.items.sort((a, b) => a.key - b.key);
A.auditOrExit(R, P, {});
if (AUDIT) {
  let bad = process.exitCode ? 1 : 0;
  for (let i = 0; i < 24; i++) {
    const d = D_REST + i * 15.23 + (i * 11.3) % 29.5 + 0.37 * i;
    const Ri = A.recorder(P, {});
    recordAll(Ri, d);
    A.settle(Ri, P);
    // then draw in the page's own order (statics as settled, the live layer as parts.mjs orders it, the crank last)
    const seq = [...Ri.items.filter((it) => !it.live && !it.crank).sort((a, b) => a.key - b.key), ...Ri.items.filter((it) => it.live && !it.crank),
      ...Ri.items.filter((it) => !it.live && it.crank).sort((a, b) => a.key - b.key), ...Ri.items.filter((it) => it.live && it.crank)];
    seq.forEach((it, n) => { it.key = n; });
    Ri.items.sort((a, b) => a.key - b.key);
    const res = A.audit(Ri, P, {});
    const n = A.failures(res);
    console.log(`pose ${i + 1} (${new Date((d + 2451545.0 - 2440587.5) * 86400000).toISOString().slice(0, 10)}): ${n ? A.report(res) : "clean"}`);
    if (n) bad = 1;
  }
  console.log(bad ? "pose audit FAILED" : "pose audit passed");
  process.exitCode = bad;
  process.exit();
}

// ---------- the page ----------
const statics = R.items.filter((it) => !it.live && !it.crank);
const crankStatics = R.items.filter((it) => !it.live && it.crank);
const [wx, wy] = W.WINDOW;
const tv = k.towardViewer(P), rt = [tv[1], -tv[0]];
const o = at([wx, wy, W.DECK_TOP + 1.2]), ux = at([wx + rt[0], wy + rt[1], W.DECK_TOP + 1.2]), uy = at([wx + tv[0], wy + tv[1], W.DECK_TOP + 1.2]);
const WIN_M = [ux[0] - o[0], ux[1] - o[1], uy[0] - o[0], uy[1] - o[1], o[0], o[1]].map((v) => +v.toFixed(4));
const body = [
  ...BACK,
  ...statics.map((it) => it.svg),
  `<g transform="matrix(${WIN_M.join(" ")})"><circle class="tl-mdark" r="7.2"/><path data-part="phase" class="tl-mlit" d=""/></g>`,
  `<g data-part="live"></g>`,
  ...crankStatics.map((it) => it.svg),
  `<g data-part="crank"></g>`,
];
const svg = k.figureSvg({
  width: WIDTH, height: HEIGHT,
  label: "A brass tellurion on a round base. A lamp on the centre column is the Sun. A long arm carries the Earth, tilted 23.4 degrees on a half meridian ring, and a small arm carries the Moon round the Earth. A crank on the base turns everything: one turn is one day. A pointer on the arm reads the date on a calendar ring, and a window at the front shows the Moon's shape as seen from the Earth.",
  body,
});

const latheSrc = readFileSync(join(KIT, "kit/lathe.mjs"), "utf8").replace(/^import .*$/gm, "").replace(/^export /gm, "");
const latheNames = [...readFileSync(join(KIT, "kit/lathe.mjs"), "utf8").matchAll(/^export (?:function|const) (\w+)/gm)].map((m) => m[1]);
const tubeSrc = readFileSync(join(KIT, "kit/tube.mjs"), "utf8").replace(/^import .*$/gm, "").replace(/^export /gm, "");
const partsSrc = readFileSync(join(HERE, "parts.mjs"), "utf8").replace(/^export /gm, "");
const css = `
.tl-night { fill: var(--tl-night); }
.tl-day { fill: var(--tl-day); }
.tl-sunface { fill: url(#tl-sun); }
.tl-homedot { fill: var(--anatomy-lit); }
.tl-homering { fill: none; stroke: var(--tl-homering); stroke-width: .9; }
.tl-glow { fill: url(#tl-glow); }
.tl-mdark { fill: var(--tl-mdark); stroke: var(--anatomy-lo, currentColor); stroke-width: .5; vector-effect: non-scaling-stroke; }
.tl-mlit { fill: var(--tl-mlit); }
.iso { --tl-night: rgba(3, 6, 16, .66); --tl-day: rgba(236, 228, 206, .30); --tl-mdark: #1b1f2a; --tl-mlit: #f1efe6; --tl-glow0: rgba(255, 232, 178, .36); --tl-sun0: #fffaf0; --tl-sun1: #f6dc9c; --tl-sun2: #d9a650; --tl-homering: rgba(0, 0, 0, .7); }
.iso[data-theme="light"] { --tl-night: rgba(28, 38, 70, .40); --tl-day: rgba(255, 255, 255, 0); --tl-mdark: #5d6272; --tl-mlit: #fffdf6; --tl-glow0: rgba(255, 190, 80, .34); --tl-sun0: #fffdf5; --tl-sun1: #ffe3a0; --tl-sun2: #f0b24a; --tl-homering: rgba(255, 255, 255, .85); }
.iso-stage { cursor: grab; touch-action: pan-y; }
/* in Sky Club's overlay the card fits the screen's height too, so the readout stays in view */
.iso-page { max-width: min(900px, calc((100vh - 40px) * 1.34)); margin: 16px auto 40px !important; }
@media (max-width: 520px) { .iso-stage { overflow: hidden; } .iso-stage > svg { width: 118%; margin: -6% -9% -3%; } }
.iso-stage:active { cursor: grabbing; }
`;
const defs = `<defs><radialGradient id="tl-sun" cx=".42" cy=".38" r=".62"><stop offset="0" stop-color="var(--tl-sun0)"/><stop offset=".55" stop-color="var(--tl-sun1)"/><stop offset="1" stop-color="var(--tl-sun2)"/></radialGradient><radialGradient id="tl-glow"><stop offset="0" stop-color="var(--tl-glow0)"/><stop offset=".45" stop-color="var(--tl-glow0)" stop-opacity=".45"/><stop offset="1" stop-color="var(--tl-glow0)" stop-opacity="0"/></radialGradient></defs>`;
const svgOut = svg.replace(/(<svg[^>]*>)/, `$1${defs}`);

const live = `
const k = { solidSvg, lineSvg, dotsSvg, iso, cylinder, sideArc, ring, knurl, pathOf };
const G = (() => { ${latheSrc}\nreturn { ${latheNames.join(", ")} }; })();
const TB = (() => { ${tubeSrc}\nreturn { tubePieces, tubeSvg }; })();
${partsSrc}
const P = ${JSON.stringify(P)};
const W = ${JSON.stringify(W)};
const T = makeTellurion(k, G, TB, P, W);
const q = new URLSearchParams(location.hash.slice(1) || location.search);   // Sky Club passes the place as #lat=..&lon=..
const HOME = { lat: +(q.get("lat") ?? ${HOME.lat}), lon: +(q.get("lon") ?? ${HOME.lon}) };
if (!isFinite(HOME.lat) || !isFinite(HOME.lon)) { HOME.lat = ${HOME.lat}; HOME.lon = ${HOME.lon}; }
const stage = document.querySelector(".iso-stage"), svg = stage.querySelector("svg");
const liveG = svg.querySelector('[data-part="live"]'), crankG = svg.querySelector('[data-part="crank"]'), phase = svg.querySelector('[data-part="phase"]');
const readout = document.querySelector("[data-readout]");
const still = matchMedia("(prefers-reduced-motion: reduce)");
const SPEED = 1;                                   // days per second while it runs: the crank turns once a second
const nowD = () => Date.now() / 86400000 + 2440587.5 - 2451545.0;
let d = nowD(), playing = !still.matches, frame = 0, last = 0, visible = false, drag = null, lastDrawn = NaN;
const MONTHS = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
const PHASES = [[6.5,"New Moon"],[83.5,"crescent Moon"],[96.5,"half Moon"],[173.5,"gibbous Moon"],[186.5,"Full Moon"],[263.5,"gibbous Moon"],[276.5,"half Moon"],[353.5,"crescent Moon"],[361,"New Moon"]];
const SEASONS = ["spring","summer","autumn","winter"];
function words(st, car) {
  const t = new Date((d + 2451545.0 - 2440587.5) * 86400000);
  const date = t.getDate() + " " + MONTHS[t.getMonth()];
  let si = Math.floor(st.lsun / 90) % 4; if (HOME.lat < 0) si = (si + 2) % 4;
  const ph = PHASES.find(([e]) => st.elong < e)[1];
  return date + " · " + SEASONS[si] + " · " + ph + " · " + (car.homeLit ? "day" : "night");
}
function draw() {
  const st = T.stateOf(d, HOME);
  const car = T.carriage(st, HOME);
  liveG.innerHTML = car.order.map((it) => it.svg).join("");
  crankG.innerHTML = T.crankItems(st).map((it) => it.svg).join("");
  phase.setAttribute("d", T.phasePath(st.elong * Math.PI / 180, 7.2));
  const text = words(st, car);
  if (readout.textContent !== text) readout.textContent = text;
  stage.setAttribute("aria-valuetext", text);
  lastDrawn = d;
}
function tick(now) {
  const dt = last ? Math.min((now - last) / 1000, 1 / 15) : 0; last = now;
  if (playing && !drag) d += dt * SPEED;
  if (d !== lastDrawn) draw();
  frame = visible && (playing || drag) ? requestAnimationFrame(tick) : 0;
}
const run = () => { if (!frame && visible) { last = 0; frame = requestAnimationFrame(tick); } };
const kick = () => { if (!frame) draw(); run(); };
new IntersectionObserver((e) => { visible = e[e.length - 1].isIntersecting; if (visible) run(); }, { rootMargin: "120px 0px" }).observe(stage);
document.addEventListener("visibilitychange", () => { if (document.hidden) { visible = false; } else { visible = true; run(); } });
// drag sideways to turn the crank: 6 px of drag is a day; a tap without a drag stops or starts it
stage.addEventListener("pointerdown", (e) => { drag = { x: e.clientX, d0: d, moved: false, id: e.pointerId }; stage.setPointerCapture?.(e.pointerId); run(); });
stage.addEventListener("pointermove", (e) => { if (!drag) return; const dx = e.clientX - drag.x; if (Math.abs(dx) > 4) drag.moved = true; if (drag.moved) { d = drag.d0 + dx / 6; } });
const up = () => { if (!drag) return; if (!drag.moved) playing = !playing; drag = null; last = 0; kick(); };
stage.addEventListener("pointerup", up); stage.addEventListener("pointercancel", up);
stage.addEventListener("keydown", (e) => {
  const step = { ArrowRight: 1, ArrowLeft: -1, ArrowUp: 7, ArrowDown: -7, PageUp: 30, PageDown: -30 }[e.key];
  if (step) { e.preventDefault(); d += step * (e.shiftKey ? 30 : 1); playing = false; kick(); }
  else if (e.key === " " || e.key === "Enter") { e.preventDefault(); playing = !playing; kick(); }
  else if (e.key === "Home") { e.preventDefault(); d = nowD(); kick(); }
});
still.addEventListener?.("change", () => { if (still.matches) playing = false; kick(); });
draw();
`;

const page = k.plateHtml({
  fig: "Fig 1",
  title: "The tellurion",
  hint: "Drag to turn · tap to stop or go",
  readout: "",
  keys: [
    { mark: "lit", label: "The lamp is the Sun; the bright dot on the Earth is home" },
    { mark: "raised", label: "Crank, long arm with date pointer, tilted Earth, Moon arm, phase window" },
  ],
  caption: "One turn of the crank is one day: the Earth spins once, so home goes from the lamp's side (day) to the dark side (night). The Moon's arm goes round about once every 29½ days, and its lit half always faces the lamp, so from the Earth we see it change from New to Full and back: the window at the front shows that shape. The long arm goes round once a year. The Earth's axis leans 23.4° and keeps pointing the same way all year, so in June the north leans toward the lamp (long sunny days: summer) and in December away from it (winter). The light is drawn as it really comes from the far-away Sun, in parallel rays. The gearing turns at the average rates, so dates can be a day or two off the sky.",
  body: `<div class="iso-stage" tabindex="0" role="slider" aria-label="Tellurion: drag or use the arrow keys to turn the crank, one day per step" aria-valuetext="">${svgOut}</div>`,
});
const out = join(HERE, theme === "light" ? "tellurion-light.html" : "tellurion.html");
writeFileSync(out, k.pageHtml({ title: "Tellurion · Sky Club", theme, width: 900, body: `<style>${css}</style>` + page, script: kitScript() + live }));
console.log("wrote", out, Math.round(readFileSync(out).length / 1024) + " KB");
