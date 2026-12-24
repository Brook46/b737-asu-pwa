// Flight Card — TAF + Google-Calendar CORS shim + hosted logbook .ics
// ====================================================================
//
// Free Cloudflare Worker that fronts two upstream sources the PWA can't
// fetch directly because they don't ship Access-Control-Allow-Origin,
// plus a tiny KV-backed store that hosts the pilot's logbook calendar:
//
//   GET  /taf?icao=<ICAO>          →  aviationweather.gov TAF (raw text)
//   GET  /ical?url=<encoded URL>   →  user's Google Calendar secret iCal feed
//   POST /logbook/<token>          →  store an iCalendar document in KV
//   GET  /logbook/<token>[.ics]    →  serve it (Apple Calendar subscribes here)
//   GET  /  | /healthz             →  liveness ping
//
// Logbook auth model: the <token> is a client-generated random UUID
// (122 bits of entropy) — knowing it IS the credential, same trust model
// as Google's own "secret iCal address". The route regex only matches
// UUID-shaped paths, so the namespace can't be enumerated cheaply.
// Requires a KV namespace bound as LOGBOOK in wrangler.jsonc; until that
// binding exists the /logbook routes answer 503 and everything else keeps
// working.
//
// Free tier (100k req/day, 1k KV writes/day) is comfortably more than
// this PWA will use.
//
// Why the iCal route exists
// -------------------------
// Google Calendar's "secret iCal address" (no OAuth, no token refresh) is
// the cleanest way for an installed iOS PWA to read its roster. Google
// serves that URL without CORS headers, so the PWA needs a proxy. The
// host is whitelisted to calendar.google.com so this Worker can't be
// abused as an open relay.
//
// Re-deploy steps (5 minutes, once per Worker code change)
// ------------------------------------------------------
// 1. dash.cloudflare.com → Workers & Pages → your existing fc-taf-proxy
//    (or create one if this is the first deploy).
// 2. Edit code → DELETE everything in the editor → paste THIS file's
//    contents → Deploy.
// 3. Test in any browser:
//      https://<your-worker>.workers.dev/healthz             → "OK"
//      https://<your-worker>.workers.dev/taf?icao=KJFK       → live TAF
//      https://<your-worker>.workers.dev/ical?url=<encoded>  → your iCal
// 4. Send me the workers.dev URL, I drop it into modules/proxy.js.

const ICAL_ALLOWED_HOSTS = new Set([
  'calendar.google.com',
  // If you ever move to a different calendar provider that exposes a
  // secret iCal URL, add its hostname here. Anything not on the list
  // is rejected so this Worker can't be repurposed as an open proxy.
]);

// UUID-shaped token, optionally suffixed .ics (Apple Calendar prefers a
// file-looking URL). Case-insensitive; stored lowercased.
const LOGBOOK_RE = /^\/logbook\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(\.ics)?$/i;
// Per-airport "social" notes feed. A weekly Mac script POSTs a JSON map
// { "LLBG": "…", "TLV": "…" }; the PWA GETs it and fills the Social tabs.
// Same KV namespace as the logbook, different key prefix.
const SOCIAL_RE  = /^\/social\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(\.json|\.ver|\/add)?$/i;
// A Social note's picture: the Mac sync uploads each once, named by a hash of
// its bytes, and the note text carries [[img:<hash>]] where it sat.
const SOCIAL_IMG_RE = /^\/social\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\/img\/([0-9a-f]{16})(?:\.jpg)?$/i;
const SOCIAL_IMG_MAX = 1_500_000;
// Thermal Debrief share links: IGC bundle + saved camera/clock, so a pilot can
// send a friend exactly the moment they're looking at. Same token model as the
// logbook — the UUID is the credential — but these expire, because a shared
// flight is a conversation, not an archive.
const SHARE_RE   = /^\/share\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;
const SHARE_TTL_S = 90 * 24 * 60 * 60;      // 90 days
const SHARE_MAX_BYTES = 6 * 1024 * 1024;    // four big IGC files, with headroom

// Airline Radar's standby ADS-B feed. airplanes.live is the only free
// aggregator that sends `Access-Control-Allow-Origin: *`, so the app reads it
// straight from the page — and has nowhere to go the day it answers 403,
// because adsb.lol and adsb.fi serve the same JSON with no CORS header at all.
// These routes are that somewhere: same question, same answer shape, asked
// server-side where CORS doesn't apply.
//
// The path is parsed into numbers and identifiers and the upstream URL rebuilt
// from them — never passed through — so this can't be turned into the open
// relay a `?url=` proxy would be.
const ADSB_POINT_RE = /^\/adsb\/point\/(-?\d{1,3}(?:\.\d{1,6})?)\/(-?\d{1,3}(?:\.\d{1,6})?)\/(\d{1,3})$/;
const ADSB_FIND_RE  = /^\/adsb\/(reg|callsign|hex)\/([A-Za-z0-9-]{1,12})$/;
// Who's asking. These feeds are run by volunteers and fronted by bot
// protection that treats an unidentified datacentre request as exactly what it
// looks like; a name and a link are what turn this into a request they can
// judge on its merits — and complain about to a real address if need be.
const ADSB_UA = 'AirlineRadar/1.0 (+https://github.com/Brook46/b737-asu-pwa; hobby PWA, ~1 req/5s)';
// Serve a stored snapshot outright below this age; keep serving it, labelled
// with its age, up to the second — the app dead-reckons from a known-old fix
// perfectly well, and stops trusting one older than 90 s on its own.
// Eight seconds, matching adsb-proxy/main.ts: half the asks of four, and still
// under the twelve the app calls stale. adsb.lol rate-limited this Worker's
// shared address for months and then stopped; asking less is how it stays so.
const ADSB_FRESH_MS = 8 * 1000;
// Five minutes, not ninety seconds. adsb.lol is the only mirror that will
// answer a Worker at all and it rate-limits the address every Worker shares,
// so refusals come in stretches rather than singly. A five-minute-old picture
// with its age attached is worth having: the app draws those positions without
// dead-reckoning them and says so, which beats opening to an empty map — the
// one failure that makes it look broken rather than degraded.
const ADSB_STALE_MS = 5 * 60 * 1000;

import { handleAccess } from './access.js';
import { handleRide } from './ride.js';
import { handleGoogle } from './groutes.js';

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    // CORS preflight — the PWA's POST with content-type: text/calendar is
    // a non-simple request, so browsers send OPTIONS first.
    if (request.method === 'OPTIONS') {
      return new Response(null, {
        status: 204,
        headers: {
          'access-control-allow-origin': '*',
          'access-control-allow-methods': 'GET, POST, OPTIONS',
          'access-control-allow-headers': 'content-type',
          'access-control-max-age': '86400',
        },
      });
    }

    if (url.pathname === '/' || url.pathname === '/healthz') {
      return text('Flight Card proxy OK', 200);
    }

    // Google Calendar access requests + the owner's push (access.js).
    if (url.pathname.startsWith('/access/')) {
      return handleAccess(request, env, url, { json });
    }

    // The crew-transport ride page, read for the Ride window (ride.js).
    if (url.pathname === '/ride') {
      return handleRide(request, env, url, { json });
    }

    // Google's drive times and the map-only key for the Ride window (groutes.js).
    if (url.pathname === '/groutes' || url.pathname === '/gmapkey') {
      return handleGoogle(request, env, url, { json });
    }

    if (url.pathname === '/taf') {
      return handleTaf(url);
    }

    if (url.pathname === '/metar') {
      return handleMetar(url);
    }

    // Flight Card Route info: METAR + TAF for many airports at once, and
    // NOTAMs (autorouter or FAA — off until the pilot's login is set as secrets).
    if (url.pathname === '/routewx') {
      return handleRouteWx(url);
    }
    if (url.pathname === '/sigmet') {
      return handleSigmet();
    }
    if (url.pathname === '/notams') {
      return handleNotams(url, env);
    }

    if (url.pathname === '/ical') {
      return handleIcal(url, env);
    }

    if (url.pathname === '/pge') {
      return handlePge(url);
    }

    // Thermal Debrief: XContest flight search + IGC download.
    if (url.pathname === '/xc') {
      return handleXcApi(request, url);
    }

    if (url.pathname === '/xcigc') {
      return handleXcIgc(url);
    }

    // Airline Radar: the standby feed, used only when airplanes.live refuses.
    if (url.pathname.startsWith('/adsb/')) {
      return handleAdsb(url);
    }

    const lb = url.pathname.match(LOGBOOK_RE);
    if (lb) {
      if (!env || !env.LOGBOOK) {
        return text('Logbook storage not configured (KV binding missing)', 503);
      }
      const token = lb[1].toLowerCase();
      if (request.method === 'POST') return handleLogbookPut(request, env, token);
      if (request.method === 'GET')  return handleLogbookGet(env, token);
      return text('Method not allowed', 405);
    }

    // Thermal Debrief share links: a bundle of IGC files + a saved view.
    const shr = url.pathname.match(SHARE_RE);
    if (shr) {
      if (!env || !env.LOGBOOK) {
        return text('Share storage not configured (KV binding missing)', 503);
      }
      const token = shr[1].toLowerCase();
      if (request.method === 'POST') return handleSharePut(request, env, token);
      if (request.method === 'GET') return handleShareGet(env, token);
      return text('Method not allowed', 405);
    }

    const sim = url.pathname.match(SOCIAL_IMG_RE);
    if (sim) {
      if (!env || !env.LOGBOOK) return text('Social storage not configured (KV binding missing)', 503);
      const key = `socialimg:${sim[1].toLowerCase()}:${sim[2].toLowerCase()}`;
      if (request.method === 'POST' || request.method === 'PUT') {
        const ct = (request.headers.get('content-type') || '').toLowerCase();
        if (!/^image\/(jpeg|png)$/.test(ct)) return text('Expected image/jpeg', 415);
        const buf = await request.arrayBuffer();
        if (!buf.byteLength || buf.byteLength > SOCIAL_IMG_MAX) return text('Picture too large', 413);
        await env.LOGBOOK.put(key, buf, { metadata: { ct, at: Date.now() } });
        return json({ ok: true, bytes: buf.byteLength });
      }
      if (request.method === 'GET' || request.method === 'HEAD') {
        const got = await env.LOGBOOK.getWithMetadata(key, { type: 'arrayBuffer' });
        if (!got || !got.value) return text('No such picture', 404);
        return new Response(request.method === 'HEAD' ? null : got.value, {
          status: 200,
          headers: {
            'content-type': (got.metadata && got.metadata.ct) || 'image/jpeg',
            // Named by its content: it never changes, so keep it a year.
            'cache-control': 'public, max-age=31536000, immutable',
            'access-control-allow-origin': '*',
          },
        });
      }
      return text('Method not allowed', 405);
    }
    const soc = url.pathname.match(SOCIAL_RE);
    if (soc) {
      if (!env || !env.LOGBOOK) {
        return text('Social storage not configured (KV binding missing)', 503);
      }
      const token = soc[1].toLowerCase();
      const merge = /\/add$/i.test(url.pathname) || url.searchParams.get('merge') === '1';
      if (request.method === 'POST') return handleSocialPut(request, env, token, merge);
      if (request.method === 'GET' && /\.ver$/i.test(url.pathname)) return handleSocialVersion(env, token);
      if (request.method === 'GET')  return handleSocialGet(env, token);
      return text('Method not allowed', 405);
    }

    return text('Not found', 404);
  },
};

// ---------- /share  (Thermal Debrief) ---------------------------------------

async function handleSharePut(request, env, token) {
  const body = await request.text();

  if (body.length > SHARE_MAX_BYTES) {
    return text(`Too large (${(body.length / 1e6).toFixed(1)} MB, max ${SHARE_MAX_BYTES / 1e6} MB)`, 413);
  }

  // Validate before storing: a share that can't be parsed on the way out is
  // worse than a rejected upload, because the pilot has already sent the link.
  let parsed;
  try { parsed = JSON.parse(body); } catch { return text('Body is not JSON', 400); }
  if (!parsed || !Array.isArray(parsed.flights) || !parsed.flights.length) {
    return text('Bundle has no flights', 400);
  }
  for (const f of parsed.flights) {
    if (!f || typeof f.igc !== 'string' || !/^B\d{6}\d{7}[NS]/m.test(f.igc.slice(0, 65536))) {
      return text('A flight in the bundle has no valid IGC data', 400);
    }
  }

  // Never overwrite: tokens are client-generated, and a silent overwrite would
  // break a link somebody has already sent.
  const existing = await env.LOGBOOK.get(`share:${token}`);
  if (existing) return text('That share token already exists', 409);

  await env.LOGBOOK.put(`share:${token}`, body, { expirationTtl: SHARE_TTL_S });

  return new Response(JSON.stringify({ ok: true, token, bytes: body.length, expiresInDays: SHARE_TTL_S / 86400 }), {
    status: 201,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'access-control-allow-origin': '*',
    },
  });
}

async function handleShareGet(env, token) {
  const body = await env.LOGBOOK.get(`share:${token}`);
  if (!body) return text('Shared flight not found or expired', 404);
  return new Response(body, {
    status: 200,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'access-control-allow-origin': '*',
      // Immutable for a day: the bundle never changes under a given token.
      'cache-control': 'public, max-age=86400',
    },
  });
}

// ---------- /xc + /xcigc  (Thermal Debrief) ---------------------------------
//
// XContest publishes no open API: robots.txt disallows the flight-search and
// track-download paths, and /api/data/ rejects external callers. What does
// exist is their partner API on api.xcontest.org, which needs a key.
//
// So these two routes are a *thin* shim, deliberately dumb:
//
//   GET /xc?path=<encoded path+query>   header x-xc-key: <the caller's key>
//   GET /xcigc?url=<encoded IGC url>
//
// The Worker does not know XContest's request or response shape — the client
// supplies the path and interprets the JSON. That means when the API contract
// turns out to differ from what debrief-pwa/modules/xcontest.js assumes, it is
// a one-file client edit and NOT a Worker redeploy.
//
// The key is never stored here; it lives on the pilot's device and is forwarded
// per request. Both routes are host-locked so this can't become an open relay.

const XC_API_BASE = 'https://api.xcontest.org';
const XC_IGC_HOSTS = new Set([
  'api.xcontest.org',
  'www.xcontest.org',
  'xcontest.org',
]);

async function handleXcApi(request, url) {
  const key = request.headers.get('x-xc-key') || url.searchParams.get('key') || '';
  if (!key) return text('Missing XContest API key', 401);

  const path = url.searchParams.get('path') || '';
  // Must be a rooted path — never a full URL, or this becomes an open proxy.
  if (!path.startsWith('/') || path.startsWith('//')) return text('Bad path', 400);

  const upstream = XC_API_BASE + path;
  try {
    const res = await fetch(upstream, {
      headers: {
        'authorization': `Bearer ${key}`,
        'accept': 'application/json',
        'user-agent': 'ThermalDebrief/1.0 (+https://brook46.github.io/b737-asu-pwa/debrief-pwa/)',
      },
    });
    const body = await res.text();
    return new Response(body, {
      status: res.status,
      headers: {
        'content-type': res.headers.get('content-type') || 'application/json; charset=utf-8',
        'access-control-allow-origin': '*',
        'cache-control': 'no-store',
      },
    });
  } catch (err) {
    return text(`XContest upstream error: ${err.message}`, 502);
  }
}

/**
 * Fetch a publicly served IGC file so the PWA can import it.
 *
 * Deliberately NOT host-locked to one league: pilots are handed IGC links from
 * clubs, comps, mailing lists and each league's own download button, and a
 * whitelist of two domains would make the feature useless. It is kept from
 * becoming an open proxy by only ever returning content that parses as IGC —
 * a login page, an HTML error or a JSON API response all come back 422 — plus
 * a size cap and a block on non-public hostnames.
 */
const PRIVATE_HOST_RE = /^(localhost$|127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|\[|0\.0\.0\.0$|.*\.internal$|.*\.local$)/i;
const IGC_MAX_BYTES = 12 * 1024 * 1024;

async function handleXcIgc(url) {
  const raw = url.searchParams.get('url') || '';
  let target;
  try { target = new URL(raw); } catch { return text('Bad url', 400); }
  if (target.protocol !== 'https:') return text('Only https links are supported', 400);
  if (PRIVATE_HOST_RE.test(target.hostname)) return text('That host is not reachable', 403);

  try {
    const res = await fetch(target.toString(), {
      headers: {
        'user-agent': 'ThermalDebrief/1.0 (+https://brook46.github.io/b737-asu-pwa/debrief-pwa/)',
        'accept': 'text/plain, application/octet-stream, */*',
      },
      redirect: 'follow',
    });
    if (!res.ok) return text(`The server returned ${res.status} for that link`, res.status === 404 ? 404 : 502);

    const declared = Number(res.headers.get('content-length') || 0);
    if (declared > IGC_MAX_BYTES) return text('That file is too large', 413);

    const body = await res.text();
    if (body.length > IGC_MAX_BYTES) return text('That file is too large', 413);

    // The gate that keeps this from being a general-purpose proxy: it must look
    // like a flight log, or nothing comes back.
    if (!/^B\d{6}\d{7}[NS]/m.test(body.slice(0, 65536))) {
      return text('That link did not return an IGC file — if the flight needs a login, download it in your browser and drop the file in instead', 422);
    }

    return new Response(body, {
      status: 200,
      headers: {
        'content-type': 'text/plain; charset=utf-8',
        'access-control-allow-origin': '*',
        'cache-control': 'public, max-age=86400',
      },
    });
  } catch (err) {
    return text(`Could not fetch that link: ${err.message}`, 502);
  }
}

// ---------- /taf ------------------------------------------------------------

async function handleTaf(url) {
  const icao = (url.searchParams.get('icao') || '').toUpperCase();
  if (!/^[A-Z]{4}$/.test(icao)) return text('Bad ICAO', 400);

  const upstream =
    'https://aviationweather.gov/api/data/taf?ids=' + encodeURIComponent(icao) + '&format=raw';
  try {
    const res = await fetch(upstream, { cf: { cacheTtl: 60, cacheEverything: true } });
    const body = await res.text();
    return new Response(body, {
      status: res.status,
      headers: {
        'content-type': 'text/plain; charset=utf-8',
        'access-control-allow-origin': '*',
        'cache-control': 'public, max-age=60',
      },
    });
  } catch (err) {
    return text('Upstream unreachable: ' + err.message, 502);
  }
}

// ---------- /routewx?ids=LGAV,LTBA,…  (Flight Card Route info) ----------
// Decoded METAR + TAF JSON from aviationweather.gov for up to 300 airports,
// fetched in chunks (its URL takes ~100 ids comfortably). Trimmed to what
// the diversion rating reads, edge-cached for 10 minutes.
async function handleRouteWx(url) {
  const ids = [...new Set((url.searchParams.get('ids') || '').toUpperCase().split(','))]
    .filter(id => /^[A-Z0-9]{4}$/.test(id)).slice(0, 300);
  if (!ids.length) return text('No ids', 400);
  const chunks = [];
  for (let i = 0; i < ids.length; i += 90) chunks.push(ids.slice(i, i + 90));
  const get = async (kind, list) => {
    const u = `https://aviationweather.gov/api/data/${kind}?ids=${list.join(',')}&format=json`;
    try {
      const r = await fetch(u, { cf: { cacheTtl: 600, cacheEverything: true } });
      if (!r.ok) return [];
      const body = await r.text();
      return body.trim() ? JSON.parse(body) : [];
    } catch { return []; }
  };
  const [metars, tafs] = await Promise.all([
    Promise.all(chunks.map(c => get('metar', c))).then(a => a.flat()),
    Promise.all(chunks.map(c => get('taf', c))).then(a => a.flat()),
  ]);
  const cloud = (cs) => (cs || []).map(c => ({ cover: c.cover, base: c.base }));
  const out = {
    metars: metars.map(m => ({
      id: m.icaoId, time: m.obsTime, raw: m.rawOb, wdir: m.wdir, wspd: m.wspd, wgst: m.wgst,
      visib: m.visib, wx: m.wxString || '', clouds: cloud(m.clouds), vv: m.vertVis ?? null,
    })),
    tafs: tafs.map(t => ({
      id: t.icaoId, raw: t.rawTAF, from: t.validTimeFrom, to: t.validTimeTo,
      f: (t.fcsts || []).map(f => ({
        from: f.timeFrom, to: f.timeTo, chg: f.fcstChange || '', prob: f.probability || 0,
        wdir: f.wdir, wspd: f.wspd, wgst: f.wgst, visib: f.visib, wx: f.wxString || '',
        clouds: cloud(f.clouds), vv: f.vertVis ?? null,
      })),
    })),
  };
  return new Response(JSON.stringify(out), {
    status: 200,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'access-control-allow-origin': '*',
      'cache-control': 'public, max-age=300',
    },
  });
}

// ---------- /sigmet  (Flight Card Route info) ----------
// Every SIGMET in force worldwide, with its area: aviationweather.gov's
// international SIGMETs plus the US ones (its API sends no CORS headers,
// hence here). Trimmed to what the map and the detail card need:
//   { at, sigmets: [{ id, fir, firName, hazard, qual, from, to, base, top,
//     dir, spd, chng, raw, polys: [[[lon, lat], …], …] }] }
// Edge-cached 10 minutes.
async function handleSigmet() {
  const get = async (kind) => {
    try {
      const r = await fetch(`https://aviationweather.gov/api/data/${kind}?format=geojson`, { cf: { cacheTtl: 600, cacheEverything: true } });
      if (!r.ok) return [];
      return (await r.json()).features || [];
    } catch { return []; }
  };
  const [intl, us] = await Promise.all([get('isigmet'), get('airsigmet')]);
  const polys = (g) => !g ? [] : g.type === 'Polygon' ? [g.coordinates[0]]
    : g.type === 'MultiPolygon' ? g.coordinates.map(p => p[0]) : [];
  const round = (ring) => ring.map(([x, y]) => [Math.round(x * 100) / 100, Math.round(y * 100) / 100]);
  const out = [];
  for (const f of intl) {
    const p = f.properties || {};
    const ps = polys(f.geometry).map(round).filter(r => r.length >= 3);
    if (!ps.length) continue;
    out.push({ id: `${p.icaoId || ''}-${p.firId || ''}-${p.seriesId || ''}-${p.validTimeFrom || ''}`, fir: p.firId || '', firName: p.firName || '',
      hazard: p.hazard || '', qual: p.qualifier || '', from: p.validTimeFrom, to: p.validTimeTo,
      base: p.base ?? null, top: p.top ?? null, dir: p.dir || '', spd: p.spd || '', chng: p.chng || '', raw: p.rawSigmet || '', polys: ps });
  }
  for (const f of us) {
    const p = f.properties || {};
    if (p.airSigmetType !== 'SIGMET') continue;           // AIRMETs are US-only light stuff
    const ps = polys(f.geometry).map(round).filter(r => r.length >= 3);
    if (!ps.length) continue;
    out.push({ id: `${p.icaoId || ''}-${p.seriesId || ''}-${p.validTimeFrom || ''}`, fir: p.icaoId || '', firName: 'United States',
      hazard: p.hazard === 'CONVECTIVE' ? 'TS' : p.hazard || '', qual: p.severity >= 5 ? 'SEV' : '', from: p.validTimeFrom, to: p.validTimeTo,
      base: p.altitudeLow1 ?? p.altitudeLow2 ?? null, top: p.altitudeHi2 ?? p.altitudeHi1 ?? null,
      dir: p.movementDir != null ? String(p.movementDir) : '', spd: p.movementSpd != null ? String(p.movementSpd) : '', chng: '', raw: p.rawAirSigmet || '', polys: ps });
  }
  return new Response(JSON.stringify({ at: Date.now(), sigmets: out }), {
    status: 200,
    headers: { 'content-type': 'application/json; charset=utf-8', 'access-control-allow-origin': '*', 'cache-control': 'public, max-age=300' },
  });
}

// ---------- /notams?ids=LGAV,…  (Flight Card Route info) ----------
// Worldwide NOTAMs for the diversion airports, answered as
//   { notams: { ICAO: [{ id, text, start, end, sched }] | { error } }, src }
// Source, first one configured wins:
//   autorouter.aero — Eurocontrol EAD's worldwide database (including the
//     European NOTAMs never sent abroad). The pilot's free account, with API
//     access enabled by autorouter support, as secrets AUTOROUTER_USER (the
//     account email) / AUTOROUTER_PASS.
//   FAA NOTAM API — only what states disseminate internationally; secrets
//     FAA_NOTAM_ID / FAA_NOTAM_SECRET.
// With neither it answers 501 and the app shows "NOTAMs not checked". Up to
// 30 airports per call; each airport's list is cached 15 min at the edge.
const NOTAM_FRESH_S = 900;

async function handleNotams(url, env) {
  const ids = [...new Set((url.searchParams.get('ids') || '').toUpperCase().split(','))]
    .filter(id => /^[A-Z0-9]{4}$/.test(id)).slice(0, 30);
  if (!ids.length) return text('No ids', 400);
  if (env && env.AUTOROUTER_USER && env.AUTOROUTER_PASS) return notamsAutorouter(ids, env);
  if (env && env.FAA_NOTAM_ID && env.FAA_NOTAM_SECRET) return notamsFaa(ids, env);
  return json({ error: 'not configured' }, 501);
}

// Per-airport edge cache, so a re-opened Route info costs no upstream calls.
function notamCacheKey(src, id) { return new Request(`https://notam-cache.invalid/${src}/${id}`); }
async function notamCached(src, ids) {
  const hit = {}, miss = [];
  await Promise.all(ids.map(async id => {
    const r = await caches.default.match(notamCacheKey(src, id));
    if (r) hit[id] = await r.json(); else miss.push(id);
  }));
  return { hit, miss };
}
async function notamStore(src, id, items) {
  await caches.default.put(notamCacheKey(src, id), new Response(JSON.stringify(items), {
    headers: { 'content-type': 'application/json', 'cache-control': `max-age=${NOTAM_FRESH_S}` },
  }));
}

// autorouter allows only 20 live tokens per account, so one token (valid an
// hour) is shared by every worker instance through KV rather than each
// instance logging in for itself.
const AR_API = 'https://api.autorouter.aero/v1.0';
let arToken = null;   // { tok, exp } — this instance's copy
async function autorouterToken(env, fresh = false) {
  const now = Date.now();
  if (!fresh && arToken && arToken.exp > now + 60000) return arToken.tok;
  const kv = env.LOGBOOK || null;
  if (!fresh && kv) {
    const saved = await kv.get('notam:ar-token', 'json');
    if (saved && saved.exp > now + 60000) { arToken = saved; return saved.tok; }
  }
  const body = new URLSearchParams({ grant_type: 'client_credentials', client_id: env.AUTOROUTER_USER, client_secret: env.AUTOROUTER_PASS });
  const r = await fetch(`${AR_API}/oauth2/token`, { method: 'POST', body, headers: { 'content-type': 'application/x-www-form-urlencoded' } });
  const data = await r.json().catch(() => ({}));
  if (!r.ok || !data.access_token) throw new Error('autorouter login ' + r.status + (data.error ? ' ' + data.error : ''));
  arToken = { tok: data.access_token, exp: now + (Number(data.expires_in) || 3600) * 1000 };
  if (kv) await kv.put('notam:ar-token', JSON.stringify(arToken), { expirationTtl: Math.max(60, Math.floor((arToken.exp - now) / 1000) - 120) });
  return arToken.tok;
}

async function notamsAutorouter(ids, env) {
  const { hit, miss } = await notamCached('ar', ids);
  const out = { ...hit };
  if (miss.length) {
    const nowS = Math.floor(Date.now() / 1000);
    const iso = (s) => (Number.isFinite(s) && s > 0 && s < 4294967295 ? new Date(s * 1000).toISOString() : '');
    const got = Object.fromEntries(miss.map(id => [id, []]));
    try {
      let tok = await autorouterToken(env);
      // One call for every airport, 100 rows a page.
      for (let offset = 0, page = 0; page < 20; page++) {
        const q = `${AR_API}/notam?itemas=${encodeURIComponent(JSON.stringify(miss))}&offset=${offset}&limit=100`;
        let r = await fetch(q, { headers: { authorization: 'Bearer ' + tok } });
        if (r.status === 401 || r.status === 403) {   // token expired or revoked: log in once more
          tok = await autorouterToken(env, true);
          r = await fetch(q, { headers: { authorization: 'Bearer ' + tok } });
        }
        if (!r.ok) throw new Error('autorouter NOTAM ' + r.status);
        const data = await r.json();
        const rows = Array.isArray(data.rows) ? data.rows : [];
        for (const n of rows) {
          const where = String(n.itema || '').toUpperCase();
          // Item A can name several locations ("LLBG LLLL"); file it under each asked-for one.
          const locs = miss.filter(id => where.split(/\s+/).includes(id));
          if (!locs.length || !n.iteme) continue;
          if (Number.isFinite(n.endvalidity) && n.endvalidity > 0 && n.endvalidity < nowS) continue;
          const item = {
            id: n.series && n.number ? `${n.series}${String(n.number).padStart(4, '0')}/${String(n.year || '').slice(-2)}` : '',
            text: String(n.iteme).trim(),
            start: iso(n.startvalidity),
            end: iso(n.endvalidity),
            est: !!n.estimation,
            sched: n.itemd ? String(n.itemd).trim() : '',
          };
          for (const id of locs) got[id].push(item);
        }
        offset += rows.length;
        if (!rows.length || offset >= (Number(data.total) || 0)) break;
      }
      await Promise.all(miss.map(id => notamStore('ar', id, got[id])));
      Object.assign(out, got);
    } catch (err) {
      // Nothing to show at all (typically the login, e.g. API access not
      // enabled yet): say so plainly instead of thirty per-airport errors.
      if (!Object.keys(hit).length) return json({ error: String(err.message || err), src: 'autorouter' }, 502);
      for (const id of miss) out[id] = { error: String(err.message || err) };
    }
  }
  return json({ notams: out, src: 'autorouter' });
}

async function notamsFaa(ids, env) {
  const one = async (id) => {
    const u = `https://external-api.faa.gov/notamapi/v1/notams?icaoLocation=${id}&pageSize=200`;
    try {
      const r = await fetch(u, {
        headers: { client_id: env.FAA_NOTAM_ID, client_secret: env.FAA_NOTAM_SECRET },
        cf: { cacheTtl: 1800, cacheEverything: true },
      });
      if (!r.ok) return [id, { error: r.status }];
      const data = await r.json();
      const items = (data.items || []).map(it => {
        const n = (it.properties && it.properties.coreNOTAMData && it.properties.coreNOTAMData.notam) || {};
        return { id: n.number || '', text: n.text || '', start: n.effectiveStart || '', end: n.effectiveEnd || '' };
      }).filter(n => n.text);
      return [id, items];
    } catch (err) { return [id, { error: String(err.message || err) }]; }
  };
  const results = Object.fromEntries(await Promise.all(ids.map(one)));
  return json({ notams: results, src: 'faa' });
}

// ---------- /metar  (737 NG Inside's fallback when metar.vatsim.net is down) ---

async function handleMetar(url) {
  const icao = (url.searchParams.get('icao') || '').toUpperCase();
  if (!/^[A-Z0-9]{4}$/.test(icao)) return text('Bad ICAO', 400);
  const upstream = 'https://aviationweather.gov/api/data/metar?ids=' + encodeURIComponent(icao) + '&format=raw';
  try {
    const res = await fetch(upstream, { cf: { cacheTtl: 60, cacheEverything: true } });
    const body = await res.text();
    return new Response(body, {
      status: res.status,
      headers: {
        'content-type': 'text/plain; charset=utf-8',
        'access-control-allow-origin': '*',
        'cache-control': 'public, max-age=60',
      },
    });
  } catch (err) {
    return text('Upstream unreachable: ' + err.message, 502);
  }
}

// ---------- /adsb  (Airline Radar's standby feed) ---------------------------

/**
 * One snapshot of the sky, or one aircraft by name, from whichever mirror is
 * answering. Both upstreams carry the same network's data in the same record
 * shape as airplanes.live, so the app can swap to this mid-flight and every
 * field it reads still means what it meant.
 *
 * adsb.lol goes first: its paths and its `ac` key match airplanes.live exactly,
 * so nothing has to be translated. adsb.fi is the second string to the bow —
 * same records, but the area endpoint spells its path differently and returns
 * them under `aircraft`.
 */
/**
 * Which upstreams will actually talk to a Cloudflare Worker.
 *
 * Every address available for testing from a laptop is a datacentre address,
 * and these feeds judge those differently from a phone on a home connection —
 * so "works from my machine" proves nothing about what the Worker can reach.
 * This asks from inside the Worker and reports each answer verbatim.
 */
async function handleAdsbProbe() {
  const candidates = [
    ['adsb.lol', 'https://api.adsb.lol/v2/point/32.01/34.89/50'],
    ['adsb.fi', 'https://opendata.adsb.fi/api/v2/lat/32.01/lon/34.89/dist/50'],
    ['airplanes.live', 'https://api.airplanes.live/v2/point/32.01/34.89/50'],
    ['adsb.one', 'https://api.adsb.one/v2/point/32.01/34.89/50'],
    ['opensky', 'https://opensky-network.org/api/states/all?lamin=31.2&lomin=33.9&lamax=32.8&lomax=35.9'],
  ];
  const out = {};
  await Promise.all(candidates.map(async ([name, target]) => {
    const t0 = Date.now();
    try {
      const res = await fetch(target, {
        headers: { accept: 'application/json', 'user-agent': ADSB_UA },
        cf: { cacheTtlByStatus: { '200-299': 0, '400-599': 0 } },
      });
      const body = await res.text();
      out[name] = {
        status: res.status,
        ms: Date.now() - t0,
        bytes: body.length,
        sample: body.slice(0, 90),
      };
    } catch (err) {
      out[name] = { status: 'throw', ms: Date.now() - t0, sample: String(err.message) };
    }
  }));
  return json(out);
}

async function handleAdsb(url) {
  if (url.pathname === '/adsb/probe') return handleAdsbProbe();

  const pt = url.pathname.match(ADSB_POINT_RE);
  const fd = url.pathname.match(ADSB_FIND_RE);

  let tries;
  let cachePath = url.pathname;
  if (pt) {
    const rawLat = Number(pt[1]);
    const rawLon = Number(pt[2]);
    const rawR = Math.min(250, Math.max(1, parseInt(pt[3], 10)));
    if (!Number.isFinite(rawLat) || Math.abs(rawLat) > 90) return text('Bad latitude', 400);
    if (!Number.isFinite(rawLon) || Math.abs(rawLon) > 180) return text('Bad longitude', 400);

    // Snap the query to a coarse grid before it becomes a cache key. Asked
    // literally, every device size and every nudge of the map is a brand-new
    // key and therefore a brand-new upstream request — which is how one user
    // on two devices manages to look like constant traffic to a rate limiter.
    // Rounded to a tenth of a degree and rounded *up* to the next 25 NM, they
    // all land on the same entry, and the answer is a superset of what each
    // asked for: a few extra aircraft off-screen, never a missing one.
    const lat = Math.round(rawLat * 10) / 10;
    const lon = Math.round(rawLon * 10) / 10;
    const r = Math.min(250, Math.ceil(rawR / 25) * 25);
    cachePath = `/adsb/point/${lat}/${lon}/${r}`;
    tries = [
      `https://api.adsb.lol/v2/point/${lat}/${lon}/${r}`,
      `https://opendata.adsb.fi/api/v2/lat/${lat}/lon/${lon}/dist/${r}`,
      `https://api.airplanes.live/v2/point/${lat}/${lon}/${r}`,
    ];
  } else if (fd) {
    const kind = fd[1].toLowerCase();
    const v = encodeURIComponent(fd[2].toUpperCase());
    // adsb.fi calls the registration lookup by its full name.
    const fiKind = kind === 'reg' ? 'registration' : kind;
    tries = [
      `https://api.adsb.lol/v2/${kind}/${v}`,
      `https://opendata.adsb.fi/api/v2/${fiKind}/${v}`,
      `https://api.airplanes.live/v2/${kind}/${v}`,
    ];
  } else {
    return text('Bad ADS-B path', 400);
  }

  // The mirrors rate-limit the shared address every Worker fetches from, so a
  // refusal is routine rather than exceptional. Keeping the last good snapshot
  // turns most of them into slightly-old positions instead of an empty map —
  // and `ageMs` travels with it so the app can say DR instead of pretending
  // the fix is current. Aircraft are dead-reckoned between updates anyway;
  // this is the same bargain, made one layer further out.
  const cache = caches.default;
  const cacheKey = new Request(`https://adsb-cache.invalid${cachePath}`);
  const cached = await cache.match(cacheKey);
  if (cached) {
    const age = Date.now() - Number(cached.headers.get('x-fetched-at') || 0);
    if (age >= 0 && age < ADSB_FRESH_MS) {
      const body = await cached.clone().json();
      return json({ ...body, ageMs: age });
    }
  }

  const errs = [];
  for (const target of tries) {
    const host = new URL(target).hostname;
    try {
      // These are volunteer-run APIs behind bot protection, and an anonymous
      // request from a datacentre is exactly what that protection exists to
      // refuse. Saying who we are — and where to complain — is both the polite
      // thing and the thing that gets us served.
      const res = await fetch(target, {
        headers: {
          accept: 'application/json',
          'user-agent': ADSB_UA,
        },
        // Four seconds of shared cache, just under the app's own refresh: no
        // reader is shown a stale position, and a hundred readers watching the
        // same patch of sky cost one upstream request instead of a hundred.
        //
        // cacheEverything is what makes that true. Without it Cloudflare obeys
        // the upstream's own `no-cache`, nothing is ever stored, and every poll
        // reaches adsb.lol — which is how a rate limit was being hit while the
        // cache appeared to be configured. Errors stay uncached regardless: a
        // cached 403 would outlive the block that caused it.
        cf: {
          cacheEverything: true,
          cacheTtlByStatus: { '200-299': 4, '400-599': 0 },
        },
      });
      if (!res.ok) { errs.push(`${host} ${res.status}`); continue; }
      const data = await res.json();
      const ac = Array.isArray(data.ac) ? data.ac
        : (Array.isArray(data.aircraft) ? data.aircraft : []);
      const fresh = json({ ac, source: host, ageMs: 0 });
      // Keep a copy for the next caller, and for the next refusal.
      const keep = new Response(JSON.stringify({ ac, source: host }), {
        headers: {
          'content-type': 'application/json; charset=utf-8',
          'cache-control': `public, max-age=${Math.round(ADSB_STALE_MS / 1000)}`,
          'x-fetched-at': String(Date.now()),
        },
      });
      await cache.put(cacheKey, keep);
      return fresh;
    } catch (err) {
      errs.push(`${host} ${err.message}`);
    }
  }

  // Nothing answered. A recent snapshot beats an empty map, as long as its age
  // travels with it.
  if (cached) {
    const age = Date.now() - Number(cached.headers.get('x-fetched-at') || 0);
    if (age >= 0 && age < ADSB_STALE_MS) {
      const body = await cached.json();
      return json({ ...body, ageMs: age, stale: errs.join('; ') });
    }
  }
  return text('No ADS-B upstream answered: ' + errs.join('; '), 502);
}

// ---------- /ical -----------------------------------------------------------

// Google rate-limits the secret iCal address, and it answers a 429 with an
// HTML error page. Passing that straight through turned a transient limit into
// a hard failure that dumped raw markup into the app's status line — even
// though a perfectly good copy of the roster had been fetched minutes earlier.
//
// So this route keeps the last good calendar in KV and leans on it twice:
//   * within ICAL_MIN_INTERVAL it answers from the copy without asking Google
//     at all, which is what stops the hammering in the first place;
//   * when Google refuses or errors, it serves the copy rather than failing.
// A duty roster that is a few minutes stale is worth far more than an error.
// Five minutes, not ninety seconds, for two reasons: a duty roster does not
// change more often than that in any way that matters, and every live fetch
// costs a KV write. At 90 s a continuously-polled feed could approach the free
// tier's 1000 writes/day on its own; at five minutes the ceiling is ~288.
const ICAL_MIN_INTERVAL_MS = 5 * 60_000;
const ICAL_CACHE_TTL_S     = 30 * 24 * 3600;   // keep a fallback for a month

// The feed URL is a secret, so it is hashed rather than used as a key.
async function icalKey(target) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(target));
  return 'icalc:' + [...new Uint8Array(digest)].slice(0, 16)
    .map(b => b.toString(16).padStart(2, '0')).join('');
}

function icalResponse(body, ageMs, source) {
  return new Response(body, {
    status: 200,
    headers: {
      'content-type': 'text/calendar; charset=utf-8',
      'access-control-allow-origin': '*',
      // The app reads these to say whether it is looking at a live pull or a
      // stored copy, instead of silently implying everything is current.
      'access-control-expose-headers': 'x-fc-source, x-fc-age',
      'x-fc-source': source,
      'x-fc-age': String(Math.max(0, Math.round(ageMs / 1000))),
      'cache-control': 'no-store',
    },
  });
}

async function handleIcal(url, env) {
  const target = url.searchParams.get('url') || '';
  if (!target) return text('Missing url parameter', 400);

  let parsed;
  try {
    parsed = new URL(target);
  } catch {
    return text('Bad url parameter', 400);
  }

  if (parsed.protocol !== 'https:') {
    return text('Only https URLs are allowed', 400);
  }
  if (!ICAL_ALLOWED_HOSTS.has(parsed.hostname)) {
    return text('Host not allowed: ' + parsed.hostname, 403);
  }

  const kv = env && env.LOGBOOK ? env.LOGBOOK : null;
  let key = null, cached = null, age = Infinity;
  if (kv) {
    try {
      key = await icalKey(parsed.toString());
      const hit = await kv.getWithMetadata(key);
      if (hit && hit.value) {
        cached = hit.value;
        const at = hit.metadata && hit.metadata.at;
        if (at) age = Date.now() - at;
      }
    } catch { /* KV unavailable → behave as before, just without the safety net */ }
  }

  // Fresh enough that asking Google again would only risk the rate limit.
  if (cached && age < ICAL_MIN_INTERVAL_MS) return icalResponse(cached, age, 'cached');

  let res, body = '';
  try {
    res = await fetch(parsed.toString(), {
      cf: { cacheTtl: 300, cacheEverything: true },
      headers: { 'accept': 'text/calendar, text/plain, */*' },
    });
    body = await res.text();
  } catch (err) {
    if (cached) return icalResponse(cached, age, 'stale');
    return text('Upstream unreachable: ' + err.message, 502);
  }

  // Only a real calendar counts as success — Google answers rate limits and
  // sign-in walls with 200-plus-HTML often enough that status alone lies.
  const looksLikeCalendar = body.trimStart().startsWith('BEGIN:VCALENDAR');
  if (res.ok && looksLikeCalendar) {
    if (kv && key) {
      try {
        // Refresh the copy even when the bytes are identical: `at` is what the
        // min-interval check reads, so letting it go stale would mean asking
        // Google again on every single sync — the thing that got us limited.
        await kv.put(key, body, {
          metadata: { at: Date.now(), bytes: body.length },
          expirationTtl: ICAL_CACHE_TTL_S,
        });
      } catch { /* storing the fallback is best-effort */ }
    }
    return icalResponse(body, 0, 'live');
  }

  if (cached) return icalResponse(cached, age, 'stale');
  // Nothing stored yet, so the caller does need to hear about it — but as a
  // sentence, not as Google's HTML error page.
  const why = res.status === 429
    ? 'Google is rate-limiting the calendar feed. It clears on its own in a few minutes.'
    : `Calendar upstream returned HTTP ${res.status}.`;
  return text(why, res.status === 429 ? 429 : 502);
}

// ---------- /logbook --------------------------------------------------------

// The PWA POSTs its full logbook as one iCalendar document; Apple/Google
// Calendar subscribes to the GET URL. One KV key per token, no index.

async function handleLogbookPut(request, env, token) {
  const len = parseInt(request.headers.get('content-length') || '0', 10);
  if (len > 1_000_000) return text('Too large', 413);

  const ct = (request.headers.get('content-type') || '').toLowerCase();
  if (!ct.startsWith('text/calendar') && !ct.startsWith('text/plain')) {
    return text('Expected text/calendar', 415);
  }

  const body = await request.text();
  if (body.length > 1_000_000) return text('Too large', 413);
  if (!body.trimStart().startsWith('BEGIN:VCALENDAR')) {
    return text('Not an iCalendar document', 400);
  }

  await env.LOGBOOK.put('ics:' + token, body, {
    metadata: { updatedAt: Date.now(), bytes: body.length },
  });

  return new Response(JSON.stringify({ ok: true, bytes: body.length }), {
    status: 200,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'access-control-allow-origin': '*',
      'cache-control': 'no-store',
    },
  });
}

async function handleLogbookGet(env, token) {
  const body = await env.LOGBOOK.get('ics:' + token);
  if (body == null) return text('No logbook published for this token', 404);
  return new Response(body, {
    status: 200,
    headers: {
      'content-type': 'text/calendar; charset=utf-8',
      'access-control-allow-origin': '*',
      // Apple's subscription poller decides its own refresh cadence; no
      // edge caching so a fresh push is visible on the very next poll.
      'cache-control': 'no-cache',
    },
  });
}

// ---------- /social ---------------------------------------------------------
// A weekly Mac script POSTs a JSON map of per-airport notes; the PWA GETs it.
// Key naming: 'social:<token>'. Value is the raw JSON string.

async function handleSocialPut(request, env, token, merge = false) {
  const len = parseInt(request.headers.get('content-length') || '0', 10);
  if (len > 1_000_000) return text('Too large', 413);

  const ct = (request.headers.get('content-type') || '').toLowerCase();
  if (!ct.startsWith('application/json') && !ct.startsWith('text/plain')) {
    return text('Expected application/json', 415);
  }

  const body = await request.text();
  if (body.length > 1_000_000) return text('Too large', 413);

  // Accept THREE shapes so the phone side can be as dumb as possible:
  //   1. a map              { "TLV": "note", "CDG - Paris": "note", … }
  //   2. a list of notes    [ { "title": "TLV", "body": "note" }, … ]
  //   3. plain glued text   note1body <SEP> note2body <SEP> …  where each
  //      note's FIRST line is its title (true for Apple Notes) and <SEP> is a
  //      run of 3+ '=' or a record-separator char. This is what the simplest
  //      possible Shortcut makes: Find Notes → Combine Text → POST. No
  //      dictionary, no repeat, no variables on the phone at all.
  // Everything flattens to [title, bodyText] pairs.
  const pairs = [];
  let obj = null;
  try { obj = JSON.parse(body); } catch { /* not JSON → treat as shape 3 */ }

  if (obj && Array.isArray(obj)) {
    for (const item of obj) {
      if (!item || typeof item !== 'object') continue;
      const k = item.title ?? item.name ?? item.Name ?? item.key ?? '';
      const v = item.body ?? item.text ?? item.note ?? item.value ?? item.Body ?? '';
      pairs.push([k, v]);
    }
  } else if (obj && typeof obj === 'object') {
    for (const [k, v] of Object.entries(obj)) pairs.push([k, v]);
  } else {
    // Shape 3: split the blob into note blocks, first line = title.
    for (const block of body.split(/\n*={3,}\n*|\x1e/)) {
      const lines = block.split(/\r?\n/);
      let i = 0;
      while (i < lines.length && !lines[i].trim()) i++;   // skip leading blanks
      if (i >= lines.length) continue;
      const title = lines[i];
      const rest = lines.slice(i + 1).join('\n').trim();
      pairs.push([title, rest]);
    }
  }

  // Normalise: keep a note only if its title STARTS with a 3–4 letter airport
  // code (optionally followed by " / ICAO", " - City", …); prose titles like
  // "Shopping list" are dropped. Value must be non-empty.
  const clean = {};
  const CODE_RE = /^([A-Za-z]{3,4})(?=$|[\s/·\-–—,:])/;
  for (const [rawKey, rawVal] of pairs) {
    // Apple Notes' modification dates, one JSON string (the app's "Updated …").
    if (rawKey === '_dates' && typeof rawVal === 'string' && rawVal.length < 200000) { clean._dates = rawVal; continue; }
    const m = CODE_RE.exec(String(rawKey || '').trim());
    if (!m) continue;
    const val = String(rawVal == null ? '' : rawVal).trim();
    if (!val) continue;
    clean[m[1].toUpperCase()] = val;
  }

  // Merge mode (POST …/social/<token>/add) writes each airport to its OWN KV
  // key. That matters: an iOS Shortcut posts one note per request inside a
  // Repeat, i.e. several writes within a second or two, and KV reads are only
  // eventually consistent — a read-modify-write of a single shared blob loses
  // notes when a request reads a copy from before the previous one landed
  // (observed: 4 notes posted, 2 survived). Independent keys have no such
  // race. handleSocialGet reassembles them.
  if (merge) {
    const codes = Object.keys(clean);
    await Promise.all(codes.map(code =>
      env.LOGBOOK.put(noteKey(token, code), clean[code], {
        metadata: { updatedAt: Date.now() },
      })));
    await env.LOGBOOK.put(versionKey(token), String(Date.now()));
    // Deliberately NO running total here. KV's list index lags writes by a few
    // seconds, so a count computed mid-loop reads low and looks like the sync
    // is failing when it isn't. Report what THIS request stored; the feed URL
    // is the place to see the full set once it settles.
    return json({ ok: true, saved: codes });
  }

  // Replace mode (the bare route) is authoritative: it overwrites the blob AND
  // drops the per-note keys, so posting {} is a genuine full reset.
  const stored = JSON.stringify(clean);
  await env.LOGBOOK.put('social:' + token, stored, {
    metadata: { updatedAt: Date.now(), keys: Object.keys(clean).length },
  });
  try { await clearSocialNotes(env, token); } catch { /* best effort */ }
  // A content fingerprint, so re-sending identical notes doesn't make every
  // device download them again.
  await env.LOGBOOK.put(versionKey(token), await shortHash(stored));

  return json({ ok: true, airports: Object.keys(clean).length });
}

// ---- Feed version ----
// The feed runs to ~500 KB of notes. The app checks for changes every time
// it comes to the foreground; downloading half a megabyte each time to find
// nothing new would be a real cost on roaming data. So every write records a
// short version string, and GET /social/<token>.ver returns just that — the
// app fetches the full feed only when it changes. A plain GET with no custom
// headers, so no CORS preflight and nothing to expose.
function versionKey(token) { return `socialv:${token}`; }

async function shortHash(str) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(str));
  return [...new Uint8Array(buf)].slice(0, 8).map(b => b.toString(16).padStart(2, '0')).join('');
}

async function handleSocialVersion(env, token) {
  const v = await env.LOGBOOK.get(versionKey(token));
  // No version yet (a feed written before versions existed): say so, and the
  // app simply falls back to fetching the feed itself.
  return v ? text(v, 200) : text('', 404);
}

// Per-note KV key. One key per airport code → writes never collide.
function noteKey(token, code) { return `socialn:${token}:${code}`; }

// Reassemble the full map: the whole-map blob first, then the per-note keys
// (which win, being the newer mechanism).
async function readSocialMap(env, token) {
  const out = {};
  try {
    const blob = await env.LOGBOOK.get('social:' + token);
    if (blob) {
      const parsed = JSON.parse(blob);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) Object.assign(out, parsed);
    }
  } catch { /* corrupt blob → ignore it */ }
  const prefix = noteKey(token, '');
  let cursor;
  do {
    const res = await env.LOGBOOK.list({ prefix, cursor });
    cursor = res.list_complete ? null : res.cursor;
    const vals = await Promise.all(res.keys.map(k => env.LOGBOOK.get(k.name)));
    res.keys.forEach((k, i) => {
      if (vals[i] != null) out[k.name.slice(prefix.length)] = vals[i];
    });
  } while (cursor);
  return out;
}

async function clearSocialNotes(env, token) {
  const prefix = noteKey(token, '');
  let cursor;
  do {
    const res = await env.LOGBOOK.list({ prefix, cursor });
    cursor = res.list_complete ? null : res.cursor;
    await Promise.all(res.keys.map(k => env.LOGBOOK.delete(k.name)));
  } while (cursor);
}

async function handleSocialGet(env, token) {
  const map = await readSocialMap(env, token);
  if (!Object.keys(map).length) {
    return text('No social notes published for this token', 404);
  }
  return new Response(JSON.stringify(map), {
    status: 200,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'access-control-allow-origin': '*',
      'cache-control': 'no-cache',
    },
  });
}

// ---------- helpers ---------------------------------------------------------

function json(obj, status = 200) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'access-control-allow-origin': '*',
      'cache-control': 'no-store',
    },
  });
}

function text(body, status) {
  return new Response(body, {
    status,
    headers: {
      'content-type': 'text/plain; charset=utf-8',
      'access-control-allow-origin': '*',
      'cache-control': 'no-store',
    },
  });
}

// ---------- /pge ------------------------------------------------------------
// Launch sites for the Sky Monkeys (xcsky) PWA, which ranks takeoffs.
//
// First choice is ParaglidingEarth's read-only bounding-box endpoint (PGE sends
// no Access-Control header, so the browser can't read it directly). When PGE
// is down (the whole site has answered an Infomaniak "Site en maintenance" 503
// since late Oct 2026) we fall back to the DHV flying-site database, as served
// keyless by pg.vrana.cz (the backend of the Windy "pg-mapa" plugin): ~5,700
// launches, each with its usable wind sectors in degrees. Fallback sites are
// returned in PGE's own GeoJSON shape (N…NW weights 0/1/2), so the app parses
// both the same way; `x-takeoffs-source` says which one answered.
//
// The box is clamped so it can't be used to pull the whole planet, and good
// answers are cached hard (launch data changes on the order of days).
//
//   GET /pge?n=<lat>&s=<lat>&e=<lon>&w=<lon>[&limit=<n>]
async function handlePge(url) {
  const n = parseFloat(url.searchParams.get('n'));
  const s = parseFloat(url.searchParams.get('s'));
  const e = parseFloat(url.searchParams.get('e'));
  const w = parseFloat(url.searchParams.get('w'));
  if (![n, s, e, w].every(Number.isFinite)) return text('Missing/invalid bbox', 400);
  // Reject absurdly large boxes (keep the upstream query cheap).
  if (n - s > 8 || e - w > 8 || n < s || e < w) return text('Bounding box too large', 400);
  const limit = Math.min(parseInt(url.searchParams.get('limit') || '100', 10) || 100, 200);

  const upstream = 'https://www.paraglidingearth.com/api/geojson/getBoundingBoxSites.php'
    + `?north=${n.toFixed(4)}&south=${s.toFixed(4)}&east=${e.toFixed(4)}&west=${w.toFixed(4)}`
    + `&style=detailled&limit=${limit}`;
  let pgeErr;
  try {
    // Cache only good answers: an upstream outage must not stick for a day.
    const res = await fetch(upstream, {
      cf: { cacheEverything: true, cacheTtlByStatus: { '200-299': 86400, '400-599': 0 } },
      signal: AbortSignal.timeout(8000),
    });
    const body = await res.text();
    // A maintenance page can come back as HTML; only real GeoJSON counts.
    if (res.ok && body.trimStart().startsWith('{')) {
      return pgeJson(body, 'paraglidingearth', 86400);
    }
    pgeErr = `PGE HTTP ${res.status}`;
  } catch (err) {
    pgeErr = 'PGE unreachable: ' + err.message;
  }

  try {
    const sites = await dhvSites();
    const features = [];
    for (const st of sites) {
      if (st.lat < s || st.lat > n || st.lon < w || st.lon > e) continue;
      features.push(st.feature);
      if (features.length >= limit) break;
    }
    return pgeJson(JSON.stringify({ type: 'FeatureCollection', source: 'dhv', features }), 'dhv', 21600);
  } catch (err) {
    return new Response(JSON.stringify({ error: `${pgeErr}; DHV fallback: ${err.message}` }), {
      status: 503,
      headers: { 'content-type': 'application/json; charset=utf-8', 'access-control-allow-origin': '*', 'cache-control': 'no-store' },
    });
  }
}

function pgeJson(body, source, maxAge) {
  return new Response(body, {
    status: 200,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'access-control-allow-origin': '*',
      'access-control-expose-headers': 'x-takeoffs-source',
      'x-takeoffs-source': source,
      'cache-control': `public, max-age=${maxAge}`,
    },
  });
}

// The DHV list is one ~1.7 MB file for the whole world: fetch it at most every
// 12 h per isolate (plus the edge cache), never per request.
const DHV_URL = 'https://pg.vrana.cz/xcontest/dhv.php';
const PGE_DIRS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
let dhvCache = null;   // { at, sites: [{lat, lon, feature}] }

async function dhvSites() {
  if (dhvCache && Date.now() - dhvCache.at < 12 * 3600e3) return dhvCache.sites;
  const res = await fetch(DHV_URL, {
    headers: { 'user-agent': 'SkyMonkeys-PWA takeoff proxy' },
    cf: { cacheEverything: true, cacheTtlByStatus: { '200-299': 43200, '400-599': 0 } },
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const raw = await res.text();
  const i = raw.indexOf('{"data"');          // skip any PHP warning printed ahead of the JSON
  if (i < 0) throw new Error('no data');
  const sites = [];
  for (const d of JSON.parse(raw.slice(i)).data || []) {
    const lat = +d.latitude, lon = +d.longitude;
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    const dirs = dhvDirs(d.wind_usable);
    if (!dirs) continue;                       // no wind sector → can't be ranked
    const props = {
      name: d.name || 'Takeoff',
      paragliding: '1', thermals: '1',
      takeoff_altitude: d.altitude != null ? String(d.altitude) : '',
      pge_site_id: `dhv-${lat.toFixed(5)},${lon.toFixed(5)}`,
      pge_link: d.url || 'https://www.dhv.de/db3/gelaende/',
      source: 'dhv',
      ...dirs,
    };
    sites.push({ lat, lon, feature: { type: 'Feature', geometry: { type: 'Point', coordinates: [lon, lat] }, properties: props } });
  }
  if (!sites.length) throw new Error('empty list');
  dhvCache = { at: Date.now(), sites };
  return sites;
}

/** DHV usable sectors [[from°, to°], …] (clockwise) → PGE weights {N:'2', NE:'1', …}:
 *  2 when the compass point lies in a sector, 1 when a sector only clips its
 *  ±22.5° slice. Null when no sector is given. */
function dhvDirs(sectors) {
  if (!Array.isArray(sectors) || !sectors.length) return null;
  const inside = (deg, a, b) => ((deg - a + 360) % 360) <= ((b - a + 360) % 360);
  const out = {};
  let any = false;
  PGE_DIRS.forEach((d, k) => {
    const c = k * 45;
    let wgt = 0;
    for (const sec of sectors) {
      if (!Array.isArray(sec) || sec.length < 2) continue;
      const a = +sec[0], b = +sec[1];
      if (!Number.isFinite(a) || !Number.isFinite(b)) continue;
      if (inside(c, a, b)) { wgt = 2; break; }
      // Clips the slice: an edge of the sector falls within ±22.5° of c.
      if (inside(a, (c + 337.5) % 360, (c + 22.5) % 360) || inside(b, (c + 337.5) % 360, (c + 22.5) % 360)) wgt = 1;
    }
    out[d] = String(wgt);
    if (wgt) any = true;
  });
  return any ? out : null;
}
