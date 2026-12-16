// week.js — the app's one main answer: which day is best for XC this week,
// when to launch, and from where.
//
// For every forecast day, over the area on the map:
//   where — rank the takeoffs (wind on the launch + thermals at it); fall back
//           to the strongest grid cells if the area has no known takeoffs
//   when  — the soarable hours at that launch; launch an hour after it switches on
//   how far — build the downwind route from there (same model as "Where to fly")
// Days are then scored for XC: distance first, but a day you can't launch
// (wind off the back, too strong) never wins on paper distance.
//
// Pure computation over the loaded weather grid — no network here.

import { sampleLand as sampleAt, gridReady, bestCells } from './grid.js?v=29';
import { rankSitesForDay, facingWeight } from './takeoffs.js?v=29';
import { recommendRoute, xcScore5, bearingLabel } from './recommend.js?v=29';

const HOURS = [8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19];
const MAX_LAUNCH_WIND = 28;   // km/h — above this a paraglider launch isn't sensible

/** Flyable hours at a launch: usable climb (≥ 0.5 m/s) AND launchable wind. */
function soarableHours(lat, lon, dayKey) {
  return HOURS.filter((h) => {
    const wx = sampleAt(lat, lon, dayKey, h);
    return wx && wx.climb >= 0.5 && (wx.wind ?? 0) <= MAX_LAUNCH_WIND;
  });
}

/** Longest run of consecutive hours (a window, not scattered blips). */
function longestRun(hours) {
  let best = [], cur = [];
  for (const h of hours) {
    if (cur.length && h !== cur[cur.length - 1] + 1) cur = [];
    cur.push(h);
    if (cur.length > best.length) best = cur.slice();
  }
  return best;
}

const CALM = 6;   // km/h — below this the wind direction doesn't decide the launch

/** Can you launch here at this hour — is the wind coming onto the slope? */
function launchable(start, dayKey, h) {
  if (!start.dirs) return true;                      // grid spot: no slope known (labelled as such)
  const wx = sampleAt(start.lat, start.lon, dayKey, h);
  if (!wx) return false;
  if ((wx.wind ?? 0) < CALM) return true;
  return facingWeight(start.dirs, wx.windDir ?? 0) >= 0.6;
}

/** Plan one day from one launch candidate. */
function planFrom(start, dayKey, keepIn) {
  const window = longestRun(soarableHours(start.lat, start.lon, dayKey));
  if (!window.length) return null;
  // Launch once it has switched on (an hour in), unless the window is short —
  // and only at an hour when the wind is on the launch, never off the back.
  const prefer = window.length >= 4 ? window.slice(1).concat(window[0]) : window;
  const launchHour = prefer.find((h) => launchable(start, dayKey, h));
  if (launchHour == null) return null;
  const lw = sampleAt(start.lat, start.lon, dayKey, launchHour);
  const route = recommendRoute(start, dayKey, window.filter((h) => h >= launchHour), { keepIn });
  let peakClimb = 0, top = 0, wind = 0, windDir = null;
  for (const h of window) {
    const wx = sampleAt(start.lat, start.lon, dayKey, h);
    if (!wx) continue;
    if (wx.climb > peakClimb) { peakClimb = wx.climb; windDir = wx.windDir; wind = wx.wind; }
    top = Math.max(top, wx.top || 0);
  }
  const km = route ? Math.round(xcScore5(route.path) / 5) * 5 : 0;
  return {
    window: [window[0], window[window.length - 1] + 1],
    launchHour, route, km,
    heading: route ? bearingLabel(route.bearing) : null,
    peakClimb, top, wind, windDir,
    launchWind: lw ? lw.wind : null, launchWindDir: lw ? lw.windDir : null,
  };
}

/**
 * Plan the whole week for the area.
 * @param sites  takeoffs in view (may be [])
 * @param days   [{dayKey, date}]
 * @returns [{dayKey, date, score, label, launch:{name,lat,lon,link?}, alternatives,
 *            window:[from,to], launchHour, km, heading, peakClimb, top, wind, route}]
 */
export function planWeek(sites, days, inside = null, keepIn = null) {
  if (!gridReady()) return [];
  const here = inside ? sites.filter((s) => inside(s.lat, s.lon)) : sites;
  return days.map((day) => planDay(here, day, inside, keepIn));
}

function planDay(sites, day, inside, keepIn) {
  const { dayKey, date } = day;
  let candidates;
  if (sites.length) {
    // Top launches for the day (wind on + working); plan from the best few and
    // keep whichever actually goes furthest.
    const ranked = rankSitesForDay(sites, dayKey).filter((r) => r.score >= 35);
    candidates = ranked.slice(0, 4).map((r) => ({
      name: r.site.name, lat: r.site.lat, lon: r.site.lon, link: r.site.link,
      dirs: r.site.dirs, launchScore: r.score, reason: r.reason, real: true,
    }));
  } else {
    candidates = bestCells(dayKey, 3, inside).map((c) => ({
      name: null, lat: c.lat, lon: c.lon, launchScore: 60, real: false,
    }));
  }

  let best = null;
  const alts = [];
  for (const c of candidates) {
    const plan = planFrom(c, dayKey, keepIn);
    if (!plan) continue;
    const entry = { launch: c, ...plan };
    alts.push(entry);
    if (!best || plan.km > best.km) best = entry;
  }
  alts.sort((a, b) => b.km - a.km);

  if (!best) {
    // No XC — still show the day's air at the best spot, so the pilot sees why.
    const c = bestCells(dayKey, 1, inside)[0] || (sites[0] ? { lat: sites[0].lat, lon: sites[0].lon } : null);
    return { dayKey, date, score: 0, label: 'No XC', launch: null, alternatives: [], km: 0,
      spot: c ? { lat: c.lat, lon: c.lon } : null };
  }
  // XC score: distance carries it; launchability and thermal strength keep it
  // honest (a strong tailwind can stretch a route on weak climbs — that's not a
  // good XC day, it's a scary one).
  const launchFactor = Math.min(1, (best.launch.launchScore || 0) / 70);
  const climbFactor = Math.max(0.3, Math.min(1, (best.peakClimb - 0.4) / 1.2));
  const score = Math.round(Math.min(100, best.km * 0.6) * (0.5 + 0.5 * launchFactor) * climbFactor);
  const label = score >= 45 ? 'Great' : score >= 28 ? 'Good' : score >= 12 ? 'Possible' : 'Weak';
  return { dayKey, date, score, label, ...best, alternatives: alts.slice(1, 3) };
}

/**
 * The day hour by hour at one place, 08–19 — the strip on the week rows and
 * the day view: climb, working top, cloud base, cloud, wind.
 */
export function dayHours(lat, lon, dayKey) {
  return HOURS.map((h) => {
    const wx = sampleAt(lat, lon, dayKey, h);
    return wx ? { h, climb: wx.climb || 0, top: wx.top, thermalTop: wx.thermalTop, base: wx.base,
      cloudLow: wx.cloudLow, wind: wx.wind, windDir: wx.windDir, elev: wx.elev } : { h, climb: 0 };
  });
}
export { HOURS };

/** Index of the best XC day (or -1). */
export function bestDayIndex(week) {
  let bi = -1;
  week.forEach((d, i) => { if (d.score > 0 && (bi < 0 || d.score > week[bi].score)) bi = i; });
  return bi;
}
