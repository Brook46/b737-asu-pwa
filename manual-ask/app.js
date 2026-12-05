// Ask the manuals — FCOM / FCTM kept on this iPad, searched offline.
// Laid out like a notebook: Sources · Chat · Notes. An answer is quoted word
// for word from the manuals with numbered references; a reference opens the
// page on the quote, where the notes' highlighter brush works too.
// The manuals are read here with pdf.js and stored in IndexedDB; notes and
// highlights in localStorage. Nothing is sent anywhere.
import * as pdfjs from './vendor/pdfjs/pdf.min.mjs?v=1';
import * as lib from './modules/library.js?v=6';
import * as chunk from './modules/chunk.js?v=6';
import * as search from './modules/search.js?v=6';
import * as rank from './modules/rank.js?v=6';

pdfjs.GlobalWorkerOptions.workerSrc = new URL('./vendor/pdfjs/pdf.worker.min.mjs', import.meta.url).href;

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const TYPES = ['FCOM', 'FCTM', 'QRH', 'OM A', 'Other'];
const guessType = (name) => /fctm/i.test(name) ? 'FCTM' : /qrh/i.test(name) ? 'QRH' : /om.?a\b/i.test(name) ? 'OM A' : 'FCOM';
const ICON = {
  trash: '<svg viewBox="0 0 24 24"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/></svg>',
  x: '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg>',
  pin: '<svg viewBox="0 0 24 24"><path d="M6 4h12v16l-6-4-6 4z"/></svg>',
  copy: '<svg viewBox="0 0 24 24"><rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3"/></svg>',
  marker: '<svg viewBox="0 0 24 24"><path d="M5 19h6M7 15l8-10 4 3-8 10H7z"/></svg>',
  check: '<svg viewBox="0 0 24 24"><path d="M5 12l5 5 9-10"/></svg>',
};
const store = {
  get(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
};

// Opened from 737 NG Inside: a way back.
const from = new URLSearchParams(location.search).get('from');
if (from === 'b737') { const b = $('back'); b.hidden = false; b.querySelector('span').textContent = '737 NG Inside'; b.onclick = () => history.length > 1 ? history.back() : (location.href = '../b737-systems-pwa/'); }

if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch(() => {});

// ---- Tabs (narrow screens) ----
function tab(name) {
  $('shell').dataset.tab = name;
  document.querySelectorAll('#tabs [data-tab]').forEach(b => b.classList.toggle('on', b.dataset.tab === name));
}
$('tabs').addEventListener('click', (e) => { const b = e.target.closest('[data-tab]'); if (b) tab(b.dataset.tab); });

// ---- Sources ----
let manuals = [];
let off = new Set(store.get('ma.off', []));          // sources unticked
const only = () => off.size ? new Set(manuals.filter(m => !off.has(m.id)).map(m => m.id)) : null;
async function refresh() {
  manuals = await lib.files();
  $('lib-list').innerHTML = manuals.map(m => `<div class="src-row">
      <span class="src-ico">${esc(m.manual.replace(' ', ''))}</span>
      <span class="src-name"><b>${esc(m.name.replace(/\.pdf$/i, ''))}</b><small>${m.revision ? esc(m.revision) + ' · ' : ''}${m.pages} pages</small></span>
      <button type="button" class="src-del" data-del="${esc(m.id)}" aria-label="Remove ${esc(m.name)}">${ICON.trash}</button>
      <input type="checkbox" data-src="${esc(m.id)}" ${off.has(m.id) ? '' : 'checked'} aria-label="Use ${esc(m.name)}" /></div>`).join('');
  $('src-all').hidden = manuals.length < 2;
  $('src-all-box').checked = !off.size;
  const n = await search.build(manuals.length ? await lib.allPassages() : []);
  $('status').textContent = manuals.length ? `${manuals.length} source${manuals.length > 1 ? 's' : ''} · ${n.toLocaleString()} passages · offline` : '';
  if (!manuals.length) tab('sources');
  if (!turns.length) paintWelcome();
}
$('lib-list').addEventListener('click', async (e) => {
  const b = e.target.closest('[data-del]'); if (!b) return;
  const m = manuals.find(x => x.id === b.dataset.del);
  if (!m || !confirm(`Remove ${m.name} from this iPad?`)) return;
  await lib.removeFile(m.id); refresh();
});
$('lib-list').addEventListener('change', (e) => {
  const c = e.target.closest('[data-src]'); if (!c) return;
  c.checked ? off.delete(c.dataset.src) : off.add(c.dataset.src);
  store.set('ma.off', [...off]); $('src-all-box').checked = !off.size;
});
$('src-all-box').addEventListener('change', (e) => {
  off = e.target.checked ? new Set() : new Set(manuals.map(m => m.id));
  store.set('ma.off', [...off]); refresh();
});

// Adding manuals: pick → type and revision → read on the iPad.
let pending = [];
function showPending() {
  const box = $('pending');
  box.hidden = !pending.length;
  if (!pending.length) return;
  box.innerHTML = `${pending.map((p, i) => `<div class="pend-row"><span class="src-name"><b>${esc(p.file.name)}</b><small>${(p.file.size / 1048576).toFixed(0)} MB</small></span>
      <select data-pi="${i}" data-f="manual">${TYPES.map(t => `<option${t === p.manual ? ' selected' : ''}>${t}</option>`).join('')}</select>
      <input data-pi="${i}" data-f="revision" placeholder="Rev" value="${esc(p.revision)}" /></div>`).join('')}
    <div class="prog" hidden><i></i></div><p class="muted" id="pend-msg"></p>
    <div class="pend-btns"><button type="button" class="btn" data-p="cancel">Cancel</button><button type="button" class="btn primary" data-p="go">Add</button></div>`;
}
function pick(e) {
  const fs = [...(e.target.files || [])].filter(f => /pdf$/i.test(f.type) || /\.pdf$/i.test(f.name));
  e.target.value = '';
  pending = fs.map(f => ({ file: f, manual: guessType(f.name), revision: '' }));
  tab('sources'); showPending();
}
$('add').onchange = pick;
$('pending').addEventListener('input', (e) => { const t = e.target.closest('[data-pi]'); if (t) pending[+t.dataset.pi][t.dataset.f] = t.value; });
$('pending').addEventListener('click', async (e) => {
  const b = e.target.closest('[data-p]'); if (!b) return;
  if (b.dataset.p === 'cancel') { pending = []; showPending(); return; }
  b.disabled = true;
  const bar = $('pending').querySelector('.prog'), fill = bar.querySelector('i'), msg = $('pend-msg');
  bar.hidden = false;
  await lib.persist();
  for (const [n, p] of pending.entries()) {
    try { await importOne(p, (k, total) => { fill.style.width = `${Math.round(((n + k / total) / pending.length) * 100)}%`; msg.textContent = `Reading ${p.file.name}: page ${k} of ${total}`; }); }
    catch (err) { msg.textContent = `Couldn’t read ${p.file.name}: ${err?.message || err}`; b.disabled = false; return; }
  }
  pending = []; showPending(); await refresh(); tab('chat');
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

// ---- Chat ----
// A turn: { q, terms, refs: [{ fileId, manual, label, section, page, quote, preview }], points: [{ quote, ref }] }
let turns = [];
const SUGGEST = ['What if both packs are off?', 'APU fire on the ground', 'Engine failure after V1', 'Cabin altitude warning', 'Crosswind landing technique', 'Standby power', 'Bleed trip off', 'Hydraulic system A loss'];
function bold(s, terms) {
  let out = esc(s);
  for (const t of [...new Set(terms)].sort((a, b) => b.length - a.length)) {
    if (t.length < 2) continue;
    out = out.replace(new RegExp(`\\b(${t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}[a-z]*)`, 'gi'), '<strong>$1</strong>');
  }
  return out;
}
const where = (r) => `${esc(r.manual)}${r.label ? ' ' + esc(r.label) : ''}`;
const cap = (s) => String(s || '').toLowerCase().replace(/(^|\s)\S/g, c => c.toUpperCase());

function paintWelcome() {
  const ok = SUGGEST.filter(s => search.search(s, 1, only()).length).slice(0, 4);
  $('thread').innerHTML = manuals.length
    ? `<div class="welcome"><div class="big">📘</div><h3>Your manuals</h3>
        <p>${esc([...new Set(manuals.map(m => m.manual))].join(' · '))} — ask a question and get the answer in the manual's own words, with the pages it comes from.</p>
        <div class="suggest">${ok.map(s => `<button type="button" class="sugg" data-ask="${esc(s)}">${esc(s)}</button>`).join('')}</div></div>`
    : `<div class="welcome"><div class="big">📘</div><h3>Add your manuals</h3>
        <p>Add your FCOM and FCTM PDFs under Sources. They're read on this iPad and never leave it.</p>
        <label class="btn primary">Add a manual<input type="file" accept="application/pdf,.pdf" multiple hidden data-pick /></label></div>`;
  $('clear').hidden = true;
}
$('thread').addEventListener('change', (e) => { if (e.target.matches('[data-pick]')) pick(e); });

function ask(q) {
  q = String(q || '').trim(); if (!q) return;
  const hits = search.search(q, 8, only());
  const terms = rank.queryTerms(q);
  const refs = hits.map(h => {
    const quote = rank.bestQuote(h.passage.text, terms);
    const p = h.passage;
    return { fileId: p.fileId, manual: p.manual, label: p.label, section: p.section, page: p.page, quote, preview: quote };
  });
  const pts = rank.insight(hits.map(h => ({ ...h, terms }))).map(pt => ({ quote: pt.quote, ref: pt.source }));
  turns.push({ q, terms, refs, points: pts, id: 't' + Date.now().toString(36) });
  paintThread(true);
}
function answerHtml(t, ti) {
  if (!t.refs.length) return `<p class="nothing">Nothing in your ${off.size ? 'selected ' : ''}manuals matches that. Try the system's name — packs, bleed, APU, hydraulics.</p>`;
  const topics = [...new Set(t.refs.slice(0, 3).map(r => cap(r.section)).filter(Boolean))];
  const lead = t.points.length
    ? `From ${topics.length ? 'the ' + topics.map(esc).join(', ') + ' pages' : 'your manuals'}:`
    : `No sentence answers it directly — these pages mention it:`;
  const cite = (i) => `<button type="button" class="cite" data-t="${ti}" data-r="${i}" aria-label="Source ${i + 1}">${i + 1}</button>`;
  const saved = notes.some(n => n.turn === t.id);
  return `<p class="lead">${lead}</p>
    ${t.points.length ? `<ul>${t.points.map(pt => `<li>${bold(pt.quote, t.terms)} ${cite(pt.ref)}</li>`).join('')}</ul>` : ''}
    <div class="srcs">${t.refs.map((r, i) => `<button type="button" class="src-card" data-t="${ti}" data-r="${i}"><span class="n">${i + 1}</span><b>${where(r)}</b><p>${esc(r.preview)}</p></button>`).join('')}</div>
    <div class="a-actions">
      <button type="button" class="pill${saved ? ' done' : ''}" data-save="${ti}">${saved ? ICON.check + 'Saved' : ICON.pin + 'Save to note'}</button>
      <button type="button" class="pill" data-copy="${ti}">${ICON.copy}Copy</button>
    </div>`;
}
function paintThread(scroll) {
  if (!turns.length) { paintWelcome(); return; }
  $('thread').innerHTML = turns.map((t, i) => `<div class="q-bubble">${esc(t.q)}</div><div class="answer">${answerHtml(t, i)}</div>`).join('');
  $('clear').hidden = false;
  if (scroll) {
    const last = $('thread').querySelectorAll('.q-bubble');
    last[last.length - 1]?.scrollIntoView({ block: 'start', behavior: 'smooth' });
  }
}
$('composer').addEventListener('submit', (e) => {
  e.preventDefault();
  const q = $('q').value; $('q').value = ''; $('q').blur();
  ask(q);
});
$('clear').onclick = () => { turns = []; paintThread(); };
$('thread').addEventListener('click', (e) => {
  const s = e.target.closest('[data-ask]'); if (s) { ask(s.dataset.ask); return; }
  const c = e.target.closest('[data-r]');
  if (c) { const t = turns[+c.dataset.t]; openPage({ ...t.refs[+c.dataset.r], terms: t.terms }); return; }
  const sv = e.target.closest('[data-save]');
  if (sv) { saveAnswer(turns[+sv.dataset.save]); paintThread(); return; }
  const cp = e.target.closest('[data-copy]');
  if (cp) {
    const t = turns[+cp.dataset.copy];
    const txt = `${t.q}\n\n${t.points.map(pt => `• ${pt.quote} [${pt.ref + 1}]`).join('\n')}\n\n${t.refs.map((r, i) => `[${i + 1}] ${r.manual}${r.label ? ' ' + r.label : ''}, page ${r.page}`).join('\n')}`;
    navigator.clipboard?.writeText(txt).then(() => { cp.innerHTML = ICON.check + 'Copied'; setTimeout(() => { cp.innerHTML = ICON.copy + 'Copy'; }, 1500); }).catch(() => {});
  }
});

// ---- Notes: saved answers and your highlights ----
// { id, kind: 'answer', turn, q, terms, refs, points, at } | { id, kind: 'hl', key, fileId, manual, label, page, at }
let notes = store.get('ma.notes', []);
let marks = store.get('ma.marks', {});   // `${fileId}:${page}` → { itemIndex: colour }
const saveNotes = () => store.set('ma.notes', notes);
function saveAnswer(t) {
  if (notes.some(n => n.turn === t.id)) return;
  notes.unshift({ id: 'n' + Date.now().toString(36), kind: 'answer', turn: t.id, q: t.q, terms: t.terms, refs: t.refs, points: t.points, at: Date.now() });
  saveNotes(); paintNotes();
}
const pageText = new Map();   // `${fileId}:${page}` → [item strings] (for the highlight notes)
function paintNotes() {
  const box = $('notes');
  if (!notes.length) {
    box.innerHTML = `<div class="note-empty"><div class="big">🖍️</div>Saved answers and your highlights show here.<br>Tap <b>Save to note</b> under an answer, or pick a colour on a page and brush over the words.</div>`;
    return;
  }
  box.innerHTML = notes.map((n, i) => {
    if (n.kind === 'answer') return `<div class="note" data-note="${i}"><button type="button" class="x" data-xn="${i}" aria-label="Delete note">${ICON.x}</button>
      <div class="kind">${ICON.pin}Saved answer</div><h4>${esc(n.q)}</h4><p>${esc(n.points[0]?.quote || n.refs[0]?.preview || '')}</p></div>`;
    const m = marks[n.key] || {}, words = n.snips || [];
    return `<div class="note" data-note="${i}"><button type="button" class="x" data-xn="${i}" aria-label="Delete highlight">${ICON.x}</button>
      <div class="kind">${ICON.marker}Highlight</div><h4>${esc(n.manual)}${n.label ? ' ' + esc(n.label) : ''} · page ${n.page}</h4>
      <p>${words.map(w => `<span class="c-${esc(w.c)}">${esc(w.t)}</span>`).join(' … ') || '<i>(empty)</i>'}</p></div>`;
  }).join('');
}
$('notes').addEventListener('click', (e) => {
  const x = e.target.closest('[data-xn]');
  if (x) {
    const n = notes[+x.dataset.xn];
    if (n.kind === 'hl' && !confirm('Remove these highlights from the page?')) return;
    if (n.kind === 'hl') { delete marks[n.key]; store.set('ma.marks', marks); }
    notes.splice(+x.dataset.xn, 1); saveNotes(); paintNotes(); paintThread(); return;
  }
  const c = e.target.closest('[data-note]'); if (!c) return;
  const n = notes[+c.dataset.note];
  if (n.kind === 'answer') {
    if (!turns.some(t => t.id === n.turn)) turns.push({ id: n.turn, q: n.q, terms: n.terms, refs: n.refs, points: n.points });
    tab('chat'); paintThread(true);
  } else openPage({ fileId: n.fileId, manual: n.manual, label: n.label, page: n.page });
});
// Keep the highlight note of a page in step with its marks.
function syncMarkNote(ref, items) {
  const key = `${ref.fileId}:${vw.page}`, m = marks[key] || {};
  const idx = Object.keys(m).map(Number).sort((a, b) => a - b);
  let n = notes.find(x => x.kind === 'hl' && x.key === key);
  if (!idx.length) { if (n) notes = notes.filter(x => x !== n); delete marks[key]; }
  else {
    // Runs of the same colour → one snippet each.
    const snips = [];
    for (const i of idx) {
      const t = (items[i]?.str || '').trim(), last = snips[snips.length - 1];
      if (!t) continue;
      if (last && last.c === m[i] && last.end === i - 1) { last.t += ' ' + t; last.end = i; } else snips.push({ c: m[i], t, end: i });
    }
    if (!n) { n = { id: 'n' + Date.now().toString(36), kind: 'hl', key, fileId: ref.fileId, manual: ref.manual, label: vw.label, page: vw.page }; notes.unshift(n); }
    n.snips = snips.map(s => ({ c: s.c, t: s.t.length > 240 ? s.t.slice(0, 237) + '…' : s.t })); n.at = Date.now();
  }
  store.set('ma.marks', marks); saveNotes(); paintNotes();
}

// ---- The page: sharp, fit to width, opened on the quote; highlighter ----
const docs = new Map();
let vw = null;     // { ref, page, pages, zoom, label, items, rects }
let brush = null;  // 'yellow' | 'green' | 'pink' | 'blue' | 'erase' | null
async function docOf(fileId) {
  if (!docs.has(fileId)) docs.set(fileId, (async () => pdfjs.getDocument({ data: await (await lib.fileBlob(fileId)).arrayBuffer() }).promise)());
  return docs.get(fileId);
}
function openPage(ref) {
  const m = manuals.find(x => x.id === ref.fileId);
  if (!m) { alert('That manual is no longer on this iPad.'); return; }
  vw = { ref, page: ref.page, pages: m.pages || 1, zoom: 1, label: ref.label || '' };
  $('viewer').hidden = false;
  render(true);
}
function closeViewer() { $('viewer').hidden = true; setBrush(null); }
function setBrush(b) {
  brush = b;
  document.querySelectorAll('[data-brush]').forEach(x => x.classList.toggle('on', x.dataset.brush === b));
  $('v-page').classList.toggle('brushing', !!b);
  $('v-hint').textContent = b === 'erase' ? 'Brush over a highlight to remove it' : b ? 'Brush over the words — tap the colour again to scroll' : '';
}
document.querySelectorAll('[data-brush]').forEach(x => x.addEventListener('click', () => setBrush(brush === x.dataset.brush ? null : x.dataset.brush)));

let renderSeq = 0;
async function render(scrollToHit) {
  const seq = ++renderSeq;
  const { ref, page, zoom } = vw;
  const doc = await docOf(ref.fileId);
  const pg = await doc.getPage(page);
  const box = $('v-page');
  const fit = Math.min(box.clientWidth - 24, 1100);
  const vp1 = pg.getViewport({ scale: 1 });
  const css = pg.getViewport({ scale: (fit / vp1.width) * zoom });
  const dpr = Math.min(window.devicePixelRatio || 1, 3);
  const c = document.createElement('canvas');
  c.width = Math.floor(css.width * dpr); c.height = Math.floor(css.height * dpr);
  c.style.width = css.width + 'px'; c.style.height = css.height + 'px';
  await pg.render({ canvasContext: c.getContext('2d'), viewport: pg.getViewport({ scale: css.scale * dpr }) }).promise;
  const tc = await pg.getTextContent();
  if (seq !== renderSeq) return;
  const sheet = document.createElement('div');
  sheet.className = 'v-sheet'; sheet.style.width = css.width + 'px'; sheet.style.height = css.height + 'px';
  sheet.append(c);
  // Each text item's box, in page pixels.
  const rect = (it, from = 0, to = it.str.length) => {
    const tx = pdfjs.Util.transform(css.transform, it.transform);
    const h = Math.hypot(tx[2], tx[3]) || 10, w = it.width * css.scale, n = it.str.length || 1;
    return { left: tx[4] + w * from / n - 2, top: tx[5] - h * 0.95, width: w * (to - from) / n + 4, height: h * 1.25 };
  };
  const put = (cls, r) => { const d = document.createElement('i'); d.className = cls; for (const k in r) d.style[k] = r[k] + 'px'; sheet.append(d); return d; };
  vw.items = tc.items; vw.rects = tc.items.map(it => it.str && it.str.trim() ? rect(it) : null); vw.sheet = sheet; vw.put = put;
  if (page !== ref.page) vw.label = (chunk.pageLabel(tc.items.map(it => it.str + (it.hasEOL ? '\n' : ' ')).join('')) || '');
  // Your highlights on this page.
  vw.markEls = {};
  const m = marks[`${ref.fileId}:${page}`] || {};
  for (const i in m) if (vw.rects[i]) vw.markEls[i] = put('c-' + m[i], vw.rects[i]);
  // The quote in yellow; your words underlined.
  let first = null;
  if (page === ref.page && ref.quote) {
    const words = []; tc.items.forEach((it, item) => { for (const w of rank.tokenize(it.str || '')) words.push({ w, item }); });
    const span = rank.locate(words, ref.quote);
    const strong = new Set(span ? words.slice(span[0], span[1]).map(x => x.item) : []);
    const terms = ref.terms || [];
    tc.items.forEach((it, i) => {
      if (!vw.rects[i]) return;
      if (strong.has(i)) { put('hit', vw.rects[i]); if (!first || vw.rects[i].top < first.top) first = vw.rects[i]; return; }
      for (const mm of it.str.matchAll(/[A-Za-z0-9]+/g)) if (terms.some(t => rank.like(mm[0].toLowerCase(), t))) put('term', rect(it, mm.index, mm.index + mm[0].length));
    });
  }
  box.replaceChildren(sheet);
  if (scrollToHit) {
    box.scrollTop = first ? Math.max(0, first.top - box.clientHeight * 0.3) : 0;
    box.scrollLeft = first && zoom > 1 ? Math.max(0, first.left - 20) : 0;
  }
  $('v-title').textContent = `${ref.manual}${vw.label ? ' ' + vw.label : ''} · page ${page}`;
  $('v-zoom').textContent = zoom === 1 ? 'Zoom' : 'Fit';
}
$('viewer').addEventListener('click', (e) => {
  const b = e.target.closest('[data-v]'); if (!b || !vw) return;
  const v = b.dataset.v;
  if (v === 'close') { closeViewer(); return; }
  if (v === 'zoom') { vw.zoom = vw.zoom === 1 ? 1.8 : 1; render(true); return; }
  const next = vw.page + (v === 'next' ? 1 : -1);
  if (next >= 1 && next <= vw.pages) { vw.page = next; render(false); $('v-page').scrollTop = 0; }
});
$('v-page').addEventListener('dblclick', () => { if (vw && !brush) { vw.zoom = vw.zoom === 1 ? 1.8 : 1; render(true); } });
let rsz = 0;
window.addEventListener('resize', () => { clearTimeout(rsz); rsz = setTimeout(() => { if (vw && !$('viewer').hidden) render(false); }, 200); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('viewer').hidden) closeViewer(); });

// The brush: words under the finger are marked as it moves.
let stroke = false;
function brushAt(e) {
  if (!vw?.sheet) return;
  const r = vw.sheet.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
  const key = `${vw.ref.fileId}:${vw.page}`, m = (marks[key] ||= {});
  vw.rects.forEach((b, i) => {
    if (!b || x < b.left - 4 || x > b.left + b.width + 4 || y < b.top - 3 || y > b.top + b.height + 3) return;
    if (brush === 'erase') { if (m[i]) { delete m[i]; vw.markEls[i]?.remove(); delete vw.markEls[i]; } return; }
    if (m[i] === brush) return;
    m[i] = brush; vw.markEls[i]?.remove(); vw.markEls[i] = vw.put('c-' + brush, b);
  });
}
$('v-page').addEventListener('pointerdown', (e) => { if (!brush) return; stroke = true; e.preventDefault(); brushAt(e); });
window.addEventListener('pointermove', (e) => { if (stroke) brushAt(e); });
window.addEventListener('pointerup', () => { if (!stroke) return; stroke = false; syncMarkNote(vw.ref, vw.items); });
$('v-page').addEventListener('touchmove', (e) => { if (brush) e.preventDefault(); }, { passive: false });

paintNotes();
refresh().catch(err => { $('status').textContent = 'Couldn’t open the library: ' + (err?.message || err); });
