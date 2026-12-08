// Airport general information — the airport window's Info tab. Read-only,
// the same for every pilot, shipped with the app:
//  - elevation and runways from data/divdb.json (OurAirports, public domain);
//  - the points a crew wants before departure — clearance timing, start-up,
//    APU, reverse thrust, night rules, NADP, de-icing — taken from each
//    country's official AIP (AD 2.2 / 2.20 / 2.21), in data/aptinfo.json,
//    each with its source and AIRAC date. Public sources only: no company
//    documents go into this file.
import { loadDb } from './route-info.js?v=367';

let infoP = null;
function loadInfo() {
  if (!infoP) infoP = fetch('./data/aptinfo.json').then(r => r.ok ? r.json() : { a: {} }).catch(() => { infoP = null; return { a: {} }; });
  return infoP;
}
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// ==text== in the data marks a key limit (highlighted).
const fmt = (s) => esc(s).replace(/==(.+?)==/g, '<mark data-c="yellow">$1</mark>');

export async function infoHtml(icao) {
  const code = String(icao || '').trim().toUpperCase();
  const [db, info] = await Promise.all([loadDb().catch(() => null), loadInfo()]);
  // The app mostly names airports by IATA (CDG, as on the roster); both data
  // files are keyed by ICAO (LFPG), so translate first.
  const k = (db?.a?.[code] || info?.a?.[code]) ? code : (db?.byIata?.get(code) || code);
  const a = db?.a?.[k];
  const rows = [];
  if (a) {
    rows.push(['Elevation', `${Number(a[2]).toLocaleString('en-US')} ft`]);
    const rw = (a[8] || []).filter(r => r && r[1]).map(r => `${esc(r[0])} ${Number(r[1]).toLocaleString('en-US')} × ${r[2] || '—'} ft`);
    if (rw.length) rows.push(['Runways', rw.join(' · '), true]);
  }
  const e = info?.a?.[k];
  for (const [lab, txt] of (e?.items || [])) rows.push([lab, txt]);
  if (!rows.length) return `<p class="muted small">No general information for ${esc(k)} yet.</p>`;
  const body = rows.map(([lab, txt, raw]) => `<div class="ai-row"><b>${esc(lab)}</b><span>${raw ? txt : fmt(txt)}</span></div>`).join('');
  const src = e ? `<p class="ai-src">From the ${esc(e.src)}${e.url ? ` · <a class="note-link" href="${esc(e.url)}" target="_blank" rel="noopener">AIP</a>` : ''}. Check NOTAMs and the current AIP / 10-1P.</p>`
    : `<p class="ai-src">Elevation and runways: OurAirports. No AIP points for this airport yet.</p>`;
  return body + src;
}
export async function hasInfo(icao) {
  const c = String(icao || '').trim().toUpperCase();
  const [db, i] = await Promise.all([loadDb().catch(() => null), loadInfo()]);
  return !!(i?.a?.[c] || i?.a?.[db?.byIata?.get(c)]);
}
