// gcal-api.js — read the duty calendar straight from Google (Calendar API,
// read-only), instead of the secret iCal address through the worker.
//
// Sign-in is Google's own page, full screen (a popup is unreliable in an
// iOS Home-Screen app): the app goes to accounts.google.com and Google sends
// it back here with a one-hour access token in the address (#access_token=…).
// readRedirect() picks it up at boot and wipes it from the address bar. No
// client secret, no server, nothing through the worker: the iPad talks to
// Google directly. Scopes are read-only — the app can't change the calendar.
// The project is "Flight Card" (flight-card-517514) in Google Cloud, in
// testing mode with only the pilot as a test user.

export const CLIENT_ID = '222942183936-b2u26t1dsk8tf55f9dl6kfssov94dgf1.apps.googleusercontent.com';
const SCOPES = [
  'https://www.googleapis.com/auth/calendar.calendarlist.readonly',
  'https://www.googleapis.com/auth/calendar.events.readonly',
];
const API = 'https://www.googleapis.com/calendar/v3/';
const TOKEN_KEY = 'gcal.token';      // { token, exp } — not fc.*, so never in a backup file
const CAL_KEY = 'fc.gcal.calendar';  // { id, name }
const STATE_KEY = 'fc.gcal.state';   // anti-forgery value for the sign-in round trip

const get = (k) => { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch { return null; } };
const set = (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, JSON.stringify(v)); } catch {} };

// The address Google returns to: the app's own folder (registered in Google
// Cloud for the live and the β app).
export function redirectUri(loc = location) { return loc.origin + loc.pathname.replace(/[^/]*$/, ''); }

export function signIn() {
  const state = Math.random().toString(36).slice(2) + Date.now().toString(36);
  try { sessionStorage.setItem(STATE_KEY, state); localStorage.setItem(STATE_KEY, state); } catch {}
  const p = new URLSearchParams({
    client_id: CLIENT_ID, redirect_uri: redirectUri(), response_type: 'token',
    scope: SCOPES.join(' '), include_granted_scopes: 'true', state,
  });
  const hint = get('fc.gcal.hint'); if (hint) p.set('login_hint', hint);
  location.assign('https://accounts.google.com/o/oauth2/v2/auth?' + p);
}

// At boot: a token (or an error) Google put in the address. Returns
// { ok } / { error } / null when there was nothing to read.
export function readRedirect(loc = location, hist = history) {
  const h = String(loc.hash || '');
  if (!/[#&](access_token|error)=/.test(h)) return null;
  const q = new URLSearchParams(h.slice(1));
  hist.replaceState(null, '', loc.pathname + loc.search);
  let want = null; try { want = sessionStorage.getItem(STATE_KEY) || localStorage.getItem(STATE_KEY); } catch {}
  try { sessionStorage.removeItem(STATE_KEY); localStorage.removeItem(STATE_KEY); } catch {}
  if (q.get('error')) return { error: q.get('error') };
  if (!want || q.get('state') !== want) return { error: 'the sign-in answer didn’t match — try again' };
  set(TOKEN_KEY, { token: q.get('access_token'), exp: Date.now() + (+q.get('expires_in') || 3600) * 1000 });
  return { ok: true };
}

export function token() { const t = get(TOKEN_KEY); return t && t.token && t.exp > Date.now() + 60e3 ? t.token : null; }
export function isLinked() { return !!get(CAL_KEY); }
export function calendar() { return get(CAL_KEY); }
export function setCalendar(c) { set(CAL_KEY, c ? { id: c.id, name: c.name || c.id } : null); }
export function signOut() { set(TOKEN_KEY, null); set(CAL_KEY, null); }

async function api(path, tok) {
  const r = await fetch(API + path, { headers: { authorization: 'Bearer ' + tok } });
  if (r.status === 401) { set(TOKEN_KEY, null); throw Object.assign(new Error('Google sign-in expired — tap Sign in to Google'), { expired: true }); }
  if (!r.ok) throw new Error(`Google Calendar answered ${r.status}`);
  return r.json();
}

export async function listCalendars(tok = token()) {
  if (!tok) throw Object.assign(new Error('Not signed in to Google'), { expired: true });
  const j = await api('users/me/calendarList?minAccessRole=reader&maxResults=250', tok);
  return (j.items || []).map(c => ({ id: c.id, name: c.summaryOverride || c.summary || c.id, primary: !!c.primary }));
}

// An API event in the shape parseIcal gives (so the roster and duty readers
// don't care where it came from): UTC stamps, all-day dates as DATE values.
const stamp = (iso) => new Date(iso).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
export function toIcalEvent(e) {
  const out = { uid: e.iCalUID || e.id, summary: e.summary || '', description: e.description || '' };
  if (e.updated) out.lastModified = stamp(e.updated);
  for (const [k, v] of [['dtstart', e.start], ['dtend', e.end]]) {
    if (!v) continue;
    if (v.date) { out[k] = v.date.replace(/-/g, ''); out[k + 'IsDate'] = true; }
    else if (v.dateTime) out[k] = stamp(v.dateTime);
  }
  return out;
}

// Every event from daysBack ago on (past flown legs are never pruned, so a
// window is enough), single occurrences, all pages.
export async function fetchEvents({ daysBack = 120, daysAhead = 400, tok = token() } = {}) {
  const cal = get(CAL_KEY);
  if (!cal) throw new Error('Choose the duty calendar first');
  if (!tok) throw Object.assign(new Error('Google sign-in expired — tap Sign in to Google'), { expired: true });
  const p = new URLSearchParams({ singleEvents: 'true', orderBy: 'startTime', maxResults: '2500', showDeleted: 'false',
    timeMin: new Date(Date.now() - daysBack * 864e5).toISOString(), timeMax: new Date(Date.now() + daysAhead * 864e5).toISOString() });
  const out = [];
  let page = '';
  for (let i = 0; i < 20; i++) {
    const j = await api(`calendars/${encodeURIComponent(cal.id)}/events?${p}${page ? '&pageToken=' + encodeURIComponent(page) : ''}`, tok);
    for (const e of j.items || []) if (e.status !== 'cancelled') out.push(toIcalEvent(e));
    if (!j.nextPageToken) break;
    page = j.nextPageToken;
  }
  return out;
}
