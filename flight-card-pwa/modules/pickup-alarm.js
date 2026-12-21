// The pickup before a duty.
//  · At home: the roster's pickup (Israel time, from the calendar slip).
//  · After a layover the roster has none, so the pilot sets how long before
//    the STD the hotel pickup is; it's kept per airport as the default for
//    the next time there (e.g. BER: 2:00 before).
// (The alarm next to it was dropped in v425: iOS gives a web app no way to
// set an alarm or open Clock.)

const KL = 'fc.pickup.lead';   // { BER: 120, … } minutes before STD

// Israel time "03:35", as the roster writes it.
const LT = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Jerusalem', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
export const lt = (t) => LT.format(new Date(t));
export const zt = (t) => new Date(t).toISOString().slice(11, 16);
export const hmDur = (m) => `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`;

function leads() { try { return JSON.parse(localStorage.getItem(KL) || '{}') || {}; } catch { return {}; } }
export function leadFor(apt) { const v = Number(leads()[String(apt || '').toUpperCase()]); return v > 0 ? v : 0; }
export function setLead(apt, min) {
  const m = leads(), k = String(apt || '').toUpperCase();
  if (!k) return;
  if (min > 0) m[k] = Math.round(min); else delete m[k];
  try { localStorage.setItem(KL, JSON.stringify(m)); } catch {}
}

// The next pickup in the legs: to work (first leg's "Pickup") or home (last
// leg's "Pickup home"), up to 30 min after it.
export function nextPickup(legs, now = Date.now()) {
  let best = null;
  for (const l of legs || []) {
    for (const [k, kind] of [['pickup', 'work'], ['pickup_home', 'home']]) {
      const t = Number(l && l[k]);
      if (!t || t < now - 30 * 60000) continue;
      if (!best || t < best.at) best = { at: t, kind, taxi: !!l[k + '_taxi'] };
    }
  }
  return best;
}
