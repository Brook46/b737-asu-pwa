// chunk.js — a manual's pages → searchable passages. Pure logic, no DOM.
//
// Each passage stays within one page (so a result always opens the right
// page), runs ~60–220 words, and carries the page's own label (FCOM-style
// "7.20.3", "NP.21.4", "SP.12.2") and the nearest section heading.

const LABEL_RE = /\b((?:[A-Z]{1,3}\.)?\d{1,2}\.\d{1,2}(?:\.\d{1,3})?)\b/;
const MAX_WORDS = 220, MIN_WORDS = 60;

// The page's own label, from its first or last lines (header / footer).
export function pageLabel(text) {
  const lines = String(text || '').split('\n').map(s => s.trim()).filter(Boolean);
  const edge = [...lines.slice(-4).reverse(), ...lines.slice(0, 4)];
  for (const ln of edge) {
    if (ln.length > 60) continue;
    const m = LABEL_RE.exec(ln);
    // "7.20.3" or "NP.21.4" — a bare "7.20" could just be a number.
    if (m && (m[1].split('.').length === 3 || /^[A-Z]/.test(m[1]))) return m[1];
  }
  return '';
}

// A heading: a short line in capitals ("AIR SYSTEMS", "Pack Operation" is
// not). Page furniture (dates, "Copyright", "D6-27370") is skipped.
export function isHeading(line) {
  const s = String(line || '').trim();
  if (s.length < 4 || s.length > 64) return false;
  if (!/[A-Z]{3}/.test(s) || /[a-z]{3}/.test(s)) return false;
  if (/copyright|boeing|proprietary|revision|d6-\d|page \d|\b\d{2}\/\d{2}\b|^\W*$/i.test(s)) return false;
  return (s.match(/[A-Z]/g) || []).length / s.replace(/[^A-Za-z]/g, '').length > 0.8;
}

const words = (s) => (s.match(/\S+/g) || []).length;

// One page's text → passages (strings).
export function splitPage(text) {
  const paras = String(text || '')
    .replace(/\r/g, '')
    .split(/\n\s*\n|\n(?=[A-Z0-9•\-–]\S)/)          // blank lines, or a line that starts a new item
    .map(p => p.replace(/\s*\n\s*/g, ' ').trim())
    .filter(p => /[A-Za-z]{2}/.test(p));
  const out = [];
  let cur = '';
  for (const p of paras) {
    if (cur && words(cur) + words(p) > MAX_WORDS) { out.push(cur); cur = ''; }
    if (words(p) > MAX_WORDS) {                        // a very long paragraph: by sentences
      for (const s of p.split(/(?<=[.;:])\s+/)) {
        if (cur && words(cur) + words(s) > MAX_WORDS) { out.push(cur); cur = ''; }
        cur = cur ? cur + ' ' + s : s;
      }
      continue;
    }
    cur = cur ? cur + ' ' + p : p;
  }
  if (cur) out.push(cur);
  // A short tail joins the passage before it.
  for (let i = out.length - 1; i > 0; i--) if (words(out[i]) < MIN_WORDS / 2) { out[i - 1] += ' ' + out[i]; out.splice(i, 1); }
  return out;
}

// All pages of one manual → passage records. The section heading carries
// over from page to page until a new one appears.
export function buildPassages(pages, { fileId, manual }) {
  const out = [];
  let section = '';
  for (const pg of pages) {
    const lines = String(pg.text || '').split('\n').map(s => s.trim());
    const head = lines.find(isHeading);
    if (head) section = head;
    const label = pageLabel(pg.text);
    splitPage(pg.text).forEach((text, k) => out.push({
      id: `${fileId}:${pg.pageNum}:${k}`, fileId, manual, page: pg.pageNum, label, section, text,
    }));
  }
  return out;
}

// The sentence of a passage that best matches the query (for the result line).
export function bestSentence(text, terms) {
  const ts = (terms || []).map(t => String(t).toLowerCase()).filter(t => t.length > 1);
  const sents = String(text || '').split(/(?<=[.;:!?])\s+/);
  let best = sents[0] || '', score = -1;
  for (const s of sents) {
    const low = s.toLowerCase();
    const sc = ts.reduce((n, t) => n + (low.includes(t) ? 1 : 0), 0);
    if (sc > score) { score = sc; best = s; }
  }
  return best.length > 260 ? best.slice(0, 257) + '…' : best;
}
