// The duty at a glance: a slim strip under the header that opens to
//   Day   — one duty a page (swipe for the one before / after): report,
//           legs, ground, release, and the spare time up to the FDP limit;
//   Month — a row per UTC day, one list from the first duty month to the
//           last duty ahead; a row opens its duty in Day.
// Pure HTML builders: app.js feeds them ftl.evaluate()'s duties and wires
// the taps (data-dl-leg = the leg's key, to jump to it).

const H = 3600000, DAY = 24 * H;
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const hm = (t) => new Date(t).toISOString().slice(11, 16);
const hDur = (h) => { const m = Math.round(Math.abs(h) * 60); return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`; };
const WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MON = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export const legKey = (l) => [l.flight, l.dep_date, l.dep_year, l.dep, l.arr].join('|');
// Pickup times are Israel time, as the roster writes them.
const LTF = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Jerusalem', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const lt = (t) => LTF.format(new Date(t));
const pickupsOf = (fdp) => ({ out: Number(fdp?.legs?.[0]?.leg?.pickup) || 0, home: Number(fdp?.legs?.[fdp.legs.length - 1]?.leg?.pickup_home) || 0 });
const pct = (t, a, b) => `${Math.max(0, Math.min(100, ((t - a) / (b - a)) * 100)).toFixed(2)}%`;

// One duty, drawn as what it is: report time (light), each leg (blue, with
// its route and times when there's room), ground between legs, the
// post-flight half hour, then the spare time up to the FDP limit (green) —
// or the time over it (red). Now is a red line with a "now" tag.
export const dutyWhen = (t, now = Date.now()) => {
  const d = new Date(t), n = new Date(now);
  const day = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()), today = Date.UTC(n.getUTCFullYear(), n.getUTCMonth(), n.getUTCDate());
  const rel = day === today ? 'Today' : day === today + DAY ? 'Tomorrow' : day === today - DAY ? 'Yesterday' : '';
  return { rel, date: `${WD[d.getUTCDay()]} ${d.getUTCDate()} ${MON[d.getUTCMonth()].slice(0, 3)}` };
};
export function todayHtml({ fdp, lim, spare, now = Date.now() }) {
  if (!fdp) return '';
  const limT = Number.isFinite(lim?.limit) ? lim.limit : null;
  const a = fdp.report, end = Math.max(fdp.release, limT ?? fdp.release);
  const b = end + (end - a) * 0.015;
  const w = (t1, t2) => (t2 - t1) / (b - a);
  const seg = (t1, t2, cls, inner = '', extra = '') => t2 > t1
    ? `<span class="dl-seg ${cls}" style="left:${pct(t1, a, b)};width:calc(${pct(t2, a, b)} - ${pct(t1, a, b)})"${extra}>${inner}</span>` : '';
  const legs = fdp.legs;
  let bar = seg(a, legs[0].start, 'dl-pre', w(a, legs[0].start) > 0.07 ? '<em>report</em>' : '');
  legs.forEach((t, i) => {
    const l = t.leg, ww = w(t.start, t.end);
    const txt = ww > 0.17 ? `<b>${esc(l.dep)} → ${esc(l.arr)}</b><small>${hm(t.start)}–${hm(t.end)}</small>`
      : ww > 0.1 ? `<b>${esc(l.arr || '')}</b><small>${hm(t.start)}</small>`
      : ww > 0.035 ? `<b>${esc(l.arr || '')}</b>` : '';
    bar += `<button type="button" class="dl-seg dl-leg${t.flown ? ' is-flown' : ''}${t.start <= now && now <= t.end ? ' is-now' : ''}"
      style="left:${pct(t.start, a, b)};width:calc(${pct(t.end, a, b)} - ${pct(t.start, a, b)})"
      data-dl-leg="${esc(legKey(l))}" title="${esc(l.dep)} → ${esc(l.arr)} ${hm(t.start)}–${hm(t.end)}Z">${txt}</button>`;
    const nx = legs[i + 1];
    if (nx) bar += seg(t.end, nx.start, 'dl-gnd', w(t.end, nx.start) > 0.06 ? `<em>${hDur((nx.start - t.end) / H)}</em>` : '');
  });
  // The FDP ends at the last on-blocks: from there to the limit is the spare
  // (the post-flight time to release sits on top of it, lighter).
  const last = legs[legs.length - 1];
  const over = limT != null && limT < last.end;
  if (limT != null) {
    // The spare written between the last on-blocks and the limit line (or,
    // past the limit, the time over).
    bar += over
      ? seg(limT, last.end, 'dl-over', `<em>${hDur((last.end - limT) / H)} over</em>`)
      : seg(last.end, limT, 'dl-spare', `<em>${hDur((limT - last.end) / H)} spare</em>`);
    bar += `<i class="dl-mk dl-lim" style="left:${pct(limT, a, b)}"></i>`;
  }
  if (now >= a && now <= b) bar += `<i class="dl-mk dl-now" style="left:${pct(now, a, b)}"><span>now</span></i>`;
  // Under the bar: report on the left, the limit on the right, release in
  // between when it isn't crowding either.
  const fr = (t) => (t - a) / (b - a);
  const ticks = [`<span class="dl-t is-start">Report <b>${hm(a)}</b></span>`];
  if (limT == null || (fr(fdp.release) > 0.2 && fr(limT) - fr(fdp.release) > 0.2))
    ticks.push(`<span class="dl-t" style="left:${pct(fdp.release, a, b)}">Release <b>${hm(fdp.release)}</b></span>`);
  if (limT != null) ticks.push(`<span class="dl-t is-end" style="left:${pct(limT, a, b)}">Limit <b>${hm(limT)}</b></span>`);
  const { rel, date } = dutyWhen(a, now);
  const route = [legs[0].leg.dep, ...legs.map(t => t.leg.arr)].filter(Boolean).map(esc).join(' → ');
  const block = legs.reduce((s2, t) => s2 + (t.end - t.start), 0) / H;
  const sp = Number.isFinite(spare) ? `<span class="dl-pill ${spare < 0 ? 'is-bad' : spare < 1 ? 'is-warn' : 'is-good'}">${spare < 0 ? `${hDur(spare)} over` : `${hDur(spare)} spare`}</span>` : '';
  return `<div class="dl-top">
      <span class="dl-when">${rel ? `<b>${rel}</b> ` : ''}<span>${date}</span></span>
      <span class="dl-route">${route}</span>${sp}
      <span class="dl-meta">${legs.length} leg${legs.length > 1 ? 's' : ''} · block ${hDur(block)} · duty ${hDur((fdp.release - a) / H)}</span>
      ${puLine(fdp, now)}
    </div>
    <div class="dl-bar">${bar}</div>
    <div class="dl-times">${ticks.join('')}</div>`;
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
      const m0 = d, m1 = Date.UTC(dt.getUTCFullYear(), month + 1, 1);
      const n = (fdps || []).filter(f => f.report >= m0 && f.report < m1).length;
      html += `<div class="dl-mon"><b>${MON[month]} ${dt.getUTCFullYear()}</b>${n ? `<span>${n} dut${n > 1 ? 'ies' : 'y'}</span>` : ''}</div>`;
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
    const dutyOf = (starting[0] || on[0])?.fdp;
    const cls = `dl-row${d === today ? ' is-today' : ''}${d < today ? ' is-past' : ''}${on.length ? '' : ' is-empty'}${[5, 6].includes(dt.getUTCDay()) ? ' is-wkend' : ''}`;
    html += `<button type="button" class="${cls}"${dutyOf ? ` data-dl-duty="${dutyOf.report}"` : ''}>
      <span class="dl-day">${WD[dt.getUTCDay()]} <b>${dt.getUTCDate()}</b></span>
      <span class="dl-mbar">${spans}${blks}${nowMk}</span>
      <span class="dl-route">${route}</span></button>`;
  }
  return `<div class="dl-axis"><span></span><span class="dl-ticks"><i>00</i><i>06</i><i>12</i><i>18</i><i>24Z</i></span><span></span></div>
    <div class="dl-month">${html}</div>`;
}

// Day: one duty a page, side by side — swipe (or ‹ ›) to the one before or
// after. `items` = [{ fdp, lim, spare }], oldest first. A Month row opens its
// duty here (data-dl-duty = the duty's report time).
// "Pickup 03:35 · Home 01:05" (Israel time) with an alarm button while the
// pickup is ahead.
function puLine(fdp, now) {
  const { out, home } = pickupsOf(fdp);
  if (!out && !home) return '';
  const p = [];
  if (out) p.push(`<span class="dl-pu">Pickup <b>${lt(out)}</b></span>`
    + (out > now ? `<button type="button" class="dl-alarm" data-dl-alarm="${out}" title="Alarm before the pickup">⏰</button>` : ''));
  if (home) p.push(`<span class="dl-pu">Home pickup <b>${lt(home)}</b></span>`);
  return `<span class="dl-pus">${p.join('')}<small>Israel time</small></span>`;
}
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
    const po = pickupsOf(next).out;
    return `<span class="dls-lbl">Next duty <b>${WD[d.getUTCDay()]} ${d.getUTCDate()} ${MON[d.getUTCMonth()].slice(0, 3)}</b> · ${esc(route)} · ${po ? `pickup <b>${lt(po)}</b> LT` : `report ${hm(next.report)}Z`}</span><span class="dls-chev" aria-hidden="true">▾</span>`;
  }
  const a = fdp.report, b = Math.max(fdp.release, Number.isFinite(lim?.limit) ? lim.limit : fdp.release) + 15 * 60000;
  const blks = fdp.legs.map(t => `<i class="dls-blk${t.flown ? ' is-flown' : ''}" style="left:${pct(t.start, a, b)};width:calc(${pct(t.end, a, b)} - ${pct(t.start, a, b)})"></i>`).join('');
  const nowMk = now >= a && now <= b ? `<i class="dls-now" style="left:${pct(now, a, b)}"></i>` : '';
  const limMk = Number.isFinite(lim?.limit) ? `<i class="dls-lim" style="left:${pct(lim.limit, a, b)}"></i>` : '';
  // Before report: the pickup first; once on duty: the pickup home last.
  const { out, home } = pickupsOf(fdp);
  return (out && now < fdp.report ? `<span class="dls-lbl dls-pu">Pickup <b>${lt(out)}</b> LT</span>` : '')
    + `<span class="dls-lbl">Report <b>${hm(a)}</b></span><span class="dls-bar">${blks}${limMk}${nowMk}</span>`
    + (Number.isFinite(lim?.limit) ? `<span class="dls-lbl">Limit <b class="dls-red">${hm(lim.limit)}</b></span>` : '')
    + (home && now >= fdp.report ? `<span class="dls-lbl dls-pu">Home pickup <b>${lt(home)}</b> LT</span>` : '')
    + `<span class="dls-chev" aria-hidden="true">▾</span>`;
}
