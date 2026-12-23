// spoof.js — FIRs with known GPS spoofing / jamming. The list is the pilot's
// own (Settings → Spoofing FIRs); the app only says when you're inside one,
// when the next one starts and when you're out.
//
// A spoofed iPad can show itself hundreds of miles away, so GPS alone can't
// answer "am I inside?". A position too far from the route isn't used: then
// it goes by the time since take-off along the route, and says so.
const KEY = 'fc.spoofFirs';
// Offered as buttons in Settings, none switched on. A starting point from
// years of public reports, not a current warning list.
export const SUGGESTED = ['LLLL', 'LCCC', 'LTAA', 'LTBB', 'OLBB', 'OSTT', 'OJAC', 'HECC', 'ORBB', 'OIIX', 'LRBB', 'LBSR', 'UKFV', 'UUWV', 'EETT', 'EVRR', 'EYVL'];
export const NAMES = { LLLL: 'Tel Aviv', LCCC: 'Nicosia', LTAA: 'Ankara', LTBB: 'Istanbul', LLPT: 'Tel Aviv', LLSC: 'Tel Aviv', OLBB: 'Beirut', OSTT: 'Damascus', OJAC: 'Amman', HECC: 'Cairo', ORBB: 'Baghdad', OIIX: 'Tehran', LRBB: 'Bucharest', LBSR: 'Sofia', UKFV: 'Simferopol', UUWV: 'Moscow', EETT: 'Tallinn', EVRR: 'Riga', EYVL: 'Vilnius', LGGG: 'Athens' };
export function getList() {
  try { const l = JSON.parse(localStorage.getItem(KEY) || '[]'); return Array.isArray(l) ? l.filter(x => /^[A-Z]{4}$/.test(x)) : []; } catch { return []; }
}
// What to match on the map: Tel Aviv FIR is drawn there as its sectors.
const PARTS = { LLLL: ['LLLL', 'LLPT', 'LLSC'] };
export function active() { return getList().flatMap(id => PARTS[id] || [id]); }
export function setList(l) {
  try { localStorage.setItem(KEY, JSON.stringify([...new Set(l)].sort())); } catch {}
}
export const JUST_OUT_MIN = 10;

// The stretches of the route inside listed FIRs, neighbours joined.
// segs = cpdlc.js firsAlong(): [{ id, from, to }].
export function runsOf(segs, list) {
  const on = new Set(list), out = [];
  for (const s of segs || []) {
    if (!on.has(s.id)) continue;
    const last = out[out.length - 1];
    if (last && s.from - last.to < 1) { last.to = s.to; last.ids.push(s.id); }
    else out.push({ from: s.from, to: s.to, ids: [s.id] });
  }
  return out;
}
// Where we are along the route: GPS when it's believable, else by time.
//   gps: { s, off } nm along / off the route, or null; offMax: how far off
//   is still believable. timeS: nm along by the clock.
export function whereAlong({ gps, timeS, offMax = 40 }) {
  if (gps && gps.off <= offMax) return { s: gps.s, by: 'gps' };
  return { s: timeS, by: 'time', doubt: !!gps };
}
// → null | { state: 'in' | 'ahead' | 'out', id, nm, min, by }. `gs` in knots.
export function status({ runs, s, by = 'gps', doubt = false, gs = 430, hereId = '', list = [] }) {
  const v = gs > 150 ? gs : 430, min = (nm) => nm / v * 60;
  const cur = runs.find(r => s >= r.from && s < r.to);
  // GPS says which FIR, whatever the route's outline says.
  const inside = by === 'gps' && hereId ? list.includes(hereId) : !!cur;
  if (inside) return { state: 'in', id: (by === 'gps' && hereId) || curId(cur, s), nm: cur ? cur.to - s : null, min: cur ? min(cur.to - s) : null, by, doubt };
  const past = runs.filter(r => r.to <= s).at(-1), next = runs.find(r => r.from > s);
  if (past && min(s - past.to) <= JUST_OUT_MIN) return { state: 'out', id: past.ids.at(-1), nm: s - past.to, min: min(s - past.to), by, doubt, next: next ? next.ids[0] : '' };
  if (next) return { state: 'ahead', id: next.ids[0], nm: next.from - s, min: min(next.from - s), by, doubt };
  return null;
}
function curId(r, s) {
  if (!r) return '';
  return r.ids.length === 1 ? r.ids[0] : r.ids.join(' / ');
}
export function words(st) {
  if (!st) return '';
  const t = st.min != null ? `≈${Math.max(1, Math.round(st.min))}′` : '';
  const id = `${st.id}${NAMES[st.id] ? ` ${NAMES[st.id]}` : ''}`;
  if (st.state === 'in') return `Inside spoofing FIR · ${id}${t ? ` · out in ${t}` : ''}`;
  if (st.state === 'out') return `Outside spoofing FIR · left ${id}${st.next ? ` · next ${st.next}` : ''}`;
  return `Spoofing FIR ${id} in ${t}`;
}
