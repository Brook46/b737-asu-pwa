// Ask the manuals — FCOM / FCTM kept on this iPad, searched offline.
// A notebook: Sources · Chat · Notes. Answers come in the manual's own words
// with numbered references (and, if turned on, a short answer written by an
// AI model running on this iPad). Ask by voice, hear the answer, in English
// or Hebrew. A reference opens the page on the quote, with the notes'
// highlighter. Manuals in IndexedDB, notes and highlights in localStorage:
// nothing is sent anywhere.
import * as pdfjs from './vendor/pdfjs/pdf.min.mjs?v=1';
import * as lib from './modules/library.js?v=16';
import * as chunk from './modules/chunk.js?v=16';
import * as search from './modules/search.js?v=16';
import * as rank from './modules/rank.js?v=16';
import * as he from './modules/hebrew.js?v=16';
import * as answer from './modules/answer.js?v=16';
import * as ai from './modules/ai.js?v=16';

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
const badge = (m) => `<span class="badge ${esc(m.manual.replace(/\s/g, ''))}${off.has(m.id) ? ' off' : ''}">${esc(m.manual.replace(' ', ''))}</span>`;
async function refresh() {
  manuals = await lib.files();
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
  if (!turns.length) paintWelcome();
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
// A turn: { id, q, terms, refs: [{ fileId, manual, label, section, page, quote, text }], points: [{ quote, ref }], ai: { state, text, msg }, voice }
let turns = [];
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
const where = (r) => `${esc(r.manual)}${r.label ? ' ' + esc(r.label) : ''}`;
const cap = (s) => String(s || '').toLowerCase().replace(/(^|\s)\S/g, c => c.toUpperCase());
const dir = (s) => he.isHebrew(s) ? 'rtl' : 'ltr';

function searchFor(q) {
  // A Hebrew question: the manual's English words first, Hebrew (OM A) if nothing.
  let sq = q;
  if (he.isHebrew(q)) {
    const t = he.toEnglish(q);
    sq = t.english || t.rest.join(' ');
    let hits = sq ? search.search(sq, 8, only()) : [];
    if (!hits.length && t.rest.length) { sq = t.rest.join(' '); hits = search.search(sq, 8, only()); }
    return { sq, hits };
  }
  return { sq, hits: search.search(q, 8, only()) };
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

async function ask(q, { voice = false } = {}) {
  q = String(q || '').trim(); if (!q) return;
  stopSpeaking();
  let { sq, hits } = searchFor(q);
  const t = { id: 't' + Date.now().toString(36), q, voice, terms: [], refs: [], points: [], ai: { state: 'off', text: '' } };
  turns.push(t);
  // A Hebrew question the glossary couldn't place: the AI can give the English words.
  if (!hits.length && he.isHebrew(q) && ai.enabled() && ai.supported()) {
    t.ai = { state: 'loading', text: '', msg: 'Finding the English words…' }; paintThread(true);
    try { sq = await ai.keywords(q); hits = search.search(sq, 8, only()); } catch {}
  }
  t.terms = rank.queryTerms(sq);
  t.refs = hits.map(h => ({ fileId: h.passage.fileId, manual: h.passage.manual, label: h.passage.label, section: h.passage.section, page: h.passage.page, cover: h.cover, quote: rank.bestQuote(h.passage.text, t.terms), text: h.passage.text }));
  t.points = rank.insight(hits.map(h => ({ ...h, terms: t.terms }))).map(pt => ({ quote: pt.quote, ref: pt.source }));
  t.ai = { state: t.refs.length && ai.enabled() && ai.supported() ? 'loading' : 'off', text: '' };
  paintThread(true);
  if (t.ai.state === 'loading') await writeAnswer(t);
}
// What the AI reads: only the best-matching pages (those with nearly all your
// words, at most 3), each cut down to the sentences about your question.
function aiSources(t) {
  let k = 0;
  while (k < Math.min(3, t.refs.length) && (k === 0 || (t.refs[k].cover ?? 1) >= 0.67)) k++;
  return t.refs.slice(0, k).map(r => ({ ...r, text: rank.focus(r.text || r.quote, t.terms) || r.quote }));
}
async function writeAnswer(t) {
  const paint = () => paintTurn(t);
  try {
    if (!ai.ready()) { t.ai.msg = 'Warming up the AI on this iPad…'; paint(); await ai.load((f) => { t.ai.msg = f < 1 ? `Warming up the AI… ${Math.round(f * 100)}%` : 'Writing…'; paint(); }); }
    t.ai.state = 'writing'; t.ai.msg = ''; paint();
    let last = 0;
    await ai.write(t.q, aiSources(t), (txt) => { t.ai.text = txt; const now = performance.now(); if (now - last > 80) { last = now; paint(); } });
    t.ai.state = answer.notFound(t.ai.text) ? 'notfound' : 'done'; paint(); paintAiChip();
  } catch (err) {
    t.ai = { state: 'error', text: '', msg: `The AI couldn’t answer (${err?.message || err}). The quotes below are from the manuals.` };
    paint();
  }
}
function answerHtml(t, ti) {
  if (!t.refs.length) {
    if (t.ai.state === 'loading') return `<div class="writing"><i></i><i></i></div><div class="writing-note">${esc(t.ai.msg || '')}</div>`;
    return `<p class="nothing" dir="${dir(t.q)}">${he.isHebrew(t.q) ? 'לא נמצא בספרים שנבחרו. נסה את שם המערכת — packs, bleed, APU.' : `Nothing in your ${off.size ? 'selected ' : ''}manuals matches that. Try the system’s name — packs, bleed, APU, hydraulics.`}</p>`;
  }
  const cite = (i) => `<button type="button" class="cite" data-t="${ti}" data-r="${i}" aria-label="Source ${i + 1}">${i + 1}</button>`;
  const topics = [...new Set(t.refs.slice(0, 3).map(r => cap(r.section)).filter(Boolean))];
  const quotes = t.points.length
    ? `<p class="lead">From ${topics.length ? 'the ' + topics.map(esc).join(', ') + ' pages' : 'your manuals'}:</p><ul>${t.points.map(pt => `<li>${bold(pt.quote, t.terms)} ${cite(pt.ref)}</li>`).join('')}</ul>`
    : `<p class="lead">No sentence answers it directly — these pages mention it:</p>`;
  let body;
  const a = t.ai;
  if (a.state === 'off') body = `<div class="a-quotes">${quotes}</div>`;
  else {
    let top;
    if (a.state === 'loading' || (a.state === 'writing' && !a.text)) top = `<div class="writing"><i></i><i></i><i></i></div>${a.msg ? `<div class="writing-note">${esc(a.msg)}</div>` : ''}`;
    else if (a.state === 'error') top = `<p class="nothing">${esc(a.msg)}</p>`;
    else if (a.state === 'notfound') top = `<p class="nothing">${he.isHebrew(t.q) ? 'העמודים שנמצאו לא עונים על זה ישירות. אלה הקטעים הקרובים:' : 'The pages found don’t answer this directly. Here is what they say:'}</p>`;
    else {
      const srcs = aiSources(t), html = answer.citeHtml(answer.attachCites(a.text, srcs, { drop: a.state === 'done' }), srcs.length, cite);
      top = html.replace(/<(p|li)>\s*<\/\1>/g, '') ? `<div class="a-ai" dir="${dir(a.text)}">${html}</div>` : `<p class="nothing">The pages found don’t answer this directly.</p>`;
    }
    body = `<div class="a-label"><span class="spark">✦</span>${a.state === 'error' || a.state === 'notfound' ? 'From the manuals' : 'AI answer · check the sources'}</div>${top}
      ${a.state === 'error' || a.state === 'notfound' ? `<div class="a-quotes">${quotes}</div>` : `<details class="more"><summary>The manual’s words</summary><div class="a-quotes">${quotes}</div></details>`}`;
  }
  const saved = notes.some(n => n.turn === t.id), talking = speakingId === t.id;
  const busy = a.state === 'loading' || a.state === 'writing';
  return `${body}
    <div class="srcs">${t.refs.map((r, i) => `<button type="button" class="src-card" data-t="${ti}" data-r="${i}"><span class="n">${i + 1}</span><b>${where(r)}</b><p>${esc(r.quote)}</p></button>`).join('')}</div>
    <div class="a-actions"${busy ? ' hidden' : ''}>
      <button type="button" class="pill${talking ? ' on' : ''}" data-speak="${ti}">${talking ? ICON.stop + 'Stop' : ICON.speak + 'Listen'}</button>
      <button type="button" class="pill${saved ? ' done' : ''}" data-save="${ti}">${saved ? ICON.check + 'Saved' : ICON.pin + 'Save to note'}</button>
      <button type="button" class="pill" data-copy="${ti}">${ICON.copy}Copy</button>
    </div>`;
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
  $('thread').innerHTML = turns.map((t, i) => `<div class="q-bubble" dir="${dir(t.q)}">${esc(t.q)}</div><div class="answer" id="ans-${t.id}">${answerHtml(t, i)}</div>`).join('');
  $('clear').hidden = false;
  if (scroll) {
    const qs = $('thread').querySelectorAll('.q-bubble');
    qs[qs.length - 1]?.scrollIntoView({ block: 'start', behavior: 'smooth' });
  }
}
$('composer').addEventListener('submit', (e) => {
  e.preventDefault();
  const q = $('q').value; $('q').value = ''; $('q').blur();
  ask(q);
});
$('clear').onclick = () => { stopSpeaking(); turns = []; paintThread(); };
$('thread').addEventListener('click', (e) => {
  const s = e.target.closest('[data-ask]'); if (s) { ask(s.dataset.ask); return; }
  const c = e.target.closest('[data-r]');
  if (c) { const t = turns[+c.dataset.t]; openPage({ ...t.refs[+c.dataset.r], terms: t.terms }); return; }
  const sp = e.target.closest('[data-speak]');
  if (sp) { const t = turns[+sp.dataset.speak]; speakingId === t.id ? stopSpeaking() : speakTurn(t); return; }
  const sv = e.target.closest('[data-save]');
  if (sv) { saveAnswer(turns[+sv.dataset.save]); paintThread(); return; }
  const cp = e.target.closest('[data-copy]');
  if (cp) {
    const t = turns[+cp.dataset.copy];
    const main = t.ai.state === 'done' ? answer.speakable(t.ai.text) : t.points.map(pt => `• ${pt.quote} [${pt.ref + 1}]`).join('\n');
    const txt = `${t.q}\n\n${main}\n\n${t.refs.map((r, i) => `[${i + 1}] ${r.manual}${r.label ? ' ' + r.label : ''}, page ${r.page}`).join('\n')}`;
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
  stopSpeaking();
  const text = t.ai.state === 'done' && t.ai.text ? answer.speakable(answer.attachCites(t.ai.text, aiSources(t))) : t.points.map(p => p.quote).join(' ') || (t.refs[0]?.quote || '');
  if (!text) return;
  const parts = text.match(/[^.!?]+[.!?]*/g) || [text];
  speakingId = t.id; paintTurn(t);
  parts.forEach((p, i) => {
    const u = new SpeechSynthesisUtterance(p.trim());
    const l = he.isHebrew(p) ? 'he' : 'en';
    u.lang = l === 'he' ? 'he-IL' : 'en-US';
    const v = voiceFor(l); if (v) u.voice = v;
    u.rate = 1.02;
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
let rec = null;
$('mic').onclick = () => {
  if (rec) { rec.stop(); return; }
  if (!Rec) { $('q').focus(); toast('Tap the microphone on the keyboard to dictate.'); return; }
  rec = new Rec();
  rec.lang = lang === 'he' ? 'he-IL' : 'en-US';
  rec.interimResults = true; rec.continuous = false; rec.maxAlternatives = 1;
  let final = '';
  rec.onresult = (e) => {
    let txt = '';
    for (const r of e.results) { txt += r[0].transcript; if (r.isFinal) final = txt; }
    $('q').value = txt;
  };
  rec.onerror = (e) => { if (e.error === 'not-allowed' || e.error === 'service-not-allowed') toast('Allow the microphone for this app in Settings, or use the keyboard’s microphone.'); else if (e.error !== 'no-speech' && e.error !== 'aborted') toast('Didn’t catch that — try again.'); };
  rec.onend = () => {
    $('mic').classList.remove('live'); rec = null;
    const q = (final || $('q').value).trim();
    if (q) { $('q').value = ''; ask(q, { voice: true }); }
  };
  $('mic').classList.add('live');
  try { rec.start(); } catch { $('mic').classList.remove('live'); rec = null; }
};

// ---- AI answers: set up ----
async function paintAiChip() {
  const on = ai.enabled() && ai.supported();
  $('ai-chip').classList.toggle('on', on);
  $('ai-chip-t').textContent = on ? 'AI answers on' : 'AI answers';
}
let aiPick = ai.modelKey();
async function openAiSheet() {
  $('ai-sheet').hidden = false;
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
      b.disabled = true; $('ai-prog').hidden = false;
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
paintAiChip();

// ---- Notes: saved answers and your highlights ----
// { id, kind: 'answer', turn, q, terms, refs, points, ai, at } | { id, kind: 'hl', key, fileId, manual, label, page, snips, at }
let notes = store.get('ma.notes', []);
let marks = store.get('ma.marks', {});   // `${fileId}:${page}` → { itemIndex: colour }
const saveNotes = () => store.set('ma.notes', notes);
function saveAnswer(t) {
  if (notes.some(n => n.turn === t.id)) return;
  notes.unshift({ id: 'n' + Date.now().toString(36), kind: 'answer', turn: t.id, q: t.q, terms: t.terms, refs: t.refs.map(({ text, ...r }) => r), points: t.points, ai: t.ai.state === 'done' ? t.ai.text : '', at: Date.now() });
  saveNotes(); paintNotes();
}
function paintNotes() {
  const box = $('notes');
  $('notes-count').textContent = notes.length || '';
  if (!notes.length) {
    box.innerHTML = `<div class="note-empty">${ICON.marker}<br>Saved answers and your highlights show here.<br>Tap <b>Save to note</b> under an answer, or pick a colour on a page and brush over the words.</div>`;
    return;
  }
  box.innerHTML = notes.map((n, i) => {
    if (n.kind === 'answer') return `<div class="note" data-note="${i}"><button type="button" class="x" data-xn="${i}" aria-label="Delete note">${ICON.x}</button>
      <div class="kind">${ICON.pin}Saved answer</div><h4 dir="${dir(n.q)}">${esc(n.q)}</h4><p dir="auto">${esc(n.ai ? answer.speakable(n.ai) : n.points[0]?.quote || n.refs[0]?.quote || '')}</p></div>`;
    const words = n.snips || [];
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
    if (!turns.some(t => t.id === n.turn)) turns.push({ id: n.turn, q: n.q, terms: n.terms, refs: n.refs, points: n.points, ai: n.ai ? { state: 'done', text: n.ai } : { state: 'off', text: '' } });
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
    const snips = [];   // runs of the same colour → one snippet each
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
let vw = null;     // { ref, page, pages, zoom, label, items, rects, sheet, put, markEls }
let brush = null;  // 'yellow' | 'green' | 'pink' | 'blue' | 'erase' | null
async function docOf(fileId) {
  if (!docs.has(fileId)) docs.set(fileId, (async () => pdfjs.getDocument({ data: await (await lib.fileBlob(fileId)).arrayBuffer() }).promise)());
  return docs.get(fileId);
}
function openPage(ref) {
  const m = manuals.find(x => x.id === ref.fileId);
  if (!m) { alert('That manual is no longer on this iPad.'); return; }
  vw = { ref, page: ref.page, pages: m.pages || 1, zoom: 1, label: ref.label || '', hist: [] };
  $('viewer').hidden = false; $('v-toc').hidden = true;
  render(true);
}
// A manual from Sources: where you left it, or its first page.
function openManual(id) {
  const m = manuals.find(x => x.id === id); if (!m) return;
  const last = store.get('ma.lastPage', {})[id] || 1;
  openPage({ fileId: id, manual: m.manual, label: '', page: Math.min(last, m.pages || 1) });
}
function remember() { const lp = store.get('ma.lastPage', {}); lp[vw.ref.fileId] = vw.page; store.set('ma.lastPage', lp); }
// Go to a page from a link or the contents: Back returns here.
function goTo(page) {
  if (!vw || !page || page === vw.page || page < 1 || page > vw.pages) return;
  vw.hist.push({ page: vw.page, top: $('v-page').scrollTop });
  vw.page = page; $('v-toc').hidden = true;
  render(false).then(() => { $('v-page').scrollTop = 0; });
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
  const doc = await docOf(vw.ref.fileId);
  const outline = (await doc.getOutline().catch(() => null)) || [];
  const rows = [];
  const walk = async (items, d) => { for (const it of items) { if (rows.length > 600) return; rows.push({ title: it.title, d, page: await destPage(doc, it.dest) }); if (d < 2 && it.items?.length) await walk(it.items, d + 1); } };
  await walk(outline, 0);
  box.innerHTML = `<div class="v-toc-head"><span>Contents</span><button type="button" class="ghost" data-tocx>Close</button></div>` +
    rows.map(r => `<button type="button" class="it d${r.d}" data-page="${r.page}" ${r.page ? '' : 'disabled'}><span>${esc(r.title)}</span><small>${r.page || ''}</small></button>`).join('');
  box.hidden = false;
}
$('v-toc').addEventListener('click', (e) => {
  if (e.target.closest('[data-tocx]')) { $('v-toc').hidden = true; return; }
  const b = e.target.closest('[data-page]'); if (b && +b.dataset.page) goTo(+b.dataset.page);
});
function closeViewer() { $('viewer').hidden = true; setBrush(null); }
function setBrush(b) {
  brush = b;
  document.querySelectorAll('[data-brush]').forEach(x => x.classList.toggle('on', x.dataset.brush === b));
  $('v-page').classList.toggle('brushing', !!b);
  $('v-hint').textContent = b === 'erase' ? 'Brush over a highlight to remove it' : b ? 'Brush over the words · tap the colour again to scroll' : 'Highlight';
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
  const rect = (it, from = 0, to = it.str.length) => {      // a piece of a text item, in page pixels
    const tx = pdfjs.Util.transform(css.transform, it.transform);
    const h = Math.hypot(tx[2], tx[3]) || 10, w = it.width * css.scale, n = it.str.length || 1;
    return { left: tx[4] + w * from / n - 2, top: tx[5] - h * 0.95, width: w * (to - from) / n + 4, height: h * 1.25 };
  };
  const put = (cls, r) => { const d = document.createElement('i'); d.className = cls; for (const k in r) d.style[k] = r[k] + 'px'; sheet.append(d); return d; };
  vw.items = tc.items; vw.rects = tc.items.map(it => it.str && it.str.trim() ? rect(it) : null); vw.sheet = sheet; vw.put = put;
  if (page !== ref.page) vw.label = chunk.pageLabel(tc.items.map(it => it.str + (it.hasEOL ? '\n' : ' ')).join('')) || '';
  else vw.label = ref.label || '';
  vw.markEls = {};
  const m = marks[`${ref.fileId}:${page}`] || {};
  for (const i in m) if (vw.rects[i]) vw.markEls[i] = put('c-' + m[i], vw.rects[i]);
  let first = null;
  if (page === ref.page && ref.quote) {
    const words = []; tc.items.forEach((it, item) => { for (const w of rank.tokenize(it.str || '')) words.push({ w, item }); });
    const span = rank.locate(words, ref.quote);
    const strong = new Set(span ? words.slice(span[0], span[1]).map(x => x.item) : []);
    const terms = ref.terms || [];
    tc.items.forEach((it, i) => {
      if (!vw.rects[i]) return;
      if (strong.has(i)) { put('hit', vw.rects[i]); if (!first || vw.rects[i].top < first.top) first = vw.rects[i]; return; }
      for (const mm of it.str.matchAll(/[A-Za-z0-9א-ת]+/g)) if (terms.some(t => rank.like(mm[0].toLowerCase(), t))) put('term', rect(it, mm.index, mm.index + mm[0].length));
    });
  }
  // The PDF's own links: contents entries and cross-references go to their page.
  try {
    for (const a of await pg.getAnnotations({ intent: 'display' })) {
      if (a.subtype !== 'Link' || !a.rect) continue;
      const [x1, y1, x2, y2] = css.convertToViewportRectangle(a.rect);
      const el = document.createElement('a'); el.className = 'lnk';
      Object.assign(el.style, { left: Math.min(x1, x2) + 'px', top: Math.min(y1, y2) + 'px', width: Math.abs(x2 - x1) + 'px', height: Math.abs(y2 - y1) + 'px' });
      if (a.dest) el.onclick = async (ev) => { ev.preventDefault(); goTo(await destPage(doc, a.dest)); };
      else if (a.action) { const go = { NextPage: page + 1, PrevPage: page - 1, FirstPage: 1, LastPage: vw.pages }[a.action]; if (!go) continue; el.onclick = (ev) => { ev.preventDefault(); goTo(go); }; }
      else if (a.url && /^https?:/i.test(a.url)) { el.href = a.url; el.target = '_blank'; el.rel = 'noopener'; }
      else continue;
      el.title = a.url || 'Go to page';
      sheet.append(el);
    }
  } catch {}
  if (seq !== renderSeq) return;
  box.replaceChildren(sheet);
  remember();
  const back = vw.hist[vw.hist.length - 1];
  $('v-back').hidden = !back; if (back) $('v-back').querySelector('span').textContent = `p. ${back.page}`;
  doc.getOutline().then(o => { $('v-toc-btn').hidden = !(o && o.length); }).catch(() => {});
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
  if (v === 'back') { const h = vw.hist.pop(); if (h) { vw.page = h.page; render(false).then(() => { $('v-page').scrollTop = h.top; }); } return; }
  if (v === 'toc') { toggleToc(); return; }
  if (v === 'zoom') { vw.zoom = vw.zoom === 1 ? 1.8 : 1; render(true); return; }
  const next = vw.page + (v === 'next' ? 1 : -1);
  if (next >= 1 && next <= vw.pages) { vw.page = next; render(false); $('v-page').scrollTop = 0; }
});
$('v-page').addEventListener('dblclick', () => { if (vw && !brush) { vw.zoom = vw.zoom === 1 ? 1.8 : 1; render(true); } });
let rsz = 0;
window.addEventListener('resize', () => { clearTimeout(rsz); rsz = setTimeout(() => { if (vw && !$('viewer').hidden) render(false); }, 200); });
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  if (!$('ai-sheet').hidden) $('ai-sheet').hidden = true; else if (!$('viewer').hidden) closeViewer();
});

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
