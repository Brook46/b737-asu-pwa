// bodyicon.js — little pictures of the Sun, Moon and planets, rendered from the
// app's own maps, used everywhere an emoji used to be.
//
// Write `bodyIcon('mars')` into any markup: it returns an <img> that is filled in
// as soon as the picture has been drawn (each one once, then reused).

import { Globe, loadTexture, frameFromPole, saturnRingTexture, drawRingHalf, RING_OUTER, v3 } from './globe.js?v=33';
import { SKY_BODIES } from './catalog.js?v=33';
import { earthClouds } from './orrery3d.js?v=33';

const SIZE = 340; // enough for the big Discover pictures on a 3× screen
const LIGHT = v3.norm([-0.55, 0.35, 0.75]);
const cache = new Map();
const wanted = new Set();
let globe = null, timer = 0;

export const bodyIcon = (id, cls = '') => `<img class="bicon ${cls}" data-body="${id}" alt="" draggable="false"${cache.has(id) ? ` src="${cache.get(id)}"` : ''}>`;

function render(id) {
  const c = document.createElement('canvas');
  c.width = c.height = SIZE;
  const x = c.getContext('2d');
  const mid = SIZE / 2;
  if (id === 'sun' || id === 'betelgeuse') {
    const hot = id === 'sun' ? ['#fffbe0', '#ffd23f', '#ff8a00'] : ['#ffe9d8', '#ff9a6b', '#d9482a'];
    const glow = x.createRadialGradient(mid, mid, mid * 0.5, mid, mid, mid);
    glow.addColorStop(0, `${hot[1]}cc`);
    glow.addColorStop(1, `${hot[2]}00`);
    x.fillStyle = glow;
    x.fillRect(0, 0, SIZE, SIZE);
    const g = x.createRadialGradient(mid - SIZE * 0.1, mid - SIZE * 0.11, SIZE * 0.03, mid, mid, mid * 0.72);
    g.addColorStop(0, hot[0]); g.addColorStop(0.45, hot[1]); g.addColorStop(1, hot[2]);
    x.fillStyle = g;
    x.beginPath(); x.arc(mid, mid, mid * 0.72, 0, Math.PI * 2); x.fill();
    return c.toDataURL();
  }
  const body = SKY_BODIES[id];
  if (!body) return null;
  const tex = loadTexture(body.texture);
  const ring = id === 'saturn' ? saturnRingTexture() : null;
  if (!tex.ready || (ring && !ring.ready)) return null;
  const R = id === 'saturn' ? SIZE * 0.27 : SIZE * 0.485;
  const tilt = { earth: 0.4, mars: 0.44, saturn: 0.42, uranus: 1.4, neptune: 0.49 }[id] || 0.08;
  const f = frameFromPole([Math.sin(tilt) * 0.93, Math.cos(tilt) * 0.93, 0.36]);
  globe = globe || new Globe(SIZE);
  globe.resize(Math.round(2 * R));
  globe.setOrientation(f.ex, f.ey, f.ez);
  globe.render({
    tex, spin: id === 'earth' ? 0.4 : 0.1, light: LIGHT, smooth: true,
    ambient: id === 'moon' ? 0.2 : 0.16, limb: id === 'jupiter' || id === 'saturn' || id === 'uranus' || id === 'neptune' ? 0.35 : 0,
    wash: id === 'venus' ? [255, 232, 180, 0.5] : null,
    rocky: id === 'moon' || id === 'mercury' || id === 'mars', gain: 1.3,
    ocean: id === 'earth', clouds: id === 'earth' ? { map: earthClouds(), turns: 0.2, alpha: 0.9 } : null,
  });
  const Ro = R * RING_OUTER;
  const r = ring && { su: [f.ex[0] * Ro, -f.ex[1] * Ro], sv: [f.ez[0] * Ro, -f.ez[1] * Ro], du: -f.ex[2], dv: -f.ez[2] };
  if (r) drawRingHalf(x, ring, mid, mid, r.su, r.sv, r.du, r.dv, true);
  x.drawImage(globe.canvas, mid - R, mid - R, 2 * R, 2 * R);
  if (r) drawRingHalf(x, ring, mid, mid, r.su, r.sv, r.du, r.dv, false);
  return c.toDataURL();
}

function paint() {
  timer = 0;
  for (const img of document.querySelectorAll('img.bicon:not([src])')) wanted.add(img.dataset.body);
  let waiting = false;
  for (const id of wanted) {
    if (!cache.has(id)) {
      const url = render(id);
      if (url) cache.set(id, url); else waiting = true;
    }
    if (cache.has(id)) {
      document.querySelectorAll(`img.bicon[data-body="${id}"]:not([src])`).forEach((i) => { i.src = cache.get(id); });
      wanted.delete(id);
    }
  }
  if (waiting) timer = setTimeout(paint, 150);
}

// How much of each picture's width the globe's radius takes (Saturn leaves room for rings).
const RADIUS = { saturn: 0.27, sun: 0.36, betelgeuse: 0.36 };
const images = new Map();

/** Draws a body's picture on a canvas with its globe radius r. False until it is ready. */
export function drawBodyPicture(ctx, id, x, y, r) {
  let img = images.get(id);
  if (!img) {
    if (!cache.has(id)) { const url = render(id); if (url) cache.set(id, url); }
    if (!cache.has(id)) return false;
    img = new Image();
    img.src = cache.get(id);
    images.set(id, img);
  }
  if (!img.complete) return false;
  const w = r / (RADIUS[id] || 0.485);
  ctx.drawImage(img, x - w / 2, y - w / 2, w, w);
  return true;
}

/** Watches the page and fills in any body picture that appears. */
export function initBodyIcons() {
  const queue = () => { if (!timer) timer = setTimeout(paint, 30); };
  new MutationObserver(queue).observe(document.body, { childList: true, subtree: true });
  queue();
}
