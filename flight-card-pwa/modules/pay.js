// pay.js — a month's pay items to check on the payslip: hours over the
// month's limit, late flights, short rest, call-outs, free days.
//
// NO RULES LIVE HERE. Every threshold and rate comes from the pilot's own
// rules file (imported on the device, never in this repository) and their
// "card one" (base monthly salary, personal rates). Without a rules file
// nothing is checked. A missing number means that check is skipped, never
// guessed.
//
// Pure functions, no DOM: app.js paints the sheet from monthReport().

import { legTimes, groupFdps } from './ftl.js?v=440';

const H = 3600000, MIN = 60000, DAY = 86400000;
const HOME = new Set(['TLV', 'LLBG']);
const num = (v) => (v === null || v === undefined || v === '' ? null : (Number.isFinite(+v) ? +v : null));

// ---------- Israel calendar ----------
const ilParts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
function il(ms) {
  const p = Object.fromEntries(ilParts.formatToParts(new Date(ms)).map(x => [x.type, x.value]));
  return { y: +p.year, m: +p.month, d: +p.day, hh: +p.hour % 24, mi: +p.minute, key: `${p.year}-${p.month}-${p.day}` };
}
// Local midnight (Israel) of y-m-d, as UTC ms.
function ilMidnight(y, m, d) {
  let ts = Date.UTC(y, m - 1, d);
  for (let i = 0; i < 2; i++) { const p = il(ts); ts -= ((p.hh * 60 + p.mi) * MIN) + (Date.UTC(p.y, p.m - 1, p.d) - Date.UTC(y, m - 1, d)); }
  return ts;
}
const dayKeyUtc = (ms) => new Date(ms).toISOString().slice(0, 10);   // an all-day duty's date
export function hm(h) { const t = Math.round(Math.abs(h) * 60); return `${h < 0 ? '−' : ''}${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`; }
export function monthName(y, m) { return new Date(Date.UTC(y, m - 1, 15)).toLocaleString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' }); }

// ---------- rules file ----------
export const RULES_TAG = 'flightcard-pay-rules';
export function parseRules(text) {
  let r;
  try { r = JSON.parse(text); } catch { throw new Error('Not a JSON file'); }
  if (!r || r.app !== RULES_TAG) throw new Error('Not a Flight Card pay rules file');
  return r;
}
export function rulesLabel(r) { return r ? `${r.title || 'Pay rules'}${r.v ? ' (v' + r.v + ')' : ''}` : ''; }

// A rate: card one's own first, then the rules file's. Everything else
// comes from the base monthly salary: a number is money; { x: 1.25 } is that
// many times the hourly rate (base ÷ rules.hourDivisor); { base: 0.01 } is
// that share of the base salary (per hour / per case).
export function rateOf(key, rules, card) {
  const c = card || {}, r = rules || {};
  const v = [c.pay && c.pay[key], r.pay && r.pay[key]].find(x => x !== null && x !== undefined && x !== '');
  if (v === undefined) return null;
  const base = num(c.base);
  if (typeof v === 'object' && v && num(v.x) != null) {
    const hourly = base != null && num(r.hourDivisor) ? base / num(r.hourDivisor) : null;
    return hourly == null ? null : hourly * num(v.x);
  }
  if (typeof v === 'object' && v && num(v.base) != null) return base == null ? null : base * num(v.base);
  return num(v);
}

// ---------- the month ----------
// legs: every stored leg; duties: storage.getDuties(); month 1–12 (Israel).
export function monthReport({ legs, duties, rules, card, year, month, now = Date.now(), plan = null, answers = {}, manual = [], exec = null }) {
  const R = rules || {}, items = [], warnings = [];
  const from = ilMidnight(year, month, 1);
  const to = month === 12 ? ilMidnight(year + 1, 1, 1) : ilMidnight(year, month + 1, 1);
  const times = legTimes(legs);
  const inMonth = (ms) => ms >= from && ms < to;
  const mLegs = times.filter(t => inMonth(t.start));
  const fdps = groupFdps(times);
  const dutyList = (duties || []).filter(d => d && d.end >= d.start);

  // Hours: block (actual when flown, else planned).
  const hours = mLegs.reduce((s, t) => s + (t.end - t.start) / H, 0);
  const planned = mLegs.filter(t => !t.flown).length;
  if (planned) warnings.push(`${planned} leg${planned === 1 ? '' : 's'} not flown yet — planned block time counted`);
  if (mLegs.some(t => !t.flown && t.end < now)) warnings.push('Some past legs have no actual times on the device yet — sync the calendar');

  const money = (key, qty) => { const r = rateOf(key, R, card); return r == null || !qty ? null : Math.round(r * qty * 100) / 100; };
  const legLine = (t) => `${t.leg.flight ? 'LY' + t.leg.flight : ''} ${t.leg.dep || ''}–${t.leg.arr || ''} ${t.leg.dep_date || ''}`.trim();

  // 1. Hours over the month's limit.
  const mh = R.monthHours || {};
  const ym = `${year}-${String(month).padStart(2, '0')}`;
  // Peak months are announced each year: card one's list (["2026-07", …])
  // when it has any for this year, else the rules file's months.
  const cardPeak = Array.isArray(card && card.peak) ? card.peak : null;
  const peak = cardPeak && cardPeak.some(k => k.startsWith(year + '-')) ? cardPeak.includes(ym) : (mh.peakMonths || []).includes(month);
  const limit = (R.comp ? null : num(R.overtime && R.overtime.fromH)) ?? num(peak ? mh.peak : mh.normal);
  if (!(R.comp && R.overtime && num(R.overtime.fromH) != null) && limit != null && hours > limit) {
    const over = hours - limit;
    items.push({ kind: 'overtime', what: `${hm(over)} over ${limit} h`, hours: over, amount: money('overtimeHour', over),
      why: `${hm(hours)} block in ${monthName(year, month)}; ${peak ? 'peak' : 'normal'} month limit ${limit} h${peak && num(mh.peakOnce) ? ` (${mh.peakOnce} h allowed in one peak month)` : ''}` });
  }

  // 2. Late: on-block past STA by more than the rule's minutes.
  const lateMin = num(R.late && R.late.minMin) ?? 0;
  if (!R.comp) for (const t of mLegs) {
    if (!t.flown) continue;
    const late = (t.end - t.sta) / MIN;
    if (late > lateMin) items.push({ kind: 'late', what: `${legLine(t)} · ${Math.round(late)} min late`, hours: late / 60,
      amount: money('lateHour', late / 60), legs: [t.leg], why: `on-block ${hm((t.end % DAY) / H)}Z, STA ${hm((t.sta % DAY) / H)}Z` });
  }

  // 3. Short rest. Trips: from leaving home to coming back. The rest after
  // one runs from bufferAfter past the last on-block to bufferBefore ahead
  // of the next report.
  const rs = R.rest || {};
  const trips = [];
  for (const f of fdps) {
    const cur = trips[trips.length - 1];
    const last = f.legs[f.legs.length - 1].leg;
    if (cur && !cur.closed) cur.fdps.push(f); else trips.push({ fdps: [f], closed: false });
    const tr = trips[trips.length - 1];
    if (HOME.has(String(last.arr || '').toUpperCase()) || !last.arr) tr.closed = true;
  }
  for (const tr of trips) {
    const a = tr.fdps[0], b = tr.fdps[tr.fdps.length - 1];
    tr.start = a.report; tr.end = b.end;
    tr.block = tr.fdps.reduce((s, f) => s + f.plannedFt, 0) / H;   // scheduled block
    // Time away between duties (the slip): from each FDP's end to the next report.
    tr.stay = tr.fdps.slice(1).reduce((s, f, i) => s + (f.report - tr.fdps[i].end) / H, 0);
    tr.lengthH = (tr.end - tr.start) / H;
  }
  const after = num(rs.bufferAfterH) ?? 0, before = num(rs.bufferBeforeH) ?? 0;
  const standbyEnds = runs(dutyList.filter(d => d.kind === 'standby')).map(r => r.end);
  for (let i = 0; i < trips.length - 1; i++) {
    const tr = trips[i], nx = trips[i + 1];
    if (!inMonth(nx.start)) continue;
    const reqs = [];
    if (tr.fdps.length > 1) {
      if (num(rs.slipShortMaxH) != null && tr.stay <= num(rs.slipShortMaxH) && num(rs.slipShortFactor) != null)
        reqs.push([tr.block * num(rs.slipShortFactor), `${rs.slipShortFactor} × block ${hm(tr.block)} (slip ${hm(tr.stay)})`]);
      else if (num(rs.slipLongFactor) != null) {
        const v = Math.min(num(rs.slipLongMaxH) ?? Infinity, Math.max(num(rs.slipLongMinH) ?? 0, tr.stay * num(rs.slipLongFactor)));
        reqs.push([v, `${rs.slipLongFactor} × slip ${hm(tr.stay)}`]);
      }
      if (num(rs.longTripH) != null && tr.lengthH > num(rs.longTripH) && num(rs.afterLongTripH) != null)
        reqs.push([num(rs.afterLongTripH), `trip over ${rs.longTripH} h`]);
    } else if (num(rs.turnaroundFactor) != null) {
      reqs.push([tr.block * num(rs.turnaroundFactor), `${rs.turnaroundFactor} × block ${hm(tr.block)}`]);
    }
    if (!reqs.length) continue;
    const [need, how] = reqs.reduce((m, r) => (r[0] > m[0] ? r : m));
    const got = ((nx.start - before * H) - (tr.end + after * H)) / H;
    if (got < need - 1 / 60) {
      const short = need - got;
      items.push({ kind: 'rest', what: `Rest ${hm(got)}, due ${hm(need)} — ${hm(short)} short`, hours: short,
        amount: money('shortRestHour', short), legs: [nx.fdps[0].legs[0].leg],
        why: `after ${legLine(tr.fdps[tr.fdps.length - 1].legs.at(-1))}, before ${legLine(nx.fdps[0].legs[0])}; due ${how}` });
    }
  }
  // After a standby run.
  if (num(rs.afterStandbyH) != null) {
    for (const end of standbyEnds) {
      const nx = fdps.find(f => f.report >= end);
      if (!nx || !inMonth(nx.report)) continue;
      const got = (nx.report - end) / H;
      if (got < num(rs.afterStandbyH)) items.push({ kind: 'rest', what: `Rest after standby ${hm(got)}, due ${rs.afterStandbyH} h`,
        hours: num(rs.afterStandbyH) - got, amount: money('shortRestHour', num(rs.afterStandbyH) - got), legs: [nx.legs[0].leg],
        why: `standby run ended ${il(end).key}; next report ${il(nx.report).key}` });
    }
  }
  // Home rest: a long enough free stretch in every window.
  const hr = rs.home || {};
  if (num(hr.everyH) && num(hr.freeH)) {
    const ivs = fdps.map(f => [f.report, f.end]).concat(dutyList.filter(d => !d.allDay && d.kind !== 'vacation' && d.kind !== 'dayOff').map(d => [d.start, d.end])).sort((a, b) => a[0] - b[0]);
    for (const f of fdps) {
      if (!inMonth(f.report)) continue;
      const free = longestFree(ivs.filter(iv => iv[0] !== f.report), f.report - num(hr.everyH) * H, f.report) / H;
      if (free < num(hr.freeH)) items.push({ kind: 'rest', what: `Only ${hm(free)} free in the ${hr.everyH} h before ${legLine(f.legs[0])}`,
        hours: num(hr.freeH) - free, amount: null, legs: [f.legs[0].leg], why: `${hr.freeH} h free due in every ${hr.everyH} h` });
    }
  }

  // 4. Call-outs: a flight reporting inside a standby duty; a short-notice
  // assignment (the roster issue for the leg came less than noticeH before
  // report); a standby run longer than allowed.
  const co = R.callout || {};
  for (const f of fdps) {
    if (!inMonth(f.report)) continue;
    const sb = dutyList.find(d => d.kind === 'standby' && (d.allDay ? dayKeyUtc(d.start) <= il(f.report).key && il(f.report).key < dayKeyUtc(d.end) : f.report >= d.start && f.report < d.end));
    if (sb) { items.push({ kind: 'callout', what: `Called from ${sb.code || 'standby'} · ${legLine(f.legs[0])}`, count: 1, amount: money('callout', 1), legs: [f.legs[0].leg], why: `report ${il(f.report).key} inside ${sb.title || sb.code}` }); continue; }
    const at = Number(f.legs[0].leg.roster_at) || 0;
    if (num(co.noticeH) != null && at && f.report - at < num(co.noticeH) * H && f.report - at > 0)
      items.push({ kind: 'callout', what: `Short notice · ${legLine(f.legs[0])}`, count: 1, amount: money('callout', 1), legs: [f.legs[0].leg],
        why: `assigned ${hm((f.report - at) / H)} before report (under ${co.noticeH} h)` });
  }
  const maxRun = num(R.standby && R.standby.maxRunDays);
  if (maxRun != null) for (const r of runs(dutyList.filter(d => d.kind === 'standby'))) {
    if (r.days > maxRun && inMonth(r.start)) items.push({ kind: 'callout', what: `Standby run of ${r.days} days`, count: 1, amount: null, why: `longest allowed ${maxRun} days` });
  }

  // 5. Free days: due by the month's hours, against days actually free.
  const fd = R.freeDay || {};
  const days = [];
  for (let d = 1; ; d++) {
    const s = ilMidnight(year, month, d);
    if (s >= to) break;
    days.push({ d, s, e: ilMidnight(year, month, d + 1), key: il(s + H).key });
  }
  const offBefore = (num(fd.offBlockBeforeMidnightH) ?? 0) * H, onAfter = (num(fd.onBlockAfterMidnightH) ?? 0) * H;
  const freeKinds = new Set(fd.countKinds || []), freeCodes = new Set(fd.countCodes || []);
  const runFrom = fd.runFrom || {};
  const dutyDays = new Map();   // key → [duty, nth day of its run]
  for (const r of runs(dutyList.filter(d => d.allDay))) r.items.forEach((d, i) => { for (let t = d.start; t < d.end; t += DAY) dutyDays.set(dayKeyUtc(t), [d, i + 1]); });
  // Is this day (from `days`) free with these flights on it?
  const freeDayOf = (day, tms) => {
    const flying = tms.some(t => t.start < day.e - offBefore && t.end > day.s + onAfter);
    const timed = dutyList.some(d => !d.allDay && d.start < day.e && d.end > day.s && d.kind !== 'dayOff');
    const dd = dutyDays.get(day.key);
    let isFree = !flying && !timed;
    if (isFree && dd) {
      const [d, nth] = dd;
      const from3 = num(runFrom[d.kind]);
      isFree = d.kind === 'dayOff' || freeKinds.has(d.kind) || freeCodes.has(d.code) || (from3 != null && nth >= from3);
    }
    return { isFree, flying, timed, dd };
  };
  freeDayOf.days = days;
  let free = 0;
  const lost = [];
  for (const day of days) {
    const { isFree, flying, timed, dd } = freeDayOf(day, times);
    if (isFree) free++;
    if (dd && dd[0].kind === 'dayOff' && (flying || timed)) lost.push(day.key);
  }
  if (!R.comp) for (const k of lost) items.push({ kind: 'free', what: `Day off ${k} worked`, count: 1, amount: money('lostFreeDay', 1), why: 'a duty on a rostered day off' });
  const due = freeDaysDue(R, plan && num(plan.creditH) != null ? num(plan.creditH) : hours, peak);
  if (!R.comp && due != null && free < due) items.push({ kind: 'free', what: `${free} free days, ${due} due — ${due - free} short`, count: due - free,
    amount: money('lostFreeDay', due - free), why: `${hm(hours)} h this month → ${due} personal credit days` });

  // 6. The agreement's payments, in pay hours (rules.comp).
  const extra = R.comp ? extraPay({ R, card, year, month, from, to, times, fdps, dutyList, peak, plan, answers, manual, now, hours, freeDayOf, restItems: items.filter(i => i.kind === 'rest'), exec }) : null;

  const known = items.filter(x => x.amount != null);
  return {
    extra,
    snapshot: snapshotOf({ times, dutyList, freeDayOf, inMonth, now }),
    year, month, hours, limit, peak, legs: mLegs.length, freeDays: free, freeDue: due,
    items, warnings,
    totals: {
      overtime: items.filter(x => x.kind === 'overtime').reduce((s, x) => s + x.hours, 0),
      late: items.filter(x => x.kind === 'late').length,
      rest: items.filter(x => x.kind === 'rest').length,
      callout: items.filter(x => x.kind === 'callout').length,
      free: items.filter(x => x.kind === 'free').length,
      amount: known.reduce((s, x) => s + x.amount, 0),
      unpriced: items.length - known.length,
    },
  };
}

// Consecutive all-day (or back-to-back) duties of the same kind as runs.
function runs(list) {
  const out = [];
  for (const d of [...list].sort((a, b) => a.start - b.start)) {
    const cur = out[out.length - 1];
    if (cur && cur.kind === d.kind && d.start - cur.end <= (d.allDay ? 0 : 6 * H)) { cur.end = Math.max(cur.end, d.end); cur.items.push(d); }
    else out.push({ kind: d.kind, start: d.start, end: d.end, items: [d] });
  }
  for (const r of out) r.days = Math.max(1, Math.round((r.end - r.start) / DAY));
  return out;
}
function longestFree(ivs, from, to) {
  let best = 0, cursor = from;
  for (const [s, e] of ivs) {
    if (e <= from) continue;
    if (s >= to) break;
    best = Math.max(best, Math.max(s, from) - cursor);
    cursor = Math.max(cursor, Math.min(e, to));
  }
  return Math.max(best, to - cursor);
}

// ---------- free days due ----------
// rules.creditDays: [[fromH, toH, days], …] by planned credit hours; a peak
// month takes rules.peakFewerDays (one) off.
export function freeDaysDue(R, hours, peak) {
  const row = (R.creditDays || []).find(([a, b]) => hours >= a && hours < b);
  if (!row) return null;
  return row[2] - (peak ? (num(R.peakFewerDays) ?? 0) : 0);
}

// ---------- the published plan ----------
// What the month looked like before it began: legs as planned, the free
// days, and how many activities each day had. Kept on the device per month
// (the app saves it after a sync, before the 1st) — the agreement pays some
// things by the published schedule, and some for what changed after it.
const legId = (l) => [l.flight, l.dep_date, l.dep_year, l.dep, l.arr].join('|');
function snapshotOf({ times, dutyList, freeDayOf, inMonth, now }) {
  const planned = times.map(t => ({ ...t, start: t.std, end: t.sta }));
  const legs = planned.filter(t => inMonth(t.std)).map(t => ({
    leg: { flight: t.leg.flight || '', dep_date: t.leg.dep_date || '', dep_year: t.leg.dep_year || '', dep: t.leg.dep || '', arr: t.leg.arr || '', ...(t.leg.dh ? { dh: true } : {}) },
    std: t.std, sta: t.sta, pilots: t.pilots || 0,
  }));
  const free = [], acts = {};
  for (const day of freeDayOf.days) {
    if (freeDayOf(day, planned).isFree) free.push(day.key);
  }
  for (const f of groupFdps(planned)) if (inMonth(f.report)) { const k = il(f.report).key; acts[k] = (acts[k] || 0) + 1; }
  for (const d of dutyList) if (d.kind === 'sim' && !d.allDay && inMonth(d.start)) { const k = il(d.start).key; acts[k] = (acts[k] || 0) + 1; }
  return { at: now, legs, free, acts };
}

// ---------- the agreement's payments (rules.comp) ----------
// Every payment is in pay hours (rules.comp.<id>.h), paid at the hourly
// salary: card one's base ÷ rules.hourDivisor. A case the roster can't settle
// (a request, consent, what was planned) is a question; it counts once the
// pilot answers it (answers[key] true). Manual cases are the pilot's own.
const at = (ms) => { const p = il(ms); return p.hh * 60 + p.mi; };            // minutes past local midnight
const hhmm = (t) => { const m = /^(\d{1,2}):(\d{2})$/.exec(String(t || '')); return m ? +m[1] * 60 + +m[2] : null; };
const wday = (key) => new Date(key + 'T12:00:00Z').getUTCDay();             // 0 Sun … 5 Fri, 6 Sat
const dateOf = (ms) => il(ms).key;
const shortDate = (key) => `${key.slice(8, 10)}.${key.slice(5, 7)}`;
function extraPay({ R, card, year, month, from, to, times, fdps, dutyList, peak, plan, answers, manual, now, freeDayOf, restItems = [], exec = null }) {
  const C = R.comp || {}, D = R.dates || {}, out = [];
  const inMonth = (ms) => ms >= from && ms < to;
  const home = new Set((C.home || ['TLV', 'LLBG']).map(x => String(x).toUpperCase()));
  const isHome = (c) => home.has(String(c || '').toUpperCase());
  const base = num(card && card.base), div = num(R.hourDivisor);
  const hourly = base != null && div ? base / div : null;
  const legLine = (l) => `${l.flight ? 'LY' + l.flight : ''} ${l.dep || ''}–${l.arr || ''}`.trim();
  const fdpLine = (f) => `${legLine(f.legs[0].leg)}${f.legs.length > 1 ? '–' + f.legs.slice(1).map(x => x.leg.arr).join('–') : ''}`;
  const add = (id, key, what, why, mult = 1, ask = null, extra = {}) => {
    const c = C[id];
    if (!c || num(c.h) == null) return;
    const day = extra.day || (/^\d{4}-\d{2}-\d{2}$/.test(key) ? key : null);
    out.push({ id, key: id + ':' + key, sec: c.sec || '', title: c.title || id, what, why, h: num(c.h) * mult, ask, ...extra, day });
  };
  const quickie = (f) => isHome(f.legs[0].leg.dep) && isHome(f.legs.at(-1).leg.arr);

  // The plan: the saved one for this month, else the roster as it stands.
  const planLegs = plan && Array.isArray(plan.legs) ? plan.legs.map(p => ({ ...p, start: p.std, end: p.sta, restClass: 0 })) : null;
  const plannedAll = [...times.filter(t => !planLegs || !inMonth(t.std)).map(t => ({ ...t, start: t.std, end: t.sta })), ...(planLegs || [])].sort((a, b) => a.std - b.std);
  const planFdps = groupFdps(plannedAll);
  const planMonth = plannedAll.filter(t => inMonth(t.std));

  // --- in planning ---
  // §33 free days short of the table, by planned hours.
  if (C.freeDaysShort) {
    const planH = plan && num(plan.creditH) != null ? num(plan.creditH) : planMonth.reduce((s, t) => s + (t.sta - t.std) / H, 0);
    const due = freeDaysDue(R, planH, peak);
    const free = plan && Array.isArray(plan.free) ? plan.free.length : freeDayOf.days.filter(d => freeDayOf(d, plannedAll).isFree).length;
    const fromDay = num(C.freeDaysShort.paidFromDay) ?? 1;
    if (due != null && free < due && due - free >= fromDay) add('freeDaysShort', ym(year, month), `${free} free days planned, ${due} due — ${due - free} short${fromDay > 1 ? `, paid from day ${fromDay}` : ''}`,
      plan && num(plan.creditH) != null ? `${hm(planH)} planned credit (duty plan)${peak ? ', peak month' : ''} → ${due} free days` : `${hm(planH)} planned block${peak ? ', peak month' : ''} → ${due} free days (block only — upload the duty plan for the credit hours)`, due - free - fromDay + 1);
  }
  // §34 flights on two Saturdays running (Shabbat window, Friday evening to
  // Saturday afternoon, by the plan).
  if (C.twoWeekends) {
    const c = C.twoWeekends, f0 = hhmm(c.shabbatFrom) ?? 1200, t0 = hhmm(c.shabbatTo) ?? 960;
    const sats = freeDayOf.days.filter(d => wday(d.key) === 6);
    const flew = (sat) => {
      const [y, m, dd] = sat.key.split('-').map(Number);
      const s0 = ilMidnight(y, m, dd) - DAY + f0 * MIN, e0 = ilMidnight(y, m, dd) + t0 * MIN;
      return planFdps.some(f => f.report < e0 && f.plannedEnd > s0);
    };
    let prev = false;
    for (const sat of sats) {
      const now0 = flew(sat);
      if (now0 && prev) add('twoWeekends', sat.key, `Flights on Saturday ${shortDate(sat.key)} and the one before`, `Shabbat ${c.shabbatFrom || '20:00'} Friday – ${c.shabbatTo || '16:00'} Saturday, two weeks running`, 1,
        'Did the company plan both (you didn\'t ask for them)?');
      prev = now0;
    }
  }
  // §37 third night quickie running (the FDP takes in 02:00–05:00).
  if (C.nightQuickie3) {
    const a = hhmm(C.nightQuickie3.from) ?? 120, b = hhmm(C.nightQuickie3.to) ?? 300;
    const nights = [];
    for (const f of planFdps) {
      if (!quickie(f)) continue;
      for (let d = il(f.report).key, i = 0; i < 2; i++) {
        const day = new Date(Date.parse(d + 'T12:00:00Z') + i * DAY).toISOString().slice(0, 10);
        const [y, m, dd] = day.split('-').map(Number);
        const s = ilMidnight(y, m, dd);
        if (f.report < s + b * MIN && f.plannedEnd > s + a * MIN) { nights.push({ key: day, f }); break; }
      }
    }
    let run = 0, prev = '';
    for (const n of nights) {
      const next = prev && new Date(Date.parse(prev + 'T12:00:00Z') + DAY).toISOString().slice(0, 10);
      run = n.key === prev ? run : (n.key === next ? run + 1 : 1);
      prev = n.key;
      if (run >= 3 && inMonth(n.f.report)) add('nightQuickie3', n.key, `${fdpLine(n.f)} ${shortDate(n.key)} — night quickie no. ${run} running`, 'FDP through 02:00–05:00, nights in a row (from the month before too)');
    }
  }
  // §38 two round trips in one FDP.
  if (C.twoRoundTrips) for (const f of planFdps) {
    if (!inMonth(f.report) || f.legs.length < 3) continue;
    if (f.legs.slice(0, -1).some(t => isHome(t.leg.arr))) add('twoRoundTrips', dateOf(f.report), `${fdpLine(f)} ${shortDate(dateOf(f.report))}`, 'two round trips in one FDP; each flight is paid its own block');
  }
  // §39 night landings 03:01–07:59, from the third in the month.
  if (C.nightLandings) {
    const a = hhmm(C.nightLandings.from) ?? 181, b = hhmm(C.nightLandings.to) ?? 479, n0 = num(C.nightLandings.fromNo) ?? 3;
    let n = 0;
    const ends = planFdps.filter(f => inMonth(f.legs.at(-1).sta)).map(f => f.legs.at(-1));
    for (const t of ends) {
      const m = at(t.sta);
      if (m < a || m > b) continue;
      n++;
      if (n >= n0) add('nightLandings', legId(t.leg), `${legLine(t.leg)} ${shortDate(dateOf(t.sta))} — on-block ${hm(m / 60)}, night landing no. ${n}`, `planned landing ending the duty ${C.nightLandings.from}–${C.nightLandings.to}; from no. ${n0} in the month`, 1, null, { day: dateOf(t.sta) });    }
  }

  // §35 contractual rest given up at the company's request.
  if (C.restWaived) for (const r of restItems) {
    const t = r.legs?.[0] && times.find(x => legId(x.leg) === legId(r.legs[0]));
    add('restWaived', r.what + (r.legs?.[0] ? legId(r.legs[0]) : ''), r.what, r.why, 1,
      'Was this rest cut at the company\'s request (not to position for a planned trip)?', { day: t ? dateOf(t.std) : null });
  }

  // --- flown ---
  const actFdps = fdps.filter(f => inMonth(f.report));
  // §12ג a day that was free in the plan (and §12יא, the second day of a
  // night quickie: only past 8 h block with on-block after 03:59).
  if (C.unplannedDay) {
    const freeKey = plan && plan.free ? new Set(plan.free) : null;
    const done = new Set();
    for (const f of actFdps) {
      const s = f.legs[0].start, e = f.legs.at(-1).end;
      const touched = freeDayOf.days.filter(d => s < d.e && e > d.s + MIN);
      const q48 = quickie(f) && (e - s) / H > (num(C.unplannedDay.secondDayOverH) ?? 8) && at(e) > (hhmm(C.unplannedDay.secondDayAfter) ?? 239);
      const days = touched.length > 1 && quickie(f) && !q48 ? touched.slice(0, 1) : touched;
      for (const d of days) {
        if (done.has(d.key)) continue;
        const dd = freeDayOf(d, []).dd;
        if (freeKey ? freeKey.has(d.key) : dd && dd[0].kind === 'dayOff') {
          done.add(d.key);
          add('unplannedDay', d.key, `${fdpLine(f)} on ${shortDate(d.key)} — a day free in the plan`, freeKey ? 'free in the saved plan of the month' : `a rostered ${dd[0].code || 'day off'}`);
        } else if (!freeKey) {
          const at0 = Math.max(...f.legs.map(t => Number(t.leg.roster_at) || 0));
          if (at0 >= from - 10 * DAY) { done.add(d.key); add('unplannedDay', d.key, `${fdpLine(f)} on ${shortDate(d.key)}`, 'roster changed after it was published; the app has no saved plan of this month', 1, `Was ${shortDate(d.key)} a free day in the published schedule?`); }
        }
      }
    }
  }
  // §12ז two activities (flight / sim) on one day, not so planned.
  if (C.doubleActivity) {
    const acts = {};
    for (const f of actFdps) { const k = dateOf(f.report); (acts[k] = acts[k] || []).push(fdpLine(f)); }
    for (const d of dutyList) if (d.kind === 'sim' && !d.allDay && inMonth(d.start)) { const k = dateOf(d.start); (acts[k] = acts[k] || []).push(d.code || 'SIM'); }
    for (const [k, list] of Object.entries(acts)) {
      if (list.length < 2) continue;
      const was = plan && plan.acts ? plan.acts[k] || 0 : null;
      if (was != null && was >= list.length) continue;
      add('doubleActivity', k, `${shortDate(k)}: ${list.join(' + ')}`, 'two flight / sim activities on one day', 1, was == null ? 'Was the second one added after planning?' : null);
    }
  }
  // §50.2 / §51.1 FDP and flight-time limits of the agreement exceeded.
  for (const f of actFdps) {
    if (!quickie(f) || !f.flown) continue;
    const pf = planFdps.find(p => p.legs.some(t => legId(t.leg) === legId(f.legs[0].leg))) || f;
    const sta = at(pf.legs.at(-1).sta), std = at(pf.legs[0].std);
    if (C.fdpOver && f.pilots >= 3) {
      const c = C.fdpOver, len = (f.end - f.report) / H;
      if (sta >= (hhmm(c.onBlockFrom) ?? 181) && sta < 720 && len > (num(c.overH) ?? 12))
        add('fdpOver', dateOf(f.report), `${fdpLine(f)} ${shortDate(dateOf(f.report))} — FDP ${hm(len)}`, `augmented night quickie, planned on-block ${hm(sta / 60)}; over ${c.overH} h`);
    }
    if (C.ftOver && f.pilots < 3) {
      const c = C.ftOver, ft = f.ft / H;
      const night = sta >= (hhmm(c.onBlockFrom) ?? 151) && sta < 720, morning = std < (hhmm(c.offBlockBefore) ?? 360);
      if ((night || morning) && ft > (num(c.overH) ?? 8))
        add('ftOver', dateOf(f.report), `${fdpLine(f)} ${shortDate(dateOf(f.report))} — block ${hm(ft)}`, `${night ? 'night' : 'morning'} quickie, two pilots; over ${c.overH} h`);
    }
  }
  // §42 Memorial Day, Independence Day, 1 September.
  const spans = [...fdps.map(f => [f.report, f.end, fdpLine(f)]), ...dutyList.filter(d => !d.allDay && d.kind !== 'standby').map(d => [d.start, d.end, d.code || d.title || 'duty'])];
  const dayWindow = (id, dates, label) => {
    if (!C[id]) return;
    const c = C[id];
    for (const k of dates || []) {
      const [y, m, d] = k.split('-').map(Number);
      const s = ilMidnight(y, m, d) + (hhmm(c.from) ?? 0) * MIN + (num(c.fromDayBefore) ? -DAY : 0), e = ilMidnight(y, m, d) + (hhmm(c.to) ?? 1440) * MIN;
      if (!inMonth(e - MIN)) continue;
      const hit = spans.find(([a, b]) => a < e && b > s);
      if (hit) add(id, k, `${label} ${shortDate(k)} — ${hit[2]}`, `on duty between ${c.fromDayBefore ? 'the eve ' : ''}${c.from} and ${c.to}`);
    }
  };
  dayWindow('memorialDay', D.memorialDay, 'Memorial Day');
  dayWindow('independenceDay', D.independenceDay, 'Independence Day');
  dayWindow('schoolStart', [`${year}-${C.schoolStart?.date || '09-01'}`], 'School year opening');
  // §43 late landing in Israel: the FDP longer than planned by more than
  // graceMin; stepH pay hours for every stepMin (or part) past the grace.
  if (C.lateLanding) {
    const c = C.lateLanding, grace = num(c.graceMin) ?? 0, step = num(c.stepMin) ?? 0;
    for (const f of actFdps) {
      const last = f.legs.at(-1);
      if (!last.flown || !isHome(last.leg.arr)) continue;
      const late = (f.end - f.plannedEnd) / MIN;
      if (late <= grace) continue;
      const steps = step ? Math.ceil((late - grace) / step) : (late - grace) / 60;
      add('lateLanding', legId(last.leg), `${legLine(last.leg)} ${shortDate(dateOf(f.end))} — ${hm(late / 60)} later than planned`,
        `on-block ${hm(at(f.end) / 60)}, planned ${hm(at(f.plannedEnd) / 60)} (Israel time); ${c.h} h for each ${step ? step + ' min or part' : 'hour'} past the first ${grace} min`, steps, null, { day: dateOf(f.end) });
    }
  }
  // Moscow.
  if (C.moscow) {
    const ap = new Set((C.moscow.airports || []).map(x => x.toUpperCase()));
    for (const t of times) if (inMonth(t.std) && ap.has(String(t.leg.arr || '').toUpperCase())) add('moscow', legId(t.leg), `${legLine(t.leg)} ${shortDate(dateOf(t.std))}`, 'a flight to Moscow', 1, null, { day: dateOf(t.std) });
  }
  // Simulator: Friday / holiday eve; night or the end of Shabbat / a holiday.
  for (const d of dutyList) {
    if (d.kind !== 'sim' || d.allDay || !inMonth(d.start)) continue;
    const k = dateOf(d.start), m = at(d.start), wd = wday(k), name = `${d.code || 'SIM'} ${shortDate(k)} ${hm(m / 60)}`;
    if (C.simFridayEve && (wd === 5 || (D.holidayEves || []).includes(k))) add('simFridayEve', k, name, wd === 5 ? 'a Friday' : 'a holiday eve');
    const c = C.simNight;
    if (c) {
      const night = m >= (hhmm(c.from) ?? 1320) || m <= (hhmm(c.to) ?? 419);
      const motzaei = (wd === 6 || (D.holidayEnds || []).includes(k)) && m >= (hhmm(c.endOfShabbatFrom) ?? 1020);
      if (night || motzaei) add('simNight', k, name, night ? `starts ${c.from}–${c.to}` : 'after Shabbat / a holiday', 1, motzaei && !night && c.askEndOfShabbat ? 'Did it start after Shabbat / the holiday was out?' : null);
    }
  }
  // Standby: a flight from standby on the same day — both are paid.
  if (C.standbyFlight) for (const f of actFdps) {
    const k = dateOf(f.report);
    const sb = dutyList.find(d => d.kind === 'standby' && (d.allDay ? dayKeyUtc(d.start) <= k && k < dayKeyUtc(d.end) : f.report >= d.start && f.report < d.end));
    if (sb) out.push({ id: 'standbyFlight', key: 'standbyFlight:' + k, sec: C.standbyFlight.sec || '', title: C.standbyFlight.title || '', what: `${fdpLine(f)} from ${sb.code || 'standby'} ${shortDate(k)}`, why: 'standby hours and flight hours are both paid — check both are on the payslip', h: null, ask: null, info: true, day: k });
  }
  // Manual cases: the pilot's own, by type.
  for (const m of manual || []) {
    const c = C[m.id]; if (!c) continue;
    const h = num(m.h) ?? (num(c.h) != null ? num(c.h) * (num(m.n) || 1) : null);
    out.push({ id: m.id, key: 'manual:' + m.at, sec: c.sec || '', title: c.title || m.id, what: m.note || c.title, why: 'added by you', h, ask: null, manual: true, at: m.at, day: m.day || null });
  }

  const compX = num(C.factor) ?? 1;
  for (const it of out) {
    it.counted = !it.info && it.h != null && (it.ask ? answers[it.key] === true : true);
    it.amount = it.counted && hourly != null ? Math.round(it.h * compX * hourly * 100) / 100 : null;
  }
  const counted = out.filter(x => x.counted);
  const compH = counted.reduce((s, x) => s + x.h, 0);

  // Credit hours (not the compensation hours), rules.credit:
  //  - each leg its scheduled ("fixed") block, deadhead included; a flight
  //    duty at least minFdpH, each round trip in it at least minRoundH;
  //  - each day of a duty by its code (first matching prefix in
  //    credit.days) or kind (credit.kinds): standby, sim, training, sick,
  //    miluim, vacation (+ vacation balance per day, tapering past 20 days);
  //  - a standby day flown on: the higher of the two.
  const cr = R.credit || {};
  const sched = !cr.from || cr.from === 'scheduled';
  const legH = (t) => ((sched ? t.sta - t.std : t.end - t.start) / H);
  const homeArr = (t) => isHome(t.leg.arr);
  const fdpCredit = {};                       // day key → credit of its flights
  let flightH = 0;
  for (const f of fdps) {
    if (!inMonth(f.report)) continue;
    let rounds = [[]];
    for (const t of f.legs) { rounds.at(-1).push(t); if (homeArr(t) && t !== f.legs.at(-1)) rounds.push([]); }
    rounds = rounds.filter(r => r.length);
    const minR = rounds.length > 1 ? (num(cr.minRoundH) ?? 0) : 0;
    let h = rounds.reduce((s, r) => s + Math.max(r.reduce((a, t) => a + legH(t), 0), minR), 0);
    h = Math.max(h, num(cr.minFdpH) ?? 0);
    flightH += h;
    const k = dateOf(f.report);
    fdpCredit[k] = (fdpCredit[k] || 0) + h;
  }
  const dayRule = (d) => {
    const code = String(d.code || '').toUpperCase();
    const hit = (cr.days || []).find(x => (x.prefixes || []).some(p => code.startsWith(p)));
    if (hit) return hit;
    const kh = cr.kinds && cr.kinds[d.kind];
    return kh != null ? { h: kh } : null;
  };
  const dutyDay = {};                         // day key → { h, rule, sby }
  for (const d of dutyList) {
    const rule = dayRule(d); if (!rule) continue;
    const keys = [];
    if (d.allDay) for (let t = d.start; t < d.end; t += DAY) keys.push(dayKeyUtc(t));
    else keys.push(dateOf(d.start));
    for (const k of keys) {
      if (k < dateOf(from) || k >= dateOf(to)) continue;
      const cur = dutyDay[k];
      if (!cur || (num(rule.h) ?? 0) > cur.h) dutyDay[k] = { h: num(rule.h) ?? 0, rule, sby: d.kind === 'standby' };
    }
  }
  let dayH = 0, vacDays = 0, sbyLift = 0;
  for (const [k, v] of Object.entries(dutyDay)) {
    if (v.rule.balance) vacDays++;
    if (v.sby && fdpCredit[k] != null) { const lift = Math.max(0, v.h - fdpCredit[k]); sbyLift += lift; continue; }
    if (fdpCredit[k] != null && !v.sby) continue;      // a flight that day: its own credit
    dayH += v.h;
  }
  const tb = cr.vacationBalance || {};
  const vb = vacDays ? (tb.taper && tb.taper[Math.min(vacDays, 30)] != null && vacDays > (num(tb.fullDays) ?? 20) ? tb.taper[Math.min(vacDays, 30)] : num(tb.perDay) ?? 0) * vacDays : 0;
  const fictH = dayH + sbyLift + vb;
  const blockH = flightH;
  const dhLegs = [];
  const creditH = flightH + fictH;
  const ot = R.overtime || {};
  const otFrom = num(ot.fromH), otX = num(ot.factor) ?? 1;
  const overH = otFrom != null ? Math.max(0, creditH - otFrom) : 0;
  const money = (h, x) => hourly == null ? null : Math.round(h * x * hourly * 100) / 100;

  // Away from base: from leaving home to landing home, clipped to the month.
  const awayOf = (list) => {
    let stay = 0, flt = 0, open = null;
    for (const t of list) {
      if (t.start >= from && t.start < to) flt += (t.end - t.start) / H;
      if (open == null && isHome(t.leg.dep) && !isHome(t.leg.arr)) open = t.start;
      if (open != null && isHome(t.leg.arr)) { stay += Math.max(0, Math.min(t.end, to) - Math.max(open, from)) / H; open = null; }
    }
    return { stay, flt };
  };
  // Per diem (rules.perDiem): stay hours × the stay rate for the position +
  // flight hours × the flight rate + hotel waivers − a cent per stay hour,
  // in USD. From the pay details PDF (ABR / PDFT / NHTL) when there is one.
  let perDiem = null;
  const PD = R.perDiem;
  if (PD && Array.isArray(PD.rates)) {
    const first = ym(year, month) + '-01';
    const byFrom = (l) => [...(l || [])].sort((a, b) => String(b.from).localeCompare(String(a.from))).find(r => String(r.from) <= first);
    const rate = byFrom(PD.rates), hotel = byFrom(PD.hotelWaiver) || {};
    if (rate) {
      const pos = (card && card.position) || PD.position || 'CP';
      const stayRate = num(rate.stay && (rate.stay[pos] ?? rate.stay.CP)), fltRate = num(rate.flight);
      const own = awayOf(times);
      const tot = exec && exec.totals || {};
      const fromPdf = tot.ABR != null || tot.PDFT != null;
      const stay = tot.ABR != null ? tot.ABR / 60 : own.stay, flt = tot.PDFT != null ? tot.PDFT / 60 : own.flt;
      const hotelDays = exec ? exec.hotelDays || 0 : 0;
      const r2 = (v) => Math.round(v * 100) / 100;
      const usd = r2(r2(stay * stayRate) + r2(flt * fltRate) + hotelDays * (num(hotel.usdPerDay) ?? 0) - r2(stay * (num(PD.centPerStayHour) ?? 0.01)));
      if (stay || flt) perDiem = { usd, stayH: stay, fltH: flt, stayRate, fltRate, hotelDays, pos, rateFrom: rate.from, fromPdf, ownStayH: own.stay, ownFltH: own.flt };
    }
  }
  // Planning limit (737): time away from base against flight time — over
  // lowFlightH flight hours at most maxRatio : 1, below it at most lowMaxStayH.
  let stayRatio = null;
  const SR = R.stayRatio;
  if (SR) {
    const src = plan && Array.isArray(plan.legs) && plan.legs.length ? plan.legs.map(l => ({ leg: l.leg, start: l.std, end: l.sta })) : times.map(t => ({ leg: t.leg, start: t.std, end: t.sta }));
    const a = awayOf(src.sort((x, y) => x.start - y.start));
    if (a.flt > 0) {
      const low = a.flt < (num(SR.lowFlightH) ?? 70);
      const limit = low ? (num(SR.lowMaxStayH) ?? 210) : a.flt * (num(SR.maxRatio) ?? 3);
      stayRatio = { flightH: a.flt, stayH: a.stay, ratio: a.stay / a.flt, limit, low, over: a.stay > limit, fromPlan: src !== times && !!(plan && plan.legs && plan.legs.length), sec: SR.sec || '' };
    }
  }
  // What the company counted (pay details PDF) against this check.
  let company = null;
  if (exec && exec.year === year && exec.month === month) {
    const t = exec.totals || {}, h = (m) => m == null ? null : m / 60;
    const dayVal = (d, col) => d.values[col] && d.values[col].min || 0;
    const days = Object.values(exec.days || {});
    const ourDays = {};
    for (const it of out) if (it.counted && it.day) ourDays[it.day] = (ourDays[it.day] || 0) + it.h;
    const diffs = [];
    for (const [day, hh] of Object.entries(ourDays)) {
      const d = exec.days[day]; const paid = d ? (dayVal(d, 'COM') + dayVal(d, 'S/C')) / 60 : 0;
      if (paid + 1e-6 < hh) diffs.push({ day, ours: hh, theirs: paid, what: `${hm(hh)} due here, the company has ${hm(paid)}` });
    }
    for (const d of days) {
      const paid = (dayVal(d, 'COM') + dayVal(d, 'S/C')) / 60;
      if (paid > 0 && !ourDays[d.date]) diffs.push({ day: d.date, ours: 0, theirs: paid, what: `the company paid ${hm(paid)} (${d.details || 'COM/S·C'}) — not in this check` });
    }
    company = { creditH: h(t.Credit), flightH: h(t.FLT), comH: h(t.COM), scH: h(t['S/C']), closed: exec.closed, status: exec.status, diffs: diffs.sort((a, b) => a.day.localeCompare(b.day)) };
  }
  // Day by day: what each day adds (compensation; the overtime is the month's).
  const byDay = {};
  for (const it of out) (byDay[it.day || ym(year, month)] = byDay[it.day || ym(year, month)] || []).push(it);
  return {
    items: out, hourly, byDay,
    hours: compH,
    amount: hourly == null ? null : compH * compX * hourly,
    credit: { blockH, fictH, vacDays, dayH, vacBalanceH: vb, sbyLift, creditH, dh: 0, planCreditH: plan && num(plan.creditH) != null ? num(plan.creditH) : null },
    overtime: { fromH: otFrom, factor: otX, overH, amount: money(overH, otX) },
    salary: base == null ? null : Math.round((base + (hourly ?? 0) * (compH * compX + overH * otX)) * 100) / 100,
    base,
    open: out.filter(x => x.ask && answers[x.key] === undefined).length,
    perDiem, stayRatio, company,
    planAt: plan && plan.at || null, planSource: plan && plan.source || null,
    manualKinds: Object.entries(C).filter(([, c]) => c && c.manual).map(([id, c]) => ({ id, title: c.title || id, sec: c.sec || '', h: num(c.h) })),
  };
}
const ym = (y, m) => `${y}-${String(m).padStart(2, '0')}`;

// ---------- the published plan from the duty plan PDF ----------
// `parsed` = duty-plan.js parseDutyPlan(text), `totals` = planTotals(text).
// Times print in Israel time, or (!) the outstation's — taken as an hour
// behind Israel (Europe) where no stored leg gives the real time; only
// outstation times are affected, and they don't decide a free day at home.
const DC_KIND = { sim: 'sim', recurrent: 'training', course: 'course', office: 'office', medical: 'medical' };
export function planFromDutyPlan({ parsed, totals = {}, rules, card, now = Date.now() }) {
  const ilAt = (p) => ilMidnight(p[0], p[1], p[2]) + (p[3] * 60 + p[4]) * MIN;
  const utc = (ms) => { const d = new Date(ms); return { date: `${String(d.getUTCDate()).padStart(2, '0')}.${String(d.getUTCMonth() + 1).padStart(2, '0')}`, time: `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`, year: String(d.getUTCFullYear()) }; };
  const start = parsed.period && parsed.period.startDate;
  if (!start) throw new Error('No period in the duty plan');
  const year = start.getFullYear(), month = start.getMonth() + 1;
  const legs = [], duties = [];
  for (const ev of parsed.events || []) {
    if (ev.kind === 'flight') {
      for (const l of ev.legList || []) {
        if (!l.startLocal || !l.endLocal) continue;
        const std = ilAt(l.startLocal) + (l.depForeign ? H : 0);
        let sta = ilAt(l.endLocal) + (l.arrForeign ? H : 0);
        if (sta <= std) sta += DAY;
        const a = utc(std), b = utc(sta);
        legs.push({ flight: String(l.no || '').replace(/^LY/, ''), dep: l.from, arr: l.to, dep_date: a.date, dep_time: a.time, dep_year: a.year,
          arr_date: b.date, arr_time: b.time, arr_year: b.year, dh: !!l.deadhead, dataCard: {} });
      }
      continue;
    }
    if (!['standby', 'ground', 'vacation', 'dayOff', 'miluim', 'other'].includes(ev.kind)) continue;
    const kind = ev.kind === 'ground' ? (DC_KIND[ev.subtype] || 'other') : ev.kind;
    const code = String(ev.rawCode || ev.code || '').toUpperCase();
    const p0 = [ev.start.getFullYear(), ev.start.getMonth() + 1, ev.start.getDate(), ev.start.getHours(), ev.start.getMinutes()];
    if (ev.allDay) { const s = Date.UTC(p0[0], p0[1] - 1, p0[2]); duties.push({ kind, code, title: ev.title, allDay: true, start: s, end: s + DAY }); }
    else { const s = ilAt(p0); duties.push({ kind, code, title: ev.title, allDay: false, start: s, end: s + (ev.end - ev.start) }); }
  }
  const r = monthReport({ legs, duties, rules, card, year, month, now });
  return {
    ...r.snapshot, source: 'pdf', year, month,
    at: totals.printed ? ilAt(totals.printed) : now,
    flightH: totals.flightH ?? null, fictH: totals.fictH ?? null, creditH: totals.creditH ?? null,
    days: r.snapshot.free.length, legsN: legs.length, duties: duties.length,
  };
}
