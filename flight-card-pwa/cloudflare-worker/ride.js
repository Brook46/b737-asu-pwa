// ride.js — the crew-transport ride page, read for Flight Card's Ride window.
//
// The pilot's ride link (an appbyweb "VisaPass" page, one per ride or per
// passenger) shows the taxi on a map. Browsers can't read it from the app
// (no CORS), so the worker opens it for the app: the page itself (driver,
// phone, passengers, the ride's keys in window.passConfig), then the same
// position request the page makes every ~10 s (pa2.php). Nothing is stored
// here; the link only passes through. Only that host is accepted, so this is
// not an open proxy.

const HOST = 'webapps.appbyweb.net';
const UA = 'Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';

// The ride link → its parts, or null if it isn't one.
export function rideUrl(raw) {
  let u;
  try { u = new URL(String(raw || '').trim()); } catch { return null; }
  if (u.protocol !== 'https:' || u.hostname !== HOST) return null;
  const m = u.pathname.match(/^\/([A-Za-z][A-Za-z0-9_-]{1,40})\/([0-9.]{1,10})\/(?:index\.php)?$/);
  const k = u.searchParams.get('k') || '';
  if (!m || !/^[A-Za-z0-9]{6,80}$/.test(k)) return null;
  const dir = `https://${HOST}/${m[1]}/${m[2]}/`;
  return { page: `${dir}index.php?k=${k}`, pos: `${dir}pa2.php` };
}

// The inner HTML of the element with this id (divs/spans/sections balanced).
export function blockById(html, id) {
  const re = new RegExp(`<([a-zA-Z][a-zA-Z0-9]*)\\b[^>]*\\bid=["']${id}["'][^>]*>`, 'i');
  const m = re.exec(html);
  if (!m) return '';
  const tag = m[1].toLowerCase();
  const tagRe = new RegExp(`<(/?)${tag}\\b[^>]*>`, 'gi');
  tagRe.lastIndex = m.index + m[0].length;
  let depth = 1, t;
  while ((t = tagRe.exec(html))) {
    depth += t[1] ? -1 : 1;
    if (!depth) return html.slice(m.index + m[0].length, t.index);
  }
  return html.slice(m.index + m[0].length);
}

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
// Visible text, one line per block / <br>, empty lines and scripts dropped.
export function textLines(html, inline = '') {
  return String(html || '')
    .replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, '')
    // Inline formatting joins; every other tag ends a line (the page glues
    // its panel title, "no passengers" and Close into one run otherwise).
    .replace(/<\/?(b|strong|em|u|small|bdi|font|sub|sup)\b[^>]*>/gi, inline)
    .replace(/<[^>]+>/g, '\n')
    .replace(/&(#\d+|#x[0-9a-f]+|\w+);/gi, (s, e) => e[0] === '#'
      ? String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : +e.slice(1))
      : ENT[e.toLowerCase()] ?? s)
    .split('\n').map(s => s.replace(/\s+/g, ' ').trim()).filter(Boolean);
}

// window.passConfig = {...}; → the object, or null.
export function passConfig(html) {
  const m = /passConfig\s*=\s*(\{[\s\S]*?\})\s*;/.exec(html);
  if (!m) return null;
  try { return JSON.parse(m[1]); } catch { return null; }
}

const PANEL_NOISE = /^(×|נוסעים בנסיעה|לא נמצאו נוסעים להצגה|סגור|close)$/i;

// The page → what the app shows. Exported for the tests (synthetic HTML).
export function parsePage(html) {
  const cfg = passConfig(html) || {};
  const sD = cfg.sD || {};
  const phone = textLines(blockById(html, 'bBottomDrvPhone')).join(' ').replace(/[^0-9+*#-]/g, '');
  return {
    active: !!(sD.trkID || sD.dvHS),
    trk: String(sD.trkID || ''),
    phone,
    title: textLines(blockById(html, 'title')),
    top: textLines(blockById(html, 'bTop')),
    bottom: textLines(blockById(html, 'bBottom')),
    // A badge letter before a name (<b>ב</b>דנה) stays a word of its own.
    passengers: textLines(blockById(html, 'passengerPanel'), ' ').filter(s => !PANEL_NOISE.test(s)),
    sD,
  };
}

export async function handleRide(request, env, url, { json }) {
  const r = rideUrl(url.searchParams.get('u'));
  if (!r) return json({ error: 'Not a ride link' }, 400);
  const res = await fetch(r.page, { headers: { 'user-agent': UA, 'accept-language': 'he,en' }, redirect: 'follow' });
  if (!res.ok) return json({ error: `Ride page ${res.status}` }, 502);
  const cookies = (res.headers.getSetCookie?.() || [res.headers.get('set-cookie') || ''])
    .map(c => c.split(';')[0]).filter(Boolean).join('; ');
  const html = await res.text();
  const p = parsePage(html);
  const out = { active: p.active, trk: p.trk, phone: p.phone, title: p.title, top: p.top, bottom: p.bottom, passengers: p.passengers, pos: null };
  // The page only polls when the ride has a driver (dvHS); so do we.
  if (p.sD && p.sD.dvHS) {
    try {
      const body = new URLSearchParams();
      for (const [k, v] of Object.entries(p.sD)) body.set(k, v == null ? '' : String(v));
      const pr = await fetch(r.pos, {
        method: 'POST', body,
        headers: { 'user-agent': UA, 'content-type': 'application/x-www-form-urlencoded; charset=UTF-8',
          'x-requested-with': 'XMLHttpRequest', referer: r.page, ...(cookies ? { cookie: cookies } : {}) },
      });
      const j = JSON.parse(await pr.text());
      const st = parseInt(j.pStatus, 10);
      out.pos = {
        trip: !(j.Check === 0 || j.Check === '0' || st === 999 || st === 50),
        status: Number.isFinite(st) ? st : null,
        ageMin: Number.isFinite(parseInt(j.pmin, 10)) ? parseInt(j.pmin, 10) : null,
        lat: +j.lat || null, lng: +j.lng || null, dir: +j.dir || 0, spd: +j.spd || 0,
      };
    } catch { out.pos = { error: true }; }
  }
  return json(out);
}
