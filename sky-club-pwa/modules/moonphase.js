// moonphase.js — draws the Moon at a given phase, and names the phase.
//
// The picture itself comes from moonrender.js: NASA's surface colour and crater
// heights, lit from the true direction of the Sun, with cast shadows along the
// day/night line and faint earthshine on the night side. Every Moon in the app
// (the card, the Sky screen, the lessons, the Moon screen) goes through there.
//
// The real Moon always shows us the same face, so it no longer slowly spins: only
// the light moves (and, if a libration is given, the face nods very slightly).

import { renderMoon, whenMoonReady, moonMapsReady } from './moonrender.js?v=32';

// The latest request for each canvas, so a late-loading map paints only that one.
const pending = new WeakMap();

/** phaseDeg: 0=new, 90=first quarter, 180=full, 270=last quarter. */
export function drawMoonPhase(canvas, phaseDeg, libration = null) {
  if (moonMapsReady()) { renderMoon(canvas, phaseDeg, libration); return; }
  const first = !pending.has(canvas);
  pending.set(canvas, [phaseDeg, libration]);
  if (first) whenMoonReady(() => { const a = pending.get(canvas); pending.delete(canvas); if (a) renderMoon(canvas, a[0], a[1]); });
  else whenMoonReady(() => {}); // restarts the load if an earlier try failed
}

/** True once the Moon maps have loaded (so a cached render is the real thing). */
export function moonTextureReady() {
  return moonMapsReady();
}

// The four "exact" phases are moments, not thirds of a month, so they get narrow
// windows and the crescent/gibbous names cover the long stretches between. Using
// nearest-of-eight instead produced things like "First quarter · 62% lit", which
// is a contradiction — a quarter moon is 50% lit by definition.
const PHASE_BANDS = [
  [10, 'New moon'], [80, 'Waxing crescent'], [100, 'First quarter'],
  [170, 'Waxing gibbous'], [190, 'Full moon'], [260, 'Waning gibbous'],
  [280, 'Last quarter'], [350, 'Waning crescent'], [360, 'New moon'],
];

/** A human name for a phase angle, plus how much of the disc is lit. */
export function describePhase(phaseDeg) {
  const norm = ((phaseDeg % 360) + 360) % 360;
  // Illuminated fraction of the visible disc: (1 - cos(theta)) / 2.
  const lit = Math.round(((1 - Math.cos((norm * Math.PI) / 180)) / 2) * 100);
  const band = PHASE_BANDS.find(([upTo]) => norm < upTo);
  return { name: band ? band[1] : 'New moon', lit };
}
