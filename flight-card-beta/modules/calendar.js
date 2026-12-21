// calendar.js — Google Calendar (secret iCal) → roster pipeline.
//
// Flow on each sync:
//   1. Fetch <WORKER_BASE>/ical?url=<secret iCal URL>
//   2. Walk VEVENT blocks, pull each event's DESCRIPTION text.
//   3. Run that text through parseRoster (already handles the
//      Cockpit / Slip details / Cabin slip format used by
//      ELALOrganizer's calendar events).
//   4. Collect every parsed flight across every VEVENT.
//   5. Hand the array to storage.appendLegs, which dedupes by flight #.
//
// We deliberately do NOT do anything clever with VEVENT timing on the
// PWA side — the description's "Slip details (UTC)" line is the source
// of truth for each leg's dep/arr times.

import { parseIcal } from './ical.js?v=424';
import { parseRoster } from './roster.js?v=424';
import { WORKER_BASE } from './proxy.js?v=424';
import { eventToDuty, mergeRuns, icalToMs } from './duties.js?v=424';
import * as gapi from './gcal-api.js?v=424';

const URL_STORAGE_KEY        = 'fc.gcal.url';
const LAST_SYNC_STORAGE_KEY  = 'fc.gcal.lastSyncAt';

// Public API --------------------------------------------------------------

export function getCalendarUrl() {
  try { return localStorage.getItem(URL_STORAGE_KEY) || ''; }
  catch { return ''; }
}
export function setCalendarUrl(url) {
  try { localStorage.setItem(URL_STORAGE_KEY, String(url || '').trim()); }
  catch {}
}
// (The old "Logbook calendar (write)" URL field is gone — replaced by the
// hosted-.ics auto-push in modules/logbook-push.js. Its legacy localStorage
// key is cleaned up by logbook-push init().)
export function getLastSyncAt() {
  try {
    const v = localStorage.getItem(LAST_SYNC_STORAGE_KEY);
    return v ? parseInt(v, 10) : 0;
  } catch { return 0; }
}
export function isConfigured() {
  return gapi.isLinked() || (!!WORKER_BASE && !!getCalendarUrl());
}
// Which way the roster comes in: Google directly (signed in, calendar
// chosen) or the secret iCal address through the worker.
export function viaGoogle() { return gapi.isLinked(); }

/**
 * Pull the iCal feed, parse it, and return the flat list of flights ready
 * for storage.appendLegs(). Caller is responsible for surfacing toast
 * messages + calling appendLegs. Throws on fetch / parse failure with a
 * user-readable message.
 */
// RFC 5545 DTSTART → ms. Handles the three shapes Google emits:
// "20260813T060000Z" (UTC), "20260813T090000" (floating/TZID) and
// "20260813" (all-day). We only need the DATE part to be right — it is just
// an anchor for picking the year of a "dd.mm", so a few hours of timezone
// slop is harmless.
function icalTs(dtstart) {
  const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2}))?/.exec(String(dtstart || ''));
  if (!m) return NaN;
  return Date.UTC(+m[1], +m[2] - 1, +m[3], +(m[4] || 12), +(m[5] || 0), +(m[6] || 0));
}

// When the roster system last issued this duty: the slip's own
// "Updated at: 24.10.26 18:28" line (Israel time), else the event's
// LAST-MODIFIED. Google's secret-iCal export lags the live calendar and
// different copies of it disagree for a while, so one refresh can bring the
// new crew and the next the old one back. Comparing this stamp lets the
// older copy be ignored instead of undoing the newer one (storage mergeLeg).
function eventUpdatedAt(ev) {
  const m = /Updated at:\s*(\d{1,2})\.(\d{1,2})\.(\d{2,4})\s+(\d{1,2}):(\d{2})/i.exec(ev.description || '');
  if (m) {
    const y = m[3].length === 2 ? 2000 + +m[3] : +m[3];
    const stamp = `${y}${m[2].padStart(2, '0')}${m[1].padStart(2, '0')}T${m[4].padStart(2, '0')}${m[5]}00`;
    const r = icalToMs(stamp, 'Asia/Jerusalem');
    if (r && Number.isFinite(r.ms)) return r.ms;
  }
  const r = ev.lastModified ? icalToMs(ev.lastModified) : null;
  return r && Number.isFinite(r.ms) ? r.ms : 0;
}

// The pickup times in the slip head, Israel time:
//   Pickup (LT): 22.12 03:35 (transportation)
//   Pickup home (LT): 21.12 01:05 (transportation)
// "(transportation)" = the company's taxi; without it, just the time to be
// on the way. The year comes from the event (a Dec → Jan turn is handled by
// taking the year that puts the date nearest the event).
export function parsePickups(text, anchorMs) {
  const out = {};
  const ay = new Date(Number.isFinite(anchorMs) ? anchorMs : Date.now()).getUTCFullYear();
  const at = (d, m, hh, mm) => {
    let best = null;
    for (const y of [ay - 1, ay, ay + 1]) {
      const stamp = `${y}${String(m).padStart(2, '0')}${String(d).padStart(2, '0')}T${String(hh).padStart(2, '0')}${mm}00`;
      const r = icalToMs(stamp, 'Asia/Jerusalem');
      if (!r || !Number.isFinite(r.ms)) continue;
      if (!best || Math.abs(r.ms - (anchorMs || Date.now())) < Math.abs(best - (anchorMs || Date.now()))) best = r.ms;
    }
    return best;
  };
  for (const [re, k] of [[/Pickup \(LT\):\s*(\d{1,2})\.(\d{1,2})\s+(\d{1,2}):(\d{2})([^\r\n]*)/i, 'pickup'],
                         [/Pickup home \(LT\):\s*(\d{1,2})\.(\d{1,2})\s+(\d{1,2}):(\d{2})([^\r\n]*)/i, 'pickup_home']]) {
    const m = re.exec(String(text || ''));
    if (!m) continue;
    const t = at(+m[1], +m[2], +m[3], m[4]);
    if (t) { out[k] = t; out[k + '_taxi'] = /transport/i.test(m[5]); }
  }
  return out;
}

export async function syncFromCalendar() {
  // Google directly when linked; the secret address only as a fallback
  // while the one-hour Google sign-in has run out.
  if (gapi.isLinked() && (gapi.token() || !getCalendarUrl())) {
    const events = await gapi.fetchEvents();
    return digest(events, 'google', 0);
  }
  if (!WORKER_BASE) {
    throw new Error('Calendar proxy not configured — see cloudflare-worker/');
  }
  const ical = getCalendarUrl();
  if (!ical) throw new Error('No calendar URL set');

  const proxyUrl =
    WORKER_BASE.replace(/\/$/, '') + '/ical?url=' + encodeURIComponent(ical);

  let res;
  try {
    res = await fetch(proxyUrl, { cache: 'no-store' });
  } catch (err) {
    throw new Error('Calendar fetch failed: ' + (err?.message || err));
  }
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    // Upstream errors sometimes come back as an HTML page (Google answers a
    // rate limit that way). Dumping markup into the app's status line is
    // useless, so keep only readable text.
    const plain = body.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
    const why = res.status === 429
      ? 'Google is rate-limiting the calendar feed — it clears on its own in a few minutes. Your stored flights are untouched.'
      : `Calendar fetch returned HTTP ${res.status}${plain ? ': ' + plain.slice(0, 90) : ''}`;
    throw new Error(why);
  }

  // The proxy keeps the last good calendar and serves it when Google refuses,
  // so a sync can succeed on a stored copy. Say which, rather than implying
  // everything is current.
  const source = res.headers.get('x-fc-source') || 'live';
  const ageSec = parseInt(res.headers.get('x-fc-age') || '0', 10) || 0;

  const icsText = await res.text();
  return digest(parseIcal(icsText), gapi.isLinked() ? 'ical-fallback' : source, ageSec);
}

function digest(events, source, ageSec) {
  if (!events.length) return { events: 0, flights: [], duties: [], source, ageSec };

  // Each VEVENT description is run through parseRoster. ELALOrganizer
  // includes the entire slip block per duty period, so one VEVENT usually
  // produces multiple flights (the trip pair, sometimes more).
  const allFlights = [];
  const allDuties = [];  // every event that ISN'T a flight — see duties.js
  const allPhones = {}; // canonical name → E.164 phone; later events win
  for (const ev of events) {
    const body = ev.description || ev.summary || '';
    if (!body) continue;
    // The slip text inside a VEVENT dates its legs "dd.mm" with no year, but
    // the VEVENT itself has a DTSTART that does. Pass it down so legs get
    // stamped with the real year instead of a rolling-window guess that goes
    // wrong for anything more than ~6 months old — which is how flights from
    // different years ended up merged.
    const parsed = parseRoster(body, { anchorMs: icalTs(ev.dtstart) });
    if (parsed && parsed.flights?.length) {
      // When this version of the duty was issued, so storage can tell a
      // newer roster from an older copy of it (see eventUpdatedAt).
      const at = eventUpdatedAt(ev);
      if (at) for (const f of parsed.flights) f.roster_at = at;
      // The pickup to work goes on the duty's first leg, the drive home on
      // its last.
      const pu = parsePickups(ev.description || '', icalTs(ev.dtstart));
      if (pu.pickup) Object.assign(parsed.flights[0], { pickup: pu.pickup, pickup_taxi: pu.pickup_taxi });
      if (pu.pickup_home) Object.assign(parsed.flights[parsed.flights.length - 1], { pickup_home: pu.pickup_home, pickup_home_taxi: pu.pickup_home_taxi });
      allFlights.push(...parsed.flights);
    }
    if (parsed && parsed.phones) Object.assign(allPhones, parsed.phones);
    // Not a flight slip: a simulator, training, standby, day off… These were
    // simply dropped before.
    if (!(parsed && parsed.flights?.length)) {
      const duty = eventToDuty(ev);
      if (duty) allDuties.push(duty);
    }
  }

  try { localStorage.setItem(LAST_SYNC_STORAGE_KEY, String(Date.now())); }
  catch {}

  return { events: events.length, flights: allFlights, duties: mergeRuns(allDuties), phones: allPhones, source, ageSec };
}
