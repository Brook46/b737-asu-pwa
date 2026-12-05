// search.js — keyword search over the passages (MiniSearch, vendored).
// Section headings count double; fuzzy and prefix matching so "isol" or a
// small typo still finds "isolation". All terms first; if nothing, any term.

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

export async function build(passages) {
  const M = await loadMiniSearch();
  index = new M({
    fields: ['text', 'section', 'label'],
    storeFields: ['id'],
    searchOptions: { boost: { section: 2, label: 3 }, fuzzy: 0.2, prefix: true },
  });
  byId = new Map(passages.map(p => [p.id, p]));
  index.addAll(passages);
  return passages.length;
}
export const size = () => byId.size;

// → [{ passage, score, terms }]
export function search(q, limit = 30) {
  if (!index || !String(q || '').trim()) return [];
  let hits = index.search(q, { combineWith: 'AND' });
  if (!hits.length) hits = index.search(q, { combineWith: 'OR' });
  return hits.slice(0, limit).map(h => ({ passage: byId.get(h.id), score: h.score, terms: h.terms })).filter(h => h.passage);
}
