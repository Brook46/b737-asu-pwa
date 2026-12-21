// The roster's pickup time (Israel time, from the calendar slip) and an
// alarm a set time before it.
//
// iOS gives a web app no way to set an alarm or even to open the Clock app
// (clock-alarm:// fails from Safari, v422). The one way is a Shortcut the
// pilot makes once — one action, Create Alarm, time = Shortcut Input — that
// the app runs with the alarm time as HH:MM in the device's own time. A
// Clock alarm is a time of day, so it's offered within the 24 h before.
// The first tap shows how to make it (app.js), then it's one tap.

const K = 'fc.alarm';
const DEF = { before: 45, shortcut: 'Flight Card Alarm', ready: false };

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
  if (!Number.isFinite(t) || t <= now) return null;
  if (t - now > 24 * 3600e3) return null;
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

// A clean alarm-clock icon (stroke, currentColor).
export const ALARM_ICON = '<svg class="al-ic" viewBox="0 0 24 24" width="15" height="15" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="13" r="7.5"/><path d="M12 9.5V13l2.4 1.6"/><path d="M4.5 4.8 2.8 6.5M19.5 4.8l1.7 1.7"/></svg>';

// Alarms the pilot has set, by pickup: { [pickupMs]: alarmMs }. The app
// can't read the Clock app, so "set" means the Shortcut was run from here.
const KS = 'fc.alarm.set';
export function alarmSet(pickup) {
  try { const m = JSON.parse(localStorage.getItem(KS) || '{}') || {}; return Number(m[pickup]) || 0; } catch { return 0; }
}
export function markAlarm(pickup, at) {
  try {
    const m = JSON.parse(localStorage.getItem(KS) || '{}') || {}, now = Date.now();
    for (const k of Object.keys(m)) if (+k < now - 86400e3) delete m[k];   // old pickups go
    m[pickup] = at;
    localStorage.setItem(KS, JSON.stringify(m));
  } catch {}
}
// The alarm time to set (a label, not a button): iOS gives a web app no
// way to set an alarm or open the Clock app (clock-alarm:// failed on the
// iPad, v422), and the pilot doesn't want a Shortcut (v423) — so the time
// is shown and the pilot sets it in Clock.
export function alarmBtn(pickup, cls = '', now = Date.now(), a = getAlarm()) {
  if (!(pickup > now)) return '';
  const t = alarmAt(pickup, a.before);
  if (t <= now) return '';
  return `<span class="al-btn${cls ? ' ' + cls : ''}" title="Alarm ${a.before} min before the pickup">${ALARM_ICON}<span>${devHm(t)}</span></span>`;
}
