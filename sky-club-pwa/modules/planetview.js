// planetview.js — "The planets, up close": the Moon screen's sister. One big sharp
// planet, a ruler to travel through time, and drag to turn it round.
//
// What is real here: where the planet is on that date, so which side the Sun
// lights (Venus and Mercury go from thin crescent to full), the tilt of its axis
// as seen from Earth (Saturn's rings open and close, Uranus lies on its side),
// the shadow of Saturn's rings on the planet and of the planet on the rings, and
// the side facing us at the moment you open it. Earth is seen from above you, with
// real day and night; its ruler runs in hours.
// What is a picture: the clouds on Earth, the size on screen (bigger when closer,
// but not to scale), and Mars's mountains drawn a little steeper so they show.

import { Globe, loadTexture, saturnRingTexture, drawRingHalf, RING_OUTER, RING_INNER, v3 } from './globe.js?v=33';
import { hdTexture, marsRelief } from './hdmaps.js?v=33';
import { LOOKS, WORLDS, earthClouds } from './orrery3d.js?v=33';
import { SKY_BODIES } from './catalog.js?v=33';
import { planetFromEarth, planetAxes, earthFromAbove, nextClosestApproach, riseSetToday, moonLibration } from './astro.js?v=33';
import { sensorState, primeLocation } from './sensors.js?v=33';
import { say, stop as stopSpeech } from './speech.js?v=33';
import { robotSVG } from './robot.js?v=33';
import { pairWithSide } from './lessonui.js?v=33';
import { openMoonView } from './moonview.js?v=33';
import { bodyIcon } from './bodyicon.js?v=33';

const DAY = 86400000, HOUR = 3600000, AU_KM = 149597871;
const ORDER = ['mercury', 'venus', 'earth', 'mars', 'jupiter', 'saturn', 'uranus', 'neptune'];
// About as close as each ever comes to us, in AU: sets how big it is drawn.
const NEAREST = { mercury: 0.55, venus: 0.27, mars: 0.38, jupiter: 3.95, saturn: 8.0, uranus: 17.3, neptune: 28.8 };

let el = null, cv = null, rulerCv = null, globe = null, ringTex = null, ringCv = null, ringKey = '';
let id = 'saturn', t = Date.now(), faceAt = new Date(), spin = 0, tilt = 0;
let vel = 0, spinVel = 0, playing = false, tween = null, drag = null;
let raf = 0, last = 0, drawn = '', still = 0, sharpDone = false, infoAt = 0, infoT = NaN, fullKey = '', rulerKey = '';
let closest = { key: '', at: null };

const $ = (q) => el.querySelector(q);
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const msPerPx = () => (id === 'earth' ? HOUR / 24 : DAY / 6);

function place() {
  if (!sensorState.hasLocation) primeLocation();
  return { lat: sensorState.lat ?? 32.0853, lon: sensorState.lon ?? 34.7818 };
}

function build() {
  el = document.createElement('div');
  el.id = 'planetview';
  el.className = 'moonview planetview hidden';
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-label', 'The planets, up close');
  el.innerHTML = `
    <div class="mv-scroll">
      <div class="mv-top">
        <button id="pv-close" class="icon-btn" aria-label="Close"><i class="ic ic-caret-left"></i></button>
        <span class="mv-title">The planets</span>
        <button id="pv-zip" class="icon-btn lesson-listen robot-listen" aria-label="Zip tells you about this planet">${robotSVG('blink')}</button>
      </div>
      <div class="pv-chips">${ORDER.map((p) => `<button class="pv-chip" data-planet="${p}">${bodyIcon(p)}${SKY_BODIES[p].name}</button>`).join('')}<button class="pv-chip" data-planet="moon">${bodyIcon('moon')}Moon</button></div>
      <div class="mv-stage"><canvas id="pv-canvas" aria-label="The planet. Drag to turn it."></canvas><div id="pv-loading" class="mv-loading">Fetching the planet…</div></div>
      <div id="pv-name" class="mv-phase" aria-live="polite"></div>
      <div id="pv-date" class="mv-date"></div>
      <div class="mv-ruler"><canvas id="pv-ruler" aria-label="Time. Drag to travel."></canvas></div>
      <div id="pv-hint" class="mv-hint"></div>
      <div class="mv-buttons">
        <button id="pv-play" class="lesson-pill"><i class="ic ic-play"></i> Play</button>
        <button id="pv-now" class="lesson-pill"><i class="ic ic-clock"></i> Now</button>
        <button id="pv-closest" class="lesson-pill pv-wide"><i class="ic ic-arrows-in"></i> Closest to us</button>
      </div>
      <dl id="pv-rows" class="mv-rows"></dl>
      <p id="pv-note" class="mv-note"></p>
    </div>`;
  document.body.appendChild(el);
  pairWithSide(el);
  cv = $('#pv-canvas');
  rulerCv = $('#pv-ruler');
  globe = new Globe(64);

  $('#pv-close').addEventListener('click', closePlanetView);
  $('#pv-zip').addEventListener('click', () => say(SKY_BODIES[id].name, SKY_BODIES[id].fact, 'Drag it to turn it round.'));
  el.querySelectorAll('.pv-chip').forEach((b) => b.addEventListener('click', () => {
    const p = b.dataset.planet;
    if (p === 'moon') { const d = new Date(t); closePlanetView(); openMoonView(d); return; }
    show(p, new Date(t));
  }));
  $('#pv-play').addEventListener('click', () => { playing = !playing; vel = 0; tween = null; playLabel(); });
  $('#pv-now').addEventListener('click', () => { faceAt = new Date(); spin = 0; tilt = 0; spinVel = 0; goTo(Date.now()); });
  $('#pv-closest').addEventListener('click', () => {
    const c = nextClosestApproach(cap(id), new Date(t + 5 * DAY));
    if (c) goTo(c.date.getTime(), 1400);
  });
  wireRuler();
  wireTurn();
  window.addEventListener('keydown', (e) => {
    if (el.classList.contains('hidden')) return;
    if (e.key === 'Escape') closePlanetView();
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') goTo(t + (e.key === 'ArrowRight' ? 1 : -1) * (id === 'earth' ? HOUR : 10 * DAY), 250);
  });
  window.addEventListener('resize', () => { drawn = rulerKey = ''; });
}

function playLabel() {
  $('#pv-play').innerHTML = playing ? '<i class="ic ic-pause"></i> Pause' : '<i class="ic ic-play"></i> Play';
}

function goTo(target, ms = 900) {
  playing = false; vel = 0; playLabel();
  tween = { from: t, to: target, start: performance.now(), ms };
}

function wireRuler() {
  rulerCv.addEventListener('pointerdown', (e) => {
    try { rulerCv.setPointerCapture(e.pointerId); } catch { /* synthetic input */ }
    drag = { kind: 'time', id: e.pointerId, x: e.clientX, at: performance.now(), v: 0 };
    vel = 0; tween = null; playing = false; playLabel();
  });
  rulerCv.addEventListener('pointermove', (e) => {
    if (!drag || drag.kind !== 'time' || drag.id !== e.pointerId) return;
    const now = performance.now(), step = -(e.clientX - drag.x) * msPerPx();
    t += step;
    drag.v = drag.v * 0.4 + (step / (Math.max(8, now - drag.at) / 1000)) * 0.6;
    drag.x = e.clientX; drag.at = now;
  });
  const end = (e) => {
    if (!drag || drag.id !== e.pointerId) return;
    vel = performance.now() - drag.at < 90 ? drag.v : 0;
    drag = null;
  };
  rulerCv.addEventListener('pointerup', end);
  rulerCv.addEventListener('pointercancel', end);
}

// Drag the planet: across turns it, up and down tips it toward you.
function wireTurn() {
  cv.addEventListener('pointerdown', (e) => {
    try { cv.setPointerCapture(e.pointerId); } catch { /* synthetic input */ }
    drag = { kind: 'turn', id: e.pointerId, x: e.clientX, y: e.clientY, at: performance.now(), v: 0 };
    spinVel = 0;
  });
  cv.addEventListener('pointermove', (e) => {
    if (!drag || drag.kind !== 'turn' || drag.id !== e.pointerId) return;
    const now = performance.now(), turn = -(e.clientX - drag.x) / (Math.max(200, cv.clientWidth) * 1.6);
    spin += turn;
    tilt = Math.max(-1.1, Math.min(1.1, tilt + (e.clientY - drag.y) / 220));
    drag.v = drag.v * 0.4 + (turn / (Math.max(8, now - drag.at) / 1000)) * 0.6;
    drag.x = e.clientX; drag.y = e.clientY; drag.at = now;
  });
  const end = (e) => {
    if (!drag || drag.id !== e.pointerId) return;
    spinVel = performance.now() - drag.at < 90 ? Math.max(-1.5, Math.min(1.5, drag.v)) : 0;
    drag = null;
  };
  cv.addEventListener('pointerup', end);
  cv.addEventListener('pointercancel', end);
}

// Where everything is, turned into screen directions: x right, y up, z at you.
function scene(date) {
  const earth = id === 'earth';
  const { lat, lon } = place();
  const g = earth ? earthFromAbove(date, lat, lon) : planetFromEarth(cap(id), date);
  const axes = earth ? g : { pole: planetAxes(cap(id), date).pole, prime: planetAxes(cap(id), faceAt).prime };
  const z = g.toViewer;
  const n = [0, 0, 1], k = v3.dot(n, z);
  const y = v3.norm([n[0] - z[0] * k, n[1] - z[1] * k, n[2] - z[2] * k]);
  const x = v3.cross(y, z);
  const c = Math.cos(tilt), s = Math.sin(tilt);
  const view = (v) => { const p = [v3.dot(v, x), v3.dot(v, y), v3.dot(v, z)]; return [p[0], p[1] * c - p[2] * s, p[1] * s + p[2] * c]; };
  return {
    g, L: view(g.toSun), ey: view(axes.pole), ez: view(axes.prime), ex: view(v3.cross(axes.pole, axes.prime)),
  };
}

// The rings with the planet's own shadow laid across them.
function shadedRings(S) {
  const key = [...S.L, ...S.ex, ...S.ez].map((v) => v.toFixed(2)).join(',');
  if (ringCv && key === ringKey) return ringCv;
  ringKey = key;
  const N = 320;
  ringCv = ringCv || document.createElement('canvas');
  ringCv.width = ringCv.height = ringTex.canvas.width;
  const x = ringCv.getContext('2d');
  x.drawImage(ringTex.canvas, 0, 0);
  const mask = document.createElement('canvas');
  mask.width = mask.height = N;
  const mx = mask.getContext('2d'), im = mx.createImageData(N, N);
  const { L, ex, ez } = S;
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const a = (((i + 0.5) / N) * 2 - 1) * RING_OUTER, b = (((j + 0.5) / N) * 2 - 1) * RING_OUTER;
    const qx = a * ex[0] + b * ez[0], qy = a * ex[1] + b * ez[1], qz = a * ex[2] + b * ez[2];
    const along = qx * L[0] + qy * L[1] + qz * L[2];
    if (along >= 0) continue;
    const off = Math.sqrt(Math.max(0, qx * qx + qy * qy + qz * qz - along * along));
    if (off < 1.02) im.data[(j * N + i) * 4 + 3] = Math.min(1, (1.02 - off) / 0.05) * 215;
  }
  mx.putImageData(im, 0, 0);
  x.globalCompositeOperation = 'source-atop';
  x.drawImage(mask, 0, 0, ringCv.width, ringCv.height);
  x.globalCompositeOperation = 'source-over';
  return ringCv;
}

function draw(sharp) {
  const css = cv.clientWidth;
  if (!css) return false;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const W = Math.round(css * dpr);
  if (cv.width !== W) { cv.width = cv.height = W; }
  const ctx = cv.getContext('2d');
  const date = new Date(t);
  const S = scene(date);
  const body = SKY_BODIES[id], look = LOOKS[id] || {};
  const hd = hdTexture(id);
  const tex = hd.ready ? hd : loadTexture(body.texture);
  if (!tex.ready) return false;
  // Bigger when it is closer to us (not to scale: even Venus is a dot to the eye).
  const near = id === 'earth' ? 1 : Math.min(1, NEAREST[id] / S.g.au);
  const k = id === 'earth' ? 1 : 0.52 + 0.48 * Math.sqrt(near);
  const R = (id === 'saturn' ? css * 0.215 : css * 0.46) * k * dpr;
  const c = W / 2;
  const px = Math.max(32, Math.min(sharp ? 720 : 360, Math.round(2 * R)));
  globe.resize(px);
  globe.setOrientation(S.ex, S.ey, S.ez);
  ctx.clearRect(0, 0, W, W);

  let ring = null;
  if (id === 'saturn' && ringTex.ready) {
    const Ro = R * RING_OUTER;
    // The unlit face of the rings (Sun on the other side from us) is much dimmer.
    const sameSide = (v3.dot(S.L, S.ey) >= 0) === (S.ey[2] >= 0);
    ring = { su: [S.ex[0] * Ro, -S.ex[1] * Ro], sv: [S.ez[0] * Ro, -S.ez[1] * Ro], du: -S.ex[2], dv: -S.ez[2], tex: { ready: true, canvas: shadedRings(S) }, a: sameSide ? 1 : 0.45 };
    drawRingHalf(ctx, ring.tex, c, c, ring.su, ring.sv, ring.du, ring.dv, true, ring.a);
  }
  if (look.atmo) {
    const [r, g, b, a] = look.atmo;
    const lx = c + S.L[0] * R * 0.12, ly = c - S.L[1] * R * 0.12;
    const halo = ctx.createRadialGradient(lx, ly, R * 0.94, c, c, R * 1.13);
    halo.addColorStop(0, `rgba(${r},${g},${b},${(0.45 * a).toFixed(3)})`);
    halo.addColorStop(1, `rgba(${r},${g},${b},0)`);
    ctx.fillStyle = halo;
    ctx.beginPath(); ctx.arc(c, c, R * 1.15, 0, Math.PI * 2); ctx.fill();
  }
  const gas = look.limb;
  globe.render({
    tex, spin, light: S.L, smooth: true, atmo: look.atmo, limb: gas ? gas + 0.2 : id === 'venus' ? 0.22 : 0,
    ambient: id === 'earth' ? 0.1 : gas ? 0.045 : 0.025,
    wash: id === 'venus' && !hd.ready ? look.wash : null,
    ocean: id === 'earth', oceanLift: id === 'earth' && hd.ready ? [4, 16, 34] : null,
    clouds: id === 'earth' ? { map: earthClouds(), turns: (t / DAY / 5) % 1, alpha: 0.85 } : null,
    night: id === 'earth' ? [0.42, 0.54, 0.76] : null,
    rocky: id === 'mercury' || id === 'mars', relief: id === 'mars' ? marsRelief() : null,
    ringShadow: ring ? { pole: S.ey, inner: RING_INNER, outer: RING_OUTER, alpha: ringTex.alpha } : null,
  });
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(globe.canvas, c - R, c - R, 2 * R, 2 * R);
  if (ring) drawRingHalf(ctx, ring.tex, c, c, ring.su, ring.sv, ring.du, ring.dv, false, ring.a);
  return true;
}

function closestFrom() {
  if (id === 'earth') return null;
  const key = `${id}|${Math.round(t / (40 * DAY))}`;
  if (closest.key !== key) closest = { key, at: nextClosestApproach(cap(id), new Date(t - 45 * DAY)) };
  return closest.at;
}

function drawRuler() {
  const w = rulerCv.clientWidth, h = rulerCv.clientHeight;
  if (!w) return;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  if (rulerCv.width !== Math.round(w * dpr)) { rulerCv.width = Math.round(w * dpr); rulerCv.height = Math.round(h * dpr); }
  const c = rulerCv.getContext('2d');
  c.setTransform(dpr, 0, 0, dpr, 0, 0);
  c.clearRect(0, 0, w, h);
  c.textAlign = 'center';
  c.font = '600 12px ui-rounded, -apple-system, system-ui, sans-serif';
  const xOf = (ms) => w / 2 + (ms - t) / msPerPx();
  const at = new Date(t - (w / 2 + 40) * msPerPx());
  const hours = id === 'earth';
  if (hours) at.setMinutes(0, 0, 0); else at.setHours(0, 0, 0, 0);
  while (xOf(at.getTime()) < w + 40) {
    const x = xOf(at.getTime());
    const major = hours ? at.getHours() === 0 : at.getDate() === 1;
    const mid = hours ? at.getHours() % 3 === 0 : at.getDate() === 15;
    c.fillStyle = major || mid ? 'rgba(255,255,255,0.75)' : 'rgba(255,255,255,0.25)';
    c.fillRect(x - 0.6, major ? 28 : mid ? 32 : 36, 1.2, major ? 24 : mid ? 16 : 8);
    if (major || mid) {
      c.fillStyle = major ? '#ffd98a' : 'rgba(233,233,237,0.75)';
      const text = hours
        ? (major ? at.toLocaleDateString([], { day: 'numeric', month: 'short' }) : `${String(at.getHours()).padStart(2, '0')}:00`)
        : (major ? at.toLocaleDateString([], at.getMonth() === 0 ? { month: 'short', year: 'numeric' } : { month: 'short' }) : '15');
      c.fillText(text, x, 68);
    }
    if (hours) at.setHours(at.getHours() + 1); else at.setDate(at.getDate() + 1);
  }
  const near = closestFrom();
  if (near) {
    const x = xOf(near.date.getTime());
    if (x > -30 && x < w + 30) {
      c.fillStyle = '#9fd3ff';
      c.beginPath(); c.arc(x, 20, 4.5, 0, Math.PI * 2); c.fill();
      c.fillText('closest', x, 11);
    }
  }
  c.fillStyle = '#ffd24a';
  c.fillRect(w / 2 - 1.5, 22, 3, 34);
  c.beginPath(); c.arc(w / 2, 22, 3.5, 0, Math.PI * 2); c.fill();
}

const clock = (e) => (e ? `${e.date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}${e.next ? ' next day' : ''}` : 'None');
const millions = (au) => { const m = (au * AU_KM) / 1e6; return m >= 1000 ? `${(m / 1000).toFixed(2)} billion km` : `${Math.round(m).toLocaleString('en-US')} million km`; };
const lightTime = (au) => { const min = (au * 499.005) / 60; return min < 90 ? `${min.toFixed(1)} minutes` : `${(min / 60).toFixed(1)} hours`; };
const bright = (m) => (m < -1 ? 'Dazzling' : m < 1.5 ? 'Bright' : m < 4.5 ? 'Faint' : m < 6.3 ? 'Needs a very dark sky' : 'Needs binoculars');
const yearOf = (p) => (WORLDS[p].period < 800 ? `${Math.round(WORLDS[p].period)} days` : `${(WORLDS[p].period / 365.25).toFixed(1)} years`);
function inDays(d) {
  const n = Math.round((d - t) / DAY);
  const when = d.toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' });
  return n === 0 ? `Now · ${when}` : n > 0 ? `In ${n} days · ${when}` : when;
}

function writeInfo(slow) {
  const date = new Date(t), body = SKY_BODIES[id];
  const { lat, lon } = place();
  $('#pv-name').textContent = body.name;
  $('#pv-date').textContent = date.toLocaleString([], { weekday: 'short', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  if (!slow) return;
  const rows = [];
  let rs = null;
  try { rs = riseSetToday({ body: id === 'earth' ? 'Sun' : cap(id) }, date, lat, lon); } catch { /* leave the rows out */ }
  const when = (key) => (!rs ? '—' : rs.state ? (rs.state === 'always' ? 'Up all day' : 'Not today') : clock(rs[key]));
  if (id === 'earth') {
    const g = earthFromAbove(date, lat, lon);
    let day = '—';
    if (rs && rs.rise && rs.set) { let m = (rs.set.date - rs.rise.date) / 60000; m = ((m % 1440) + 1440) % 1440; day = `${Math.floor(m / 60)} h ${Math.round(m % 60)} min`; }
    rows.push(['Sunrise where you are', when('rise')], ['Sunset', when('set')], ['Daylight', day],
      ['From the Sun', millions(g.sunAu)], ['The Moon is', `${Math.round(moonLibration(date).distanceKm).toLocaleString('en-US')} km away`]);
  } else {
    const g = planetFromEarth(cap(id), date), near = nextClosestApproach(cap(id), date);
    rows.push(['From us', millions(g.au)], ['Its light takes', lightTime(g.au)], ['Lit by the Sun', `${Math.round(g.lit * 100)}%`],
      ['In our sky', bright(g.mag)], ['Rises', when('rise')], ['Sets', when('set')],
      ['Next closest to us', near ? inDays(near.date) : '—'], ['From the Sun', millions(g.sunAu)]);
  }
  rows.push(['Across', body.diameter], ['One spin', body.dayLength], ['One year', yearOf(id)]);
  $('#pv-rows').innerHTML = rows.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('');
  const where = sensorState.usingDefaultLocation ? 'for an approximate place: allow location to get yours' : 'for where you are';
  const NOTE = {
    earth: `Earth from above ${sensorState.usingDefaultLocation ? 'an approximate place' : 'you'}, with real day and night. The clouds are only a picture. Map: NASA Blue Marble.`,
    mars: `Rise and set are ${where}. Mountains from NASA's laser map, drawn a little steeper so they show. Colour: Solar System Scope (CC BY 4.0).`,
    saturn: `Rise and set are ${where}. The tilt of the rings is as seen from Earth on this date. Drawn bigger when closer, not to scale. Map: Solar System Scope (CC BY 4.0).`,
  };
  $('#pv-note').textContent = NOTE[id] || `Rise and set are ${where}. Drawn bigger when closer, not to scale. Map: Solar System Scope (CC BY 4.0).`;
}

function show(planet, date) {
  id = planet;
  t = date.getTime(); faceAt = new Date(t);
  spin = 0; tilt = 0; vel = 0; spinVel = 0; playing = false; tween = null; drag = null;
  drawn = ''; rulerKey = ''; fullKey = ''; infoT = NaN; still = 0; sharpDone = false;
  closest = { key: '', at: null };
  el.querySelectorAll('.pv-chip').forEach((b) => b.classList.toggle('is-on', b.dataset.planet === id));
  const chip = el.querySelector('.pv-chip.is-on'), row = $('.pv-chips');
  if (chip) row.scrollLeft = chip.offsetLeft - row.clientWidth / 2 + chip.clientWidth / 2;
  $('#pv-closest').classList.toggle('hidden', id === 'earth');
  $('#pv-hint').textContent = id === 'earth' ? 'Drag the hours to see day and night. Drag Earth to turn it.' : 'Drag the days to travel in time. Drag the planet to turn it.';
  playLabel();
  cv.getContext('2d').clearRect(0, 0, cv.width, cv.height);
  hdTexture(id); loadTexture(SKY_BODIES[id].texture);
  if (id === 'mars') marsRelief();
  writeInfo(false);
  writeInfo(true);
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
    t += dt * (id === 'earth' ? 3 * HOUR : 8 * DAY);
    if (id !== 'earth' && !drag) spin -= dt * 0.035;
  } else if (!drag && vel) {
    t += vel * dt;
    vel *= Math.exp(-dt * 3);
    if (Math.abs(vel) < msPerPx() * 4) vel = 0;
  }
  if (!drag && spinVel) {
    spin += spinVel * dt;
    spinVel *= Math.exp(-dt * 2.2);
    if (Math.abs(spinVel) < 0.01) spinVel = 0;
  }
  const ready = [hdTexture(id).ready, id !== 'mars' || marsRelief().ready, id !== 'saturn' || ringTex.ready].join();
  const key = `${id}|${t}|${spin.toFixed(4)}|${tilt.toFixed(3)}|${ready}`;
  const moving = key !== drawn;
  still = moving ? 0 : still + 1;
  if (moving) { if (draw(false)) { drawn = key; sharpDone = false; } }
  else if (!sharpDone && still > 8 && !drag) { draw(true); sharpDone = true; }
  $('#pv-loading').classList.toggle('hidden', hdTexture(id).ready || loadTexture(SKY_BODIES[id].texture).ready);
  const rk = `${id}|${t}`;
  if (rk !== rulerKey) { rulerKey = rk; drawRuler(); }
  if (t !== infoT && now - infoAt > 70) { infoAt = now; infoT = t; writeInfo(false); $('#pv-rows').classList.add('is-stale'); }
  if (!drag && !vel && !tween && !playing && still >= 10 && fullKey !== rk) { fullKey = rk; writeInfo(true); $('#pv-rows').classList.remove('is-stale'); }
}

export function openPlanetView(planet = 'saturn', date = new Date()) {
  if (!el) build();
  ringTex = saturnRingTexture();
  el.classList.remove('hidden');
  $('.mv-scroll').scrollTop = 0;
  show(ORDER.includes(planet) ? planet : 'saturn', date);
  fullKey = `${id}|${t}`;
  $('#pv-rows').classList.remove('is-stale');
  last = 0;
  cancelAnimationFrame(raf);
  raf = requestAnimationFrame(tick);
}

export function closePlanetView() {
  if (!el) return;
  el.classList.add('hidden');
  playing = false;
  cancelAnimationFrame(raf);
  stopSpeech();
}

/** Any element with data-open="planetview" opens the planets. */
export function initPlanetView() {
  document.addEventListener('click', (e) => {
    if (e.target.closest('[data-open="planetview"]')) openPlanetView('saturn', new Date());
  });
}
