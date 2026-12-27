// plain.js — METAR, TAF and NOTAMs in plain words, in a window. Each code
// stands beside its meaning; a code this doesn't know is shown as it is and
// said to be untranslated, never guessed. The original is always there.

import { bottomLine, validity } from './notam-brief.js?v=453';
import { showOverlay, hideOverlay } from './ui.js?v=453';

// ---------- Weather ----------
const DESC = { MI: 'shallow', PR: 'partial', BC: 'patches of', DR: 'low drifting', BL: 'blowing', FZ: 'freezing' };
const PHEN = { DZ: 'drizzle', RA: 'rain', SN: 'snow', SG: 'snow grains', IC: 'ice crystals', PL: 'ice pellets', GR: 'hail', GS: 'small hail or snow pellets', UP: 'unknown precipitation',
  BR: 'mist', FG: 'fog', FU: 'smoke', VA: 'volcanic ash', DU: 'widespread dust', SA: 'sand', HZ: 'haze', PO: 'dust or sand whirls', SQ: 'squalls', FC: 'funnel cloud', SS: 'sandstorm', DS: 'duststorm' };
const PRECIP = /^(DZ|RA|SN|SG|IC|PL|GR|GS|UP)$/;
const CLOUD = { FEW: 'Few clouds (1–2 eighths)', SCT: 'Scattered clouds (3–4 eighths)', BKN: 'Broken clouds (5–7 eighths)', OVC: 'Overcast (8 eighths)' };
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const num = (n) => Number(n).toLocaleString('en-US');
const and = (a) => a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1];

export function wxWord(tok) {
  const m = /^(RE)?(\+|-|VC)?(MI|PR|BC|DR|BL|SH|TS|FZ)?((?:DZ|RA|SN|SG|IC|PL|GR|GS|UP|BR|FG|FU|VA|DU|SA|HZ|PO|SQ|FC|SS|DS)*)$/.exec(tok);
  if (!m || !(m[3] || m[4])) return '';
  const [, re, pre, d, ph] = m;
  const codes = ph.match(/../g) || [];
  if (!codes.length && d !== 'TS' && d !== 'SH') return '';
  if (pre === '+' && codes[0] === 'FC') return 'Tornado or waterspout';
  const force = pre === '+' ? 'heavy ' : pre === '-' ? 'light ' : '';
  const names = and(codes.map(c => PHEN[c]));
  let s;
  if (d === 'TS') s = codes.length ? `thunderstorm with ${force}${names}` : 'thunderstorm';
  else if (d === 'SH') s = codes.length ? `${force}${names} showers` : 'showers';
  else s = `${force}${d ? DESC[d] + ' ' : ''}${names}`;
  if (!codes.some(c => PRECIP.test(c)) && force) s = s.replace(/^heavy /, 'severe ');
  if (pre === 'VC') s += ' in the vicinity (not at the airport)';
  return cap((re ? 'recent ' : '') + s);
}
const ord = (d) => { const n = +d; return n + (n % 100 > 10 && n % 100 < 14 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th'); };
const span = (a) => { const [f, t] = [a.slice(0, 4), a.slice(5)]; const h = (x) => `${x.slice(2)}:00Z`;
  return f.slice(0, 2) === t.slice(0, 2) ? `${ord(f.slice(0, 2))}, ${h(f).slice(0, 5)} – ${h(t)}` : `${ord(f.slice(0, 2))} ${h(f)} – ${ord(t.slice(0, 2))} ${h(t)}`; };
const vis = (n) => n >= 9999 ? '10 km or more' : n >= 5000 ? `${n / 1000} km` : n === 0 ? 'under 50 m' : `${num(n)} m`;
const DIRS = { N: 'north', NE: 'north-east', E: 'east', SE: 'south-east', S: 'south', SW: 'south-west', W: 'west', NW: 'north-west' };
const temp = (t) => (t[0] === 'M' ? '−' : '') + +t.replace('M', '') + ' °C';

function token(t) {
  let m;
  if (t === 'CAVOK') return 'Cloud and visibility OK: visibility 10 km or more, no cloud below 5,000 ft (or below the highest sector altitude), no CB or TCU, no significant weather';
  if ((m = /^(\d{3}|VRB|\/{3})(\d{2,3})(?:G(\d{2,3}))?(KT|MPS)$/.exec(t))) {
    const u = m[4] === 'KT' ? 'kt' : 'm/s';
    if (m[1] === '000' && +m[2] === 0) return 'Wind calm';
    return `Wind ${m[1] === 'VRB' ? 'from varying directions' : m[1][0] === '/' ? 'direction not reported' : `from ${m[1]}°`}, ${+m[2]} ${u}${m[3] ? `, gusting ${+m[3]} ${u}` : ''}`;
  }
  if ((m = /^(\d{3})V(\d{3})$/.exec(t))) return `Wind direction varying between ${m[1]}° and ${m[2]}°`;
  if ((m = /^(\d{4})(NDV|N|NE|E|SE|S|SW|W|NW)?$/.exec(t))) return `Visibility ${vis(+m[1])}${DIRS[m[2]] ? ` towards the ${DIRS[m[2]]}` : ''}`;
  if ((m = /^([PM])?((?:\d+ )?\d+(?:\/\d+)?)SM$/.exec(t))) return `Visibility ${m[1] === 'P' ? 'more than ' : m[1] === 'M' ? 'less than ' : ''}${m[2]} statute mile${m[2] === '1' ? '' : 's'}`;
  if ((m = /^R(\d{2}[LRC]?)\/([PM])?(\d{4})(?:V([PM])?(\d{4}))?(FT)?\/?([UDN])?$/.exec(t))) {
    const u = m[6] ? 'ft' : 'm', q = (x) => x === 'P' ? 'more than ' : x === 'M' ? 'less than ' : '';
    return `Runway ${m[1]} visual range ${q(m[2])}${num(+m[3])}${m[5] ? ` to ${q(m[4])}${num(+m[5])}` : ''} ${u}${{ U: ', improving', D: ', getting worse', N: ', no change' }[m[7]] || ''}`;
  }
  if (/^R\d{2}[LRC]?\/(CLRD|[\d/]{6}$)/.test(t)) return /CLRD/.test(t) ? `Runway ${t.slice(1).split('/')[0]} cleared of contamination` : '';
  if ((m = /^(FEW|SCT|BKN|OVC|\/{3})(\d{3}|\/{3})(CB|TCU|\/{3})?$/.exec(t)))
    return `${CLOUD[m[1]] || 'Cloud, amount not reported'}${/\d/.test(m[2]) ? ` at ${+m[2] ? num(+m[2] * 100) + ' ft' : 'ground level'}` : ', height not reported'}${{ CB: ', cumulonimbus (thunderstorm cloud)', TCU: ', towering cumulus' }[m[3]] || ''}`;
  if ((m = /^VV(\d{3}|\/{3})$/.exec(t))) return `Sky hidden${/\d/.test(m[1]) ? `, vertical visibility ${num(+m[1] * 100)} ft` : ''}`;
  if ((m = /^(M?\d{2})\/(M?\d{2})$/.exec(t))) return `Temperature ${temp(m[1])}, dew point ${temp(m[2])}`;
  if ((m = /^Q(\d{4})$/.exec(t))) return `QNH ${+m[1]} hPa`;
  if ((m = /^A(\d{2})(\d{2})$/.exec(t))) return `Altimeter ${m[1]}.${m[2]} inHg`;
  if ((m = /^T([XN])(M?\d{2})\/(\d{2})(\d{2})Z$/.exec(t))) return `${m[1] === 'X' ? 'Highest' : 'Lowest'} temperature ${temp(m[2])}, ${ord(m[3])} at ${m[4]}:00Z`;
  if ((m = /^(FM|TL|AT)(\d{2})(\d{2})$/.exec(t))) return `${{ FM: 'From', TL: 'Until', AT: 'At' }[m[1]]} ${m[2]}:${m[3]}Z`;
  const w = { NOSIG: 'No significant change expected in the next 2 hours', NSW: 'No significant weather any more', NSC: 'No significant cloud', NCD: 'No cloud detected (automatic station)',
    SKC: 'Sky clear', CLR: 'No cloud detected', AUTO: 'Automatic report, no observer', COR: 'Corrected report', AMD: 'Amended forecast', NIL: 'No report', CNL: 'Cancelled', WS: 'Wind shear', '//': 'Weather not reported' }[t];
  return w || wxWord(t);
}

const HEADS = { BECMG: 'Becoming', TEMPO: 'At times (under an hour each)' };
// raw → [{ head, code, from, to, rows: [[code, meaning]] }]; meaning '' =
// not translated. `ref` (ms) places the day numbers in a month.
export function decode(raw, ref = Date.now()) {
  // "1 1/2SM" is one group; the "=" at the end isn't one.
  const toks = String(raw || '').toUpperCase().replace(/=/g, ' ').replace(/\b(\d) (\d\/\d)SM\b/g, '$1_$2SM').split(/\s+/).filter(Boolean).map(t => t.replace('_', ' '));
  const at = (dd, hh, mm = 0) => { const d = new Date(ref); let best = NaN;
    for (const k of [-1, 0, 1]) { const x = Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + k, +dd, +hh, +mm); if (!(Math.abs(x - ref) >= Math.abs(best - ref))) best = x; } return best; };
  const secs = [];
  let cur = { head: '', code: '', from: NaN, to: NaN, rows: [] };
  const start = (head, code, from = NaN, to = NaN) => { if (cur.rows.length || cur.head) secs.push(cur); cur = { head, code, from, to, rows: [] }; };
  let i = 0, station = false;
  while (/^(METAR|SPECI|TAF)$/.test(toks[i])) i++;
  for (; i < toks.length; i++) {
    const t = toks[i];
    let m;
    if (!station && /^[A-Z][A-Z0-9]{3}$/.test(t) && !/^(AUTO)$/.test(t)) { station = true; continue; }
    if ((m = /^(\d{2})(\d{2})(\d{2})Z$/.exec(t))) { cur.rows.push([t, `Issued on the ${ord(m[1])} at ${m[2]}:${m[3]}Z`]); continue; }
    if (/^\d{4}\/\d{4}$/.test(t)) { cur.rows.push([t, `Valid ${span(t)}`]); continue; }
    if (t === 'RMK') { cur.rows.push([toks.slice(i).join(' '), 'Remarks — local notes, not translated']); break; }
    if ((m = /^FM(\d{2})(\d{2})(\d{2})$/.exec(t))) { start(`From the ${ord(m[1])}, ${m[2]}:${m[3]}Z`, t, at(m[1], m[2], m[3])); continue; }
    if ((m = /^PROB(\d{2})$/.exec(t)) || t in HEADS) {
      let head = m ? `${m[1]}% chance` : HEADS[t], code = t;
      if (m && toks[i + 1] === 'TEMPO') { head += ', at times (under an hour each)'; code += ' TEMPO'; i++; }
      const p = /^(\d{2})(\d{2})\/(\d{2})(\d{2})$/.exec(toks[i + 1] || '');
      if (p) { i++; start(`${head}: ${span(toks[i])}`, `${code} ${toks[i]}`, at(p[1], p[2]), at(p[3], p[4])); }
      else start(head, code);
      continue;
    }
    if (t === 'WS' && toks[i + 1]) {
      const n = toks[i + 1] === 'ALL' ? 2 : /^(RWY)$/.test(toks[i + 1]) ? 2 : /^R/.test(toks[i + 1]) ? 1 : 0;
      const w = toks.slice(i + 1, i + 1 + n).join(' ');
      cur.rows.push([`WS ${w}`.trim(), `Wind shear${/ALL/.test(w) ? ' on all runways' : w ? ` on runway ${w.replace(/^R(WY ?)?/, '')}` : ''}`]); i += n; continue;
    }
    cur.rows.push([t, token(t)]);
  }
  start('', '');
  // FM holds until the next FM; the rest have their own end.
  secs.forEach((s, k) => { if (/^FM/.test(s.code) && !Number.isFinite(s.to)) { const nx = secs.slice(k + 1).find(x => /^FM/.test(x.code)); s.to = nx ? nx.from : s.from + 36 * 3600e3; } });
  return secs;
}

// ---------- NOTAMs ----------
// ICAO Doc 8400 abbreviations as used in NOTAMs.
const ABBR = Object.fromEntries(`A/G=air-to-ground|ABV=above|ACC=area control|ACFT=aircraft|ACT=active|AD=aerodrome|ADJ=adjacent|ADZ=advised|AGL=above ground|AIRAC=AIRAC|ALS=approach lights|ALT=altitude|ALTN=alternate|AMDT=amendment|AMSL=above sea level|AP=airport|APCH=approach|APP=approach control|APRX=approximately|APV=approval|ARP=aerodrome reference point|ARR=arrival|ASDA=accelerate-stop distance|ATC=ATC|AUTH=authorised|AVBL=available|BCN=beacon|BDRY=boundary|BFR=before|BLW=below|BTN=between|CAT=category|CLSD=closed|CNL=cancelled|COM=communications|COND=condition|CONST=construction|COOR=coordinate|CTC=contact|CTN=caution|CTR=control zone|CWY=clearway|DCT=direct|DEP=departure|DEST=destination|DIST=distance|DLA=delay|DLY=daily|DRG=during|DUR=duration|ELEV=elevation|EMERG=emergency|ENG=engine|EQPT=equipment|EST=estimated|EXC=except|EXER=exercise|EXP=expect|EXTD=extended|FLT=flight|FLTS=flights|FLW=following|FM=from|FNA=final approach|FREQ=frequency|GND=ground|GP=glide path|GS=glide slope|HEL=helicopter|HGT=height|HR=hours|HRS=hours|IAP=instrument approach|INFO=information|INOP=not working|INTL=international|INT=intersection|L=locator|LAT=latitude|LDA=landing distance|LDG=landing|LGT=light|LGTD=lit|LGTS=lights|LLZ=localizer|LOC=localizer|LONG=longitude|LTD=limited|LVP=low visibility procedures|LVL=level|MAINT=maintenance|MAX=maximum|MIL=military|MIN=minimum|MNM=minimum|MKR=marker|NAV=navigation|NML=normal|OBS=observed|OBST=obstacle|OBSTR=obstruction|OPN=open|OPR=operating|OPS=operations|OTS=out of service|PARL=parallel|PERM=permanent|PJE=parachute jumping|PPR=prior permission required|PRKG=parking|PROC=procedure|PROP=propeller|PROV=provisional|PSN=position|PSR=primary radar|PWR=power|RCF=radio failure|RCL=runway centreline|REDL=runway edge lights|REF=see|REP=report|REQ=request|RENL=runway end lights|RESA=runway end safety area|RFF=rescue and fire fighting|RFFS=rescue and fire fighting|RTE=route|RWY=runway|RWYS=runways|SFC=surface|SER=service|SKED=scheduled|SR=sunrise|SS=sunset|STD=standard|STN=station|SUP=supplement|SVC=service|SWY=stopway|TAR=approach radar|TDZ=touchdown zone|TEL=phone|TEMPO=temporarily|TFC=traffic|THR=threshold|THRU=through|TIL=until|TKOF=take-off|TMA=terminal area|TODA=take-off distance|TORA=take-off run|TWL=taxilane|TWR=tower|TWY=taxiway|TWYS=taxiways|TXL=taxilane|U/S=not working|UFN=until further notice|UNL=unlimited|UNREL=unreliable|VIS=visibility|WDI=wind sock|WEF=from|WI=within|WID=width|WIE=immediately|WIP=work in progress|WKN=weakening|WO=without|WX=weather|XBAR=crossbar`
  .split('|').map(x => { const i = x.indexOf('='); return [x.slice(0, i), x.slice(i + 1)]; }));
const KEEP = new Set('ILS DME VOR DVOR NDB TACAN RNP RNAV GNSS GPS PAPI SID SIDS STAR STARS ICAO IATA AIP NOTAM NOTAMS MAIP ATIS VHF UHF UTC LVTO RVR OCA OCH MDA MDH ASOC IFR VFR CAA AOC RAIM SBAS EGNOS TCAS SSR FT NM M KM KT KG'.split(' '));
const SHORT = new Set('THE AND FOR TO OF IN ON AT BY IS ARE NOT ALL ANY DUE NO OR AS IF MAY BE NEW OUT OFF ONE TWO SIX TEN VIA LOW USE UP AN WAS HAS ITS PER BUT CAN SEE GO SO ITS NON END RED DAY MUST THEN WILL WITH FROM THAN BOTH'.split(' '));
export function plainNotam(text) {
  // Lists in the text keep their lines; ordinary wrapping doesn't.
  const src = String(text || '').toUpperCase().replace(/\r/g, '').replace(/[ \t]+/g, ' ').replace(/\n ?(?=-|\d+[.)] )/g, '\u0001').replace(/\s*\n\s*/g, ' ').replace(/\u0001/g, '\n').trim();
  let list = false;                      // inside "taxiway A, B and C"
  const out = src.replace(/[A-Z0-9]+(?:\/[A-Z0-9]+)*/g, (w, idx) => {
    const before = src.slice(Math.max(0, idx - 5), idx), next = src.slice(idx + w.length, idx + w.length + 6);
    // "(LVP)", "(IEVR)" after the full name, and "LGAV AD 2": identifiers.
    if (before.endsWith('(') && next[0] === ')') return w;
    if (/^[A-Z]{4}$/.test(w) && (/^ ?AD ?2/.test(next) || /AD ?2[- ]$/.test(before))) return w;
    // "KEA 1M" is a SID, not a metre.
    if (/^\dM$/.test(w) && !/[.,]$/.test(before)) return w;
    const wasList = list;
    if (/^(TWYS?|LINKS?|TXL|TWL|TAXIWAYS?|STANDS?|GATES?|APRON|PHASE|CODE|INTERSECTION|ANNEX|CRANE)$/.test(w)) list = true;
    else if (!(wasList && (/^(AND|OR|TO|BTN)$/.test(w) || /^[A-Z]{1,2}\d{0,3}[A-Z]?$/.test(w)))) list = false;
    if (/^[A-Z]{1,2}\d{0,3}[A-Z]?$/.test(w) && wasList && !SHORT.has(w) && !(w in ABBR && w.length > 1)) return w;
    if (/^\d+(FT|NM|M|KM|KT|MHZ|KHZ)$/.test(w)) return w.replace(/^(\d+)([A-Z]+)$/, (_, n, u) => `${n} ${{ FT: 'ft', NM: 'nm', M: 'm', KM: 'km', KT: 'kt', MHZ: 'MHz', KHZ: 'kHz' }[u]}`);
    if (w === 'CATII' || w === 'CATIII' || w === 'CATI') return 'category ' + w.slice(3);
    if (/\d/.test(w) || KEEP.has(w)) return w;
    if (w in ABBR) return ABBR[w];
    if (w.includes('/')) return w.split('/').map(x => KEEP.has(x) ? x : x in ABBR ? ABBR[x] : x.length <= 3 ? x : x.toLowerCase()).join('/');
    if (w === 'A') return 'a';
    if (SHORT.has(w)) return w.toLowerCase();
    // Three letters or none of them a vowel: an identifier (FSK, LGTS).
    if (w.length <= 3 || (w.length === 4 && !/[AEIOUY]/.test(w))) return w;
    return w.toLowerCase();
  });
  return out.replace(/(^|[.:]\s+|\n-? ?(?:\d+[.)] )?)([a-z])/g, (_, a, b) => a + b.toUpperCase()).replace(/\.(?=[A-Z][a-z])/g, '. ');
}

// ---------- Window ----------
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, c =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function wxHtml(title, raw, eta) {
  if (!raw) return '';
  const secs = decode(raw).map(s => {
    const on = Number.isFinite(eta) && s.from <= eta + 3600e3 && s.to >= eta - 3600e3;
    return `${s.head ? `<div class="pl-sec${on ? ' is-on' : ''}"><code>${esc(s.code)}</code> ${esc(s.head)}${on ? ' <b>your time</b>' : ''}</div>` : ''}
      ${s.rows.map(([c, t]) => `<div class="pl-row"><code>${esc(c)}</code><span${t ? '' : ' class="muted"'}>${esc(t || 'Not translated')}</span></div>`).join('')}`;
  }).join('');
  return `<h4>${title}</h4>${secs}`;
}
function ntHtml(n) {
  const b = bottomLine(n);
  return `<div class="pl-nt"><div class="pl-nh"><b>${esc(b ? b.text.replace(/\bU\/S\b/, 'not working') : n.id || 'NOTAM')}</b><small>${esc([b ? n.id : '', validity(n)].filter(Boolean).join(' · '))}</small></div>
    <p>${esc(plainNotam(n.text))}</p>
    <details><summary>Original</summary><pre>${esc(n.text)}</pre></details></div>`;
}
let wired = false;
// d: { code, metar, taf, eta } or { code, nt: [NOTAMs] }
export function open(d) {
  if (!wired) {
    wired = true;
    $('plain-close').addEventListener('click', () => hideOverlay('plain-overlay'));
    $('plain-overlay').addEventListener('click', (e) => { if (e.target.id === 'plain-overlay') hideOverlay('plain-overlay'); });
  }
  $('plain-title').textContent = `${d.code ? d.code + ' ' : ''}${d.nt ? (d.nt.length > 1 ? 'NOTAMs' : 'NOTAM') : 'weather'} in plain words`;
  $('plain-body').innerHTML = (d.nt
    ? d.nt.map(ntHtml).join('')
    : wxHtml('METAR — now', d.metar, NaN) + wxHtml('TAF — forecast', d.taf, d.eta == null ? NaN : d.eta))
    + '<p class="muted small">Translated by the app. The original is what counts.</p>';
  showOverlay('plain-overlay');
  $('plain-body').scrollTop = 0;
}
