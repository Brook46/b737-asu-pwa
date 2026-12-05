// Ask the manuals — FCOM / FCTM kept on this iPad, searched offline.
// Opened full screen by Flight Card and 737 NG Inside. The manuals are read
// here with pdf.js and stored in IndexedDB; nothing is sent anywhere.
import * as pdfjs from './vendor/pdfjs/pdf.min.mjs?v=1';
import * as lib from './modules/library.js?v=5';
import * as chunk from './modules/chunk.js?v=5';
import * as search from './modules/search.js?v=5';
import * as rank from './modules/rank.js?v=5';

pdfjs.GlobalWorkerOptions.workerSrc = new URL('./vendor/pdfjs/pdf.worker.min.mjs', import.meta.url).href;

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const TYPES = ['FCOM', 'FCTM', 'QRH', 'OM A', 'Other'];
const guessType = (name) => /fctm/i.test(name) ? 'FCTM' : /qrh/i.test(name) ? 'QRH' : /om.?a\b/i.test(name) ? 'OM A' : 'FCOM';

// Opened from 737 NG Inside: a way back.
const from = new URLSearchParams(location.search).get('from');
if (from === 'b737') { const b = $('back'); b.hidden = false; b.querySelector('span').textContent = '737 NG Inside'; b.onclick = () => history.length > 1 ? history.back() : (location.href = '../b737-systems-pwa/'); }

if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch(() => {});

// ---- Library ----
let manuals = [];
async function refresh() {
  manuals = await lib.files();
  const list = $('lib-list');
  list.innerHTML = manuals.length ? manuals.map(m => `<div class="lib-row">
      <span class="lib-type">${esc(m.manual)}</span>
      <span class="lib-name">${esc(m.name)}<small>${m.revision ? esc(m.revision) + ' · ' : ''}${m.pages} pages · ${(m.bytes / 1048576).toFixed(0)} MB</small></span>
      <button type="button" class="lib-del" data-del="${esc(m.id)}">Remove</button></div>`).join('')
    : '<p class="muted">No manuals yet.</p>';
  $('empty').hidden = manuals.length > 0;
  $('q').disabled = !manuals.length;
  const n = await search.build(manuals.length ? await lib.allPassages() : []);
  $('status').textContent = manuals.length ? `${[...new Set(manuals.map(m => m.manual))].join(', ')} · ${n.toLocaleString()} passages · offline` : '';
  if ($('q').value.trim()) runSearch();
}
$('lib-btn').onclick = () => { const l = $('lib'); l.hidden = !l.hidden; $('lib-btn').setAttribute('aria-expanded', String(!l.hidden)); };
$('lib-list').addEventListener('click', async (e) => {
  const b = e.target.closest('[data-del]'); if (!b) return;
  const m = manuals.find(x => x.id === b.dataset.del);
  if (!m || !confirm(`Remove ${m.name} from this iPad?`)) return;
  await lib.removeFile(m.id); refresh();
});

// ---- Adding manuals: pick → type and revision → read on the iPad ----
let pending = [];
function showPending() {
  const box = $('pending');
  box.hidden = !pending.length;
  if (!pending.length) return;
  box.innerHTML = `<div class="lib-head"><span>Add ${pending.length === 1 ? 'this manual' : pending.length + ' manuals'}</span></div>
    ${pending.map((p, i) => `<div class="pend-row"><span class="lib-name">${esc(p.file.name)}<small>${(p.file.size / 1048576).toFixed(0)} MB</small></span>
      <select data-pi="${i}" data-f="manual">${TYPES.map(t => `<option${t === p.manual ? ' selected' : ''}>${t}</option>`).join('')}</select>
      <input data-pi="${i}" data-f="revision" placeholder="Rev" value="${esc(p.revision)}" /></div>`).join('')}
    <div class="prog" hidden><i></i></div><p class="muted" id="pend-msg"></p>
    <div class="pend-btns"><button type="button" class="btn" data-p="cancel">Cancel</button><button type="button" class="btn primary" data-p="go">Add</button></div>`;
}
function pick(e) {
  const fs = [...(e.target.files || [])].filter(f => /pdf$/i.test(f.type) || /\.pdf$/i.test(f.name));
  e.target.value = '';
  pending = fs.map(f => ({ file: f, manual: guessType(f.name), revision: '' }));
  $('lib').hidden = false; showPending();
}
$('add').onchange = pick; $('add2').onchange = pick;
$('pending').addEventListener('input', (e) => { const t = e.target.closest('[data-pi]'); if (t) pending[+t.dataset.pi][t.dataset.f] = t.value; });
$('pending').addEventListener('click', async (e) => {
  const b = e.target.closest('[data-p]'); if (!b) return;
  if (b.dataset.p === 'cancel') { pending = []; showPending(); return; }
  b.disabled = true;
  const bar = $('pending').querySelector('.prog'), fill = bar.querySelector('i'), msg = $('pend-msg');
  bar.hidden = false;
  await lib.persist();
  for (const [n, p] of pending.entries()) {
    try { await importOne(p, (k, total) => { fill.style.width = `${Math.round(((n + k / total) / pending.length) * 100)}%`; msg.textContent = `${p.file.name}: page ${k} of ${total}`; }); }
    catch (err) { msg.textContent = `Couldn’t read ${p.file.name}: ${err?.message || err}`; b.disabled = false; return; }
  }
  pending = []; showPending(); refresh();
});
async function importOne(p, onPage) {
  const buf = await p.file.arrayBuffer();
  const doc = await pdfjs.getDocument({ data: buf.slice(0) }).promise;
  const id = 'm' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const pages = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const tc = await (await doc.getPage(i)).getTextContent();
    let text = '';
    for (const it of tc.items) { if (typeof it.str === 'string') text += it.str; text += it.hasEOL ? '\n' : ' '; }
    pages.push({ pageNum: i, text: text.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim() });
    if (i % 10 === 0 || i === doc.numPages) onPage(i, doc.numPages);
  }
  const chars = pages.reduce((n, pg) => n + pg.text.length, 0);
  if (chars < 200) throw new Error('no text in this PDF (a scan?)');
  const passages = chunk.buildPassages(pages, { fileId: id, manual: p.manual });
  await lib.addFile({ id, name: p.file.name, manual: p.manual, revision: p.revision.trim(), pages: doc.numPages, bytes: p.file.size, addedAt: Date.now(), blob: new Blob([buf], { type: 'application/pdf' }) }, passages);
}

// ---- Search: an answer from your manuals, then the sources ----
let hits = [], points = [], tmr = 0;
function mark(s, terms) {
  let out = esc(s);
  for (const t of [...new Set(terms)].sort((a, b) => b.length - a.length)) {
    if (t.length < 2) continue;
    out = out.replace(new RegExp(`\\b(${t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}[a-z]*)`, 'gi'), '<mark>$1</mark>');
  }
  return out;
}
const where = (p) => `${esc(p.manual)}${p.label ? ' ' + esc(p.label) : ''}`;
function runSearch() {
  const q = $('q').value.trim();
  hits = search.search(q);
  points = rank.insight(hits);
  const terms = hits[0]?.terms || [];
  $('answer').hidden = !points.length;
  $('answer').innerHTML = points.length ? `<div class="ans-head">From your manuals</div>
    <ul class="ans-list">${points.map((pt, i) => `<li>${mark(pt.quote, terms)} <button type="button" class="cite" data-pt="${i}" aria-label="Open source ${pt.source + 1}">${pt.source + 1}</button></li>`).join('')}</ul>
    <p class="ans-note">Exact wording from the pages below. Tap a number to see it on the page.</p>` : '';
  $('results').innerHTML = hits.length ? `<li class="src-head">Sources</li>` + hits.map((h, i) => {
    const p = h.passage;
    return `<li class="res" data-hit="${i}"><span class="res-n">${i + 1}</span><div class="res-body"><div class="res-where"><b>${where(p)}</b><span>${esc(p.section)}</span><span>p. ${p.page}</span></div>
      <div class="res-text">${mark(rank.bestQuote(p.text, h.terms), h.terms)}</div></div></li>`;
  }).join('') : (q ? '<li class="muted">Nothing found — try other words (e.g. the system name: packs, bleed, APU).</li>' : '');
}
$('q').addEventListener('input', () => { clearTimeout(tmr); tmr = setTimeout(runSearch, 220); });
$('q').addEventListener('keydown', (e) => { if (e.key === 'Enter') { clearTimeout(tmr); runSearch(); e.target.blur(); } });
$('results').addEventListener('click', (e) => { const r = e.target.closest('[data-hit]'); if (r) { const h = hits[+r.dataset.hit]; openPage(h, rank.bestQuote(h.passage.text, h.terms)); } });
$('answer').addEventListener('click', (e) => { const c = e.target.closest('[data-pt]'); if (c) { const pt = points[+c.dataset.pt]; openPage(hits[pt.source], pt.quote); } });

// ---- The page: sharp, fit to width, opened on the quote in yellow ----
const docs = new Map();
let vw = null;   // { fileId, page, pages, hit, quote, manual, zoom }
async function docOf(fileId) {
  if (!docs.has(fileId)) docs.set(fileId, (async () => pdfjs.getDocument({ data: await (await lib.fileBlob(fileId)).arrayBuffer() }).promise)());
  return docs.get(fileId);
}
function openPage(h, quote) {
  const p = h.passage, m = manuals.find(x => x.id === p.fileId);
  vw = { fileId: p.fileId, page: p.page, pages: m?.pages || 1, hit: h, quote, manual: p.manual, zoom: 1 };
  $('viewer').hidden = false;
  render(true);
}
// The page's words with the text item each came from.
function pageWords(tc) {
  const out = [];
  tc.items.forEach((it, item) => { for (const w of rank.tokenize(it.str || '')) out.push({ w, item }); });
  return out;
}
let renderSeq = 0;
async function render(scrollToHit) {
  const seq = ++renderSeq;
  const { fileId, page, hit, quote, manual, zoom } = vw;
  const doc = await docOf(fileId);
  const pg = await doc.getPage(page);
  const box = $('v-page');
  const fit = Math.min(box.clientWidth - 16, 1100);
  const vp1 = pg.getViewport({ scale: 1 });
  const css = pg.getViewport({ scale: (fit / vp1.width) * zoom });
  const dpr = Math.min(window.devicePixelRatio || 1, 3);
  const c = document.createElement('canvas');
  c.width = Math.floor(css.width * dpr); c.height = Math.floor(css.height * dpr);
  c.style.width = css.width + 'px'; c.style.height = css.height + 'px';
  await pg.render({ canvasContext: c.getContext('2d'), viewport: pg.getViewport({ scale: css.scale * dpr }) }).promise;
  if (seq !== renderSeq) return;
  const sheet = document.createElement('div');
  sheet.className = 'v-sheet'; sheet.style.width = css.width + 'px'; sheet.style.height = css.height + 'px';
  sheet.append(c);
  // Yellow over the quoted words; light marks on your words elsewhere.
  const onHitPage = hit && hit.passage.page === page;
  let first = null;
  if (onHitPage) {
    const tc = await pg.getTextContent();
    const words = pageWords(tc);
    const span = rank.locate(words, quote);
    const strong = new Set(span ? words.slice(span[0], span[1]).map(x => x.item) : []);
    const terms = hit.terms || [];
    const box1 = (it, from = 0, to = it.str.length) => {      // a piece of a text item, in page pixels
      const tx = pdfjs.Util.transform(css.transform, it.transform);
      const h = Math.hypot(tx[2], tx[3]) || 10, w = it.width * css.scale, n = it.str.length || 1;
      return { left: tx[4] + w * from / n - 2, top: tx[5] - h * 0.95, width: w * (to - from) / n + 4, height: h * 1.25 };
    };
    const put = (cls, r) => {
      const d = document.createElement('i'); d.className = cls;
      for (const k in r) d.style[k] = r[k] + 'px';
      sheet.append(d); return r;
    };
    tc.items.forEach((it, i) => {
      if (!it.str || !it.str.trim()) return;
      if (strong.has(i)) { const r = put('hl', box1(it)); if (!first || r.top < first.top) first = r; return; }
      // Your words elsewhere on the page: just the word, lightly.
      for (const m of it.str.matchAll(/[A-Za-z0-9]+/g)) {
        const w = m[0].toLowerCase();
        if (terms.some(t => rank.like(w, t))) put('hl-term', box1(it, m.index, m.index + m[0].length));
      }
    });
  }
  box.replaceChildren(sheet);
  if (scrollToHit) {
    box.scrollTop = first ? Math.max(0, first.top - box.clientHeight * 0.3) : 0;
    box.scrollLeft = first && zoom > 1 ? Math.max(0, first.left - 20) : 0;
  }
  $('v-title').textContent = `${manual}${onHitPage && hit.passage.label ? ' ' + hit.passage.label : ''} · page ${page}`;
  $('v-zoom').textContent = zoom === 1 ? 'Zoom' : 'Fit';
}
$('viewer').addEventListener('click', (e) => {
  const b = e.target.closest('[data-v]'); if (!b || !vw) return;
  const v = b.dataset.v;
  if (v === 'close') { $('viewer').hidden = true; return; }
  if (v === 'zoom') { vw.zoom = vw.zoom === 1 ? 1.8 : 1; render(true); return; }
  const next = vw.page + (v === 'next' ? 1 : -1);
  if (next >= 1 && next <= vw.pages) { vw.page = next; render(true); }
});
// Double-tap the page: zoom in there / back to fit.
$('v-page').addEventListener('dblclick', () => { if (vw) { vw.zoom = vw.zoom === 1 ? 1.8 : 1; render(true); } });
let rsz = 0;
window.addEventListener('resize', () => { clearTimeout(rsz); rsz = setTimeout(() => { if (vw && !$('viewer').hidden) render(false); }, 200); });

refresh().catch(err => { $('status').textContent = 'Couldn’t open the library: ' + (err?.message || err); });
