// Ask the manuals — FCOM / FCTM kept on this iPad, searched offline.
// Opened full screen by Flight Card and 737 NG Inside. The manuals are read
// here with pdf.js and stored in IndexedDB; nothing is sent anywhere.
import * as pdfjs from './vendor/pdfjs/pdf.min.mjs?v=1';
import * as lib from './modules/library.js?v=2';
import * as chunk from './modules/chunk.js?v=2';
import * as search from './modules/search.js?v=2';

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

// ---- Search ----
let hits = [], tmr = 0;
function mark(s, terms) {
  let out = esc(s);
  for (const t of [...new Set(terms)].sort((a, b) => b.length - a.length)) {
    if (t.length < 2) continue;
    out = out.replace(new RegExp(`(${t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})`, 'gi'), '<mark>$1</mark>');
  }
  return out;
}
function runSearch() {
  const q = $('q').value.trim();
  hits = search.search(q);
  $('results').innerHTML = hits.map((h, i) => {
    const p = h.passage;
    return `<li class="res" data-hit="${i}"><div class="res-where"><b>${esc(p.manual)}${p.label ? ' ' + esc(p.label) : ''}</b><span>${esc(p.section)}</span><span>p. ${p.page}</span></div>
      <div class="res-text">${mark(chunk.bestSentence(p.text, h.terms), h.terms)}</div></li>`;
  }).join('') || (q ? '<li class="muted">Nothing found — try other words.</li>' : '');
}
$('q').addEventListener('input', () => { clearTimeout(tmr); tmr = setTimeout(runSearch, 180); });
$('results').addEventListener('click', (e) => { const r = e.target.closest('[data-hit]'); if (r) openPage(hits[+r.dataset.hit]); });

// ---- The page itself ----
const docs = new Map();
let vw = null;   // { fileId, page, pages, hit }
async function docOf(fileId) {
  if (!docs.has(fileId)) docs.set(fileId, (async () => pdfjs.getDocument({ data: await (await lib.fileBlob(fileId)).arrayBuffer() }).promise)());
  return docs.get(fileId);
}
async function openPage(h) {
  const p = h.passage, m = manuals.find(x => x.id === p.fileId);
  vw = { fileId: p.fileId, page: p.page, pages: m?.pages || 1, hit: h, manual: p.manual };
  $('viewer').hidden = false;
  render();
}
async function render() {
  const { fileId, page, hit, manual } = vw;
  const doc = await docOf(fileId);
  const pg = await doc.getPage(page);
  const box = $('v-page'), width = Math.min(box.clientWidth - 20, 1000);
  const vp1 = pg.getViewport({ scale: 1 }), scale = width / vp1.width, dpr = Math.min(window.devicePixelRatio || 1, 2.5);
  const vp = pg.getViewport({ scale: scale * dpr });
  const c = document.createElement('canvas');
  c.width = vp.width; c.height = vp.height; c.style.width = width + 'px';
  await pg.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise;
  box.replaceChildren(c); box.scrollTop = 0;
  const onHitPage = hit && hit.passage.page === page;
  $('v-title').textContent = `${manual}${onHitPage && hit.passage.label ? ' ' + hit.passage.label : ''} · page ${page}`;
  $('v-hit').innerHTML = onHitPage ? mark(chunk.bestSentence(hit.passage.text, hit.terms), hit.terms) : '';
}
$('viewer').addEventListener('click', (e) => {
  const b = e.target.closest('[data-v]'); if (!b || !vw) return;
  if (b.dataset.v === 'close') { $('viewer').hidden = true; return; }
  const next = vw.page + (b.dataset.v === 'next' ? 1 : -1);
  if (next >= 1 && next <= vw.pages) { vw.page = next; render(); }
});

refresh().catch(err => { $('status').textContent = 'Couldn’t open the library: ' + (err?.message || err); });
