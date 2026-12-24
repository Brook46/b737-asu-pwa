// groutes.js — Google's drive times for everyone's Ride window, without a key
// on the device.
//
//   POST /groutes  { from:[lat,lng], to:[lat,lng], dep:ms|0 } → { routes }
//   GET  /gmapkey  → { key }   the map-only browser key
//
// Two worker secrets: GOOGLE_ROUTES_KEY (never leaves here) and
// GOOGLE_MAPS_KEY (Maps JavaScript API only, the app's address only; Google's
// map needs its key on the page, so that one is limited rather than hidden).
//
// Free allowance (2026-12): 5,000 live-traffic route requests a month. DAY_MAX
// keeps inside it (Google Cloud doesn't let this project set its own). Places are never
// stored: the count is a number, an address is only kept as a one-way hash for
// a day, and an answer is cached 90 s under rounded points.

const ORIGINS = new Set(['https://brook46.github.io']);
export const DAY_MAX = 150;       // all users, a day (UTC)
export const ONE_MAX = 60;        // one address, a day
export const MAP_MAX = 300;       // maps opened, a day
const okOrigin = (r) => ORIGINS.has(r.headers.get('origin') || '');

// Israel only: enough for the ride, and no use to anyone else.
export function parseAsk(b) {
  const p = (x) => Array.isArray(x) && x.length === 2 && x.every(Number.isFinite)
    && x[0] > 29.3 && x[0] < 33.5 && x[1] > 34.1 && x[1] < 35.95 ? { latitude: +x[0].toFixed(4), longitude: +x[1].toFixed(4) } : null;
  const from = p(b?.from), to = p(b?.to);
  if (!from || !to) return null;
  const now = Date.now(), dep = Number(b.dep) || 0;
  return { from, to, dep: dep > now + 120000 && dep < now + 7 * 86400e3 ? Math.round(dep / 60000) * 60000 : 0 };
}

async function hash(s) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(d)].slice(0, 8).map(x => x.toString(16).padStart(2, '0')).join('');
}

export async function handleGoogle(request, env, url, { json }) {
  if (!okOrigin(request)) return json({ error: 'Not allowed' }, 403);
  if (url.pathname === '/gmapkey') {
    if (!env.GOOGLE_MAPS_KEY || !env.LOGBOOK) return json({ error: 'off' }, 503);
    // One key handed out ≈ one map opened: 10,000 are free a month.
    const k = `gmaps:${new Date().toISOString().slice(0, 10)}`, n = Number(await env.LOGBOOK.get(k)) || 0;
    if (n >= MAP_MAX) return json({ error: 'limit' }, 429);
    await env.LOGBOOK.put(k, String(n + 1), { expirationTtl: 172800 });
    return json({ key: env.GOOGLE_MAPS_KEY }, 200);
  }
  if (request.method !== 'POST') return json({ error: 'POST only' }, 405);
  if (!env.GOOGLE_ROUTES_KEY || !env.LOGBOOK) return json({ error: 'off' }, 503);
  let ask = null;
  try { ask = parseAsk(await request.json()); } catch {}
  if (!ask) return json({ error: 'Bad request' }, 400);

  const cache = globalThis.caches?.default;
  const id = await hash(JSON.stringify([ask.from, ask.to, Math.round(ask.dep / 600000)]));
  const ck = new Request(`https://groutes.internal/${id}`);
  const hit = cache && await cache.match(ck);
  if (hit) return json(await hit.json(), 200);

  const day = new Date().toISOString().slice(0, 10), kv = env.LOGBOOK;
  const kAll = `groutes:${day}`, kOne = `groutes:${day}:${await hash(`${day}|${request.headers.get('cf-connecting-ip') || ''}`)}`;
  const [all, one] = (await Promise.all([kv.get(kAll), kv.get(kOne)])).map(n => Number(n) || 0);
  if (all >= DAY_MAX || one >= ONE_MAX) return json({ error: 'limit' }, 429);
  await Promise.all([kv.put(kAll, String(all + 1), { expirationTtl: 172800 }), kv.put(kOne, String(one + 1), { expirationTtl: 172800 })]);

  const pt = (latLng) => ({ location: { latLng } });
  const r = await fetch('https://routes.googleapis.com/directions/v2:computeRoutes', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-goog-api-key': env.GOOGLE_ROUTES_KEY,
      referer: 'https://brook46.github.io/',      // the key only answers the app's address
      'x-goog-fieldmask': 'routes.duration,routes.staticDuration,routes.distanceMeters,routes.polyline.encodedPolyline,routes.description' },
    body: JSON.stringify({ origin: pt(ask.from), destination: pt(ask.to), travelMode: 'DRIVE', routingPreference: 'TRAFFIC_AWARE_OPTIMAL',
      computeAlternativeRoutes: true, languageCode: 'he', ...(ask.dep ? { departureTime: new Date(ask.dep).toISOString() } : {}) }),
  });
  // Google's own words stay in the log: they can name the project.
  if (!r.ok) { console.log('groutes', r.status, (await r.text()).slice(0, 300)); return json({ error: `Google ${r.status}` }, r.status === 429 ? 429 : 502); }
  const out = { routes: (await r.json()).routes || [] };
  if (cache) await cache.put(ck, new Response(JSON.stringify(out), { headers: { 'cache-control': 'max-age=90' } }));
  return json(out, 200);
}
