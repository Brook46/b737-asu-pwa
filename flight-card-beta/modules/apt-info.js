// Airport general information — the airport window's Info tab. Read-only,
// the same for every pilot, shipped with the app:
//  - elevation from data/divdb.json (OurAirports, public domain);
//  - the points a crew wants before departure — clearance timing, start-up,
//    APU, reverse thrust, night rules, NADP, de-icing — taken from each
//    country's official AIP (AD 2.2 / 2.20 / 2.21), in data/aptinfo.json,
//    each with its source and AIRAC date. Public sources only: no company
//    documents go into this file.
import { loadDb } from './route-info.js?v=368';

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
  const e = info?.a?.[k];
  // Short: elevation as one small line, then only the limits that matter at
  // the gate — clearance, APU, reverse, NADP, night.
  const elev = a && Number.isFinite(Number(a[2])) ? `<div class="ai-elev">Elevation ${Number(a[2]).toLocaleString('en-US')} ft</div>` : '';
  if (!e || !e.items?.length) return `${elev}<p class="ai-none">No AIP limits for ${esc(k)} yet.</p>`;
  const body = e.items.map(([lab, txt]) => `<div class="ai-row"><b>${esc(lab)}</b><span>${fmt(txt)}</span></div>`).join('');
  const src = `<p class="ai-src">${esc(e.src)}${e.url ? ` · <a class="note-link" href="${esc(e.url)}" target="_blank" rel="noopener">AIP</a>` : ''} · check NOTAMs</p>`;
  return elev + body + src;
}
export async function hasInfo(icao) {
  const c = String(icao || '').trim().toUpperCase();
  const [db, i] = await Promise.all([loadDb().catch(() => null), loadInfo()]);
  return !!(i?.a?.[c] || i?.a?.[db?.byIata?.get(c)]);
}
