// ride-trip.js — a flight's two rides: home → El Al before it, Terminal 3 →
// home after it. Pure (tests): the rides themselves live with their drivers
// (fc.ride.drivers, modules/ride.js), each with the time it was first seen,
// so an old flight finds its rides by time, with nothing extra stored.

const H = 3600000;
const HOME = new Set(['TLV', 'LLBG']);
const home = (c) => HOME.has(String(c || '').toUpperCase());

// Legs in time order (ftl.legTimes) → trips from home and back, layovers
// included: a new one starts at home after 6 h on the ground, or where the
// chain breaks (a leg missing from the logbook).
export function tripsOf(times) {
  const out = [];
  let cur = null;
  for (const t of times || []) {
    const p = cur && cur[cur.length - 1];
    const gap = p ? t.std - p.end : 0;
    if (!p || (gap >= 6 * H && (home(p.leg.arr) || p.leg.arr !== t.leg.dep)) || gap > 14 * 24 * H) out.push(cur = [t]);
    else cur.push(t);
  }
  return out.map((legs) => ({ legs, start: legs[0].std, end: legs[legs.length - 1].end,
    out: home(legs[0].leg.dep), back: home(legs[legs.length - 1].leg.arr) }));
}
export function tripIndex(trips, key, keyOf) {
  return trips.findIndex(t => t.legs.some(l => keyOf(l.leg) === key));
}

// The rides of trip i: { t3: [...], home: [...] }, oldest first. Up to 6 h
// before the first departure and 6 h after the last landing, never past the
// middle of a shorter stay at home.
export function tripRides(rides, trips, i) {
  const t = trips[i], out = { t3: [], home: [] };
  if (!t) return out;
  const a = Math.max(t.start - 6 * H, trips[i - 1] ? (trips[i - 1].end + t.start) / 2 : 0);
  const b = Math.min(t.end + 6 * H, trips[i + 1] ? (t.end + trips[i + 1].start) / 2 : Infinity);
  for (const x of (rides || []).slice().sort((p, q) => p.r.at - q.r.at)) {
    const at = x.r.at;
    if (at < a || at > b) continue;
    const side = at < t.start + H / 2 ? 't3' : at > t.end - 2 * H ? 'home' : x.r.dir === 'home' ? 'home' : 't3';
    out[side].push(x);
  }
  return out;
}
// Where a ride added by hand is put in time, so it is found the same way.
export const slotTime = (trip, side) => side === 't3' ? trip.start - 2 * H : trip.end + H / 2;

export function ridesFrom(drivers) {
  const out = [];
  for (const [key, p] of Object.entries(drivers || {})) for (const r of p.rides || []) out.push({ key, p, r });
  return out;
}
// Everything a driver can be found by.
export const driverText = (p, r = {}) => [p.nick, p.name, r.name, p.phone, String(p.phone || '').replace(/\D/g, ''),
  p.no && `car ${p.no}`, r.no && `car ${r.no}`, p.plate, r.plate, String(p.plate || '').replace(/\D/g, ''), p.car]
  .filter(Boolean).join(' ').toLowerCase();
export const matches = (text, q) => String(q || '').trim().toLowerCase().split(/\s+/).filter(Boolean).every(w => text.includes(w));
