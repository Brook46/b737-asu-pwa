// The roster's pickup time (Israel time, from the calendar slip) and an
// alarm a set time before it.
//
// A web app can't set the iPad's alarm itself, so the alarm goes through a
// one-action Shortcut the pilot makes once ("Flight Card Alarm": Create
// Alarm, time = Shortcut Input). The app hands it the alarm time as HH:MM in
// the device's own time, which is what the Clock app uses — so it's right
// wherever the iPad is. A Clock alarm is a time of day, so the button only
// offers it within the 24 h before.

const K = 'fc.alarm';
const DEF = { before: 60, shortcut: 'Flight Card Alarm' };

export function getAlarm() {
  try { return { ...DEF, ...(JSON.parse(localStorage.getItem(K) || '{}') || {}) }; } catch { return { ...DEF }; }
}
export function setAlarm(o) {
  try { localStorage.setItem(K, JSON.stringify({ ...getAlarm(), ...o })); } catch {}
}

// Israel time "03:35", as the roster writes it.
const LT = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Jerusalem', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
export const lt = (t) => LT.format(new Date(t));
// The device's own time "02:35", as the Clock app will ring.
const pad = (n) => String(n).padStart(2, '0');
export const devHm = (t) => { const d = new Date(t); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };

export function alarmAt(pickup, before = getAlarm().before) {
  return Number(pickup) - Math.max(0, Number(before) || 0) * 60000;
}
// The Shortcuts link, or null when the alarm time has passed or is more
// than 24 h away (a Clock alarm would ring a day early).
export function alarmLink(pickup, now = Date.now(), a = getAlarm()) {
  const t = alarmAt(pickup, a.before);
  if (!Number.isFinite(t) || t <= now || t - now > 24 * 3600e3) return null;
  return 'shortcuts://run-shortcut?name=' + encodeURIComponent(String(a.shortcut || DEF.shortcut).trim())
    + '&input=text&text=' + encodeURIComponent(devHm(t));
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
