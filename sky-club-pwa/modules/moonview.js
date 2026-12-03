// moonview.js — "The Moon, up close": one big photographic Moon, and a ruler of
// days you can drag. Drag the ruler or the Moon itself and the light sweeps round
// it, from New to Full and back. Underneath: the phase, how much is lit, when it
// rises and sets, the next Full and New Moon, and how far away it is today.
// Every value comes from the same ephemeris as the rest of the app.

import { renderMoon, whenMoonReady, moonMapsReady } from './moonrender.js?v=33';
import { describePhase } from './moonphase.js?v=33';
import { moonPhase, moonLibration, nextMoonPhaseTime, riseSetToday } from './astro.js?v=33';
import { sensorState, primeLocation } from './sensors.js?v=33';
import { say, stop as stopSpeech } from './speech.js?v=33';
import { robotSVG } from './robot.js?v=33';
import { pairWithSide } from './lessonui.js?v=33';

const DAY = 86400000;
const PX_PER_DAY = 30;            // the ruler's scale
const DRAG_DAYS_PER_WIDTH = 15;   // a swipe right across the Moon = half a month
const SYNODIC = 29.530588;
const DRAG_SIZE = 400;            // pixels while moving: quick
const MAX_SIZE = 780;             // pixels at rest: sharp

let el = null, moonCv = null, rulerCv = null;
let t = Date.now();               // the moment shown
let vel = 0;                      // ms of Moon time per second (the flick)
let playing = false, tween = null, drag = null;
let raf = 0, last = 0, drawnT = NaN, drawnSharp = false, still = 0, infoAt = 0, infoT = NaN, fullT = NaN, rulerT = NaN;
let events = { from: 0, list: [] };

const $ = (id) => el.querySelector(id);

function place() {
  if (!sensorState.hasLocation) primeLocation();
  return { lat: sensorState.lat ?? 32.0853, lon: sensorState.lon ?? 34.7818 };
}

function build() {
  el = document.createElement('div');
  el.id = 'moonview';
  el.className = 'moonview hidden';
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-label', 'The Moon, up close');
  el.innerHTML = `
    <div class="mv-scroll">
      <div class="mv-top">
        <button id="mv-close" class="icon-btn" aria-label="Close"><i class="ic ic-caret-left"></i></button>
        <span class="mv-title">The Moon</span>
        <button id="mv-zip" class="icon-btn lesson-listen robot-listen" aria-label="Zip tells you about this Moon">${robotSVG('blink')}</button>
      </div>
      <div class="mv-stage"><div id="mv-glow" class="mv-glow"></div><canvas id="mv-moon" aria-label="The Moon. Drag to change the date."></canvas><div id="mv-loading" class="mv-loading">Fetching the Moon…</div></div>
      <div id="mv-phase" class="mv-phase" aria-live="polite"></div>
      <div id="mv-date" class="mv-date"></div>
      <div class="mv-ruler"><canvas id="mv-ruler" aria-label="Days. Drag to travel through time."></canvas></div>
      <div class="mv-hint">Drag the days, or the Moon itself</div>
      <div class="mv-buttons">
        <button id="mv-play" class="lesson-pill"><i class="ic ic-play"></i> Play</button>
        <button id="mv-today" class="lesson-pill"><i class="ic ic-clock"></i> Now</button>
        <button id="mv-new" class="lesson-pill"><i class="ic ic-circle-dashed"></i> New Moon</button>
        <button id="mv-full" class="lesson-pill"><i class="ic ic-circle"></i> Full Moon</button>
      </div>
      <dl class="mv-rows">
        <div><dt>Lit by the Sun</dt><dd id="mv-lit"></dd></div>
        <div><dt>Moonrise</dt><dd id="mv-rise"></dd></div>
        <div><dt>Moonset</dt><dd id="mv-set"></dd></div>
        <div><dt>Next Full Moon</dt><dd id="mv-nextfull"></dd></div>
        <div><dt>Next New Moon</dt><dd id="mv-nextnew"></dd></div>
        <div><dt>Days since New Moon</dt><dd id="mv-age"></dd></div>
        <div><dt>How far away</dt><dd id="mv-dist"></dd></div>
      </dl>
      <p id="mv-note" class="mv-note"></p>
    </div>`;
  document.body.appendChild(el);
  pairWithSide(el);
  moonCv = $('#mv-moon');
  rulerCv = $('#mv-ruler');

  $('#mv-close').addEventListener('click', closeMoonView);
  $('#mv-zip').addEventListener('click', () => {
    const { name, lit } = describePhase(moonPhase(new Date(t)));
    say(`${name}. The Sun lights ${lit} percent of the side we can see. Drag the days to watch it change.`);
  });
  $('#mv-play').addEventListener('click', () => { playing = !playing; vel = 0; tween = null; playLabel(); });
  $('#mv-today').addEventListener('click', () => goTo(Date.now()));
  $('#mv-full').addEventListener('click', () => { const d = nextMoonPhaseTime(180, new Date(t + 3600e3)); if (d) goTo(d.getTime()); });
  $('#mv-new').addEventListener('click', () => { const d = nextMoonPhaseTime(0, new Date(t + 3600e3)); if (d) goTo(d.getTime()); });
  wireDrag(moonCv, () => (DRAG_DAYS_PER_WIDTH * DAY) / Math.max(200, moonCv.clientWidth));
  wireDrag(rulerCv, () => DAY / PX_PER_DAY);
  window.addEventListener('keydown', (e) => {
    if (el.classList.contains('hidden')) return;
    if (e.key === 'Escape') closeMoonView();
    if (e.key === 'ArrowRight') goTo(t + DAY, 200);
    if (e.key === 'ArrowLeft') goTo(t - DAY, 200);
  });
  window.addEventListener('resize', () => { drawnT = rulerT = NaN; });
}

function playLabel() {
  $('#mv-play').innerHTML = playing ? '<i class="ic ic-pause"></i> Pause' : '<i class="ic ic-play"></i> Play';
}

function goTo(target, ms = 900) {
  playing = false; vel = 0; playLabel();
  tween = { from: t, to: target, start: performance.now(), ms };
}

// Drag left to go forward in time, as if pulling the days past the marker.
function wireDrag(target, msPerPx) {
  target.addEventListener('pointerdown', (e) => {
    try { target.setPointerCapture(e.pointerId); } catch { /* synthetic input */ }
    drag = { id: e.pointerId, x: e.clientX, at: performance.now(), v: 0 };
    vel = 0; tween = null; playing = false; playLabel();
  });
  target.addEventListener('pointermove', (e) => {
    if (!drag || drag.id !== e.pointerId) return;
    const now = performance.now(), dx = e.clientX - drag.x;
    const step = -dx * msPerPx();
    t += step;
    const dt = Math.max(8, now - drag.at) / 1000;
    drag.v = drag.v * 0.4 + (step / dt) * 0.6;
    drag.x = e.clientX; drag.at = now;
  });
  const end = (e) => {
    if (!drag || drag.id !== e.pointerId) return;
    // A flick keeps going; a finger that paused before lifting does not.
    vel = performance.now() - drag.at < 90 ? Math.max(-60 * DAY, Math.min(60 * DAY, drag.v)) : 0;
    drag = null;
  };
  target.addEventListener('pointerup', end);
  target.addEventListener('pointercancel', end);
}

// The Full, New and half Moons around the moment shown, for the ruler.
function findEvents() {
  if (Math.abs(t - events.from) < 20 * DAY && events.list.length) return;
  const list = [];
  for (const angle of [0, 90, 180, 270]) {
    let at = new Date(t - 45 * DAY);
    for (let k = 0; k < 4; k++) {
      const d = nextMoonPhaseTime(angle, at);
      if (!d || d.getTime() > t + 75 * DAY) break;
      list.push({ t: d.getTime(), angle });
      at = new Date(d.getTime() + 2 * DAY);
    }
  }
  events = { from: t, list };
}

function drawRuler() {
  const w = rulerCv.clientWidth, h = rulerCv.clientHeight;
  if (!w) return;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  if (rulerCv.width !== Math.round(w * dpr)) { rulerCv.width = Math.round(w * dpr); rulerCv.height = Math.round(h * dpr); }
  const c = rulerCv.getContext('2d');
  c.setTransform(dpr, 0, 0, dpr, 0, 0);
  c.clearRect(0, 0, w, h);
  findEvents();
  const xOf = (ms) => w / 2 + ((ms - t) / DAY) * PX_PER_DAY;
  const day = new Date(t - (w / 2 / PX_PER_DAY + 2) * DAY);
  day.setHours(0, 0, 0, 0);
  c.textAlign = 'center';
  while (xOf(day.getTime()) < w + PX_PER_DAY) {
    const x = xOf(day.getTime());
    const first = day.getDate() === 1;
    c.fillStyle = 'rgba(255,255,255,0.75)';
    c.fillRect(x - 0.75, 30, 1.5, first ? 22 : 16);
    c.fillStyle = 'rgba(255,255,255,0.28)';
    for (let q = 1; q < 4; q++) c.fillRect(x + (q * PX_PER_DAY) / 4 - 0.5, 33, 1, 8);
    c.font = '600 12px ui-rounded, -apple-system, system-ui, sans-serif';
    c.fillStyle = first ? '#ffd98a' : 'rgba(233,233,237,0.8)';
    c.fillText(first ? day.toLocaleDateString([], { month: 'short' }) : String(day.getDate()), x, 68);
    day.setDate(day.getDate() + 1);
  }
  for (const e of events.list) {
    const x = xOf(e.t);
    if (x < -12 || x > w + 12) continue;
    const r = 6.5;
    c.fillStyle = '#2a2d3d';
    c.beginPath(); c.arc(x, 14, r, 0, Math.PI * 2); c.fill();
    c.fillStyle = '#f1efe6';
    c.beginPath();
    if (e.angle === 180) c.arc(x, 14, r, 0, Math.PI * 2);
    else if (e.angle === 90) c.arc(x, 14, r, -Math.PI / 2, Math.PI / 2);
    else if (e.angle === 270) c.arc(x, 14, r, Math.PI / 2, Math.PI * 1.5);
    c.fill();
    c.strokeStyle = 'rgba(241,239,230,0.75)';
    c.lineWidth = 1;
    c.beginPath(); c.arc(x, 14, r, 0, Math.PI * 2); c.stroke();
  }
  // The marker: this is the moment shown.
  c.fillStyle = '#ffd24a';
  c.fillRect(w / 2 - 1.5, 24, 3, 32);
  c.beginPath(); c.arc(w / 2, 24, 3.5, 0, Math.PI * 2); c.fill();
}

function drawMoon(sharp) {
  const css = moonCv.clientWidth;
  if (!css) return false;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const full = Math.min(MAX_SIZE, Math.round(css * dpr));
  const size = sharp ? full : Math.min(DRAG_SIZE, full);
  if (moonCv.width !== size) { moonCv.width = size; moonCv.height = size; }
  const date = new Date(t);
  const lib = moonLibration(date);
  // While moving, coarser libration steps: the geometry is rebuilt less often.
  const q = sharp ? 0.4 : 2.4;
  return renderMoon(moonCv, moonPhase(date), { elat: Math.round(lib.elat / q) * q, elon: Math.round(lib.elon / q) * q });
}

const fmtTime = (e) => (e ? `${e.date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}${e.next ? ' next day' : ''}` : 'None');

function inDays(d) {
  const a = new Date(t); a.setHours(0, 0, 0, 0);
  const b = new Date(d); b.setHours(0, 0, 0, 0);
  const n = Math.round((b - a) / DAY);
  const when = d.toLocaleDateString([], { day: 'numeric', month: 'short' });
  return n <= 0 ? `Today · ${when}` : n === 1 ? `Tomorrow · ${when}` : `In ${n} days · ${when}`;
}

// The words under the Moon. The quick ones follow the finger; the searches
// (rise, set, next Full Moon) wait for a pause.
function writeInfo(all) {
  const date = new Date(t);
  const phase = moonPhase(date);
  const { name, lit } = describePhase(phase);
  $('#mv-phase').textContent = name;
  $('#mv-date').textContent = date.toLocaleString([], { weekday: 'short', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  $('#mv-lit').textContent = `${lit}%`;
  $('#mv-age').textContent = `${((phase / 360) * SYNODIC).toFixed(1)} days`;
  $('#mv-dist').textContent = `${Math.round(moonLibration(date).distanceKm).toLocaleString('en-US')} km`;
  $('#mv-glow').style.opacity = (0.15 + 0.85 * lit / 100).toFixed(2);
  if (!all) return;
  const { lat, lon } = place();
  try {
    const r = riseSetToday({ body: 'Moon' }, date, lat, lon);
    $('#mv-rise').textContent = r.state ? (r.state === 'always' ? 'Up all day' : 'Not today') : fmtTime(r.rise);
    $('#mv-set').textContent = r.state ? (r.state === 'always' ? 'Does not set' : 'Not today') : fmtTime(r.set);
  } catch { $('#mv-rise').textContent = $('#mv-set').textContent = '—'; }
  const full = nextMoonPhaseTime(180, date), fresh = nextMoonPhaseTime(0, date);
  $('#mv-nextfull').textContent = full ? inDays(full) : '—';
  $('#mv-nextnew').textContent = fresh ? inDays(fresh) : '—';
  $('#mv-note').textContent = `${sensorState.usingDefaultLocation ? 'Rise and set are for an approximate place: allow location to get yours. ' : 'Rise and set are for where you are, on your phone\'s clock. '}Surface and crater heights: NASA Lunar Reconnaissance Orbiter.`;
}

function tick(now) {
  if (el.classList.contains('hidden')) return;
  raf = requestAnimationFrame(tick);
  const dt = last ? Math.min(0.1, (now - last) / 1000) : 0;
  last = now;
  if (tween) {
    const k = Math.min(1, (now - tween.start) / tween.ms);
    t = tween.from + (tween.to - tween.from) * (k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2);
    if (k >= 1) tween = null;
  } else if (playing) {
    t += dt * 2.5 * DAY;
  } else if (!drag && vel) {
    t += vel * dt;
    vel *= Math.exp(-dt * 3);
    if (Math.abs(vel) < 0.15 * DAY) vel = 0;
  }
  const moving = t !== drawnT;
  still = moving ? 0 : still + 1;
  if (t !== rulerT) { rulerT = t; drawRuler(); }
  if (moonMapsReady()) {
    if (moving) { if (drawMoon(false)) { drawnT = t; drawnSharp = false; } }
    else if (!drawnSharp && still > 8 && !drag) { drawMoon(true); drawnSharp = true; }
  }
  if (t !== infoT && now - infoAt > 70) {
    infoAt = now; infoT = t;
    writeInfo(false);
    for (const id of ['#mv-rise', '#mv-set', '#mv-nextfull', '#mv-nextnew']) $(id).classList.add('is-stale');
  }
  // Once things settle (and the finger is up), do the slower searches, once.
  if (still >= 10 && !drag && fullT !== t) {
    fullT = t;
    writeInfo(true);
    for (const id of ['#mv-rise', '#mv-set', '#mv-nextfull', '#mv-nextnew']) $(id).classList.remove('is-stale');
  }
}

export function openMoonView(date = new Date()) {
  if (!el) build();
  t = date.getTime();
  vel = 0; playing = false; tween = null; drag = null;
  drawnT = rulerT = infoT = NaN; fullT = t; still = 0; last = 0;
  el.classList.remove('hidden');
  playLabel();
  $('.mv-scroll').scrollTop = 0;
  // South of the equator the Moon is seen the other way up.
  moonCv.style.transform = place().lat < 0 ? 'rotate(180deg)' : '';
  $('#mv-loading').classList.toggle('hidden', moonMapsReady());
  whenMoonReady(() => { drawnT = NaN; $('#mv-loading').classList.add('hidden'); });
  writeInfo(true);
  cancelAnimationFrame(raf);
  raf = requestAnimationFrame(tick);
}

export function closeMoonView() {
  if (!el) return;
  el.classList.add('hidden');
  playing = false;
  cancelAnimationFrame(raf);
  stopSpeech();
}

/** Any element with data-open="moonview" opens the Moon. */
export function initMoonView() {
  document.addEventListener('click', (e) => {
    if (e.target.closest('[data-open="moonview"]')) openMoonView(new Date());
  });
}
