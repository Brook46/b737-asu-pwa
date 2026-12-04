// whatsnew.js — the first time a new version opens: a quick 1 · 2 · 3 tour
// of what's new. Each step dims the screen, lights up the thing it's about
// and points at it with one line. Shown once per tour (fc.tour.<id>).
//
// Add a release's tour at the top of TOURS; the newest unseen one shows.
// A step whose target isn't on screen shows as a plain card in the middle.

export const TOURS = [
  {
    id: 'apps-1',
    steps: [
      { sel: '.tabbar [data-tb="app:update"]', title: 'Update all',
        text: 'One tap opens all your update apps — FliteDecks side by side, AvioBook, OPT and Content.' },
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

export function show(tour, { onDone } = {}) {
  if (!tour || document.getElementById('wn')) return;
  // Only the steps whose thing is on screen (e.g. no flight strip when it's off).
  const steps = tour.steps.filter(st => !st.sel || targetOf(st.sel));
  if (!steps.length) { markSeen(tour.id); return; }
  tour = { ...tour, steps };
  let i = 0;
  const box = document.createElement('div');
  box.id = 'wn'; box.className = 'wn'; box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true'); box.setAttribute('aria-label', "What's new");
  box.innerHTML = '<div class="wn-ring"></div><div class="wn-card"><i class="wn-arrow"></i><div class="wn-step"></div><h3 class="wn-title"></h3><p class="wn-text"></p><div class="wn-row"><button type="button" class="wn-skip">Skip</button><span class="wn-dots"></span><button type="button" class="wn-next btn primary">Next</button></div></div>';
  document.body.append(box);
  const ring = box.querySelector('.wn-ring'), card = box.querySelector('.wn-card'), arrow = box.querySelector('.wn-arrow');
  const finish = () => { markSeen(tour.id); box.remove(); removeEventListener('resize', place); onDone?.(); };
  function place() {
    const st = tour.steps[i], r = targetOf(st.sel), n = tour.steps.length;
    box.querySelector('.wn-step').textContent = `${i + 1} of ${n}`;
    box.querySelector('.wn-title').textContent = st.title;
    box.querySelector('.wn-text').textContent = st.text;
    box.querySelector('.wn-dots').innerHTML = tour.steps.map((_, k) => `<i class="${k === i ? 'is-on' : ''}"></i>`).join('');
    box.querySelector('.wn-next').textContent = i === n - 1 ? 'Got it' : 'Next';
    box.classList.toggle('no-target', !r);
    const vw = innerWidth, vh = innerHeight, m = 12;
    if (!r) {
      card.style.left = Math.max(m, (vw - card.offsetWidth) / 2) + 'px';
      card.style.top = Math.max(m, (vh - card.offsetHeight) / 2) + 'px';
      return;
    }
    const pad = 6;
    Object.assign(ring.style, { left: r.left - pad + 'px', top: r.top - pad + 'px', width: r.width + pad * 2 + 'px', height: r.height + pad * 2 + 'px' });
    // The card sits on the roomier side of the target (below or above; beside
    // for a tall, thin target such as the flight strip's handle).
    const w = card.offsetWidth, h = card.offsetHeight;
    const thin = r.height > r.width * 2.5;
    let x, y, side;
    if (thin) {
      side = r.left > vw / 2 ? 'left' : 'right';
      x = side === 'left' ? r.left - w - 16 : r.right + 16;
      y = Math.min(Math.max(m, r.top + r.height / 2 - h / 2), vh - h - m);
    } else {
      side = r.top > vh / 2 ? 'above' : 'below';
      y = side === 'above' ? r.top - h - 16 : r.bottom + 16;
      x = Math.min(Math.max(m, r.left + r.width / 2 - w / 2), vw - w - m);
    }
    card.style.left = Math.max(m, Math.min(x, vw - w - m)) + 'px';
    card.style.top = Math.max(m, Math.min(y, vh - h - m)) + 'px';
    card.dataset.side = side;
    // The arrow points from the card at the target's middle.
    const cx = r.left + r.width / 2 - parseFloat(card.style.left), cy = r.top + r.height / 2 - parseFloat(card.style.top);
    arrow.style.left = side === 'above' || side === 'below' ? Math.max(16, Math.min(cx, w - 16)) + 'px' : '';
    arrow.style.top = side === 'left' || side === 'right' ? Math.max(16, Math.min(cy, h - 16)) + 'px' : '';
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
