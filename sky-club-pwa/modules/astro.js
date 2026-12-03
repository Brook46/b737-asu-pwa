// astro.js — thin wrapper over the vendored astronomy-engine (see vendor/astronomy-engine.js).
// Everything here returns azimuth (0-360°, clockwise from true north) and altitude
// (-90..+90°, degrees above the horizon) so sky.js only ever deals in compass bearings.

import {
  Body, Observer, Equator, Horizon, EclipticLongitude, MoonPhase, Libration,
  SearchMoonQuarter, NextMoonQuarter, SearchLunarEclipse, SearchLocalSolarEclipse,
  Rotation_EQJ_HOR, Illumination, HelioVector, GeoMoon, SiderealTime, DefineStar, SearchRiseSet, SearchMoonPhase, GeoVector,
} from '../vendor/astronomy-engine.js?v=32';

const PLANET_BODIES = ['Sun', 'Moon', 'Mercury', 'Venus', 'Mars', 'Jupiter', 'Saturn', 'Uranus', 'Neptune'];
const ORBIT_BODIES = ['Mercury', 'Venus', 'Earth', 'Mars', 'Jupiter', 'Saturn', 'Uranus', 'Neptune'];

/**
 * Real heliocentric ecliptic longitude (0-360°, prograde) for each orrery planet
 * on this date — where it actually is around the Sun right now (or on any chosen
 * date), independent of Earth's own position. Drives the Explore screen's orrery.
 */
export function planetLongitudes(date) {
  return ORBIT_BODIES.map((name) => ({ id: name.toLowerCase(), lon: EclipticLongitude(Body[name], date) }));
}

/**
 * The Moon's phase as an angle: 0=new, 90=first quarter, 180=full, 270=last
 * quarter — the difference in ecliptic longitude between Sun and Moon as seen
 * from Earth. Drives the Moon phase graphic (modules/moonphase.js).
 */
export function moonPhase(date) {
  return MoonPhase(date);
}

/**
 * The Moon's REAL centre-to-centre distance right now, in km. It swings between
 * roughly 356,500 and 406,700 km over a month, so this is a genuinely changing
 * number rather than the textbook 384,400 average.
 */
export function moonDistanceKm(date) {
  return Libration(date).dist_km;
}

// ---- The real sky, as vectors ----
//
// Sky mode projects everything through a camera (see sensors.js::readView), so
// what it needs is a direction vector per object, not an azimuth/altitude pair.
// Stars, constellation figures and the Milky Way are fixed in the J2000
// equatorial frame (EQJ), so they are turned into unit vectors ONCE; the only
// thing that changes with time and place is a single EQJ → local-horizon
// rotation, which also carries precession and nutation. That replaced ~460
// Horizon() calls per refresh — and a real bug: the old Milky Way passed right
// ascension in DEGREES to Horizon(), which expects HOURS, so the band was drawn
// in an entirely different part of the sky from the real one.

const DEG = Math.PI / 180;

/**
 * When a body or star rises and sets, for this observer, during the local calendar
 * day that contains `date`. `target` is { body: 'Moon' } (or Sun, Venus…) or a star's
 * J2000 position { ra: hours, dec: degrees }. The engine allows for refraction and
 * for the Sun's and Moon's size (it is the top edge that counts).
 * Returns { rise, set } as Dates, each with a `next` flag when that event falls
 * on the next day instead (the Moon often has no rise or no set on a given day),
 * or { state: 'always' | 'never' } when it neither rises nor sets that day.
 */
export function riseSetToday(target, date, lat, lon) {
  const observer = new Observer(lat, lon, 0);
  let body;
  if (target.body) body = Body[target.body];
  else { DefineStar(Body.Star1, target.ra, target.dec, 1000); body = Body.Star1; }
  const dayStart = new Date(date); dayStart.setHours(0, 0, 0, 0);
  const dayEnd = dayStart.getTime() + 86400000;
  const find = (dir) => {
    const a = SearchRiseSet(body, observer, dir, dayStart, 1);
    if (a && a.date.getTime() < dayEnd) return { date: a.date, next: false };
    const b = SearchRiseSet(body, observer, dir, new Date(dayEnd), 1);
    return b ? { date: b.date, next: true } : null;
  };
  const rise = find(1), set = find(-1);
  if (!rise && !set) {
    const eq = Equator(body, date, observer, true, true);
    const alt = Horizon(date, observer, eq.ra, eq.dec, 'normal').altitude;
    return { state: alt > 0 ? 'always' : 'never' };
  }
  return { rise, set };
}

/** The Moon's libration (the nod and wobble of the face we see) and distance. */
export function moonLibration(date) {
  const l = Libration(date);
  return { elat: l.elat, elon: l.elon, distanceKm: l.dist_km };
}

/** The next moment after `from` when the Moon reaches a phase angle (0 new, 180 full). */
export function nextMoonPhaseTime(angle, from) {
  const t = SearchMoonPhase(angle, from, 40);
  return t ? t.date : null;
}

// Where each planet's north pole points (RA/Dec, J2000) and where its prime
// meridian is: W = w0 + rate × days since J2000 (IAU rotation models, main terms).
const SPIN = {
  Mercury: { ra: 281.01, dec: 61.41, w0: 329.5988, rate: 6.1385108 },
  Venus: { ra: 272.76, dec: 67.16, w0: 160.20, rate: -1.4813688 },
  Mars: { ra: 317.681, dec: 52.887, w0: 176.630, rate: 350.89198226 },
  Jupiter: { ra: 268.057, dec: 64.495, w0: 284.95, rate: 870.536 },
  Saturn: { ra: 40.589, dec: 83.537, w0: 38.90, rate: 810.7939024 },
  Uranus: { ra: 257.311, dec: -15.175, w0: 203.81, rate: -501.1600928 },
  Neptune: { ra: 299.36, dec: 43.46, w0: 249.978, rate: 541.1397757 },
};
const unit = (v) => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };

/** A planet as seen from Earth: directions (EQJ unit vectors), distances, brightness. */
export function planetFromEarth(name, date) {
  const p = GeoVector(Body[name], date, true), s = GeoVector(Body.Sun, date, true);
  const toSun = [s.x - p.x, s.y - p.y, s.z - p.z];
  const light = Illumination(Body[name], date);
  return {
    toViewer: unit([-p.x, -p.y, -p.z]), toSun: unit(toSun),
    au: Math.hypot(p.x, p.y, p.z), sunAu: Math.hypot(...toSun),
    lit: light.phase_fraction, mag: light.mag,
  };
}

/** A planet's pole and the direction of its prime meridian on this date (EQJ). */
export function planetAxes(name, date) {
  const m = SPIN[name];
  const pole = raDecToVec(m.ra, m.dec);
  const node = raDecToVec(m.ra + 90, 0);
  const W = (m.w0 + m.rate * ((date.getTime() - Date.UTC(2000, 0, 1, 12)) / 86400000)) * DEG;
  const east = [pole[1] * node[2] - pole[2] * node[1], pole[2] * node[0] - pole[0] * node[2], pole[0] * node[1] - pole[1] * node[0]];
  return { pole, prime: unit([0, 1, 2].map((i) => Math.cos(W) * node[i] + Math.sin(W) * east[i])) };
}

/** Earth seen from straight above a place: which way is you, the Sun and Greenwich (EQJ). */
export function earthFromAbove(date, lat, lon) {
  const theta = SiderealTime(date) * 15;
  const s = GeoVector(Body.Sun, date, true);
  return {
    toViewer: raDecToVec(theta + lon, lat), toSun: unit([s.x, s.y, s.z]),
    pole: [0, 0, 1], prime: raDecToVec(theta, 0), sunAu: Math.hypot(s.x, s.y, s.z),
  };
}

/** The next day (within ~2.3 years) on which a planet is closest to Earth. */
export function nextClosestApproach(name, from) {
  const dist = (t) => { const v = GeoVector(Body[name], new Date(t), true); return Math.hypot(v.x, v.y, v.z); };
  const step = 4 * 86400000;
  let a = dist(from.getTime()), b = dist(from.getTime() + step);
  for (let t = from.getTime() + step; t < from.getTime() + 850 * 86400000; t += step) {
    const c = dist(t + step);
    if (b < a && b <= c) {
      let best = t, bd = b;
      for (let u = t - step; u <= t + step; u += 86400000) { const d = dist(u); if (d < bd) { bd = d; best = u; } }
      return { date: new Date(best), au: bd };
    }
    a = b; b = c;
  }
  return null;
}

/** Unit vector in EQJ for an RA/Dec in degrees. */
export function raDecToVec(raDeg, decDeg) {
  const ra = raDeg * DEG, dec = decDeg * DEG;
  return [Math.cos(dec) * Math.cos(ra), Math.cos(dec) * Math.sin(ra), Math.sin(dec)];
}

/**
 * 3×3 matrix (rows) taking an EQJ unit vector to local East/North/Up for this
 * observer at this instant. The engine's HOR frame is (north, west, zenith)
 * and RotateVector computes HOR = rotᵀ · v, hence the column picks below.
 */
export function eqjToEnu(date, lat, lon) {
  const r = Rotation_EQJ_HOR(date, new Observer(lat, lon, 0)).rot;
  return [
    [-r[0][1], -r[1][1], -r[2][1]], // east  = −west
    [r[0][0], r[1][0], r[2][0]],    // north
    [r[0][2], r[1][2], r[2][2]],    // up
  ];
}

// IAU J2000 equatorial → galactic, for sampling the Milky Way brightness map.
export const EQJ_TO_GAL = [
  [-0.0548755604, -0.8734370902, -0.4838350155],
  [0.4941094279, -0.4448296300, 0.7469822445],
  [-0.8676661490, -0.1980763734, 0.4559837762],
];

function enuFromAzAlt(az, alt) {
  const a = az * DEG, h = alt * DEG;
  return [Math.sin(a) * Math.cos(h), Math.cos(a) * Math.cos(h), Math.sin(h)];
}

/**
 * The Sun, Moon and planets for this observer right now: az/alt WITH
 * atmospheric refraction (a setting Sun really does sit ~0.5° higher than
 * geometry says), the same as an ENU vector, and real apparent magnitude —
 * Venus at −4.5 and Neptune at +7.8 should not be drawn the same.
 */
export function skyBodies(date, lat, lon) {
  const observer = new Observer(lat, lon, 0);
  return PLANET_BODIES.map((name) => {
    const eq = Equator(Body[name], date, observer, true, true);
    const hor = Horizon(date, observer, eq.ra, eq.dec, 'normal');
    let mag = null;
    try { mag = Illumination(Body[name], date).mag; } catch {}
    return {
      id: name.toLowerCase(), name, az: hor.azimuth, alt: hor.altitude,
      enu: enuFromAzAlt(hor.azimuth, hor.altitude), mag,
    };
  });
}


// ---- The solar system in 3-D, for the Explore orrery ----
//
// Heliocentric positions in the J2000 ECLIPTIC frame (x toward the March
// equinox, z toward ecliptic north), in AU. These are the real positions —
// real eccentric ellipses with the Sun at a focus, real orbital tilts — so the
// orrery can draw true orbit shapes rather than circles.

const OBLIQUITY = 23.4392911 * DEG;
const COS_OBL = Math.cos(OBLIQUITY), SIN_OBL = Math.sin(OBLIQUITY);
function eqjToEcl(v) {
  return [v.x, v.y * COS_OBL + v.z * SIN_OBL, -v.y * SIN_OBL + v.z * COS_OBL];
}
/** Converts an EQJ unit vector ([x,y,z]) to the ecliptic frame. */
export function eqjVecToEcl(v) {
  return eqjToEcl({ x: v[0], y: v[1], z: v[2] });
}

/** Heliocentric ecliptic position of a planet, in AU. `name` is e.g. 'Mars'. */
export function helioEcliptic(name, date) {
  return eqjToEcl(HelioVector(Body[name], date));
}

/** The Moon's geocentric ecliptic position, in AU. */
export function moonEcliptic(date) {
  return eqjToEcl(GeoMoon(date));
}

/** The Sun's declination (its height north or south of the celestial equator), in degrees. */
export function sunDeclinationDeg(date) {
  return Equator(Body.Sun, date, new Observer(0, 0, 0), true, true).dec;
}

/** Greenwich sidereal time in hours: where the Greenwich meridian points, in RA. */
export function siderealHours(date) {
  return SiderealTime(date);
}

/** The Moon's real geocentric orbit: n ecliptic AU vectors over one sidereal month. */
export function moonOrbitSamples(date, n = 120) {
  const pts = [];
  const t0 = date.getTime();
  for (let k = 0; k < n; k++) pts.push(moonEcliptic(new Date(t0 + (k / n) * 27.321661 * 86400000)));
  return pts;
}

/** One full real orbit, sampled from the ephemeris itself (n points). */
export function orbitPath(name, periodDays, date, n = 180) {
  const pts = [];
  const t0 = date.getTime();
  for (let k = 0; k < n; k++) pts.push(helioEcliptic(name, new Date(t0 + (k / n) * periodDays * 86400000)));
  return pts;
}

// ---- Special-date events (real searches via the vendored engine, not fabricated) ----

/** The next real Full Moon after `fromDate`. SearchMoonQuarter finds whichever
 * quarter is next (new/first/full/third); loop forward to the one that's full. */
export function nextFullMoon(fromDate) {
  let mq = SearchMoonQuarter(fromDate);
  for (let i = 0; mq.quarter !== 2 && i < 4; i++) mq = NextMoonQuarter(mq);
  return mq.time.date;
}

/** The next lunar eclipse of any kind, with whether the Moon is actually above
 * this observer's horizon at its peak (lunar eclipses are visible from the
 * whole night side of Earth, not everywhere). */
export function nextLunarEclipse(fromDate, lat, lon) {
  const info = SearchLunarEclipse(fromDate);
  const observer = new Observer(lat, lon, 0);
  const eq = Equator(Body.Moon, info.peak, observer, true, true);
  const alt = Horizon(info.peak, observer, eq.ra, eq.dec, 'normal').altitude;
  return { date: info.peak.date, kind: info.kind, visible: alt > 0 };
}

/** The next solar eclipse local to this observer (the search itself is
 * location-aware, unlike the lunar one above). */
export function nextSolarEclipse(fromDate, lat, lon) {
  const observer = new Observer(lat, lon, 0);
  const info = SearchLocalSolarEclipse(fromDate, observer);
  return { date: info.peak.time.date, kind: info.kind, visible: info.peak.altitude > 0 };
}

const CONJUNCTION_BODIES = ['Moon', 'Mercury', 'Venus', 'Mars', 'Jupiter', 'Saturn'];
const NOTABLE_SEP_DEG = 5; // "close together" — real astronomers call ~5° or less a conjunction worth noting

function angularSepDeg(raHoursA, decA, raHoursB, decB) {
  const ra1 = raHoursA * 15 * DEG, ra2 = raHoursB * 15 * DEG;
  const d1 = decA * DEG, d2 = decB * DEG;
  const cosSep = Math.sin(d1) * Math.sin(d2) + Math.cos(d1) * Math.cos(d2) * Math.cos(ra1 - ra2);
  return Math.acos(Math.max(-1, Math.min(1, cosSep))) / DEG;
}

/** Scans real positions day-by-day over the next `days` for the closest two
 * naked-eye bodies get to each other — an actual conjunction, computed from
 * real RA/Dec, not a fabricated "fun fact". Returns null if nothing in that
 * window gets closer than NOTABLE_SEP_DEG. */
export function nextConjunction(fromDate, lat, lon, days = 45) {
  const observer = new Observer(lat, lon, 0);
  let best = null;
  for (let d = 0; d <= days; d++) {
    const date = new Date(fromDate.getTime() + d * 86400000);
    const positions = CONJUNCTION_BODIES.map((name) => ({ name, ...Equator(Body[name], date, observer, true, true) }));
    for (let i = 0; i < positions.length; i++) {
      for (let j = i + 1; j < positions.length; j++) {
        const sepDeg = angularSepDeg(positions[i].ra, positions[i].dec, positions[j].ra, positions[j].dec);
        if (!best || sepDeg < best.sepDeg) best = { a: positions[i].name, b: positions[j].name, sepDeg, date };
      }
    }
  }
  return best && best.sepDeg <= NOTABLE_SEP_DEG ? best : null;
}
