// search.js — keyword search over the passages (MiniSearch, vendored), then
// re-ranked by rank.js: question words dropped, fuzzy only for long words,
// closeness and phrase count, contents pages pushed down, weak hits cut.
import * as rank from './rank.js?v=37';

let MS = null, index = null, byId = new Map(), hasHe = false;
export const hasHebrew = () => hasHe;   // an OM A (or any Hebrew document) is in the library

async function loadMiniSearch() {
  if (MS) return MS;
  if (!globalThis.MiniSearch) {
    await new Promise((res, rej) => {
      const s = document.createElement('script');
      s.src = new URL('../vendor/minisearch.min.js', import.meta.url).href;
      s.onload = res; s.onerror = rej;
      document.head.append(s);
    });
  }
  MS = globalThis.MiniSearch;
  return MS;
}
export const useMiniSearch = (M) => { MS = M; };   // tests

export async function build(passages) {
  const M = await loadMiniSearch();
  index = new M({
    fields: ['text', 'section', 'label'],
    storeFields: ['id'],
    processTerm: rank.processTerm,
    searchOptions: {
      boost: { section: 1.5, label: 3 },
      fuzzy: (term) => rank.fuzzyFor(term),
      prefix: (term, i, terms) => i === terms.length - 1 && term.length >= 3,
    },
  });
  byId = new Map(passages.map(p => [p.id, p]));
  rank.learnBoilerplate(passages);
  hasHe = passages.some(p => /[\u05D0-\u05EA]{3}/.test(p.text));
  index.addAll(passages);
  return passages.length;
}
export const size = () => byId.size;

// Several result lists (the question, and the AI's rewordings of it) → one,
// by reciprocal rank: pages found by more of them, higher, rise to the top.
export function fuse(lists, limit = 8, terms = null) {
  const score = new Map(), keep = new Map();
  for (const list of lists) list.forEach((h, r) => {
    const k = `${h.passage.fileId}:${h.passage.page}`;
    score.set(k, (score.get(k) || 0) + 1 / (8 + r));
    if (terms && !keep.has(k)) score.set(k, score.get(k) + 0.06 * rank.coverage(`${h.passage.section} ${h.passage.text}`, terms));   // and how much of the question itself
    if (!keep.has(k) || (h.cover ?? 0) > (keep.get(k).cover ?? 0)) keep.set(k, h);
  });
  // The same text in two manuals (or twice): once.
  const seen = new Set(), out = [];
  for (const [k] of [...score].sort((a, b) => b[1] - a[1])) {
    const h = keep.get(k), sig = rank.tokenize(h.passage.text).slice(0, 25).join(' ');
    if (seen.has(sig)) continue;
    seen.add(sig); out.push(h);
    if (out.length >= limit) break;
  }
  return out;
}

// → [{ passage, score, terms }] best first, one per page.
export function search(q, limit = 12, only = null) {   // only: Set of file ids to search in
  const terms = rank.queryTerms(q);
  if (!index || !terms.length) return [];
  const qq = terms.join(' ');
  let hits = index.search(qq, { combineWith: 'AND' });
  // Also any of the words, with the manual's synonyms ("retract" → raise, retraction…).
  if (hits.length < 5 && terms.length > 2) {
    const wide = [...new Set(terms.flatMap(t => [t, ...(rank.ALIASES[t] || [])]))].join(' ');
    hits = hits.concat(index.search(wide, { combineWith: 'OR' }));
  }
  // Rare words weigh more: how many passages each word is in.
  const N = byId.size || 1, weights = new Map();
  for (const t of terms) { const df = /^\d+$/.test(t) ? N : index.search(t).length; weights.set(t, Math.log(1 + N / (1 + df))); }
  const seen = new Set();
  const list = hits.filter(h => !seen.has(h.id) && seen.add(h.id)).slice(0, 400)
    .map(h => ({ passage: byId.get(h.id), score: h.score })).filter(h => h.passage && (!only || only.has(h.passage.fileId)));
  return rank.rerank(list, q, { limit, weights });
}
