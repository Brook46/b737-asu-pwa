// search.js — keyword search over the passages (MiniSearch, vendored), then
// re-ranked by rank.js: question words dropped, fuzzy only for long words,
// closeness and phrase count, contents pages pushed down, weak hits cut.
import * as rank from './rank.js?v=21';

let MS = null, index = null, byId = new Map();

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
  index.addAll(passages);
  return passages.length;
}
export const size = () => byId.size;

// → [{ passage, score, terms }] best first, one per page.
export function search(q, limit = 12, only = null) {   // only: Set of file ids to search in
  const terms = rank.queryTerms(q);
  if (!index || !terms.length) return [];
  const qq = terms.join(' ');
  let hits = index.search(qq, { combineWith: 'AND' });
  if (hits.length < 5 && terms.length > 2) hits = hits.concat(index.search(qq, { combineWith: 'OR' }));
  // Rare words weigh more: how many passages each word is in.
  const N = byId.size || 1, weights = new Map();
  for (const t of terms) { const df = index.search(t).length; weights.set(t, Math.log(1 + N / (1 + df))); }
  const seen = new Set();
  const list = hits.filter(h => !seen.has(h.id) && seen.add(h.id)).slice(0, 400)
    .map(h => ({ passage: byId.get(h.id), score: h.score })).filter(h => h.passage && (!only || only.has(h.passage.fileId)));
  return rank.rerank(list, q, { limit, weights });
}
