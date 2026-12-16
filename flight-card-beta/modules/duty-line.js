// The duty at a glance, at the top of the Brief.
//   Today — this duty from report to the FDP limit: each leg as a block,
//           now as a red line, the limit as a dashed line.
//   Month — a row per day (UTC) from today to the last duty on the roster,
//           each a 24 h bar with its legs; "Earlier" adds a month back.
// Pure HTML builders: app.js feeds them ftl.evaluate()'s duties and wires
// the taps (data-dl-leg = the leg's key, to jump to it).

const H = 3600000, DAY = 24 * H;
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const hm = (t) => new Date(t).toISOString().slice(11, 16);
const hDur = (h) => { const m = Math.round(Math.abs(h) * 60); return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`; };
const WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MON = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export const legKey = (l) => [l.flight, l.dep_date, l.dep_year, l.dep, l.arr].join('|');
const pct = (t, a, b) => `${Math.max(0, Math.min(100, ((t - a) / (b - a)) * 100)).toFixed(2)}%`;

// One duty: report → max(limit, release). Labelled Today, or its date.
export function todayHtml({ fdp, lim, spare, now = Date.now() }) {
  if (!fdp) return '';
  const a = fdp.report, b = Math.max(fdp.release, Number.isFinite(lim?.limit) ? lim.limit : fdp.release) + 15 * 60000;
  const blocks = fdp.legs.map(t => {
    const l = t.leg;
    return `<button type="button" class="dl-blk${t.flown ? ' is-flown' : ''}${t.start <= now && now <= t.end ? ' is-now' : ''}"
        style="left:${pct(t.start, a, b)};width:calc(${pct(t.end, a, b)} - ${pct(t.start, a, b)})"
        data-dl-leg="${esc(legKey(l))}" title="${esc(l.dep)}→${esc(l.arr)} ${hm(t.start)}–${hm(t.end)}Z"><span>${esc(l.arr || '')}</span></button>`;
  }).join('');
  const marks = [
    `<i class="dl-mk dl-rep" style="left:0"></i>`,
    Number.isFinite(lim?.limit) ? `<i class="dl-mk dl-lim" style="left:${pct(lim.limit, a, b)}"></i>` : '',
    now >= a && now <= b ? `<i class="dl-mk dl-now" style="left:${pct(now, a, b)}"></i>` : '',
  ].join('');
  // The times under the bar: report, each departure, the limit.
  // A label too close to the one before it is left out (its time is in the
  // block's tooltip); the limit always shows, so it pushes out its neighbour.
  const frac = (t) => (t - a) / (b - a);
  const want = [
    { t: a, txt: `Report ${hm(a)}`, cls: 'is-start', w: 0.11 },
    ...fdp.legs.map(t => ({ t: t.start, txt: `${esc(t.leg.dep || '')} ${hm(t.start)}`, cls: '', w: 0.09 })),
  ];
  const end = Number.isFinite(lim?.limit) ? { t: lim.limit, txt: `Limit ${hm(lim.limit)}`, cls: 'is-end', w: 0.1 } : null;
  const kept = [];
  for (const x of want) {
    const prev = kept[kept.length - 1];
    if (prev && frac(x.t) - frac(prev.t) < (prev.cls === 'is-start' ? prev.w + x.w / 2 : (prev.w + x.w) / 2)) {
      if (prev.cls === 'is-start' && kept.length === 1) { prev.txt += ` · off ${hm(x.t)}`; prev.w += 0.07; }
      continue;
    }
    if (end && frac(end.t) - frac(x.t) < end.w + x.w / 2) continue;
    kept.push(x);
  }
  if (end) kept.push(end);
  const times = kept.map(x => `<span class="dl-t ${x.cls}" style="left:${pct(x.t, a, b)}">${x.txt}</span>`).join('');
  const day = new Date(a);
  const sameDay = new Date(now).toISOString().slice(0, 10) === day.toISOString().slice(0, 10);
  const when = sameDay ? 'Today' : `${WD[day.getUTCDay()]} ${day.getUTCDate()} ${MON[day.getUTCMonth()].slice(0, 3)}`;
  const route = [fdp.legs[0].leg.dep, ...fdp.legs.map(t => t.leg.arr)].filter(Boolean).join('–');
  const sp = Number.isFinite(spare) ? ` · <span class="${spare < 0 ? 'dl-bad' : spare < 1 ? 'dl-warn' : 'dl-good'}">${spare < 0 ? `${hDur(spare)} over` : `${hDur(spare)} spare`}</span>` : '';
  return `<div class="dl-sum"><b>${when}</b> ${esc(route)} · release ${hm(fdp.release)}Z${sp}</div>
    <div class="dl-bar">${blocks}${marks}</div>
    <div class="dl-times">${times}</div>`;
}

// Every day as a row with a 00–24Z bar, from the first month there's a duty
// in (up to two years back) to the last duty ahead — one list to scroll up
// and down as far as you like; app.js opens it on today.
const MONTHS_BACK = 24;
export function monthRange(fdps, now = Date.now()) {
  const d0 = new Date(now);
  const today = Date.UTC(d0.getUTCFullYear(), d0.getUTCMonth(), d0.getUTCDate());
  const floor = Date.UTC(d0.getUTCFullYear(), d0.getUTCMonth() - MONTHS_BACK, 1);
  const first = Math.min(today, ...(fdps || []).map(f => f.report).filter(t => Number.isFinite(t) && t >= floor));
  const f0 = new Date(first);
  const from = Date.UTC(f0.getUTCFullYear(), f0.getUTCMonth(), 1);
  const monthEnd = Date.UTC(d0.getUTCFullYear(), d0.getUTCMonth() + 1, 1) - DAY;
  const to = Math.min(today + 400 * DAY, Math.max(monthEnd, ...(fdps || []).map(f => f.release).filter(Number.isFinite)));
  return { from, to, today };
}
export function monthHtml({ fdps, now = Date.now() }) {
  const { from, to, today } = monthRange(fdps, now);
  const legs = (fdps || []).filter(f => f.release >= from).flatMap(f => f.legs.map(t => ({ ...t, fdp: f })));
  let html = '', month = -1;
  for (let d = from; d <= to; d += DAY) {
    const dt = new Date(d);
    if (dt.getUTCMonth() !== month) {
      month = dt.getUTCMonth();
      html += `<div class="dl-mon">${MON[month]} ${dt.getUTCFullYear()}</div>`;
    }
    const e = d + DAY;
    const on = legs.filter(t => t.end > d && t.start < e);
    const duty = (fdps || []).filter(f => f.release > d && f.report < e);
    const spans = duty.map(f => `<i class="dl-duty" style="left:${pct(f.report, d, e)};width:calc(${pct(f.release, d, e)} - ${pct(f.report, d, e)})"></i>`).join('');
    const blks = on.map(t => `<i class="dl-mblk${t.flown ? ' is-flown' : ''}" style="left:${pct(t.start, d, e)};width:calc(${pct(t.end, d, e)} - ${pct(t.start, d, e)})"></i>`).join('');
    const nowMk = d === today ? `<i class="dl-mk dl-now" style="left:${pct(now, d, e)}"></i>` : '';
    const starting = on.filter(t => t.start >= d);
    const route = starting.length
      ? [starting[0].leg.dep, ...starting.map(t => t.leg.arr)].filter(Boolean).join('–') + ` <small>${hm(starting[0].start)}Z</small>`
      : on.length ? `<small>→ ${esc(on[on.length - 1].leg.arr || '')}</small>` : '';
    const key = (starting[0] || on[0])?.leg;
    const cls = `dl-row${d === today ? ' is-today' : ''}${d < today ? ' is-past' : ''}${on.length ? '' : ' is-empty'}${[5, 6].includes(dt.getUTCDay()) ? ' is-wkend' : ''}`;
    html += `<button type="button" class="${cls}"${key ? ` data-dl-leg="${esc(legKey(key))}"` : ''}>
      <span class="dl-day">${WD[dt.getUTCDay()]} <b>${dt.getUTCDate()}</b></span>
      <span class="dl-mbar">${spans}${blks}${nowMk}</span>
      <span class="dl-route">${route}</span></button>`;
  }
  return `<div class="dl-axis"><span></span><span class="dl-ticks"><i>00</i><i>06</i><i>12</i><i>18</i><i>24Z</i></span><span></span></div>
    <div class="dl-month">${html}</div>`;
}

// Day: one duty a page, side by side — swipe (or ‹ ›) to the one before or
// after. `items` = [{ fdp, lim, spare }], oldest first.
export function dayDeckHtml({ items, now = Date.now() }) {
  return `<div class="dl-deck">${(items || []).map((x, i) =>
    `<div class="dl-card" data-dl-card="${i}">${todayHtml({ fdp: x.fdp, lim: x.lim, spare: x.spare, now })}</div>`).join('')}</div>`;
}

// The folded strip: report · a thin bar with the legs and now · limit.
// With no duty near, the next one in words (tapping opens Month).
export function stripHtml({ fdp, lim, now = Date.now(), near = true, next = null }) {
  if (!near || !fdp) {
    if (!next) return '';
    const d = new Date(next.report);
    const route = [next.legs[0].leg.dep, ...next.legs.map(t => t.leg.arr)].filter(Boolean).join('–');
    return `<span class="dls-lbl">Next duty <b>${WD[d.getUTCDay()]} ${d.getUTCDate()} ${MON[d.getUTCMonth()].slice(0, 3)}</b> · ${esc(route)} · report ${hm(next.report)}Z</span><span class="dls-chev" aria-hidden="true">▾</span>`;
  }
  const a = fdp.report, b = Math.max(fdp.release, Number.isFinite(lim?.limit) ? lim.limit : fdp.release) + 15 * 60000;
  const blks = fdp.legs.map(t => `<i class="dls-blk${t.flown ? ' is-flown' : ''}" style="left:${pct(t.start, a, b)};width:calc(${pct(t.end, a, b)} - ${pct(t.start, a, b)})"></i>`).join('');
  const nowMk = now >= a && now <= b ? `<i class="dls-now" style="left:${pct(now, a, b)}"></i>` : '';
  const limMk = Number.isFinite(lim?.limit) ? `<i class="dls-lim" style="left:${pct(lim.limit, a, b)}"></i>` : '';
  return `<span class="dls-lbl">Report <b>${hm(a)}</b></span><span class="dls-bar">${blks}${limMk}${nowMk}</span>`
    + (Number.isFinite(lim?.limit) ? `<span class="dls-lbl">Limit <b class="dls-red">${hm(lim.limit)}</b></span>` : '')
    + `<span class="dls-chev" aria-hidden="true">▾</span>`;
}
