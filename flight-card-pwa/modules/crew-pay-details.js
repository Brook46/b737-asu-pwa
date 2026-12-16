// The crew portal's monthly pay details PDF ("Rainmaker – CrewPayDetails",
// downloaded with "more: details"): what the company counted, day by day.
// Read on the iPad from the PDF's text items (string + x/y position); the
// PDF itself is never stored or sent anywhere.
//
// Layout: a header ("Period: 202606", "Status: Closed", "Position: CP"),
// then a day table whose header row holds Day / Src / Details / Credit /
// FLT / COM / S/C / … and, under each day, leg rows (LEG / DHO / DHX / SIM /
// SBY…) with their own header (Flt … ORG DST … STD STA ATD ATA …). A cell
// belongs to the column whose header centre is nearest (within SNAP pt).

const SNAP = 16;
// Compensation part-columns the portal sometimes splits COM into.
const COM_PARTS = ['HPZ', 'HPM', 'HPS', 'HHT', 'HAM', 'HTF', 'BSP', 'CRN', 'BMB', 'HNB', 'HBT', 'HHM', 'HBH'];
const DAY_COLS = ['Day', 'Src', 'Details', 'Credit', 'Rig', 'FLT', 'TAB', 'DH', 'SIMD', 'SIM', 'CORS', 'VAC', 'SICK', 'SCKFM', 'SBY', 'MEAL', 'COM', ...COM_PARTS, 'S/C', 'PDFT', 'ABR', 'NHTL', 'MIL', 'MILUP'];
const SKIP_COLS = ['PICK', 'PICKUP', 'IPP', 'SLS', 'SLSAVE', 'MPPD', 'Pay Queries', 'Pay', 'Queries'];
const LEG_COLS = ['Details', 'Flt', 'Seq', 'DHD', 'DD', 'ORG', 'DST', 'POS', 'STD', 'STA', 'ATD', 'ATA', 'SkdFlt', 'ActFlt', 'SkdDur', 'ActDur', 'Time', 'Occ'];

export const minOf = (s) => { const m = /^(-?)(\d{1,3}):(\d{2})$/.exec(String(s || '').trim()); return m ? (m[1] ? -1 : 1) * (+m[2] * 60 + +m[3]) : null; };
const cx = (it) => it.x + (it.w || 0) / 2;

// Text items (y growing downward) → rows, each sorted left to right.
export function rowsOf(items, tol = 3) {
  const rows = [];
  for (const it of [...items].sort((a, b) => a.y - b.y || a.x - b.x)) {
    const r = rows.at(-1);
    if (r && Math.abs(it.y - r.y) < tol) r.items.push(it); else rows.push({ y: it.y, items: [it] });
  }
  return rows.map(r => r.items.sort((a, b) => a.x - b.x));
}
const colMap = (row, known) => Object.fromEntries(row.filter(i => known.includes(i.s)).map(i => [i.s, cx(i)]));
function cells(row, cols) {
  const out = {};
  for (const it of row) {
    let best = null, d0 = SNAP;
    for (const [name, x] of Object.entries(cols)) { const d = Math.abs(cx(it) - x); if (d < d0) { d0 = d; best = name; } }
    if (best) out[best] = out[best] == null ? it.s : out[best] + ' ' + it.s;
  }
  return out;
}
const value = (raw) => { const m = minOf(raw); return m != null ? { min: m, raw } : (Number.isFinite(+raw) ? { count: +raw, raw } : { raw }); };

export function looksLikePayDetails(pages) {
  const t = pages.map(p => p.items.map(i => i.s).join(' ')).join(' ');
  return /CrewPayDetails|Rainmaker/i.test(t) || (/Period:\s*\d{6}\b/.test(t) && /\bCredit\b/.test(t) && /\bSrc\b/.test(t));
}

// pages: [{ items: [{ s, x, y, w }] }] → { year, month, status, position,
// days: { 'YYYY-MM-DD': { details, src, values: { Credit:{min}, COM:{min}, … }, legs: [] } },
// totals: { Credit: min, … }, closed }
export function parsePayDetails(pages) {
  if (!looksLikePayDetails(pages)) throw new Error('This isn’t the crew portal’s pay details PDF (CrewPayDetails, with details)');
  const text = pages.map(p => rowsOf(p.items).map(r => r.map(i => i.s).join(' ')).join('\n')).join('\n');
  const per = /Period:\s*(\d{4})(\d{2})/.exec(text);
  if (!per) throw new Error('No “Period:” line in the pay details PDF');
  const year = +per[1], month = +per[2];
  const pick = (label) => { const m = new RegExp(label + ':\\s*([A-Za-z0-9 /-]+?)(?=\\s{2,}|\\s+[A-Z][A-Za-z ]*:|\\n|$)').exec(text); return m ? m[1].trim() : null; };
  const days = {}, totalsRows = [];
  let dayCols = null, legCols = null, cur = null;
  const near = (it, x) => x != null && Math.abs(cx(it) - x) <= SNAP * 2;
  for (const page of pages) for (const row of rowsOf(page.items)) {
    const t = row.map(i => i.s);
    if (t.includes('Day') && t.includes('Src') && t.includes('Credit')) { dayCols = colMap(row, [...DAY_COLS, ...SKIP_COLS]); legCols = null; continue; }
    if (t.includes('STD') && t.includes('ATA') && t.includes('ORG')) { legCols = colMap(row, LEG_COLS); continue; }
    if (!dayCols) continue;
    const first = row[0];
    const dn = /^\d{1,2}$/.test(first.s) && dayCols.Day != null && Math.abs(cx(first) - dayCols.Day) <= SNAP ? +first.s : null;
    if (dn && dn <= 31) {
      const key = `${year}-${String(month).padStart(2, '0')}-${String(dn).padStart(2, '0')}`;
      const c = cells(row, dayCols);
      cur = days[key] = { date: key, src: c.Src || null, details: c.Details || null, values: {}, legs: [] };
      for (const [col, raw] of Object.entries(c)) if (!['Day', 'Src', 'Details', ...SKIP_COLS].includes(col)) cur.values[col] = value(raw);
      for (const p of COM_PARTS) if (cur.values[p] && cur.values[p].min != null) {
        cur.values.COM = { min: ((cur.values.COM && cur.values.COM.min) || 0) + cur.values[p].min }; delete cur.values[p];
      }
      legCols = null; continue;
    }
    if (legCols && cur && /^(LEG|DHO|DHX|SIM|SBY\w*)$/.test(first.s) && near(first, legCols.Details ?? cx(first))) {
      const c = cells(row, legCols);
      cur.legs.push({ type: c.Details || first.s, flight: c.Flt && c.Flt !== '0' ? c.Flt : null, dd: c.DD || null,
        dep: c.ORG || null, arr: c.DST || null, std: c.STD || null, sta: c.STA || null, atd: c.ATD || null, ata: c.ATA || null,
        skd: minOf(c.SkdDur), act: minOf(c.ActDur), dh: /^DH/.test(c.Details || first.s) });
      continue;
    }
    // A totals row: no day number, three or more durations.
    const c = cells(row, dayCols), tot = {};
    for (const [col, raw] of Object.entries(c)) { const m = minOf(raw); if (m != null) tot[col] = m; }
    if (Object.keys(tot).length >= 3) totalsRows.push(tot);
  }
  if (!dayCols) throw new Error('No day table in the pay details PDF');
  const dl = Object.values(days);
  if (!dl.some(d => d.legs.length) && dl.some(d => /\b[A-Z]{3}-[A-Z]{3}\b/.test(d.details || ''))) throw new Error('The PDF has no flight details — download it from the portal with “more: details”');
  const totals = totalsRows.sort((a, b) => Object.keys(b).length - Object.keys(a).length)[0] || {};
  // Sum each column over the days when the totals row is missing a column.
  const sum = (col) => dl.reduce((s, d) => s + ((d.values[col] && d.values[col].min) || 0), 0);
  for (const col of ['Credit', 'FLT', 'COM', 'S/C', 'PDFT', 'ABR']) if (totals[col] == null && dl.some(d => d.values[col])) totals[col] = sum(col);
  const status = pick('Status');
  return { year, month, status, closed: !status || /closed/i.test(status), position: pick('Position'), days, totals,
    hotelDays: dl.filter(d => d.values.NHTL && (d.values.NHTL.min || d.values.NHTL.count)).length };
}
