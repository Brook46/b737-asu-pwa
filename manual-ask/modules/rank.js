import { stemHe } from './hebrew.js?v=37';

// rank.js — what makes the search precise, and the "insight" built from it.
// Pure logic, no DOM (tested in tests/manual-ask.test.mjs on synthetic text).
//
//  - question words ("what happens if…") are dropped, plurals folded
//  - fuzzy only for long words, prefix only for the word being typed
//  - results re-ranked: how many of your words a passage has, how close
//    together, exact phrase; contents / index pages pushed down
//  - weak results cut (under a quarter of the best), one result per page

const STOP = new Set(('a an the and or but if then than so of to in on at by for from with without into onto over under ' +
  'is are was were be been being am do does did doing done have has had having can could should would will shall may might must ' +
  'what whats which who whom whose when where why how happens happen happened occur occurs mean means meaning ' +
  'i me my we our you your it its this that these those there here they them their he she his her ' +
  'about tell show explain find give please want need know any some all each every no not also just only very more most ' +
  'up down out off as such explain describe describes difference between purpose regarding related situation scenario case example ' +
  'possible way ways like would affect affects effect role works work working used use using please also then number no nr').split(/\s+/).filter(Boolean));
// "off", "on", "up", "down", "no", "not", "all" can matter in a cockpit ("both packs off",
// "gear up"). Kept when the question has few other words.
const SOFT = new Set(['off', 'on', 'up', 'down', 'no', 'not', 'all', 'out', 'over', 'under']);

// A light stemmer, plurals only: packs→pack, switches→switch, batteries→battery.
export function stem(w) {
  w = String(w || '').toLowerCase();
  if (/[\u0590-\u05FF]/.test(w)) return stemHe(w);
  if (w.length <= 3 || /\d/.test(w)) return w;
  if (/ies$/.test(w) && w.length > 4) return w.slice(0, -3) + 'y';
  if (/(ss|us|is)$/.test(w)) return w;
  if (/(ches|shes|xes|sses)$/.test(w)) return w.slice(0, -2);
  if (/s$/.test(w)) return w.slice(0, -1);
  return w;
}

export const tokenize = (s) => String(s || '').toLowerCase().match(/[a-z0-9\u05D0-\u05EA]+(?:[./-][a-z0-9\u05D0-\u05EA]+)*/g) || [];

// The words of a question that matter.
export function queryTerms(q) {
  const toks = tokenize(q);
  const hard = toks.filter(t => !STOP.has(t) && !SOFT.has(t));
  const keep = toks.filter(t => !STOP.has(t) || (SOFT.has(t) && hard.length <= 3));
  return [...new Set(keep.map(stem))].filter(t => t.length > 1 || /\d/.test(t));
}

// For MiniSearch: the same treatment when indexing and when searching.
export function processTerm(t) {
  t = String(t || '').toLowerCase();
  if (STOP.has(t) && !SOFT.has(t)) return null;
  return stem(t);
}
export const fuzzyFor = (term) => term.length >= 8 ? 0.2 : term.length >= 5 ? 1 : false;

// A contents / index / list-of-pages page: many page labels or dot leaders.
export function tocLike(text) {
  const s = String(text || '');
  const labels = (s.match(/\b(?:[A-Z]{1,3}\.)?\d{1,2}\.\d{1,2}(?:\.\d{1,3})?\b/g) || []).length;
  const dots = (s.match(/\.{4,}|(?:\. ){4,}/g) || []).length;
  const words = (s.match(/\S+/g) || []).length || 1;
  return dots >= 3 || labels / words > 0.06 || /\b(table of contents|list of effective pages|effective pages)\b/i.test(s);
}

// Does a page word match a query term? Same word, a longer form ("isol" →
// isolation), or a typo away for long words ("isolaton" → isolation).
function near(a, b, max) {
  if (Math.abs(a.length - b.length) > max) return false;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i]; let lo = i;
    for (let j = 1; j <= b.length; j++) { cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); lo = Math.min(lo, cur[j]); }
    if (lo > max) return false;
    prev = cur;
  }
  return prev[b.length] <= max;
}
// A pilot's word and the manual's word for the same thing.
export const ALIASES = {
  retract: ['retraction', 'raise', 'raising', 'raised'], extend: ['extension', 'lower', 'lowering', 'lowered'],
  failure: ['fail', 'failed', 'fails', 'loss', 'lost', 'inoperative', 'inop', 'shutdown'], loss: ['lost', 'failure', 'fail', 'inoperative'],
  engine: ['eng'], hydraulic: ['hyd'], takeoff: ['take-off', 'liftoff'], electrical: ['electric', 'elec'], generator: ['gen'],
  temperature: ['temp'], pressure: ['press'], warning: ['alert'], caution: ['alert'], autopilot: ['a/p'], autothrottle: ['a/t'],
  cabin: ['passenger'], altitude: ['alt'], quantity: ['qty'], valve: ['valves'], pump: ['pumps'], fire: ['overheat'],
};
// Alias-aware match, used for ranking and quoting.
export function likeAny(w, t) { return like(w, t) || (ALIASES[t] || []).some(a => w === a || (a.length >= 4 && w.startsWith(a))); }
export function like(w, t) {
  if (w === t) return true;
  if (t.length >= 4 && w.startsWith(t)) return true;
  const f = fuzzyFor(t), max = f === false ? 0 : f === 1 ? 1 : 2;
  return max > 0 && near(stem(w), t, max);
}

// Positions of the query terms in a passage → coverage and closeness.
function proximity(text, terms) {
  const toks = tokenize(text).map(stem);
  const pos = terms.map(t => { const p = []; toks.forEach((w, i) => { if (likeAny(w, t)) p.push(i); }); return p; });
  const found = pos.filter(p => p.length).length, has = pos.map(p => p.length > 0);
  // The tightest window holding one of each found term.
  let best = Infinity;
  const lists = pos.filter(p => p.length);
  if (lists.length >= 2) {
    const all = lists.flatMap((p, k) => p.map(i => [i, k])).sort((a, b) => a[0] - b[0]);
    const cnt = new Map(); let have = 0, lo = 0;
    for (let hi = 0; hi < all.length; hi++) {
      const k = all[hi][1]; cnt.set(k, (cnt.get(k) || 0) + 1); if (cnt.get(k) === 1) have++;
      while (have === lists.length) {
        best = Math.min(best, all[hi][0] - all[lo][0] + 1);
        const kl = all[lo][1]; cnt.set(kl, cnt.get(kl) - 1); if (!cnt.get(kl)) have--; lo++;
      }
    }
  }
  return { found, window: best, has };
}

// Share of the question's words (or their synonyms) a text has.
export function coverage(text, terms) {
  if (!terms.length) return 0;
  return proximity(String(text || ''), terms).found / terms.length;
}

// MiniSearch hits [{ passage, score }] → better order, weak ones dropped, one per page.
export function rerank(hits, q, { limit = 12, weights = null } = {}) {
  const terms = queryTerms(q);
  if (!terms.length) return [];
  const phrase = tokenize(q).filter(t => !STOP.has(t) || SOFT.has(t)).join(' ');
  const scored = hits.map(h => {
    const p = h.passage, text = `${p.section} ${p.text}`;
    const { found, window, has } = proximity(text, terms);
    // How much of the question a passage covers, rare words counting more
    // ("isolation" matters more than "system").
    const w = (t) => weights?.get(t) ?? 1, all = terms.reduce((n, t) => n + w(t), 0);
    const cover = weights ? terms.reduce((n, t, k) => n + (has[k] ? w(t) : 0), 0) / all : found / terms.length;
    let s = h.score * Math.pow(cover, 2);
    if (terms.length >= 2 && window <= terms.length + 3) s *= 1.8;
    else if (terms.length >= 2 && window <= 15) s *= 1.3;
    if (phrase.split(' ').length >= 2 && tokenize(p.text).join(' ').includes(phrase)) s *= 1.6;
    if (tocLike(p.text)) s *= 0.15;
    if ((p.text.match(/\S+/g) || []).length < 25) s *= 0.6;
    return { ...h, score: s, cover };
  });
  const need = terms.length <= 2 ? 1 : terms.length <= 4 ? 0.6 : 0.45;
  let kept = scored.filter(h => h.cover >= need);
  // A long, complex question rarely has all its words on one page: the closest pages, marked loose.
  if (!kept.length) kept = scored.filter(h => h.cover >= 0.3).sort((a, b) => b.score - a.score).slice(0, 3).map(h => ({ ...h, loose: true }));
  scored.length = 0; scored.push(...kept);
  scored.sort((a, b) => b.score - a.score);
  const top = scored[0]?.score || 0;
  const seen = new Set(), out = [];
  for (const h of scored) {
    if (h.score < top * 0.25) break;
    const key = `${h.passage.fileId}:${h.passage.page}`;
    if (seen.has(key)) continue;
    seen.add(key); out.push(h);
    if (out.length >= limit) break;
  }
  return out.map(h => ({ ...h, terms }));
}

export const sentences = (text) => String(text || '').split(/(?<=[.;:!?])(?<!\b(?:[Nn]o|NO|[Nn]r|[Nn]os|approx|[Ff]ig|[Rr]ef|para|[Vv]ol|ch|e\.g|i\.e|etc|vs)\.)\s+(?=[A-Z0-9•(\u05D0-\u05EA])/).map(s => s.trim()).filter(Boolean);

// Page furniture — running headers, footers, "Copyright…", the manual's title
// — repeats on many pages. Learnt from the library itself, then never quoted
// and never given to the AI.
let BOILER = new Set();
const skey = (s) => tokenize(s).join(' ');
export function learnBoilerplate(passages) {
  const count = new Map();
  for (const p of passages) for (const s of new Set(sentences(p.text).map(skey))) if (s.length > 8) count.set(s, (count.get(s) || 0) + 1);
  const min = Math.max(4, Math.round(passages.length * 0.02));
  BOILER = new Set([...count].filter(([, n]) => n >= min).map(([k]) => k));
  return BOILER.size;
}
export const furniture = (s) => BOILER.has(skey(s)) || /copyright|proprietary|d6-\d{4,}|flight crew operations manual|training manual$/i.test(s) && s.split(/\s+/).length < 14;
const content = (text) => sentences(text).filter(s => !furniture(s));

// The part of a passage that bears on the question: the best sentences with
// their neighbours, in page order, about maxWords long.
export function focus(text, terms, maxWords = 140) {
  const ss = content(text);
  if (!ss.length) return '';
  const sc = ss.map((s, i) => ({ i, s, n: sentScore(s, terms) }));
  const keep = new Set();
  let words = 0;
  for (const x of [...sc].sort((a, b) => b.n - a.n || a.i - b.i)) {
    if (x.n === 0 && keep.size) break;
    for (const j of [x.i, x.i + 1, x.i - 1]) {
      if (j < 0 || j >= ss.length || keep.has(j)) continue;
      const w = ss[j].split(/\s+/).length;
      if (words + w > maxWords && keep.size) continue;
      keep.add(j); words += w;
    }
    if (words >= maxWords) break;
  }
  return [...keep].sort((a, b) => a - b).map(j => ss[j]).join(' ');
}
const sentScore = (s, terms) => {
  const toks = new Set(tokenize(s).map(stem));
  return terms.reduce((n, t) => n + ([...toks].some(w => likeAny(w, t)) ? 1 : 0), 0);
};

// The sentence(s) of a passage that answer best: the best sentence, with the
// next one when it is short (so it reads on its own).
export function bestQuote(text, terms) {
  const ss = content(text);
  if (!ss.length) return '';
  let bi = 0, bs = -1;
  ss.forEach((s, i) => { const sc = sentScore(s, terms) - (s.length > 400 ? 1 : 0); if (sc > bs) { bs = sc; bi = i; } });
  let q = ss[bi];
  // "It closes…" / "This valve…" reads on its own only with the sentence before.
  if (bi > 0 && /^(it|this|these|they|that|the valve|the switch|then)\b/i.test(q)) q = ss[bi - 1] + ' ' + q;
  if (q.split(/\s+/).length < 12 && ss[bi + 1]) q += ' ' + ss[bi + 1];
  // A title line glued in front ("Isolation Valve The isolation valve…").
  q = q.replace(/^(?:[A-Z][A-Za-z]*\s){1,4}(?=(?:The|A|An|Each|With|When|If|In|On)\s[a-z])/, '');
  q = cleanQuote(q);
  return q.length > 420 ? q.slice(0, 417) + '…' : q;
}

// The insight: up to 4 quoted points from the best sources, each with its
// source number. Exact manual wording — nothing is made up.
export function insight(results, { max = 3, min = 0.6 } = {}) {
  if (!results.length) return [];
  const terms = results[0].terms || [];
  if (terms.length < 1) return [];
  const pts = [];
  results.slice(0, 5).forEach((r, i) => {
    const quote = bestQuote(r.passage.text, terms);
    const cov = sentScore(quote, terms) / terms.length;
    if (quote && cov >= (terms.length <= 2 && min >= 0.6 ? 1 : min) && (r.cover ?? 1) >= min && !tocLike(quote)) pts.push({ quote, source: i, score: cov * (1 - i * 0.08) });
  });
  pts.sort((a, b) => b.score - a.score);
  const out = [];
  for (const p of pts) {
    const key = tokenize(p.quote).slice(0, 8).join(' '), all = tokenize(p.quote).join(' ');
    if (out.some(o => { const oa = tokenize(o.quote).join(' '); return tokenize(o.quote).slice(0, 8).join(' ') === key || oa.includes(all) || all.includes(oa); })) continue;
    out.push(p);
    if (out.length >= max) break;
  }
  return out.sort((a, b) => a.source - b.source);
}

// Where a quote sits among a page's words (for the yellow highlight):
// words = [{ w, item }] from the PDF's text; returns [start, end) or null.
// The window of the quote's length holding most of its meaningful words wins,
// so a common word ("the", "valve") elsewhere on the page can't pull the
// highlight to the wrong sentence.
export function locate(words, quote) {
  const q = tokenize(quote);
  if (!q.length || !words.length) return null;
  const W = words.map(x => x.w);
  const key = new Set(q.filter(t => !STOP.has(t) && t.length > 1));
  if (!key.size) q.forEach(t => key.add(t));
  const L = Math.max(q.length, 3);
  const count = new Map();
  let have = 0, best = null, bestN = 0;
  const add = (w, d) => { if (!key.has(w)) return; const c = (count.get(w) || 0) + d; count.set(w, c); if (d > 0 && c === 1) have++; if (d < 0 && c === 0) have--; };
  for (let j = 0; j < W.length; j++) {
    add(W[j], 1);
    if (j >= L) add(W[j - L], -1);
    if (have > bestN) { bestN = have; best = j; }
  }
  if (bestN < Math.min(key.size, Math.max(3, Math.ceil(key.size * 0.6)))) return null;
  // Trim the window to its first and last meaningful word.
  let a = Math.max(0, best - L + 1), b = best;
  // Drop words in front that come again later in the window (the tail of the sentence before).
  while (a < b && (!key.has(W[a]) || W.slice(a + 1, b + 1).includes(W[a]))) a++;
  while (b > a && !key.has(W[b])) b--;
  // Then grow back out over the quote's small words ("If the No. 1 engine…").
  let k = q.indexOf(W[a]);
  while (k > 0 && a > 0 && W[a - 1] === q[k - 1]) { a--; k--; }
  k = q.lastIndexOf(W[b]);
  while (k >= 0 && k < q.length - 1 && b < W.length - 1 && W[b + 1] === q[k + 1]) { b++; k++; }
  return [a, b + 1];
}

// The sentence of a passage that backs a sentence of the answer: the one
// sharing most of its meaningful words (for the highlight when a reference
// under an AI answer is opened).
export function support(text, claim) {
  const ss = content(text);
  if (!ss.length) return '';
  const cw = new Set(tokenize(claim).filter(t => !STOP.has(t) && t.length > 2).map(stem));
  if (!cw.size) return '';
  let best = '', bs = 0;
  for (const s of ss) {
    if (tocLike(s)) continue;
    const sw = new Set(tokenize(s).map(stem));
    const n = [...cw].filter(w => sw.has(w)).length / cw.size;
    if (n > bs) { bs = n; best = s; }
  }
  return bs >= 0.3 ? best : '';
}

// A quote as the pilot should see it: no revision, dates, document numbers
// or page furniture stuck to it.
// A heading the PDF glues in front of its own sentence ("Engine Failure
// Recognition Engine failure recognition is…") — a phrase said twice in a row
// is said once.
export function dedupe(s) {
  let out = String(s || ''), prev;
  do { prev = out; out = out.replace(/\b((?:[\w./-]+\s+){0,7}[\w./-]+)\s+\1\b/gi, (m, g) => m.slice(m.length - g.length)); } while (out !== prev);
  return out;
}
export function cleanQuote(s) {
  return dedupe(String(s || ''))
    .replace(/\b(?:Copyright|©)[^.]*\.?/gi, ' ')
    .replace(/\bD6-\d{4,}[\w-]*/gi, ' ')
    .replace(/\b(?:Rev(?:ision)?\.?\s*(?:No\.?\s*)?\d+[A-Z]?)\b/gi, ' ')
    .replace(/\b(?:\d{1,2}[./-]\d{1,2}[./-]\d{2,4}|(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.?\s+\d{1,2},?\s+\d{4})\b/g, ' ')
    .replace(/\bPage\s+[\w.-]+\b/gi, ' ')
    .replace(/\s+([,.;:])/g, '$1').replace(/\s{2,}/g, ' ').trim();
}
