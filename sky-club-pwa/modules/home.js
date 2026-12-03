// home.js — the "Today" screen, laid out like a weather app: the sky behind it is
// the colour your real sky is now, today's Moon sits large at the top, and each
// card answers one question — when does the Sun set, when is the Moon up, which
// planets are in the sky right now, how long until the next Full Moon.
// Everything is computed from the same ephemeris as the rest of the app.

import { skyBodies, moonPhase, moonLibration, nextMoonPhaseTime, riseSetToday } from './astro.js?v=32';
import { drawMoonPhase, describePhase } from './moonphase.js?v=32';
import { sensorState, primeLocation } from './sensors.js?v=32';
import { openPlanetView } from './planetview.js?v=32';
import { openMoonView } from './moonview.js?v=32';
import { bodyIcon } from './bodyicon.js?v=32';

const $ = (id) => document.getElementById(id);
const SEEN_BY_EYE = ['mercury', 'venus', 'mars', 'jupiter', 'saturn'];
const WHERE = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];
const time = (d) => d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
const at = (e) => (e ? `${time(e.date)}${e.next ? ' tomorrow' : ''}` : 'Not today');

function place() {
  if (!sensorState.hasLocation) primeLocation();
  return { lat: sensorState.lat ?? 32.0853, lon: sensorState.lon ?? 34.7818 };
}

// The Sun's way across today's sky, with the Sun where it is now.
function drawArc(rise, set, now) {
  const c = $('today-arc');
  const w = c.clientWidth, h = c.clientHeight;
  if (!w) return;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  c.width = Math.round(w * dpr); c.height = Math.round(h * dpr);
  const x = c.getContext('2d');
  x.setTransform(dpr, 0, 0, dpr, 0, 0);
  const day = new Date(now); day.setHours(0, 0, 0, 0);
  const f = (d) => (d - day) / 86400000;                 // share of the day
  const r = f(rise), s = f(set), n = f(now);
  const horizon = h * 0.66;
  const yOf = (u) => horizon - (Math.cos((u - (r + s) / 2) * 2 * Math.PI) - Math.cos((s - r) * Math.PI)) * h * 0.34;
  const path = (a, b) => { x.beginPath(); for (let i = 0; i <= 60; i++) { const u = a + ((b - a) * i) / 60; const px = 8 + u * (w - 16); if (i) x.lineTo(px, yOf(u)); else x.moveTo(px, yOf(u)); } };
  x.lineCap = 'round';
  x.lineWidth = 4;
  x.strokeStyle = 'rgba(255,255,255,0.22)';
  path(0, 1); x.stroke();
  const g = x.createLinearGradient(0, 0, w, 0);
  g.addColorStop(0, '#ffb23f'); g.addColorStop(0.5, '#ffe66d'); g.addColorStop(1, '#ff7a59');
  x.strokeStyle = g;
  path(r, s); x.stroke();
  x.strokeStyle = 'rgba(255,255,255,0.35)';
  x.lineWidth = 1;
  x.beginPath(); x.moveTo(0, horizon); x.lineTo(w, horizon); x.stroke();
  const px = 8 + n * (w - 16), py = yOf(n);
  const up = n > r && n < s;
  x.fillStyle = up ? '#ffe66d' : '#dfe6ff';
  x.shadowColor = up ? '#ffd23f' : '#9fb4ff';
  x.shadowBlur = 14;
  x.beginPath(); x.arc(px, py, 7.5, 0, Math.PI * 2); x.fill();
  x.shadowBlur = 0;
}

function refresh() {
  const now = new Date();
  const { lat, lon } = place();
  const bodies = skyBodies(now, lat, lon);
  const sun = bodies.find((b) => b.id === 'sun');
  // The page's sky is the colour of yours.
  document.body.dataset.sky = sun.alt > 6 ? 'day' : sun.alt > -10 ? 'twilight' : 'night';

  const hour = now.getHours();
  $('today-kicker').textContent = now.toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long' });
  $('today-hello').textContent = hour < 5 ? 'Good night!' : hour < 12 ? 'Good morning!' : hour < 18 ? 'Good afternoon!' : 'Good evening!';

  if ($('home-screen').classList.contains('active')) {
    const phase = moonPhase(now);
    const { name, lit } = describePhase(phase);
    const cv = $('today-moon');
    const size = Math.round((cv.clientWidth || 120) * Math.min(window.devicePixelRatio || 1, 2));
    if (cv.width !== size) cv.width = cv.height = size;
    drawMoonPhase(cv, phase, moonLibration(now));
    $('today-phase').textContent = name;
    $('today-lit').textContent = `${lit}% lit`;
  }

  try {
    const s = riseSetToday({ body: 'Sun' }, now, lat, lon);
    if (!s.state && s.rise && s.set) {
      const afterSet = now > s.set.date, before = now < s.rise.date;
      $('today-sun-label').textContent = before || afterSet ? 'Sunrise' : 'Sunset';
      let next = before ? s.rise.date : s.set.date;
      if (afterSet) { const t = riseSetToday({ body: 'Sun' }, new Date(now.getTime() + 86400000), lat, lon); next = t.rise.date; }
      $('today-sun-big').textContent = time(next);
      $('today-sun-foot').textContent = before || afterSet ? `Sunset ${time(s.set.date)}` : `Sunrise was ${time(s.rise.date)}`;
      drawArc(s.rise.date, s.set.date, now);
    }
    const m = riseSetToday({ body: 'Moon' }, now, lat, lon);
    $('today-moonrise').textContent = m.state ? '—' : at(m.rise);
    $('today-moonset').textContent = m.state ? '—' : at(m.set);
  } catch { /* leave the dashes */ }

  const full = nextMoonPhaseTime(180, now);
  if (full) {
    const a = new Date(now); a.setHours(0, 0, 0, 0);
    const b = new Date(full); b.setHours(0, 0, 0, 0);
    const days = Math.round((b - a) / 86400000);
    $('today-full-big').textContent = days === 0 ? 'Tonight!' : days === 1 ? '1 day' : `${days} days`;
    $('today-full-foot').textContent = full.toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' });
  }

  const up = bodies.filter((b) => SEEN_BY_EYE.includes(b.id) && b.alt > 8).sort((a, b) => a.mag - b.mag);
  const box = $('today-planets');
  box.innerHTML = up.length
    ? up.map((b) => `<button class="up-item" data-planet="${b.id}">${bodyIcon(b.id)}<span class="up-name">${b.name}</span><span class="up-where">${b.alt > 55 ? 'high up' : WHERE[Math.round(b.az / 45) % 8]}</span></button>`).join('')
    : '<p class="mod-foot">No bright planets are up just now. Check again later!</p>';
  $('today-planets-foot').textContent = !up.length ? '' : sun.alt > -4 ? 'The daylight hides them for now. Tap one to see it.' : 'Tap one to see it up close.';

  $('today-place').textContent = sensorState.usingDefaultLocation || !sensorState.hasLocation
    ? 'Times are for an approximate place. “Look outside” finds yours.' : 'Times for where you are.';
}

export function initHome() {
  $('today-planets').addEventListener('click', (e) => {
    const b = e.target.closest('[data-planet]');
    if (b) openPlanetView(b.dataset.planet, new Date());
  });
  $('today-moon-btn').addEventListener('click', () => openMoonView(new Date()));
  refresh();
  setInterval(() => { if (!document.hidden) refresh(); }, 60000);
  // switchScreen() sends a resize when a screen appears: redraw what has a size.
  let t = 0;
  window.addEventListener('resize', () => { clearTimeout(t); t = setTimeout(refresh, 30); });
}
