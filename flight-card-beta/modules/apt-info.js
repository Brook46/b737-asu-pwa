// Airport key limits — a fold above the Personal note in the airport
// window. Read-only, the same for every pilot, shipped with the app
// (data/aptinfo.json): clearance timing, APU, reverse thrust, NADP, night,
// each cut to the limit itself, with its source and date. Sources are public
// only — national AIPs, the airport operators' own published regulations,
// and (marked older) Boeing's airport noise pages. No company documents.
// Elevation from data/divdb.json (OurAirports, public domain).
import { loadDb } from './route-info.js?v=375';

let infoP = null;
function loadInfo() {
  if (!infoP) infoP = fetch('./data/aptinfo.json').then(r => r.ok ? r.json() : { a: {} }).catch(() => { infoP = null; return { a: {} }; });
  return infoP;
}
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// Colours, so the eye lands on the limit: a time window (2200–0500 LT) in
// orange, a "no / idle / none / banned" in red, a minutes figure against
// TOBT / EOBT / STD (TOBT −15, +20) in blue.
const fmt = (s) => esc(s)
  .replace(/==(.+?)==/g, '$1')
  .replace(/\b(\d{4})\s?[–-]\s?(\d{4})(\s?LT)?/g, '<span class="ai-t">$1–$2$3</span>')
  .replace(/\b((?:EOBT|TOBT|TSAT|CTOT|SOBT|STD|ETD|ATA|dep|boarding|on-block|on-stand|arrival)\s?[−+±]\s?\d+|[−+±]\d+(?:\/[−+]?\d+)?)\b/g, '<span class="ai-m">$1</span>')
  .replace(/\b(no|none|not|banned|idle|avoid|minimal|only)\b/gi, '<span class="ai-x">$1</span>');

async function lookup(icao) {
  const code = String(icao || '').trim().toUpperCase();
  const [db, info] = await Promise.all([loadDb().catch(() => null), loadInfo()]);
  // The app mostly names airports by IATA (CDG, as on the roster); both data
  // files are keyed by ICAO (LFPG), so translate first.
  const k = (db?.a?.[code] || info?.a?.[code]) ? code : (db?.byIata?.get(code) || code);
  const a = db?.a?.[k];
  return { k, elev: a && Number.isFinite(Number(a[2])) ? Number(a[2]) : null, e: info?.a?.[k] || null };
}
// For the fold above the Personal note: '' when there's nothing to show.
// Approaches per runway end, from the AIP's radio aids (AD 2.19: each ILS
// and its category) and chart list (AD 2.24: RNP, VOR, NDB…):
// e.app = { '26L': ['ILS III', 'RNP'], … }. CAT III green, I/II blue.
const rwyKey = (r) => { const m = /^(\d\d)([LCR]?)$/.exec(r); return m ? Number(m[1]) * 3 + ' LCR'.indexOf(m[2] || ' ') : 999; };
function appHtml(app) {
  const ends = Object.keys(app || {}).sort((a, b) => rwyKey(a) - rwyKey(b));
  if (!ends.length) return '';
  const chip = (x) => {
    const cls = /^ILS III/.test(x) ? 'ap-3' : /^ILS/.test(x) ? 'ap-ils' : /^(GLS)/.test(x) ? 'ap-ils' : 'ap-np';
    return `<span class="ap ${cls}">${esc(x)}</span>`;
  };
  const rows = ends.map(r => `<div class="ap-rwy"><b>${esc(r)}</b><span>${(app[r].length ? app[r] : ['visual']).map(chip).join('')}</span></div>`).join('');
  return `<div class="ai-row ai-app"><b>Approach</b><div class="ap-grid">${rows}</div></div>`;
}
export async function infoHtml(icao) {
  const { k, elev, e } = await lookup(icao);
  const el = elev != null ? `<div class="ai-elev">Elevation ${elev.toLocaleString('en-US')} ft</div>` : '';
  if (!e || (!e.items?.length && !e.app)) return '';
  const body = (e.items || []).map(([lab, txt]) => `<div class="ai-row"><b>${esc(lab)}</b><span>${fmt(txt)}</span></div>`).join('');
  const srcs = [e.src, e.appSrc && e.appSrc !== e.src ? `approaches: ${e.appSrc}` : ''].filter(Boolean).join(' · ');
  const src = `<p class="ai-src${e.old ? ' is-old' : ''}">${esc(srcs)}${e.url ? ` · <a class="note-link" href="${esc(e.url)}" target="_blank" rel="noopener">source</a>` : ''} · check NOTAMs</p>`;
  return el + body + appHtml(e.app) + src;
}
// One line for the folded summary: "LFPG · Clearance TOBT −15 · Reverse idle 2200–0500 LT".
export async function infoPeek(icao) {
  const { k, e } = await lookup(icao);
  if (!e || !(e.items?.length || e.app)) return '';
  const pick = (e.items || []).filter(([l]) => /^(Clearance|Reverse|Night)$/.test(l)).slice(0, 2);
  return esc(k) + (pick.length ? ' · ' + pick.map(([l, t]) => `${esc(l)} ${esc(t.split(' · ')[0])}`).join(' · ') : '');
}
export async function hasInfo(icao) {
  const c = String(icao || '').trim().toUpperCase();
  const [db, i] = await Promise.all([loadDb().catch(() => null), loadInfo()]);
  return !!(i?.a?.[c] || i?.a?.[db?.byIata?.get(c)]);
}
