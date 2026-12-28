// whatsnew.js — the first time a new version opens: a quick 1 · 2 · 3 tour
// of what's new. Each step dims the screen, lights up the thing it's about
// and points at it with one line. Shown once per tour (fc.tour.<id>).
//
// Add a release's tour at the top of TOURS; the newest unseen one shows.
// A step whose target isn't on screen shows as a plain card in the middle.

export const TOURS = [
  {
    id: 'optfmc-1',
    steps: [
      { sel: '#none', title: 'OPT / FMC reads the right numbers',
        text: 'In Takeoff performance, tap ⌖ OPT / FMC and pick a picture. Each number shows beside its piece of the picture; one it is not sure of stays empty and orange for you to type.' },
    ],
  },
  {
    id: 'ride-once-1',
    steps: [
      { sel: '.tabbar [data-tb="ride"]', title: 'Another address, one ride only',
        text: 'Open Ride and tap Change under the direction to be picked up or dropped somewhere else this time. Next ride it is home again.' },
    ],
  },
  {
    id: 'ride-pu-1',
    steps: [
      { sel: '.tabbar [data-tb="ride"]', title: 'ETA for your pickup time',
        text: 'Open Ride in the morning for a 17:05 pickup, and the ETA and drive are for leaving at 17:05, with the traffic Google expects then.' },
    ],
  },
  {
    id: 'plain-1',
    steps: [
      { sel: '#before-wx .plain-btn', title: 'Weather decoded',
        text: 'Tap Decode and each code is explained: +RA is heavy rain, CAVOK is cloud and visibility OK. The original stays beside it.' },
      { sel: '.tabbar [data-tb="air"]', title: 'NOTAMs too, closures first',
        text: 'A closed runway now leads the list, even if it closes a few hours before or after your time. Open a NOTAM and tap Decode to read it in ordinary English.' },
      { sel: '#before-wx .wx-card', title: 'Strong and gusty winds in colour',
        text: 'Yellow from 25 kt or gusts of 25, orange from 35 kt or gusts of 40, red from 65. Crosswind and tailwind limits still count too.' },
    ],
  },
  {
    id: 'ctot-2',
    steps: [
      { sel: '.hdr-ctot', title: 'The CTOT can fill itself in',
        text: 'If your datalink clearance has a CTOT and it is heard on the free ACARS feed, it goes in here, with a blue label. If it only has a TSAT, the box says TSAT instead. Many airports send neither, so an empty box does not mean no slot.' },
    ],
  },
  {
    id: 'tidy-1',
    steps: [
      { sel: '#more-menu > summary', title: 'The menu, all on one screen',
        text: 'Tiles instead of a list. App is still on top; Reload is at the bottom.' },
      { sel: '.crew-cell', title: 'Tap a name',
        text: 'Note, WhatsApp, your flights together and Edit are in one card. "Note" shows on the box when there is one.' },
      { sel: '.tabbar [data-tb="air"]', title: 'More map in flight',
        text: 'CPDLC, map weather, Route and ✓ Saved share one row. Tap ✓ Saved to update; what\'s saved is listed under the map.' },
    ],
  },
  {
    id: 'pages-1',
    steps: [
      { sel: '.tabbar [data-tb="ride"]', title: 'Ride is on the bar',
        text: 'It takes the place of Apps, which is now in the ••• menu. Long-press the bar to change it.' },
      { sel: '#data-edit', title: 'Show only what you use',
        text: 'Edit page, under the Brief, or Settings → Pages: switch off any part of the header, the Brief or In flight. It comes back the same way.' },
      { sel: '#more-menu > summary', title: 'A shorter Settings',
        text: 'In ••• → Settings: fewer rows, in groups, each saying how it stands. One opens at a time.' },
    ],
  },
  {
    id: 'levels-spoof-1',
    steps: [
      { sel: '#ri-prof', title: 'Altitude side view',
        text: 'In flight: paste the filed route with its levels, and each step shows on the map and in a slim strip above it. The small plane is you, from GPS. Tap a level to see it on the map; Settings turns the strip off.' },
      { sel: '#leg-spoof', title: 'Spoofing FIRs',
        text: 'Settings → Spoofing FIRs: tap the ones you know. In flight the header says when one is ahead, when you\'re inside and when you\'re out.' },
    ],
  },
  {
    id: 'duty-strip-1',
    steps: [
      { sel: '#dl-strip', title: 'Your duty, one line',
        text: 'Under the header: report, your legs, now (red) and the FDP limit. Tap it to open: swipe sideways to the duty before or after (the flight comes with it), or Month for every day.' },
      { sel: '#ready-line', title: 'Ready ticks',
        text: 'Weather, NOTAMs, diagrams and backup, each ✓ or ○ with what\'s missing. Tap one to fix it.' },
      { sel: '#more-menu > summary', title: 'A tidier ••• menu',
        text: 'Settings and help at the top, then This flight, Library and My records. An orange dot here means a backup is due.' },
    ],
  },
  {
    id: 'split-info-1',
    steps: [
      { sel: '#apt-split', title: 'Notes side by side',
        text: 'On the iPad, ◫ in an airport note or My notes opens the other beside it. Reading down, the menus scroll away and the note gets the screen.' },
      { sel: '#airport-info', title: 'Airport limits',
        text: 'Above each airport\'s Personal note: clearance time, APU, reverse thrust, NADP and night limits, in a fold you open or close — with the source and date.' },
    ],
  },
  {
    id: 'manuals-1',
    steps: [
      { sel: '#more-menu > summary', title: 'Ask the manuals',
        text: 'In ••• — add your FCOM and FCTM once, then search them offline. They stay on this iPad.' },
    ],
  },
  {
    id: 'apps-1',
    steps: [
      { sel: '.tabbar [data-tb="apps"], .tabbar [data-tb="app:update"]', title: 'Your apps',
        text: 'Update all opens every update app in one go — or tap OPT, AvioBook or FliteDeck on their own.' },
      { sel: '.tabbar', title: 'Your bottom bar',
        text: 'Long-press it to add, remove or move buttons — your apps too.' },
      { sel: '.fs-handle', title: 'All your flights',
        text: 'Swipe in from this edge for every flight, past and coming. Tap one to jump to it.' },
    ],
  },
];

const seenKey = (id) => 'fc.tour.' + id;
export function pending() {
  try { return TOURS.find(t => !localStorage.getItem(seenKey(t.id))) || null; } catch { return null; }
}
export function markSeen(id) { try { localStorage.setItem(seenKey(id), String(Date.now())); } catch {} }
// A brand-new install has nothing "new" to learn: its tours count as seen.
export function seedFresh() { for (const t of TOURS) markSeen(t.id); }

// Visible target for a step (null when it isn't on screen).
function targetOf(sel) {
  const el = sel ? document.querySelector(sel) : null;
  if (!el || el.hidden) return null;
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < innerHeight ? r : null;
}

export function show(tour, { onDone, all = false } = {}) {
  if (!tour || document.getElementById('wn')) return;
  // Only the steps whose thing is on screen (e.g. no flight strip when it's
  // off). Opened from ••• (all), every step: one not on screen is a card in
  // the middle — so the menu's What's new never does nothing.
  const steps = all ? tour.steps : tour.steps.filter(st => !st.sel || targetOf(st.sel));
  if (!steps.length) { markSeen(tour.id); return; }
  tour = { ...tour, steps };
  let i = 0;
  const box = document.createElement('div');
  box.id = 'wn'; box.className = 'wn'; box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true'); box.setAttribute('aria-label', "What's new");
  box.innerHTML = `<div class="wn-ring"></div>
    <svg class="wn-ink" aria-hidden="true"><defs><filter id="wn-pencil" x="-5%" y="-5%" width="110%" height="110%">
      <feTurbulence type="fractalNoise" baseFrequency="0.8" numOctaves="2" seed="3" result="n"/>
      <feDisplacementMap in="SourceGraphic" in2="n" scale="2.4" xChannelSelector="R" yChannelSelector="G"/></filter></defs>
      <g filter="url(#wn-pencil)"></g></svg>
    <div class="wn-card"><div class="wn-step"></div><h3 class="wn-title"></h3><p class="wn-text"></p>
      <div class="wn-row"><button type="button" class="wn-skip">skip</button><span class="wn-dots"></span><button type="button" class="wn-next">Next →</button></div></div>`;
  document.body.append(box);
  const ring = box.querySelector('.wn-ring'), card = box.querySelector('.wn-card'), ink = box.querySelector('.wn-ink g');
  const finish = () => { markSeen(tour.id); box.remove(); removeEventListener('resize', place); onDone?.(); };
  // A little seeded wobble, so each pencil line looks hand-drawn but stays
  // the same when redrawn (on resize).
  let seed = 1;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const wob = (k) => (rnd() - 0.5) * k;
  // A scribbled loop round the target: a bit more than one turn, uneven.
  function loop(cx, cy, rx, ry) {
    const pts = [], n = 18, a0 = -2.2 + wob(0.4);
    for (let k = 0; k <= n + 3; k++) {
      const a = a0 + (k / n) * Math.PI * 2, f = 1 + wob(0.12) + (k > n ? 0.07 : 0);
      pts.push([cx + Math.cos(a) * rx * f, cy + Math.sin(a) * ry * f]);
    }
    let d = `M${pts[0][0].toFixed(1)} ${pts[0][1].toFixed(1)}`;
    for (let k = 1; k < pts.length - 1; k++) {
      const mx = (pts[k][0] + pts[k + 1][0]) / 2, my = (pts[k][1] + pts[k + 1][1]) / 2;
      d += ` Q${pts[k][0].toFixed(1)} ${pts[k][1].toFixed(1)} ${mx.toFixed(1)} ${my.toFixed(1)}`;
    }
    return d;
  }
  // A curved arrow from (sx,sy) to (ex,ey), bowing to one side, with a head.
  function arrow(sx, sy, ex, ey) {
    const dx = ex - sx, dy = ey - sy, len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len, ny = dx / len, bow = Math.min(80, len * 0.32) * (sx < ex ? 1 : -1);
    const cx = (sx + ex) / 2 + nx * bow + wob(6), cy = (sy + ey) / 2 + ny * bow + wob(6);
    const ang = Math.atan2(ey - cy, ex - cx), hl = 17;
    const h1 = [ex - hl * Math.cos(ang - 0.45), ey - hl * Math.sin(ang - 0.45)];
    const h2 = [ex - hl * Math.cos(ang + 0.5), ey - hl * Math.sin(ang + 0.5)];
    return [`M${sx.toFixed(1)} ${sy.toFixed(1)} Q${cx.toFixed(1)} ${cy.toFixed(1)} ${ex.toFixed(1)} ${ey.toFixed(1)}`,
      `M${h1[0].toFixed(1)} ${h1[1].toFixed(1)} L${ex.toFixed(1)} ${ey.toFixed(1)} L${h2[0].toFixed(1)} ${h2[1].toFixed(1)}`];
  }
  const stroke = (d, w, delay, cls = '') => `<path class="wn-pen ${cls}" d="${d}" pathLength="1" style="stroke-width:${w}px;animation-delay:${delay}s"/>`;
  function place() {
    const st = tour.steps[i], r = targetOf(st.sel), n = tour.steps.length;
    seed = 7 + i * 31;
    box.querySelector('.wn-step').textContent = `New · ${i + 1} of ${n}`;
    box.querySelector('.wn-title').textContent = st.title;
    box.querySelector('.wn-text').textContent = st.text;
    box.querySelector('.wn-dots').innerHTML = tour.steps.map((_, k) => `<i class="${k === i ? 'is-on' : ''}">${k + 1}</i>`).join('');
    box.querySelector('.wn-next').textContent = i === n - 1 ? 'Got it ✓' : 'Next →';
    box.classList.toggle('no-target', !r);
    const vw = innerWidth, vh = innerHeight, m = 12;
    ink.innerHTML = '';
    if (!r) {
      card.style.left = Math.max(m, (vw - card.offsetWidth) / 2) + 'px';
      card.style.top = Math.max(m, (vh - card.offsetHeight) / 2) + 'px';
      return;
    }
    const pad = 6;
    Object.assign(ring.style, { left: r.left - pad + 'px', top: r.top - pad + 'px', width: r.width + pad * 2 + 'px', height: r.height + pad * 2 + 'px' });
    // The note sits on the roomier side, leaving room for the arrow (beside
    // the target when it's tall and thin, like the flight strip's handle).
    const w = card.offsetWidth, h = card.offsetHeight, gap = 118;
    const thin = r.height > r.width * 2.5;
    let x, y, side;
    if (thin) {
      side = r.left > vw / 2 ? 'left' : 'right';
      x = side === 'left' ? r.left - w - gap : r.right + gap;
      y = r.top + r.height / 2 - h / 2 - 40;
    } else {
      side = r.top > vh / 2 ? 'above' : 'below';
      y = side === 'above' ? r.top - h - gap : r.bottom + gap;
      x = r.left + r.width / 2 - w / 2 - (r.width > vw * 0.6 ? 0 : r.left + r.width / 2 > vw / 2 ? 170 : -170);
    }
    x = Math.max(m, Math.min(x, vw - w - m)); y = Math.max(m, Math.min(y, vh - h - m));
    card.style.left = x + 'px'; card.style.top = y + 'px';
    card.dataset.side = side;
    // Pencil: a loop round the target, then the arrow from the note to it.
    const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    const rx = Math.min(r.width / 2 + 14, vw / 2 - 4), ry = r.height / 2 + 12;
    let sx, sy, ex, ey;
    if (side === 'left') { sx = x - 4; sy = y + h * 0.35; ex = cx - rx - 4; ey = cy; }
    else if (side === 'right') { sx = x + w + 4; sy = y + h * 0.35; ex = cx + rx + 4; ey = cy; }
    else if (side === 'above') { sx = x + w * 0.5; sy = y + h + 4; ex = Math.max(m, Math.min(cx + wob(10), vw - m)); ey = cy - ry - 4; }
    else { sx = x + w * 0.5; sy = y - 4; ex = cx + wob(10); ey = cy + ry + 4; }
    const [shaft, head] = arrow(sx, sy, ex, ey);
    ink.innerHTML = stroke(loop(cx, cy, rx, ry), 3, 0.05, 'wn-loop') + stroke(loop(cx + 1.5, cy - 1, rx + 2, ry + 1.5), 1.6, 0.25, 'wn-loop wn-faint')
      + stroke(shaft, 3.2, 0.55) + stroke(head, 3.2, 0.95);
    // Never left undrawn on a paused page (one iOS counts as hidden).
    setTimeout(() => { try { ink.querySelectorAll('path').forEach(p => p.getAnimations().forEach(an => an.finish())); } catch {} }, 1600);
  }
  box.addEventListener('click', (e) => {
    if (e.target.closest('.wn-skip')) { finish(); return; }
    if (e.target.closest('.wn-next') || e.target === box || e.target === ring) {
      if (i < tour.steps.length - 1) { i++; place(); } else finish();
    }
  });
  addEventListener('resize', place);
  place();
  requestAnimationFrame(() => box.classList.add('is-in'));
}
