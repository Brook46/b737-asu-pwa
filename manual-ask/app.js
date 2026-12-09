// Ask the manuals — FCOM / FCTM kept on this iPad, searched offline.
// A notebook: Sources · Chat · Notes. Answers come in the manual's own words
// with numbered references (and, if turned on, a short answer written by an
// AI model running on this iPad). Ask by voice, hear the answer, in English
// or Hebrew. A reference opens the page on the quote, with the notes'
// highlighter. Manuals in IndexedDB, notes and highlights in localStorage:
// nothing is sent anywhere.
import * as pdfjs from './vendor/pdfjs/pdf.min.mjs?v=1';
import * as lib from './modules/library.js?v=39';
import * as chunk from './modules/chunk.js?v=39';
import * as search from './modules/search.js?v=39';
import * as rank from './modules/rank.js?v=39';
import * as he from './modules/hebrew.js?v=39';
import * as answer from './modules/answer.js?v=39';
import * as online from './modules/online.js?v=39';
import * as ai from './modules/ai.js?v=39';

pdfjs.GlobalWorkerOptions.workerSrc = new URL('./vendor/pdfjs/pdf.worker.min.mjs', import.meta.url).href;

const $ = (id) => document.getElementById(id);
const root = document.documentElement;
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
  speak: '<svg viewBox="0 0 24 24"><path d="M4 10v4h4l5 4V6L8 10zM16 9a4 4 0 0 1 0 6M19 6a8 8 0 0 1 0 12"/></svg>',
  stop: '<svg viewBox="0 0 24 24"><rect x="7" y="7" width="10" height="10" rx="2"/></svg>',
  book: '<svg viewBox="0 0 24 24"><path d="M4 5a2 2 0 0 1 2-2h5v17H6a2 2 0 0 0-2 2zM20 5a2 2 0 0 0-2-2h-5v17h5a2 2 0 0 1 2 2z"/></svg>',
  auto: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8"/><path d="M12 4a8 8 0 0 1 0 16z" fill="currentColor"/></svg>',
  light: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>',
  dark: '<svg viewBox="0 0 24 24"><path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z"/></svg>',
  cockpit: '<svg viewBox="0 0 24 24"><circle cx="12" cy="13" r="8"/><path d="M12 13l4-4M7 13h1M16 13h1M12 8v1"/></svg>',
  edit: '<svg viewBox="0 0 24 24"><path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M13 7l4 4"/></svg>',
  redo: '<svg viewBox="0 0 24 24"><path d="M20 11a8 8 0 1 0-2.3 5.7"/><path d="M20 4v7h-7"/></svg>',
  alert: '<svg viewBox="0 0 24 24"><path d="M12 3l10 18H2z"/><path d="M12 10v5M12 18v.5"/></svg>',
  tag: '<svg viewBox="0 0 24 24"><path d="M3 12V4h8l10 10-8 8z"/><circle cx="7.5" cy="8.5" r="1.5"/></svg>',
};
const store = {
  get(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
  raw(k, v) { try { v === undefined ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch {} },
};
function toast(msg, ms = 2600) {
  document.querySelector('.toast')?.remove();
  const t = document.createElement('div'); t.className = 'toast'; t.textContent = msg;
  $('pane-chat').append(t); setTimeout(() => t.remove(), ms);
}

// Opened from 737 NG Inside: a way back.
const from = new URLSearchParams(location.search).get('from');
if (from === 'b737') { const b = $('back'); b.hidden = false; b.querySelector('span').textContent = '737 NG Inside'; b.onclick = () => history.length > 1 ? history.back() : (location.href = '../b737-systems-pwa/'); }

if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch(() => {});

// ---- Theme: always Flight Card's (Day / Night / Cockpit / Auto) ----
const theme = () => { try { return localStorage.getItem('fc.theme') || 'auto'; } catch { return 'auto'; } };
function applyTheme(t) {
  if (t === 'auto') delete root.dataset.theme; else root.dataset.theme = t === 'cockpit' ? 'dark' : t;
  root.toggleAttribute('data-cockpit', t === 'cockpit');
}
window.addEventListener('storage', (e) => { if (e.key === 'fc.theme') applyTheme(theme()); });
applyTheme(theme());

// ---- Panes: collapse Sources to the left, Notes to the right; tabs when narrow ----
function setClosed(which, closed) {
  root.toggleAttribute(which === 'src' ? 'data-src-closed' : 'data-notes-closed', closed);
  store.raw(which === 'src' ? 'ma.srcClosed' : 'ma.notesClosed', closed ? '1' : undefined);
}
$('src-toggle').onclick = () => setClosed('src', true);
$('src-open').onclick = () => setClosed('src', false);
$('notes-toggle').onclick = () => setClosed('notes', true);
$('notes-open').onclick = () => setClosed('notes', false);
$('rail-list').addEventListener('click', (e) => { const o = e.target.closest('[data-open]'); if (o) openManual(o.dataset.open); });
function tab(name) {
  $('shell').dataset.tab = name;
  document.querySelectorAll('#tabs [data-tab]').forEach(b => b.classList.toggle('on', b.dataset.tab === name));
}
$('tabs').addEventListener('click', (e) => { const b = e.target.closest('[data-tab]'); if (b) tab(b.dataset.tab); });

// ---- Sources ----
let manuals = [];
let off = new Set(store.get('ma.off', []));          // sources unticked
const only = () => off.size ? new Set(manuals.filter(m => !off.has(m.id)).map(m => m.id)) : null;
const badge = (m) => `<span class="badge ${mcls(m.manual)}${off.has(m.id) ? ' off' : ''}">${esc(m.manual.replace(' ', ''))}</span>`;
async function refresh() {
  manuals = await lib.files();
  noticeChanges(); paintNotes();
  dtabs = dtabs.filter(d => manuals.some(m => m.id === d.fileId)); saveTabs(); paintDocTabs();
  $('lib-list').innerHTML = manuals.map(m => `<div class="src-row"><button type="button" class="src-open" data-open="${esc(m.id)}" aria-label="Open ${esc(m.name)}">${badge(m)}
      <span class="src-name"><b>${esc(m.name.replace(/\.pdf$/i, ''))}</b><small>${m.revision ? esc(m.revision) + ' · ' : ''}${m.pages} pages</small></span></button>
      <button type="button" class="src-del" data-del="${esc(m.id)}" aria-label="Remove ${esc(m.name)}">${ICON.trash}</button>
      <input type="checkbox" data-src="${esc(m.id)}" ${off.has(m.id) ? '' : 'checked'} aria-label="Use ${esc(m.name)}" /></div>`).join('');
  $('rail-list').innerHTML = manuals.map(m => `<span title="${esc(m.name)}" data-open="${esc(m.id)}">${badge(m)}</span>`).join('');
  $('src-all').hidden = manuals.length < 2;
  $('src-all-box').checked = !off.size;
  const n = await search.build(manuals.length ? await lib.allPassages() : []);
  const used = manuals.filter(m => !off.has(m.id));
  $('status').textContent = manuals.length ? `${[...new Set(used.map(m => m.manual))].join(' · ') || 'No source ticked'} · ${n.toLocaleString()} passages · on this iPad` : 'On this iPad';
  if (!manuals.length) { tab('sources'); setClosed('src', false); }
  if (!turns.length) paintWelcome(); else if (!$('thread').querySelector('.q-bubble')) { paintThread(); $('thread').scrollTop = $('thread').scrollHeight; }
}
// A manual added, removed or replaced (a new revision) since last time:
// say which, and mark the answers that came from before.
function noticeChanges() {
  const now = manuals.map(m => ({ id: m.id, manual: m.manual, rev: m.revision || '' }));
  const before = store.get('ma.libKnown', null);
  store.set('ma.libKnown', now);
  if (!before) return;
  const was = new Set(before.map(x => x.id)), is = new Set(now.map(x => x.id));
  const gone = before.filter(x => !is.has(x.id)), added = now.filter(x => !was.has(x.id));
  if (!gone.length && !added.length) return;
  const types = [...new Set([...gone, ...added].map(x => x.manual))];
  const msg = types.map(ty => {
    const g = gone.filter(x => x.manual === ty), a = added.filter(x => x.manual === ty);
    if (g.length && a.length) return `${ty} replaced${a[0].rev ? ' (' + a[0].rev + ')' : ''}`;
    return a.length ? `${ty} added` : `${ty} removed`;
  }).join(' · ');
  const affected = turns.length + notes.filter(n => n.kind === 'answer').length;
  toast(`${msg}.${affected ? ' Earlier answers are marked — tap Refresh to answer them again.' : ''}`, 6000);
  paintNotes(); if (turns.length) paintThread();
}
$('lib-list').addEventListener('click', async (e) => {
  const o = e.target.closest('[data-open]'); if (o) { openManual(o.dataset.open); return; }
  const b = e.target.closest('[data-del]'); if (!b) return;
  const m = manuals.find(x => x.id === b.dataset.del);
  if (!m || !confirm(`Remove ${m.name} from this iPad?`)) return;
  await lib.removeFile(m.id); refresh();
});
$('lib-list').addEventListener('change', (e) => {
  const c = e.target.closest('[data-src]'); if (!c) return;
  c.checked ? off.delete(c.dataset.src) : off.add(c.dataset.src);
  store.set('ma.off', [...off]); refresh();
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
  if (!fs.length) return;
  pending = fs.map(f => ({ file: f, manual: guessType(f.name), revision: '' }));
  setClosed('src', false); tab('sources'); showPending();
}
document.addEventListener('change', (e) => { if (e.target.matches?.('[data-pick]')) pick(e); });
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

// ---- Language (for the microphone and the suggestions) ----
let lang = store.get('ma.lang', 'en');
function paintLang() {
  $('lang').textContent = lang === 'he' ? 'עב' : 'EN';
  $('q').placeholder = lang === 'he' ? 'שאל את הספרים…' : 'Ask your manuals…';
}
$('lang').onclick = () => { lang = lang === 'he' ? 'en' : 'he'; store.set('ma.lang', lang); paintLang(); if (!turns.length) paintWelcome(); toast(lang === 'he' ? 'Speak and ask in Hebrew' : 'Speak and ask in English', 1400); };
paintLang();

// ---- Chat ----
// A turn: { id, q, terms, refs: [{ fileId, manual, label, section, page, cover, quote, text }], points: [{ quote, ref }], ai: { state, text, msg }, searched }
// The conversation is kept on this iPad (the last 20 questions), so closing
// and opening again shows it, ready to edit, ask again or save.
let turns = store.get('ma.turns', []).filter(t => t && t.id && t.q).map(t => ({
  ...t, editing: false, refs: t.refs || [], points: t.points || [], terms: t.terms || [],
  ai: t.ai?.text && ['done', 'writing'].includes(t.ai.state) ? { state: 'done', text: t.ai.text, via: t.ai.via || '' } : { state: t.ai?.state === 'notfound' ? 'notfound' : 'off', text: '' },
}));
function saveTurns() {
  const keep = turns.slice(-20).map(t => ({ id: t.id, q: t.q, terms: t.terms, refs: t.refs, points: t.points, searched: t.searched, wide: t.wide, lib: t.lib,
    ai: { state: t.ai.state, text: t.ai.text || '', via: t.ai.via || '' } }));
  try { localStorage.setItem('ma.turns', JSON.stringify(keep)); }
  catch { try { localStorage.setItem('ma.turns', JSON.stringify(keep.slice(-8).map(t => ({ ...t, refs: t.refs.map(({ text, ...r }) => r) })))); } catch {} }
}
const SUGGEST = {
  en: ['What if both packs are off?', 'APU fire on the ground', 'Engine failure after V1', 'Cabin altitude warning', 'Crosswind landing technique', 'Standby power', 'Bleed trip off', 'Hydraulic system A loss'],
  he: ['מה קורה כששני הפקים כבויים?', 'אש במנוע אחרי V1', 'כשל במערכת הידראולית', 'נחיתה ברוח צד', 'אזהרת גובה תא', 'כוח גיבוי', 'אש ביחידת כוח עזר'],
};
function bold(s, terms) {
  let out = esc(s);
  for (const t of [...new Set(terms)].sort((a, b) => b.length - a.length)) {
    if (t.length < 2) continue;
    out = out.replace(new RegExp(`\\b(${t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}[a-z]*)`, 'gi'), '<strong>$1</strong>');
  }
  return out;
}
// Each manual has its colour — badge, reference numbers, source cards.
const mcls = (m) => 'm-' + String(m || 'Other').replace(/\s/g, '');
const where = (r) => `${esc(r.manual)}${r.label ? ' ' + esc(r.label) : ''}`;
const cap = (s) => String(s || '').toLowerCase().replace(/(^|\s)\S/g, c => c.toUpperCase());
const dir = (s) => he.isHebrew(s) ? 'rtl' : 'ltr';

// A question is searched in both languages and the lists merged: Hebrew →
// the manual's English words (glossary) plus the Hebrew itself (OM A);
// English → as typed plus its Hebrew words, when a Hebrew document is there.
function searchFor(q) {
  let sq = q;
  const lists = [];
  if (he.isHebrew(q)) {
    const t = he.toEnglish(q);
    sq = t.english || t.rest.join(' ');
    if (t.english) lists.push(search.search(t.english, 8, only()));
    lists.push(search.search(q, 8, only()));
    if (!lists.some(l => l.length) && t.rest.length) { sq = t.rest.join(' '); lists.push(search.search(sq, 8, only())); }
  } else {
    lists.push(search.search(q, 8, only()));
    const hq = search.hasHebrew() ? he.toHebrew(q) : '';
    if (hq) lists.push(search.search(hq, 6, only()));
  }
  const full = lists.filter(l => l.length);
  const hits = full.length > 1 ? search.fuse(full, 8, rank.queryTerms(sq)) : (full[0] || []);
  return { sq, hits };
}
function paintWelcome() {
  const list = SUGGEST[lang] || SUGGEST.en;
  const ok = list.filter(s => searchFor(s).hits.length).slice(0, 4);
  $('thread').innerHTML = manuals.length
    ? `<div class="welcome"><div class="orb">${ICON.book}</div><h3>${lang === 'he' ? 'שאל את הספרים' : 'Ask your manuals'}</h3>
        <p>${lang === 'he' ? 'שאלה בעברית או באנגלית — התשובה במילים של הספר, עם העמודים שהיא באה מהם.' : 'Type or say a question. The answer comes in the manual’s own words, with the pages it’s from.'}</p>
        <div class="suggest">${ok.map(s => `<button type="button" class="sugg" dir="${dir(s)}" data-ask="${esc(s)}">${esc(s)}</button>`).join('')}</div></div>`
    : `<div class="welcome"><div class="orb">${ICON.book}</div><h3>Add your manuals</h3>
        <p>Add your FCOM and FCTM PDFs. They're read on this iPad and never leave it.</p>
        <label class="btn primary">Add a manual<input type="file" accept="application/pdf,.pdf" multiple hidden data-pick /></label></div>`;
  $('clear').hidden = true;
}

// A question → its answer. With t0 (Edit / Refresh) the same turn is answered
// again in place, with the manuals as they are now.
// A question being answered: Stop puts it back in the box to fix it.
let busy = null;   // { t, ac, isNew }
function paintSend() {
  const b = $('send'); if (!b) return;
  b.classList.toggle('stop', !!busy);
  b.setAttribute('aria-label', busy ? 'Stop — edit the question' : 'Ask');
  b.innerHTML = busy ? '<svg viewBox="0 0 24 24"><rect x="7" y="7" width="10" height="10" rx="2"/></svg>' : '<svg viewBox="0 0 24 24"><path d="M12 19V5M6 11l6-6 6 6"/></svg>';
}
function stopAsk() {
  const b = busy; if (!b) return;
  busy = null; b.ac.abort(); paintSend();
  if (b.isNew) turns = turns.filter(x => x !== b.t);
  else b.t.ai = { state: 'off', text: '' };
  saveTurns(); paintThread();
  $('q').value = b.t.q; $('q').focus();
  const n = $('q').value.length; try { $('q').setSelectionRange(n, n); } catch {}
}
async function ask(q, t0) {
  q = String(q || '').trim(); if (!q) return;
  if (busy) stopAsk();
  stopSpeaking();
  let { sq, hits } = searchFor(q);
  const t = t0 || { id: 't' + Date.now().toString(36) };
  Object.assign(t, { q, terms: rank.queryTerms(sq), refs: [], points: [], ai: { state: 'off', text: '' }, searched: null, wide: false, lib: libSig(), editing: false, olErr: null });
  if (!t0) turns.push(t);
  const ac = new AbortController(), gone = () => ac.signal.aborted;
  busy = { t, ac, isNew: !t0 }; paintSend();
  const paintAll = () => t0 ? paintThread() : paintThread(true);
  const useOnline = online.usable(), useAi = useOnline || (ai.enabled() && ai.supported());
  t.online = useOnline;
  // A complex (or Hebrew) question: the AI first turns it into a few searches
  // in the manual's own terms; the results are merged with the plain search.
  if (useOnline || (useAi && (t.terms.length >= 5 || he.isHebrew(q) || hits.length < 2))) {
    t.ai = { state: 'loading', text: '', msg: 'Understanding the question…' }; paintAll();
    try {
      let qs;
      if (useOnline) { t.ai.msg = 'Searching the manuals…'; paintTurn(t); qs = await online.queries(q, { hebrew: search.hasHebrew() }).catch((e) => {
        // A refused key or a used-up limit won't work for the answer either:
        // don't wait for it twice.
        if ([401, 403, 429].includes(e?.status)) { t.online = false; t.olErr = String(e?.message || e); }
        return null;
      }); }
      if (!qs && ai.enabled() && ai.supported()) {
        if (!ai.ready()) await ai.load((f) => { t.ai.msg = f < 1 ? `Warming up the AI… ${Math.round(f * 100)}%` : 'Understanding the question…'; paintTurn(t); });
        t.ai.msg = 'Searching the manuals…'; paintTurn(t);
        qs = await ai.queries(q, { hebrew: search.hasHebrew() });
      }
      if (gone()) return;
      qs = qs || [];
      const lists = [hits, ...qs.map(x => search.search(x, 8, only()))].filter(l => l.length);
      if (lists.length && qs.length) { hits = search.fuse(lists, useOnline ? 10 : 8, t.terms); t.searched = qs; t.wide = true; t.terms = [...new Set([...t.terms, ...qs.flatMap(x => rank.queryTerms(x))])]; }
    } catch {}
  }
  if (gone()) return;
  const quoteTerms = rank.queryTerms(sq).length ? rank.queryTerms(sq) : t.terms;
  t.refs = hits.map(h => ({ fileId: h.passage.fileId, manual: h.passage.manual, label: h.passage.label, section: h.passage.section, page: h.passage.page, cover: h.cover, quote: rank.bestQuote(h.passage.text, t.terms), text: h.passage.text }));
  const forQuote = hits.map(h => ({ ...h, terms: quoteTerms }));
  let pts = rank.insight(forQuote);
  if (!pts.length) pts = rank.insight(forQuote, { min: 0.34, max: 2 });   // the closest sentence rather than only page links
  t.points = pts.map(pt => ({ quote: pt.quote, ref: pt.source }));
  t.ai = { state: t.refs.length && useAi ? 'loading' : 'off', text: '' };
  if (t.olErr && !(ai.enabled() && ai.supported())) t.ai = { state: 'error', text: '', msg: `Online AI didn’t answer (${t.olErr.replace(/^.*?: /, '')}) — these are the manual’s own words` };
  paintAll();
  saveTurns();
  if (t.ai.state === 'loading') await writeAnswer(t, ac.signal);
  if (gone()) return;
  if (busy?.t === t) { busy = null; paintSend(); }
  syncSaved(t);
  saveTurns();
}
// The manuals on this iPad, as one string: an answer remembers it, so it
// can say when a manual was added, removed or replaced since.
const libSig = () => manuals.map(m => m.id).sort().join('|');
function libChange(t) {
  if (!t.lib || t.lib === libSig()) return '';
  const now = new Set(manuals.map(m => m.id));
  const gone = [...new Set(t.refs.filter(r => !now.has(r.fileId)).map(r => r.manual))];
  const was = new Set(t.lib.split('|'));
  const added = [...new Set(manuals.filter(m => !was.has(m.id)).map(m => m.manual))];
  if (gone.length) return `${gone.join(', ')} changed since this answer`;
  if (added.length) return `${added.join(', ')} added since this answer`;
  return 'Your manuals changed since this answer';
}
// What the AI reads: only the best-matching pages (those with nearly all your
// words, at most 3), each cut down to the sentences about your question.
function aiSources(t) {
  // A long question may need more pages, each covering a part of it.
  // An online model reads more, and more of each page.
  const long = t.terms.length > 4, max = t.online ? 8 : long || t.wide ? 4 : 3, need = t.online ? 0.25 : long ? 0.45 : 0.67;
  let k = 0;
  while (k < Math.min(max, t.refs.length) && (k === 0 || t.wide || (t.refs[k].cover ?? 1) >= need)) k++;
  return t.refs.slice(0, k).map(r => ({ ...r, text: (t.online ? (r.text || r.quote) : rank.focus(r.text || r.quote, t.terms, 140)) || r.quote }));
}
async function writeAnswer(t, signal) {
  const paint = () => paintTurn(t);
  let last = 0;
  const onText = (txt) => { t.ai.text = txt; const now = performance.now(); if (now - last > 80) { last = now; paint(); } };
  const finish = () => {
    const usable = answer.speakable(answer.attachCites(t.ai.text, aiSources(t), { drop: (t.ai.via || 'iPad') === 'iPad' })).length > 12;
    t.ai.state = answer.notFound(t.ai.text) || !usable ? 'notfound' : 'done'; paint(); paintAiChip();
  };
  // Online first when there's internet and a key; the iPad model if that fails.
  if (t.online) {
    try {
      t.ai.state = 'writing'; t.ai.msg = `Asking ${online.label()}…`; t.ai.via = online.label(); paint();
      await online.write(t.q, aiSources(t), onText, signal, (m) => { t.ai.text = ''; t.ai.msg = `${online.label()} busy — trying ${m}…`; paint(); });
      return finish();
    } catch (err) {
      if (signal?.aborted) return;
      t.online = false; t.ai.text = '';
      if (!(ai.enabled() && ai.supported())) { t.ai = { state: 'error', text: '', msg: `Online AI didn’t answer (${String(err?.message || err).replace(/^.*?: /, '')}) — these are the manual’s own words` }; paint(); return; }
      t.ai.fellBack = String(err?.message || err);
    }
  }
  try {
    t.ai.via = 'iPad';
    if (!ai.ready()) { t.ai.state = 'loading'; t.ai.msg = 'Warming up the AI on this iPad…'; paint(); await ai.load((f) => { t.ai.msg = f < 1 ? `Warming up the AI… ${Math.round(f * 100)}%` : 'Writing…'; paint(); }); }
    t.ai.state = 'writing'; t.ai.msg = ''; paint();
    await ai.write(t.q, aiSources(t), onText, signal);
    if (signal?.aborted) return;
    finish();
  } catch (err) {
    if (signal?.aborted) return;
    t.ai = { state: 'error', text: '', msg: `The AI couldn’t answer (${err?.message || err}) — these are the manual’s own words` };
    paint();
  }
}
// The references an answer leans on: [{ i: source index, quote: sentence to
// highlight }]. AI: the sources it cited, each with the page sentence that
// backs what it said. Quotes: the sources of the quotes shown. At most 2.
function usedRefs(t) {
  const a = t.ai, out = [];
  if ((a.state === 'done' || a.state === 'writing') && a.text) {
    const srcs = aiSources(t);
    for (const u of answer.usedSources(answer.attachCites(a.text, srcs, { drop: a.state === 'done' && (a.via || 'iPad') === 'iPad' }))) {
      const r = t.refs[u.n]; if (!r || out.some(o => o.i === u.n)) continue;
      out.push({ i: u.n, quote: rank.support(r.text || '', u.said) || r.quote });
    }
  } else for (const pt of t.points.slice(0, 2)) if (!out.some(o => o.i === pt.ref)) out.push({ i: pt.ref, quote: pt.quote });
  if (!out.length && t.refs.length) out.push({ i: 0, quote: t.refs[0].quote });
  return out.slice(0, 2);
}
function answerHtml(t, ti) {
  if (!t.refs.length) {
    if (t.ai.state === 'loading') return `<div class="writing"><i></i><i></i></div><div class="writing-note">${esc(t.ai.msg || '')}</div>`;
    if (t.ai.state === 'error') return `<p class="nothing">${esc(t.ai.msg)}</p>`;
    return `<p class="nothing" dir="${dir(t.q)}">${he.isHebrew(t.q) ? 'לא נמצא בספרים שנבחרו. נסה את שם המערכת — packs, bleed, APU.' : `Nothing in your ${off.size ? 'selected ' : ''}manuals matches that. Try the system’s name — packs, bleed, APU, hydraulics.`}</p>`;
  }
  const a = t.ai, isHe = he.isHebrew(t.q);
  const busy = a.state === 'loading' || (a.state === 'writing' && !a.text);
  let main = '', note = '';
  if (busy) main = `<div class="writing"><i></i><i></i><i></i></div>${a.msg ? `<div class="writing-note">${esc(a.msg)}</div>` : ''}`;
  else if (a.state === 'done' || a.state === 'writing') {
    const html = answer.citeHtml(answer.attachCites(a.text, aiSources(t), { drop: a.state === 'done' && (a.via || 'iPad') === 'iPad' }), 0, () => '');
    main = `<div class="a-main" dir="${dir(a.text)}">${html}</div>`;
    const via = a.via && a.via !== 'iPad' ? `${a.via}, online` : 'on this iPad';
    note = `<span class="spark">✦</span>${isHe ? `תשובת AI (${via}) — בדוק בעמוד` : `AI answer (${via}) — check the page`}${a.fellBack ? ` · ${isHe ? 'אין חיבור לשירות, נענה במכשיר' : 'online didn’t answer, so the iPad did'}` : ''}`;
  } else {
    // No AI (or it found nothing): the manual's own sentence(s), clean.
    const pts = t.points.slice(0, 2);
    main = pts.length
      ? `<div class="a-main quoted">${pts.map(pt => `<p>${esc(rank.cleanQuote(pt.quote))}</p>`).join('')}</div>`
      : `<p class="nothing">${isHe ? 'אין משפט שעונה ישירות — העמודים האלה מזכירים את זה:' : 'No sentence answers it directly — these pages mention it:'}</p>`;
    note = a.state === 'error' ? esc(a.msg) : a.state === 'notfound' ? (isHe ? 'ה-AI לא מצא תשובה ישירה — אלה מילות הספר' : 'The AI found no direct answer — these are the manual’s words') : (pts.length ? (isHe ? 'מילות הספר' : 'The manual’s words') : '');
  }
  const ref = (i, quote, big) => { const r = t.refs[i]; const sec = cap(r.section);
    return `<button type="button" class="ref${big ? '' : ' sm'} ${mcls(r.manual)}" data-t="${ti}" data-r="${i}"${quote ? ` data-q="${esc(quote)}"` : ''}><span class="m">${esc(r.manual)}</span><span class="w">${esc(sec || 'Page')}</span>${r.label ? `<span class="pg">${esc(r.label)}</span>` : `<span class="pg">p. ${r.page}</span>`}<span class="go">›</span></button>`; };
  const used = busy ? [] : usedRefs(t);
  const changed = busy ? '' : libChange(t);
  const rest = t.refs.map((r, i) => i).filter(i => !used.some(u => u.i === i));
  const saved = notes.some(n => n.turn === t.id), talking = speakingId === t.id;
  return `${changed ? `<div class="changed">${ICON.alert}<span>${esc(changed)}.</span><button type="button" class="ghost" data-again="${ti}">${ICON.redo}Refresh</button></div>` : ''}${main}
    <div class="a-foot"${busy ? ' hidden' : ''}>
      <div class="a-actions">
        <button type="button" class="pill${talking ? ' on' : ''}" data-speak="${ti}" aria-label="${talking ? 'Stop' : 'Listen'}">${talking ? ICON.stop + 'Stop' : ICON.speak + 'Listen'}</button>
        ${talking ? `<button type="button" class="pill" data-rate="${ti}" aria-label="Reading speed">${rate}×</button>` : ''}
        <button type="button" class="pill${saved ? ' done' : ''}" data-save="${ti}">${saved ? ICON.check + 'Saved' : ICON.pin + 'Save'}</button>
        <button type="button" class="pill" data-copy="${ti}">${ICON.copy}Copy</button>
      </div>
    </div>
    ${used.length ? `<div class="refs">${used.map(u => ref(u.i, u.quote, true)).join('')}</div>` : ''}
    ${!busy && rest.length ? `<details class="more"><summary>${isHe ? `עוד ${rest.length} עמודים` : `${rest.length} more page${rest.length > 1 ? 's' : ''}`}</summary><div class="refs list">${rest.map(i => ref(i, '', false)).join('')}</div></details>` : ''}
    ${!busy && note ? `<div class="a-note">${note}</div>` : ''}`;
}
function paintTurn(t) {
  const ti = turns.indexOf(t), el = $('ans-' + t.id);
  if (!el) return paintThread();
  const stick = $('thread').scrollHeight - $('thread').scrollTop - $('thread').clientHeight < 80;
  el.innerHTML = answerHtml(t, ti);
  if (stick) $('thread').scrollTop = $('thread').scrollHeight;
}
function paintThread(scroll) {
  if (!turns.length) { paintWelcome(); return; }
  $('thread').innerHTML = turns.map((t, i) => `${qHtml(t, i)}<div class="answer" id="ans-${t.id}">${answerHtml(t, i)}</div>`).join('');
  $('clear').hidden = false;
  // scroll: true → the newest question; a turn id → that question (a saved
  // answer opened from Notes), wherever it is, up or down.
  if (scroll) requestAnimationFrame(() => {
    const ti = typeof scroll === 'string' ? turns.findIndex(t => t.id === scroll) : turns.length - 1;
    const el = $('thread').querySelectorAll('.q-row')[ti];
    if (el) $('thread').scrollTo({ top: Math.max(0, el.offsetTop - $('thread').offsetTop - 8), behavior: typeof scroll === 'string' ? 'auto' : 'smooth' });
  });
}
// The question, with Edit and Refresh beside it (or the edit box).
function qHtml(t, i) {
  if (t.editing) return `<form class="q-edit" data-qedit="${i}"><input type="text" dir="auto" value="${esc(t.q)}" enterkeyhint="send" aria-label="Edit the question" />
    <button type="button" class="ghost" data-qcancel="${i}">Cancel</button><button type="submit" class="btn primary">Ask</button></form>`;
  const busy = t.ai.state === 'loading' || t.ai.state === 'writing';
  return `<div class="q-row"><div class="q-tools"${busy ? ' hidden' : ''}>
      <button type="button" class="q-tool" data-edit="${i}" aria-label="Edit the question" title="Edit">${ICON.edit}</button>
      <button type="button" class="q-tool" data-again="${i}" aria-label="Ask again" title="Ask again">${ICON.redo}</button></div>
    <div class="q-bubble" dir="${dir(t.q)}">${esc(t.q)}</div></div>`;
}
$('thread').addEventListener('submit', (e) => {
  const f = e.target.closest('[data-qedit]'); if (!f) return;
  e.preventDefault();
  const t = turns[+f.dataset.qedit], q = f.querySelector('input').value.trim();
  if (q) ask(q, t); else { t.editing = false; paintThread(); }
});
$('composer').addEventListener('submit', (e) => {
  e.preventDefault();
  if (busy) { stopAsk(); return; }
  if (dict) { clearTimeout(dict.timer); dict = null; $('mic').classList.remove('live'); $('q').placeholder = 'Ask your manuals…'; }
  const q = $('q').value; $('q').value = ''; $('q').blur();
  ask(q);
});
$('clear').onclick = () => { if (turns.length > 1 && !confirm('Clear this conversation? Saved answers stay in Notes.')) return; if (busy) { busy.ac.abort(); busy = null; paintSend(); } stopSpeaking(); turns = []; saveTurns(); paintThread(); };
$('thread').addEventListener('click', (e) => {
  const s = e.target.closest('[data-ask]'); if (s) { ask(s.dataset.ask); return; }
  const ed = e.target.closest('[data-edit]');
  if (ed) { const t = turns[+ed.dataset.edit]; stopSpeaking(); t.editing = true; paintThread(); const inp = $('thread').querySelector('.q-edit input'); inp?.focus(); inp?.setSelectionRange(inp.value.length, inp.value.length); return; }
  const qc = e.target.closest('[data-qcancel]'); if (qc) { turns[+qc.dataset.qcancel].editing = false; paintThread(); return; }
  const ag = e.target.closest('[data-again]'); if (ag) { const t = turns[+ag.dataset.again]; ask(t.q, t); return; }
  const c = e.target.closest('[data-r]');
  if (c) { const t = turns[+c.dataset.t], r = t.refs[+c.dataset.r]; openPage({ ...r, quote: c.dataset.q || r.quote, terms: t.terms }); return; }
  const sp = e.target.closest('[data-speak]');
  if (sp) { const t = turns[+sp.dataset.speak]; speakingId === t.id ? stopSpeaking() : speakTurn(t); return; }
  const rt = e.target.closest('[data-rate]');
  if (rt) { rate = RATES[(RATES.indexOf(rate) + 1) % RATES.length] || 1; store.set('ma.rate', rate); speakTurn(turns[+rt.dataset.rate]); return; }
  const sv = e.target.closest('[data-save]');
  if (sv) { const t = turns[+sv.dataset.save]; const n = notes.find(x => x.turn === t.id); if (n) openNoteMeta(n); else { saveAnswer(t); paintThread(); openNoteMeta(notes[0]); } return; }
  const cp = e.target.closest('[data-copy]');
  if (cp) {
    const t = turns[+cp.dataset.copy];
    const main = t.ai.state === 'done' ? answer.speakable(answer.attachCites(t.ai.text, aiSources(t), { drop: (t.ai.via || 'iPad') === 'iPad' })) : t.points.slice(0, 2).map(pt => rank.cleanQuote(pt.quote)).join('\n');
    const txt = `${t.q}\n\n${main}\n\n${usedRefs(t).map(u => { const r = t.refs[u.i]; return `${r.manual}${r.section ? ' · ' + cap(r.section) : ''}${r.label ? ' · ' + r.label : ''}`; }).join('\n')}`;
    navigator.clipboard?.writeText(txt).then(() => { cp.innerHTML = ICON.check + 'Copied'; setTimeout(() => { cp.innerHTML = ICON.copy + 'Copy'; }, 1500); }).catch(() => {});
  }
});

// ---- Hear the answer ----
let speakingId = null;
const synth = window.speechSynthesis;
function voiceFor(l) {
  const vs = synth?.getVoices?.() || [];
  const want = l === 'he' ? /^he|^iw/i : /^en-(US|GB)/i;
  return vs.find(v => want.test(v.lang) && /enhanced|premium|siri/i.test(v.name)) || vs.find(v => want.test(v.lang)) || null;
}
function speakTurn(t) {
  if (!synth) { toast('This device can’t read aloud.'); return; }
  stopSpeaking(); stopReading();
  const text = t.ai.state === 'done' && t.ai.text ? answer.speakable(answer.attachCites(t.ai.text, aiSources(t), { drop: (t.ai.via || 'iPad') === 'iPad' })) : t.points.slice(0, 2).map(p => rank.cleanQuote(p.quote)).join(' ') || (t.refs[0]?.quote || '');
  if (!text) return;
  const parts = text.match(/[^.!?]+[.!?]*/g) || [text];
  speakingId = t.id; paintTurn(t);
  parts.forEach((p, i) => {
    const u = new SpeechSynthesisUtterance(p.trim());
    const l = he.isHebrew(p) ? 'he' : 'en';
    u.lang = l === 'he' ? 'he-IL' : 'en-US';
    const v = voiceFor(l); if (v) u.voice = v;
    u.rate = rate;
    if (i === parts.length - 1) u.onend = u.onerror = () => { if (speakingId === t.id) { speakingId = null; paintTurn(t); } };
    synth.speak(u);
  });
}
function stopSpeaking() {
  if (synth?.speaking || synth?.pending) synth.cancel();
  const t = turns.find(x => x.id === speakingId); speakingId = null; if (t) paintTurn(t);
}

// ---- Say the question ----
const Rec = window.SpeechRecognition || window.webkitSpeechRecognition;
// iOS recognition stops at the first pause and sometimes ends with nothing:
// here it listens continuously, sends after 1.6 s of silence (or a tap on the
// mic), starts again by itself if it ends early, and joins iOS's repeated
// pieces into one sentence.
let rec = null, recState = null;   // { text, silence, tries, done }
function joinParts(parts) {
  let out = '';
  for (const p of parts.map(x => x.trim()).filter(Boolean)) {
    if (!out || p.toLowerCase().startsWith(out.toLowerCase())) out = p;        // iOS repeats the whole sentence so far
    else if (!out.toLowerCase().endsWith(p.toLowerCase())) out += ' ' + p;
  }
  return out;
}
function micDone(send) {
  const st = recState; if (!st || st.done) return;
  st.done = true; clearTimeout(st.silence);
  try { rec?.stop(); } catch {}
  rec = null; recState = null;
  $('mic').classList.remove('live');
  const q = (st.text || '').trim();
  if (send && q) { $('q').value = ''; ask(q); } else if (q) $('q').value = q;
}
function micStart() {
  const st = recState; if (!st) return;
  const r = new Rec();
  rec = r;
  r.lang = lang === 'he' ? 'he-IL' : 'en-US';
  r.interimResults = true; r.continuous = !/iPad|iPhone|iPod|Macintosh/.test(navigator.userAgent) || !('ontouchend' in document); r.maxAlternatives = 1;
  let base = st.text;
  r.onresult = (e) => {
    const txt = joinParts([...e.results].map(x => x[0].transcript));
    st.text = (base ? base + ' ' : '') + txt;
    $('q').value = st.text;
    clearTimeout(st.silence);
    st.silence = setTimeout(() => micDone(true), 1600);
  };
  r.onerror = (e) => {
    if (e.error === 'not-allowed' || e.error === 'service-not-allowed') {
      // A restart iOS won't allow without a tap: send what was heard.
      if (st.text) { micDone(true); return; }
      toast('Allow the microphone for this app in Settings, or use the keyboard’s microphone.'); micDone(false);
    }
    else if (e.error === 'audio-capture') { toast('The microphone is busy — try again.'); micDone(false); }
  };
  r.onend = () => {
    if (rec !== r || !recState || recState.done) return;
    // Ended early (a pause, a hiccup): keep listening a few times, then send what we have.
    // iOS ends at every pause: listen again — a few times while nothing was
    // heard yet, and while the pilot is still talking (up to 20 s).
    const st = recState;
    if (!st.text) { if (st.tries++ < 4) micStart(); else micDone(false); return; }
    if (st.tries++ < 3 && Date.now() - st.started < 20000) { micStart(); return; }
    micDone(true);
  };
  try { r.start(); } catch { micDone(false); }
}
// iPad / iPhone: the page's own speech recognition is unreliable in a
// Home-Screen app (and inside Flight Card's frame), while Apple's dictation
// works. So there the mic opens the keyboard for dictation, and once the
// words stop changing for 2 s the question is sent by itself.
const IOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
let dict = null;   // { timer, last }
function dictEnd(send) {
  if (!dict) return;
  clearTimeout(dict.timer); dict = null;
  $('mic').classList.remove('live');
  $('q').placeholder = 'Ask your manuals…';
  const q = $('q').value.trim();
  if (send && q) { $('q').value = ''; $('q').blur(); ask(q); }
}
$('q').addEventListener('input', () => {
  if (!dict) return;
  clearTimeout(dict.timer);
  if ($('q').value.trim()) dict.timer = setTimeout(() => dictEnd(true), 2000);
});
$('q').addEventListener('blur', () => { if (dict && !$('q').value.trim()) dictEnd(false); });
$('mic').onclick = () => {
  if (dict) { dictEnd(true); return; }               // tap again: send now
  if (IOS) {
    stopSpeaking(); stopReading();
    dict = { timer: 0 };
    $('q').value = ''; $('mic').classList.add('live');
    $('q').placeholder = lang === 'he' ? 'הקש על 🎤 במקלדת ודבר' : 'Tap 🎤 on the keyboard and speak';
    $('q').focus();                                  // inside the tap, so the keyboard opens
    toast(lang === 'he' ? 'הקש על המיקרופון במקלדת ודבר — נשלח לבד' : 'Tap the keyboard’s 🎤 and speak — it sends itself when you stop', 2600);
    return;
  }
  if (recState) { micDone(true); return; }          // tap again: send now
  if (!Rec) { $('q').focus(); toast('Tap the microphone on the keyboard to dictate.'); return; }
  stopSpeaking(); stopReading();                     // the speaker and the mic don't share well on iOS
  try { synth?.cancel(); } catch {}
  recState = { text: '', silence: 0, tries: 0, done: false, started: Date.now() };
  $('q').value = ''; $('mic').classList.add('live');
  toast(lang === 'he' ? 'מקשיב… דבר' : 'Listening… ask your question', 1400);
  micStart();                                        // inside the tap: iOS refuses a start that isn't
  // Nothing heard at all in 8 s: stop, and say how else to ask.
  const st0 = recState;
  setTimeout(() => { if (recState === st0 && st0 && !st0.text) { micDone(false); toast(lang === 'he' ? 'לא שמעתי — נסה שוב, או המיקרופון במקלדת' : 'Didn’t hear anything — try again, or the keyboard’s microphone', 2600); } }, 8000);
};

// ---- AI answers: set up ----
async function paintAiChip() {
  const ol = online.usable(), on = ol || (ai.enabled() && ai.supported());
  $('ai-chip').classList.toggle('on', on);
  $('ai-chip-t').textContent = ol ? `AI · ${online.label()}` : on ? 'AI · on iPad' : 'AI answers';
}
let aiPick = ai.modelKey();
async function openAiSheet() {
  $('ai-sheet').hidden = false; paintOnline();
  aiPick = ai.modelKey();
  const have = {};
  for (const k of Object.keys(ai.MODELS)) have[k] = await ai.downloaded(k);
  const paintSheet = (msg = '') => {
    $('ai-models').innerHTML = Object.entries(ai.MODELS).map(([k, m]) => `<label class="m-model${aiPick === k ? ' sel' : ''}"><input type="radio" name="aim" value="${k}" ${aiPick === k ? 'checked' : ''} />
      <span><b>${m.name} · ${m.size}</b><small>${m.note}${have[k] ? ' · on this iPad' : ''}</small></span></label>`).join('');
    const on = ai.enabled();
    $('ai-msg').textContent = msg || (!ai.supported() ? 'This iPad’s Safari can’t run it yet (it needs WebGPU, iPadOS 26).' : on ? (ai.ready() ? 'On and ready.' : 'On — it wakes up with your next question.') : '');
    $('ai-btns').innerHTML = `${on || Object.values(have).some(Boolean) ? '<button type="button" class="btn danger" data-m="remove">Remove from iPad</button>' : ''}
      ${on ? '<button type="button" class="btn" data-m="off">Turn off</button>' : ''}
      <button type="button" class="btn" data-m="close">Close</button>
      ${ai.supported() && !(on && aiPick === ai.modelKey() && ai.ready()) ? `<button type="button" class="btn primary" data-m="on">${have[aiPick] ? 'Turn on' : 'Download and turn on'}</button>` : ''}`;
  };
  paintSheet();
  $('ai-sheet').onchange = (e) => { if (e.target.name === 'aim') { aiPick = e.target.value; paintSheet(); } };
  $('ai-sheet').onclick = async (e) => {
    const b = e.target.closest('[data-m]'); if (!b) return;
    const m = b.dataset.m;
    if (m === 'close') { $('ai-sheet').hidden = true; return; }
    if (m === 'off') { await ai.turnOff(false); paintSheet('Turned off. Answers are quotes only.'); paintAiChip(); return; }
    if (m === 'remove') {
      if (!confirm('Remove the AI model from this iPad? You can download it again later.')) return;
      await ai.turnOff(true); for (const k in have) have[k] = false; paintSheet('Removed.'); paintAiChip(); return;
    }
    if (m === 'on') {
      ai.setModel(aiPick);
      b.disabled = true; $('ai-prog').hidden = false; $('ai-msg').textContent = 'Starting…'; $('ai-prog').firstElementChild.style.width = '0%';
      try {
        await ai.load((f, txt) => { $('ai-prog').firstElementChild.style.width = Math.round(f * 100) + '%'; $('ai-msg').textContent = /fetch|download|loading/i.test(txt) && f < 1 ? `Downloading… ${Math.round(f * 100)}% — keep this open, on Wi-Fi` : f < 1 ? `Getting ready… ${Math.round(f * 100)}%` : 'Ready.'; });
        have[aiPick] = true; $('ai-prog').hidden = true; paintSheet('Ready — ask a question.'); paintAiChip();
      } catch (err) {
        $('ai-prog').hidden = true;
        paintSheet(`Couldn’t start it: ${err?.message || err}${aiPick === 'standard' ? ' — try Light on this iPad.' : ''}`);
      }
    }
  };
}
$('ai-chip').onclick = openAiSheet;
window.addEventListener('online', paintAiChip); window.addEventListener('offline', paintAiChip);

// Online AI with the pilot's own key.
function paintOnline(msg) {
  const c = online.settings();
  const prov = c.provider || 'gemini';
  $('ol-prov').innerHTML = Object.entries(online.PROVIDERS).map(([k, p]) => `<option value="${k}"${k === prov ? ' selected' : ''}>${esc(p.name)}</option>`).join('');
  const P = online.PROVIDERS[prov];
  $('ol-note').innerHTML = `${esc(P.note)} <a href="${P.keyUrl}" target="_blank" rel="noopener">Get a key ›</a>`;
  if (document.activeElement !== $('ol-key')) $('ol-key').value = c.key || '';
  const models = c.models || (c.model ? [c.model] : []);
  $('ol-model').innerHTML = models.length ? models.map(m => `<option${m === c.model ? ' selected' : ''}>${esc(m)}</option>`).join('') : '<option value="">Check the key first</option>';
  $('ol-on').checked = !!c.on; $('ol-on').disabled = !c.model;
  $('ol-msg').textContent = msg ?? (online.ready() ? (navigator.onLine === false ? 'No internet now — the iPad model answers.' : `On: answers come from ${online.label()} when there's internet.`) : '');
}
$('ol-prov').onchange = () => { online.setSettings({ provider: $('ol-prov').value, key: '', model: '', models: null, on: false }); paintOnline(''); };
$('ol-key').onchange = () => { online.setSettings({ key: $('ol-key').value.trim(), model: '', models: null, on: false }); paintOnline('Tap Check key.'); };
$('ol-model').onchange = () => { online.setSettings({ model: $('ol-model').value }); paintOnline(); };
$('ol-on').onchange = () => { online.setSettings({ on: $('ol-on').checked }); paintOnline(); paintAiChip(); };
$('ol').addEventListener('click', async (e) => {
  const b = e.target.closest('[data-ol]'); if (!b) return;
  if (b.dataset.ol === 'forget') { online.setSettings({ key: '', model: '', models: null, on: false }); paintOnline('Key removed from this device.'); paintAiChip(); return; }
  const prov = $('ol-prov').value, key = $('ol-key').value.trim();
  if (!key) { paintOnline('Paste your key first.'); return; }
  b.disabled = true; $('ol-msg').textContent = 'Checking…';
  try {
    const models = await online.listModels(prov, key);
    if (!models.length) throw new Error('no chat models found for this key');
    online.setSettings({ provider: prov, key, models, model: models[0] });
    await online.test();
    online.setSettings({ on: true });
    paintOnline(`Key works — using ${models[0]}. You can pick another model.`); paintAiChip();
  } catch (err) { paintOnline(`Couldn’t use it: ${err?.message || err}`); }
  b.disabled = false;
});
paintAiChip();

// ---- Notes: saved answers and your highlights ----
// { id, kind: 'answer', turn, q, terms, refs, points, ai, at } | { id, kind: 'hl', key, fileId, manual, label, page, snips, at }
let notes = store.get('ma.notes', []);
let marks = store.get('ma.marks', {});   // `${fileId}:${page}` → { itemIndex: colour }
const saveNotes = () => store.set('ma.notes', notes);
function saveAnswer(t) {
  if (notes.some(n => n.turn === t.id)) return;
  notes.unshift({ id: 'n' + Date.now().toString(36), kind: 'answer', turn: t.id, at: Date.now(), color: '', group: '' });
  syncSaved(t);
}
// A saved answer follows its question when it is edited or refreshed.
function syncSaved(t) {
  const n = notes.find(x => x.turn === t.id); if (!n) return;
  Object.assign(n, { q: t.q, terms: t.terms, refs: t.refs.map(({ text, ...r }) => r), points: t.points, ai: t.ai.state === 'done' ? t.ai.text : '', via: t.ai.state === 'done' ? t.ai.via || '' : '', lib: t.lib, at: Date.now() });
  saveNotes(); paintNotes();
}
// Colours and subjects, as in Flight Card's notes.
const NOTE_COLOURS = [
  ['yellow', '#facc15', 'Yellow'], ['orange', '#f97316', 'Orange'], ['red', '#ef4444', 'Red'], ['pink', '#ec4899', 'Pink'],
  ['purple', '#a855f7', 'Purple'], ['blue', '#3b82f6', 'Blue'], ['green', '#22c55e', 'Green'], ['grey', '#9ca3af', 'Grey'],
];
const noteColour = (k) => NOTE_COLOURS.find(c => c[0] === k);
let notesView = store.get('ma.notesView', 'all');   // all | subject | colour
let notesFold = new Set(store.get('ma.notesFold', []));
function noteCard(n, i) {
  const c = noteColour(n.color), style = c ? ` style="--tc:${c[1]}"` : '';
  const tag = `<button type="button" class="nt" data-meta="${i}" aria-label="Colour and subject">${ICON.tag}</button>`;
  const sub = n.group && notesView !== 'subject' ? `<span class="n-sub">${esc(n.group)}</span>` : '';
  if (n.kind === 'answer') {
    const changed = n.lib && n.lib !== libSig();
    return `<div class="note${c ? ' tinted' : ''}" data-note="${i}"${style}><button type="button" class="x" data-xn="${i}" aria-label="Delete note">${ICON.x}</button>${tag}
      <div class="kind">${ICON.pin}Saved answer${sub}</div><h4 dir="${dir(n.q)}">${esc(n.q)}</h4><p dir="auto">${esc(n.ai ? answer.speakable(answer.attachCites(n.ai, [])) : rank.cleanQuote(n.points?.[0]?.quote || n.refs?.[0]?.quote || ''))}</p>
      ${changed ? `<div class="n-changed">${ICON.alert}Manuals changed — open to refresh</div>` : ''}</div>`;
  }
  const words = n.snips || [];
  return `<div class="note${c ? ' tinted' : ''}" data-note="${i}"${style}><button type="button" class="x" data-xn="${i}" aria-label="Delete highlight">${ICON.x}</button>${tag}
    <div class="kind">${ICON.marker}Highlight${sub}</div><h4>${esc(n.manual)}${n.label ? ' ' + esc(n.label) : ''} · page ${n.page}</h4>
    <p>${words.map(w => `<span class="c-${esc(w.c)}">${esc(w.t)}</span>`).join(' … ') || '<i>(empty)</i>'}</p></div>`;
}
function paintNotes() {
  const box = $('notes');
  $('notes-count').textContent = notes.length || '';
  if (!notes.length) {
    box.innerHTML = `<div class="note-empty">${ICON.marker}<br>Saved answers and your highlights show here.<br>Tap <b>Save</b> under an answer, or pick a colour on a page and brush over the words.</div>`;
    return;
  }
  const seg = `<div class="n-views" role="tablist">${[['all', 'All'], ['subject', 'Subject'], ['colour', 'Colour'], ['book', 'Book']].map(([k, l]) => `<button type="button" data-nview="${k}" class="${notesView === k ? 'on' : ''}">${l}</button>`).join('')}</div>`;
  const list = notes.map((n, i) => ({ n, i }));
  if (notesView === 'all') { box.innerHTML = seg + list.map(x => noteCard(x.n, x.i)).join(''); return; }
  const groups = new Map();
  if (notesView === 'book') {
    // By manual: a highlight's own manual; a saved answer's main reference.
    for (const ty of TYPES) groups.set('b:' + ty, { name: ty, book: ty, items: [] });
    for (const x of list) { const ty = x.n.kind === 'answer' ? x.n.refs?.[0]?.manual : x.n.manual; groups.get('b:' + (TYPES.includes(ty) ? ty : 'Other')).items.push(x); }
  } else if (notesView === 'colour') {
    for (const [k, hex, name] of NOTE_COLOURS) groups.set('c:' + k, { name, hex, items: [] });
    groups.set('c:', { name: 'No colour', hex: '', items: [] });
    for (const x of list) groups.get('c:' + (noteColour(x.n.color) ? x.n.color : '')).items.push(x);
  } else {
    for (const x of list) { const k = 's:' + (x.n.group || '').toLowerCase(); if (!groups.has(k)) groups.set(k, { name: x.n.group || 'No subject', hex: '', items: [] }); groups.get(k).items.push(x); }
    const none = groups.get('s:'); if (none) { groups.delete('s:'); groups.set('s:', none); }
  }
  box.innerHTML = seg + [...groups].filter(([, g]) => g.items.length).map(([k, g]) => {
    const folded = notesFold.has(notesView + k);
    return `<div class="n-group${folded ? ' folded' : ''}"><button type="button" class="n-ghead" data-nfold="${esc(notesView + k)}" aria-expanded="${!folded}">
      ${g.hex ? `<span class="n-gdot" style="--tc:${g.hex}"></span>` : ''}${g.book ? `<span class="n-book ${mcls(g.book)}">${esc(g.book)}</span>` : `<span>${esc(g.name)}</span>`}<span class="n-gcount">${g.items.length}</span><span class="n-gchev">▾</span></button>
      <div class="n-gbody">${g.items.map(x => noteCard(x.n, x.i)).join('')}</div></div>`;
  }).join('');
}
let metaNote = null, metaColour = '';
function openNoteMeta(n) {
  if (!n) return;
  metaNote = n; metaColour = noteColour(n.color) ? n.color : '';
  $('nm-what').textContent = n.kind === 'answer' ? n.q : `${n.manual}${n.label ? ' ' + n.label : ''} · page ${n.page}`;
  $('nm-group').value = n.group || '';
  const subjects = [...new Set(notes.map(x => x.group).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  $('nm-groups').innerHTML = subjects.map(g => `<option value="${esc(g)}"></option>`).join('');
  $('nm-subjects').innerHTML = subjects.map(g => `<button type="button" class="nm-subj" data-nsubj="${esc(g)}">${esc(g)}</button>`).join('');
  paintMetaColours();
  $('note-meta').hidden = false;
}
function paintMetaColours() {
  $('nm-colours').innerHTML = `<button type="button" class="nm-sw none${metaColour ? '' : ' on'}" data-ncol="" aria-label="No colour">∅</button>`
    + NOTE_COLOURS.map(([k, hex, name]) => `<button type="button" class="nm-sw${metaColour === k ? ' on' : ''}" data-ncol="${k}" style="--tc:${hex}" aria-label="${name}"></button>`).join('');
}
$('note-meta').addEventListener('click', (e) => {
  const col = e.target.closest('[data-ncol]'); if (col) { metaColour = col.dataset.ncol; paintMetaColours(); return; }
  const sj = e.target.closest('[data-nsubj]'); if (sj) { $('nm-group').value = sj.dataset.nsubj; return; }
  const b = e.target.closest('[data-nm]'); if (!b) return;
  if (b.dataset.nm === 'save' && metaNote) { metaNote.color = metaColour; metaNote.group = $('nm-group').value.trim(); saveNotes(); paintNotes(); }
  $('note-meta').hidden = true; metaNote = null;
});
$('nm-group').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); $('note-meta').querySelector('[data-nm="save"]').click(); } });
$('notes').addEventListener('click', (e) => {
  const v = e.target.closest('[data-nview]'); if (v) { notesView = v.dataset.nview; store.set('ma.notesView', notesView); paintNotes(); return; }
  const f = e.target.closest('[data-nfold]');
  if (f) { const k = f.dataset.nfold; notesFold.has(k) ? notesFold.delete(k) : notesFold.add(k); store.set('ma.notesFold', [...notesFold]); paintNotes(); return; }
  const mt = e.target.closest('[data-meta]'); if (mt) { openNoteMeta(notes[+mt.dataset.meta]); return; }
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
    if (!turns.some(t => t.id === n.turn)) { turns.push({ id: n.turn, q: n.q, terms: n.terms, refs: n.refs, points: n.points, lib: n.lib, ai: n.ai ? { state: 'done', text: n.ai, via: n.via || '' } : { state: 'off', text: '' } }); saveTurns(); }
    tab('chat'); paintThread(n.turn);
  } else openPage({ fileId: n.fileId, manual: n.manual, label: n.label, page: n.page });
});
// Keep the highlight note of a page in step with its marks.
function syncMarkNote(fileId, manual, page, label, items) {
  const key = `${fileId}:${page}`, m = marks[key] || {};
  const idx = Object.keys(m).map(Number).sort((a, b) => a - b);
  let n = notes.find(x => x.kind === 'hl' && x.key === key);
  if (!idx.length) { if (n) notes = notes.filter(x => x !== n); delete marks[key]; }
  else {
    const snips = [];   // runs of the same colour → one snippet each
    for (const i of idx) {
      const t = (items?.[i]?.str || '').trim(), last = snips[snips.length - 1];
      if (!t) continue;
      if (last && last.c === m[i] && last.end === i - 1) { last.t += ' ' + t; last.end = i; } else snips.push({ c: m[i], t, end: i });
    }
    if (!n) { n = { id: 'n' + Date.now().toString(36), kind: 'hl', key, fileId, manual, label, page }; notes.unshift(n); }
    if (snips.length || !n.snips) n.snips = snips.map(s => ({ c: s.c, t: s.t.length > 240 ? s.t.slice(0, 237) + '…' : s.t }));
    n.at = Date.now();
  }
  store.set('ma.marks', marks); saveNotes(); paintNotes();
}

// ---- The manual: one continuous scroll of sharp pages, opened on the quote ----
// Pages are laid out as placeholders and drawn as they come near the screen
// (and dropped again far away). Pinch to zoom; the notes' highlighter, with
// undo / redo; the PDF's own links; Back; Contents; the original PDF.
const docs = new Map();
let vw = null;     // { ref, doc, pages, page, zoom, base: {w,h}, els: [], st: Map(page → state), hist: [] }
let brush = null;  // 'yellow' | 'green' | 'pink' | 'blue' | 'erase' | null
const undo = [], redo = [];
async function docOf(fileId) {
  if (!docs.has(fileId)) docs.set(fileId, (async () => pdfjs.getDocument({ data: await (await lib.fileBlob(fileId)).arrayBuffer() }).promise)());
  return docs.get(fileId);
}
// Documents open as tabs: a reference always opens a new one (the same
// manual can be open on several pages), full screen. ⌄ keeps it in the tab
// strip at the bottom, ✕ closes it.
let dtabs = store.get('ma.docTabs', []);   // { id, fileId, manual, label, section, page, quote, terms, cur, zoom, top }
let activeTab = null;
const saveTabs = () => store.set('ma.docTabs', dtabs);
function openPage(ref) {
  const m = manuals.find(x => x.id === ref.fileId);
  if (!m) { alert('That manual is no longer on this iPad.'); return; }
  const tb = { id: 'd' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), fileId: ref.fileId, manual: ref.manual || m.manual, label: ref.label || '', section: ref.section || '',
    page: ref.page || 1, quote: ref.quote || '', terms: ref.terms || [], cur: ref.page || 1, zoom: 1, top: null };
  saveActive();
  dtabs.push(tb);
  while (dtabs.length > 12) dtabs.splice(dtabs.findIndex(d => d.id !== tb.id), 1);
  saveTabs();
  return showTab(tb.id);
}
function saveActive() {
  const tb = dtabs.find(d => d.id === activeTab);
  if (!tb || !vw || $('viewer').hidden) return;
  tb.cur = vw.page; tb.zoom = vw.zoom; tb.top = $('v-page').scrollTop; saveTabs();
}
async function showTab(id) {
  const tb = dtabs.find(d => d.id === id); if (!tb) return;
  if (activeTab !== id) saveActive();
  releaseView();
  activeTab = id;
  $('viewer').hidden = false; $('v-toc').hidden = true;
  paintDocTabs();
  const doc = await docOf(tb.fileId);
  if (activeTab !== id) return;
  const p1 = await doc.getPage(Math.min(tb.page || 1, doc.numPages));
  const v = p1.getViewport({ scale: 1 });
  const ref = { fileId: tb.fileId, manual: tb.manual, label: tb.label, section: tb.section, page: tb.page, quote: tb.quote, terms: tb.terms };
  vw = { ref, doc, pages: doc.numPages, page: tb.cur || tb.page || 1, zoom: tb.zoom || 1, base: { w: v.width, h: v.height }, st: new Map(), hist: [], seq: 0 };
  undo.length = 0; redo.length = 0; paintUndo();
  layout();
  if (tb.top == null) scrollToPage(vw.page, true); else { $('v-page').scrollTop = tb.top; }
  paintBar();
  doc.getOutline().then(o => { $('v-toc-btn').hidden = !(o && o.length); }).catch(() => {});
}
function releaseView() { stopReading(); setBrush(null); io?.disconnect(); if (vw) for (const s of vw.st.values()) s.canvas?.remove(); vw = null; }
// ⌄ — back to the chat; the document stays in the tab strip.
function minimizeViewer() { saveActive(); releaseView(); $('viewer').hidden = true; paintDocTabs(); }
// ✕ — this document's tab closes; the next one opens, or the chat.
function closeTab(id) {
  const i = dtabs.findIndex(d => d.id === id); if (i < 0) return;
  dtabs.splice(i, 1); saveTabs();
  if (id !== activeTab) { paintDocTabs(); return; }
  activeTab = null;
  const next = dtabs[Math.min(i, dtabs.length - 1)];
  if (next && !$('viewer').hidden) showTab(next.id); else { releaseView(); $('viewer').hidden = true; paintDocTabs(); }
}
function closeViewer() { if (activeTab) closeTab(activeTab); else minimizeViewer(); }
function paintDocTabs() {
  const html = dtabs.map(d => `<div class="dtab ${mcls(d.manual)}${d.id === activeTab && !$('viewer').hidden ? ' on' : ''}" data-dtab="${d.id}" role="button" tabindex="0">
      <span class="m">${esc(d.manual)}</span><span class="w">${esc(cap(d.section) || d.label || '')}</span><span class="pg">p. ${d.cur || d.page}</span>
      <button type="button" class="dx" data-dx="${d.id}" aria-label="Close ${esc(d.manual)} page ${d.cur || d.page}">${ICON.x}</button></div>`).join('');
  $('doc-tabs').innerHTML = html; $('v-tabs').innerHTML = html;
  $('doc-tabs').hidden = !dtabs.length || !$('viewer').hidden;
  $('v-tabs').hidden = !dtabs.length;
}
for (const id of ['doc-tabs', 'v-tabs']) $(id).addEventListener('click', (e) => {
  const x = e.target.closest('[data-dx]'); if (x) { e.stopPropagation(); closeTab(x.dataset.dx); return; }
  const t = e.target.closest('[data-dtab]'); if (t && (t.dataset.dtab !== activeTab || $('viewer').hidden)) showTab(t.dataset.dtab);
});
// A manual from Sources: where you left it, or its first page.
function openManual(id) {
  const m = manuals.find(x => x.id === id); if (!m) return;
  const last = store.get('ma.lastPage', {})[id] || 1;
  openPage({ fileId: id, manual: m.manual, label: '', page: Math.min(last, m.pages || 1) });
}
const fitWidth = () => Math.min($('v-page').clientWidth - 24, 1100);
const scaleOf = () => (fitWidth() / vw.base.w) * vw.zoom;

// Placeholders for every page, at the current zoom.
let io = null;
function layout() {
  const doc = document.createElement('div'); doc.className = 'v-doc';
  const sc = scaleOf(), w = vw.base.w * sc, h = vw.base.h * sc;
  vw.els = [];
  for (let p = 1; p <= vw.pages; p++) {
    const el = document.createElement('div'); el.className = 'v-sheet'; el.dataset.page = p;
    const s = vw.st.get(p);
    const ww = s?.size ? s.size.w * sc : w, hh = s?.size ? s.size.h * sc : h;
    el.style.width = ww + 'px'; el.style.height = hh + 'px';
    el.innerHTML = `<span class="v-pno">${p}</span>`;
    vw.els[p] = el; doc.append(el);
  }
  for (const s of vw.st.values()) { s.drawn = 0; s.canvas = null; }
  $('v-page').replaceChildren(doc);
  io?.disconnect();
  io = new IntersectionObserver((ents) => { for (const e of ents) { const p = +e.target.dataset.page; if (e.isIntersecting) draw(p); } }, { root: $('v-page'), rootMargin: '120% 0px' });
  vw.els.forEach(el => el && io.observe(el));
}
function scrollToPage(p, toHit) {
  const el = vw.els[p]; if (!el) return;
  const box = $('v-page');
  box.scrollTop = el.offsetTop - 8;
  if (toHit) draw(p).then(() => { const s = vw?.st.get(p); if (s?.hitTop != null) box.scrollTop = el.offsetTop + s.hitTop - box.clientHeight * 0.3; paintBar(); });
}
// Draw one page (canvas, your highlights, the quote, its links).
async function draw(p) {
  if (!vw) return;
  const v0 = vw, zoomAt = vw.zoom;
  let s = vw.st.get(p);
  if (!s) { s = { drawn: 0 }; vw.st.set(p, s); }
  if (s.drawn === zoomAt && s.canvas) return;
  if (s.busy) return s.busy;
  s.busy = (async () => {
    const pg = await vw.doc.getPage(p);
    if (v0 !== vw) return;
    const v1 = pg.getViewport({ scale: 1 }); s.size = { w: v1.width, h: v1.height };
    const css = pg.getViewport({ scale: scaleOf() });
    // Keep the canvas inside what iOS allows (~16 M pixels).
    const dpr = Math.min(window.devicePixelRatio || 1, 3, Math.sqrt(15e6 / (css.width * css.height)));
    const c = document.createElement('canvas');
    c.width = Math.floor(css.width * dpr); c.height = Math.floor(css.height * dpr);
    c.style.width = css.width + 'px'; c.style.height = css.height + 'px';
    await pg.render({ canvasContext: c.getContext('2d'), viewport: pg.getViewport({ scale: css.scale * dpr }) }).promise;
    const tc = s.tc || (s.tc = await pg.getTextContent());
    const anns = s.anns || (s.anns = await pg.getAnnotations({ intent: 'display' }).catch(() => []));
    if (v0 !== vw || zoomAt !== vw.zoom) return;
    const el = vw.els[p];
    el.style.width = css.width + 'px'; el.style.height = css.height + 'px';
    const rect = (it, from = 0, to = it.str.length) => {
      const tx = pdfjs.Util.transform(css.transform, it.transform);
      const h = Math.hypot(tx[2], tx[3]) || 10, w = it.width * css.scale, n = it.str.length || 1;
      return { left: tx[4] + w * from / n - 2, top: tx[5] - h * 0.95, width: w * (to - from) / n + 4, height: h * 1.25 };
    };
    const put = (cls, r) => { const d = document.createElement('i'); d.className = cls; for (const k in r) d.style[k] = r[k] + 'px'; el.append(d); return d; };
    el.replaceChildren(c);
    s.canvas = c; s.items = tc.items; s.rects = tc.items.map(it => it.str && it.str.trim() ? rect(it) : null); s.put = put;
    s.label = s.label ?? (chunk.pageLabel(tc.items.map(it => it.str + (it.hasEOL ? '\n' : ' ')).join('')) || '');
    s.markEls = {};
    const m = marks[`${vw.ref.fileId}:${p}`] || {};
    for (const i in m) if (s.rects[i]) s.markEls[i] = put('c-' + m[i], s.rects[i]);
    s.hitTop = null;
    if (p === vw.ref.page && vw.ref.quote) {
      const words = []; tc.items.forEach((it, item) => { for (const m of String(it.str || '').toLowerCase().matchAll(/[a-z0-9\u05D0-\u05EA]+(?:[./-][a-z0-9\u05D0-\u05EA]+)*/g)) words.push({ w: m[0], item, at: m.index, end: m.index + m[0].length }); });
      const span = rank.locate(words, vw.ref.quote);
      // Only the quote's own words are marked, not the rest of a line it shares.
      const strong = new Map();
      if (span) for (const x of words.slice(span[0], span[1])) { const g = strong.get(x.item); strong.set(x.item, g ? [Math.min(g[0], x.at), Math.max(g[1], x.end)] : [x.at, x.end]); }
      const terms = vw.ref.terms || [];
      tc.items.forEach((it, i) => {
        if (!s.rects[i]) return;
        if (strong.has(i)) { const [a, b] = strong.get(i); const r = a === 0 && b >= it.str.trimEnd().length ? s.rects[i] : rect(it, a, b); put('hit', r); if (s.hitTop == null || r.top < s.hitTop) s.hitTop = r.top; return; }
        for (const mm of it.str.matchAll(/[A-Za-z0-9א-ת]+/g)) if (terms.some(t => rank.like(mm[0].toLowerCase(), t))) put('term', rect(it, mm.index, mm.index + mm[0].length));
      });
    }
    // The PDF's own links: contents entries and cross-references go to their page.
    for (const a of anns) {
      if (a.subtype !== 'Link' || !a.rect) continue;
      const [x1, y1, x2, y2] = css.convertToViewportRectangle(a.rect);
      const ln = document.createElement('a'); ln.className = 'lnk';
      Object.assign(ln.style, { left: Math.min(x1, x2) + 'px', top: Math.min(y1, y2) + 'px', width: Math.abs(x2 - x1) + 'px', height: Math.abs(y2 - y1) + 'px' });
      if (a.dest) ln.onclick = async (ev) => { ev.preventDefault(); goTo(await destPage(vw.doc, a.dest)); };
      else if (a.action) { const go = { NextPage: p + 1, PrevPage: p - 1, FirstPage: 1, LastPage: vw.pages }[a.action]; if (!go) continue; ln.onclick = (ev) => { ev.preventDefault(); goTo(go); }; }
      else if (a.url && /^https?:/i.test(a.url)) { ln.href = a.url; ln.target = '_blank'; ln.rel = 'noopener'; }
      else continue;
      el.append(ln);
    }
    s.drawn = zoomAt;
    trim(p);
  })().finally(() => { s.busy = null; });
  return s.busy;
}
// Keep memory down: drop canvases far from the page being drawn.
function trim(near) {
  for (const [p, s] of vw.st) if (s.canvas && Math.abs(p - near) > 6) {
    const el = vw.els[p]; el.replaceChildren(); el.innerHTML = `<span class="v-pno">${p}</span>`; s.canvas = null; s.drawn = 0;
  }
}
// The page in the middle of the screen → title, Back, last page.
function currentPage() {
  const box = $('v-page'), mid = box.scrollTop + box.clientHeight * 0.4;
  let lo = 1, hi = vw.pages;
  while (lo < hi) { const m = (lo + hi + 1) >> 1; if (vw.els[m].offsetTop <= mid) lo = m; else hi = m - 1; }
  return lo;
}
function paintBar() {
  if (!vw) return;
  const p = vw.page = currentPage(), s = vw.st.get(p);
  for (const q of [p, p + 1, p - 1, p + 2]) if (q >= 1 && q <= vw.pages) draw(q);   // as well as the observer
  const label = p === vw.ref.page && vw.ref.label ? vw.ref.label : s?.label || '';
  $('v-title').textContent = `${vw.ref.manual}${label ? ' ' + label : ''} · page ${p} of ${vw.pages}`;
  const back = vw.hist[vw.hist.length - 1];
  $('v-back').hidden = !back; if (back) $('v-back').querySelector('span').textContent = `p. ${back.page}`;
  $('v-zoom').hidden = vw.zoom === 1;
  const lp = store.get('ma.lastPage', {}); lp[vw.ref.fileId] = p; store.set('ma.lastPage', lp);
  const tb = dtabs.find(d => d.id === activeTab);
  if (tb && tb.cur !== p) { tb.cur = p; saveTabs(); paintDocTabs(); }
}
let barT = 0;
$('v-page').addEventListener('scroll', () => { cancelAnimationFrame(barT); barT = requestAnimationFrame(paintBar); }, { passive: true });

// Go to a page from a link or the contents: Back returns here.
function goTo(page) {
  if (!vw || !page || page < 1 || page > vw.pages) return;
  vw.hist.push({ page: vw.page, top: $('v-page').scrollTop });
  $('v-toc').hidden = true;
  scrollToPage(page); paintBar();
}
async function destPage(doc, dest) {
  try {
    if (typeof dest === 'string') dest = await doc.getDestination(dest);
    if (!Array.isArray(dest) || !dest.length) return 0;
    const r = dest[0];
    return (typeof r === 'number' ? r : await doc.getPageIndex(r)) + 1;
  } catch { return 0; }
}
// The manual's own bookmarks (outline), if it has them.
async function toggleToc() {
  const box = $('v-toc');
  if (!box.hidden) { box.hidden = true; return; }
  const outline = (await vw.doc.getOutline().catch(() => null)) || [];
  const rows = [];
  const walk = async (items, d) => { for (const it of items) { if (rows.length > 600) return; rows.push({ title: it.title, d, page: await destPage(vw.doc, it.dest) }); if (d < 2 && it.items?.length) await walk(it.items, d + 1); } };
  await walk(outline, 0);
  box.innerHTML = `<div class="v-toc-head"><span>Contents</span><button type="button" class="ghost" data-tocx>Close</button></div>` +
    rows.map(r => `<button type="button" class="it d${r.d}" data-page="${r.page}" ${r.page ? '' : 'disabled'}><span>${esc(r.title)}</span><small>${r.page || ''}</small></button>`).join('');
  box.hidden = false;
}
$('v-toc').addEventListener('click', (e) => {
  if (e.target.closest('[data-tocx]')) { $('v-toc').hidden = true; return; }
  const b = e.target.closest('[data-page]'); if (b && +b.dataset.page) goTo(+b.dataset.page);
});

// ---- Listen: the manual read aloud, sentence by sentence, page after page ----
// Tap Listen, then tap the sentence to start from (Listen again: from the
// quote / the top of the page). While reading, tap any sentence to jump
// there. The speed button sets slower / faster (answers use it too).
let rd = null;   // { pick } | { page, list, i, tok }
const RATES = [0.75, 1, 1.25, 1.5, 1.75, 2];
let rate = store.get('ma.rate', 1);
function pageSentences(s) {
  let text = ''; const at = [];
  s.items.forEach((it, k) => { const t = (it.str || '') + (it.hasEOL ? ' ' : (it.str ? ' ' : '')); for (let c = 0; c < t.length; c++) at.push(k); text += t; });
  const out = [];
  for (const m of text.matchAll(/[^.!?;:]+[.!?;:]*/g)) {
    const t = m[0].replace(/\s+/g, ' ').trim();
    if (t.split(' ').length < 3 || rank.furniture(t) || rank.tocLike(t)) continue;
    out.push({ text: t, items: [...new Set(at.slice(m.index, m.index + m[0].length))] });
  }
  return out;
}
function paintRead() {
  const on = !!rd && !rd.pick;
  $('v-read').classList.toggle('on', !!rd);
  $('v-read').querySelector('span').textContent = rd?.pick ? 'From top' : on ? 'Stop' : 'Listen';
  $('v-rate').hidden = !rd; $('v-rate').textContent = rate + '×';
  $('v-page').classList.toggle('picking', !!rd);
  if (!brush) $('v-hint').textContent = rd?.pick ? 'Tap where to start reading' : on ? 'Tap a sentence to read from there' : '';
}
function clearReading() { document.querySelectorAll('.v-sheet .reading').forEach(x => x.remove()); }
function stopReading() { if (!rd) return; rd = null; try { synth?.cancel(); } catch {} clearReading(); paintRead(); }
function pickToRead() {
  if (!synth) { toast('This device can’t read aloud.'); return; }
  stopSpeaking(); setBrush(null);
  rd = { pick: true }; paintRead();
}
// Start (or jump) to sentence i of a page; i = null → the quote, else the top.
async function readFrom(page, i) {
  try { synth.cancel(); } catch {}
  const r = { page, list: null, i, tok: 0 };
  rd = r; paintRead();
  await draw(page);
  if (rd !== r) return;
  const s = vw.st.get(page);
  r.list = s?.items ? pageSentences(s) : [];
  if (r.i == null) {
    r.i = 0;
    if (page === vw.ref.page && vw.ref.quote) {
      const q = rank.tokenize(vw.ref.quote).slice(0, 6).join(' ');
      const k = r.list.findIndex(x => rank.tokenize(x.text).join(' ').includes(q));
      if (k > 0) r.i = k;
    }
  }
  speakCurrent();
}
async function speakCurrent() {
  const r = rd; if (!r || r.pick || !vw) return;
  if (r.i >= r.list.length) {
    if (r.page >= vw.pages) { stopReading(); return; }
    r.page++; r.i = 0; scrollToPage(r.page);
    await draw(r.page); if (rd !== r) return;
    const s = vw.st.get(r.page); r.list = s?.items ? pageSentences(s) : [];
    return speakCurrent();
  }
  const sen = r.list[r.i];
  clearReading();
  const s = vw.st.get(r.page), el = vw.els[r.page];
  let top = null;
  if (s?.canvas) for (const k of sen.items) if (s.rects[k]) { s.put('reading', s.rects[k]); top = top == null ? s.rects[k].top : Math.min(top, s.rects[k].top); }
  if (top != null) {
    const box = $('v-page'), y = el.offsetTop + top;
    if (y < box.scrollTop + 40 || y > box.scrollTop + box.clientHeight - 80) box.scrollTo({ top: y - box.clientHeight * 0.3, behavior: 'smooth' });
  }
  const tok = ++r.tok;
  const u = new SpeechSynthesisUtterance(sen.text);
  const l = he.isHebrew(sen.text) ? 'he' : 'en';
  u.lang = l === 'he' ? 'he-IL' : 'en-US';
  const v = voiceFor(l); if (v) u.voice = v;
  u.rate = rate;
  const next = () => { if (rd === r && r.tok === tok) { r.i++; speakCurrent(); } };
  u.onend = next;
  u.onerror = (e) => { if (e.error !== 'interrupted' && e.error !== 'canceled') next(); };
  synth.speak(u);
}
// The sentence under a tap.
function sentenceAt(e) {
  const el = document.elementFromPoint(e.clientX, e.clientY)?.closest('.v-sheet'); if (!el) return null;
  const page = +el.dataset.page, s = vw.st.get(page); if (!s?.rects) return null;
  const r = el.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
  let k = -1, best = Infinity;
  s.rects.forEach((b, i) => {
    if (!b) return;
    const dx = x < b.left ? b.left - x : x > b.left + b.width ? x - b.left - b.width : 0;
    const dy = y < b.top ? b.top - y : y > b.top + b.height ? y - b.top - b.height : 0;
    const d = dy * 3 + dx;
    if (d < best) { best = d; k = i; }
  });
  if (k < 0 || best > 60) return null;
  const i = pageSentences(s).findIndex(x => x.items.includes(k));
  return i < 0 ? null : { page, i };
}
$('v-page').addEventListener('click', (e) => {
  if (!rd || brush || !vw) return;
  const at = sentenceAt(e);
  if (!at) { if (rd.pick) toast('Tap on the text', 1200); return; }
  e.preventDefault(); e.stopPropagation();
  readFrom(at.page, at.i);
}, true);
$('v-rate').onclick = () => {
  rate = RATES[(RATES.indexOf(rate) + 1) % RATES.length] || 1; store.set('ma.rate', rate); paintRead();
  if (rd && !rd.pick) { try { synth.cancel(); } catch {} speakCurrent(); }   // the same sentence, at the new speed
};

// ---- Zoom: pinch (two fingers, or a trackpad pinch), double-tap, Fit ----
function setZoom(z, fx, fy) {
  if (!vw) return;
  z = Math.max(1, Math.min(4, z));
  if (Math.abs(z - vw.zoom) < 0.01) return;
  const box = $('v-page'), r = box.getBoundingClientRect();
  fx ??= r.left + box.clientWidth / 2; fy ??= r.top + box.clientHeight / 2;
  // Keep the point under the fingers where it is.
  const docX = box.scrollLeft + (fx - r.left), docY = box.scrollTop + (fy - r.top), k = z / vw.zoom;
  vw.zoom = z;
  layout();
  box.scrollLeft = docX * k - (fx - r.left);
  box.scrollTop = docY * k - (fy - r.top);
  paintBar();
}
const pts = new Map();
let pinch = null;
$('v-page').addEventListener('pointerdown', (e) => {
  if (e.pointerType !== 'touch') return;
  pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (pts.size === 2) {
    const [a, b] = [...pts.values()];
    pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), z: vw.zoom, cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2 };
    if (stroke) finishStroke();
  }
});
window.addEventListener('pointermove', (e) => {
  if (!pts.has(e.pointerId)) return;
  pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (pinch && pts.size === 2) {
    const [a, b] = [...pts.values()];
    const f = Math.hypot(a.x - b.x, a.y - b.y) / pinch.d;
    const docEl = $('v-page').firstElementChild;
    const r = $('v-page').getBoundingClientRect(), box = $('v-page');
    docEl.style.transformOrigin = `${box.scrollLeft + pinch.cx - r.left}px ${box.scrollTop + pinch.cy - r.top}px`;
    docEl.style.transform = `scale(${Math.max(1 / pinch.z, Math.min(4 / pinch.z, f))})`;
    pinch.f = f;
  }
});
const endPinch = (e) => {
  pts.delete(e.pointerId);
  if (pinch && pts.size < 2) {
    const p = pinch; pinch = null;
    const docEl = $('v-page').firstElementChild; if (docEl) docEl.style.transform = '';
    if (p.f) setZoom(p.z * p.f, p.cx, p.cy);
  }
};
window.addEventListener('pointerup', endPinch);
window.addEventListener('pointercancel', endPinch);
// Safari's own gesture events (iPad), so the page itself never zooms.
for (const t of ['gesturestart', 'gesturechange', 'gestureend']) $('v-page').addEventListener(t, (e) => e.preventDefault());
// Trackpad pinch (Mac) arrives as ctrl + wheel.
$('v-page').addEventListener('wheel', (e) => { if (!e.ctrlKey || !vw) return; e.preventDefault(); setZoom(vw.zoom * Math.exp(-e.deltaY / 120), e.clientX, e.clientY); }, { passive: false });
$('v-page').addEventListener('dblclick', (e) => { if (vw && !brush) setZoom(vw.zoom > 1.05 ? 1 : 2, e.clientX, e.clientY); });
let rsz = 0;
window.addEventListener('resize', () => { clearTimeout(rsz); rsz = setTimeout(() => { if (vw) { const p = vw.page; layout(); scrollToPage(p); } }, 200); });

$('viewer').addEventListener('click', (e) => {
  const b = e.target.closest('[data-v]'); if (!b || !vw) return;
  const v = b.dataset.v;
  if (v === 'close') { closeViewer(); return; }
  if (v === 'min') { minimizeViewer(); return; }
  if (v === 'back') { const h = vw.hist.pop(); if (h) { $('v-page').scrollTop = h.top; paintBar(); } return; }
  if (v === 'toc') { toggleToc(); return; }
  if (v === 'read') { if (!rd) pickToRead(); else if (rd.pick) readFrom(currentPage(), null); else stopReading(); return; }
  if (v === 'zoom') { setZoom(1); return; }
  if (v === 'undo') { step(undo, redo, 'before'); return; }
  if (v === 'redo') { step(redo, undo, 'after'); return; }
  const next = vw.page + (v === 'next' ? 1 : -1);
  if (next >= 1 && next <= vw.pages) { scrollToPage(next); paintBar(); }
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') { if (!$('note-meta').hidden) $('note-meta').hidden = true; else if (!$('ai-sheet').hidden) $('ai-sheet').hidden = true; else if (!$('viewer').hidden) minimizeViewer(); return; }
  if (!vw || $('viewer').hidden) return;
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? step(redo, undo, 'after') : step(undo, redo, 'before'); }
});

// ---- The highlighter: words under the finger are marked as it moves ----
function setBrush(b) {
  brush = b;
  document.querySelectorAll('[data-brush]').forEach(x => x.classList.toggle('on', x.dataset.brush === b));
  $('v-page').classList.toggle('brushing', !!b);
  $('v-hint').textContent = b === 'erase' ? 'Brush over a highlight to remove it' : b ? 'Brush over the words · tap the colour again to scroll' : '';
}
document.querySelectorAll('[data-brush]').forEach(x => x.addEventListener('click', () => setBrush(brush === x.dataset.brush ? null : x.dataset.brush)));
function paintUndo() { $('v-undo').disabled = !undo.length; $('v-redo').disabled = !redo.length; }
// Set one word's colour on a page (null = none), drawing it if the page is shown.
function setMark(page, i, c) {
  const key = `${vw.ref.fileId}:${page}`, m = (marks[key] ||= {}), s = vw.st.get(page);
  if (c) m[i] = c; else delete m[i];
  if (s?.canvas) { s.markEls[i]?.remove(); delete s.markEls[i]; if (c && s.rects[i]) s.markEls[i] = s.put('c-' + c, s.rects[i]); }
}
let stroke = null;   // { changes: Map('page:i' → { page, i, before, after }) }
function brushAt(e) {
  const el = document.elementFromPoint(e.clientX, e.clientY)?.closest('.v-sheet'); if (!el) return;
  const page = +el.dataset.page, s = vw.st.get(page); if (!s?.rects) return;
  const r = el.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
  const m = marks[`${vw.ref.fileId}:${page}`] || {};
  s.rects.forEach((b, i) => {
    if (!b || x < b.left - 4 || x > b.left + b.width + 4 || y < b.top - 3 || y > b.top + b.height + 3) return;
    const before = m[i] || null, after = brush === 'erase' ? null : brush;
    if (before === after) return;
    const k = page + ':' + i;
    if (!stroke.changes.has(k)) stroke.changes.set(k, { page, i, before, after });
    else stroke.changes.get(k).after = after;
    setMark(page, i, after);
  });
}
function finishStroke() {
  const ch = [...stroke.changes.values()]; stroke = null;
  if (!ch.length) return;
  undo.push(ch); redo.length = 0; paintUndo();
  saveMarks(ch);
}
function saveMarks(ch) {
  for (const page of new Set(ch.map(c => c.page))) {
    const s = vw.st.get(page);
    syncMarkNote(vw.ref.fileId, vw.ref.manual, page, s?.label || '', s?.items);
  }
}
function step(from, to, side) {
  const ch = from.pop(); if (!ch) return;
  for (const c of ch) setMark(c.page, c.i, c[side]);
  to.push(ch); paintUndo(); saveMarks(ch);
  scrollToPage(ch[0].page);
}
$('v-page').addEventListener('pointerdown', (e) => {
  if (!brush || pinch || (e.pointerType === 'touch' && pts.size > 1)) return;
  stroke = { changes: new Map() }; e.preventDefault(); brushAt(e);
});
window.addEventListener('pointermove', (e) => { if (stroke && !pinch) brushAt(e); });
window.addEventListener('pointerup', () => { if (stroke) finishStroke(); });
$('v-page').addEventListener('touchmove', (e) => { if (brush || e.touches.length > 1) e.preventDefault(); }, { passive: false });

paintNotes();
refresh().catch(err => { $('status').textContent = 'Couldn’t open the library: ' + (err?.message || err); });

// Flight Card's Done (this page inside its frame) asks here first: an open
// page or sheet closes, and only a Done with nothing open leaves the app.
window.__embedBack = () => {
  if (!$('note-meta').hidden) { $('note-meta').hidden = true; return true; }
  if (!$('ai-sheet').hidden) { $('ai-sheet').hidden = true; return true; }
  if (!$('viewer').hidden) { minimizeViewer(); return true; }
  return false;
};

// The mic button: off unless turned on in the AI sheet — the keyboard's own
// 🎤 (Apple dictation) works anywhere in the question box.
const paintMic = () => { const on = store.get('ma.mic', false); $('mic').hidden = !on; $('mic-on').checked = on; };
$('mic-on').onchange = () => { store.set('ma.mic', $('mic-on').checked); paintMic(); };
paintMic();

// ---- Document tabs: long-press, then drag sideways to reorder ----
for (const id of ['doc-tabs', 'v-tabs']) {
  const strip = $(id);
  let drag = null;   // { el, timer, x, on }
  const tabAt = (x, y) => { const e = document.elementFromPoint(x, y)?.closest('.dtab'); return e && e !== drag?.el && strip.contains(e) ? e : null; };
  const start = (el, x) => { drag = { el, x, on: false, timer: setTimeout(() => { if (!drag) return; drag.on = true; el.classList.add('dragging'); try { navigator.vibrate?.(10); } catch {} }, 380) }; };
  const move = (x, y, e) => {
    if (!drag) return;
    if (!drag.on) { if (Math.abs(x - drag.x) > 8) { clearTimeout(drag.timer); drag = null; } return; }   // a swipe: the strip scrolls
    e.preventDefault();
    const over = tabAt(x, y); if (!over) return;
    const r = over.getBoundingClientRect();
    strip.insertBefore(drag.el, x < r.left + r.width / 2 ? over : over.nextSibling);
  };
  const end = () => {
    if (!drag) return;
    clearTimeout(drag.timer);
    if (drag.on) {
      drag.el.classList.remove('dragging');
      const order = [...strip.querySelectorAll('.dtab')].map(e => e.dataset.dtab);
      dtabs.sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id)); saveTabs();
      strip.dataset.dragged = '1'; setTimeout(() => { delete strip.dataset.dragged; paintDocTabs(); }, 50);
    }
    drag = null;
  };
  strip.addEventListener('touchstart', (e) => { const el = e.target.closest('.dtab'); if (el && !e.target.closest('[data-dx]')) start(el, e.touches[0].clientX); }, { passive: true });
  strip.addEventListener('touchmove', (e) => move(e.touches[0].clientX, e.touches[0].clientY, e), { passive: false });
  strip.addEventListener('touchend', end); strip.addEventListener('touchcancel', end);
  strip.addEventListener('mousedown', (e) => { const el = e.target.closest('.dtab'); if (el && !e.target.closest('[data-dx]')) start(el, e.clientX); });
  window.addEventListener('mousemove', (e) => move(e.clientX, e.clientY, e));
  window.addEventListener('mouseup', end);
  strip.addEventListener('contextmenu', (e) => { if (e.target.closest('.dtab')) e.preventDefault(); });
  // A drag isn't a tap.
  strip.addEventListener('click', (e) => { if (strip.dataset.dragged) { e.stopImmediatePropagation(); e.preventDefault(); } }, true);
}
