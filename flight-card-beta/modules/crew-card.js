// crew-card.js — tap a crew box on the Brief: that person's card. Note,
// message, flights together and edit in one place, instead of four small
// buttons on every row. The edit form (name on this flight, nickname, phone)
// replaces the two system prompts.

import * as storage from './storage.js?v=445';
import { crewColor } from './crew.js?v=445';
import { showOverlay, hideOverlay } from './ui.js?v=445';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, c =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const svg = (d) => `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
const IC = {
  note: svg('<path d="M5 4h14v11l-5 5H5z"/><path d="M14 20v-5h5M8 9h8M8 13h4"/>'),
  msg:  svg('<path d="M20 11.5a8 8 0 0 1-11.8 7L4 20l1.5-4A8 8 0 1 1 20 11.5z"/>'),
  log:  svg('<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>'),
  edit: svg('<path d="M4 20l1-4L16 5l3 3L8 19z"/>'),
};

let cur = null, act = {}, wired = false;

// The deadhead field is every deadhead's name, joined: swap or drop one.
export function replaceDh(joined, idx, name) {
  const a = String(joined || '').split(',').map(s => s.trim()).filter(Boolean);
  if (name) a[idx] = name; else a.splice(idx, 1);
  return a.filter(Boolean).join(', ');
}

// who: { name, key, dhIdx, seat }; actions: { note, whatsapp, flights, changed }
export function open(who, actions) {
  cur = { ...who, name: String(who.name || '').trim().toUpperCase() };
  act = actions;
  wire();
  paint(false);
  showOverlay('crewcard-overlay');
}
const close = () => hideOverlay('crewcard-overlay');

function paint(editing) {
  const p = storage.getCrew(cur.name) || {};
  const disp = storage.displayCrew(cur.name) || cur.name;
  const n = storage.allLegsWith(cur.name).length;
  $('crewcard-title').textContent = disp;
  const tile = (a, ic, label) => `<button type="button" class="more-item" data-cc="${a}">${ic}<span>${label}</span></button>`;
  $('crewcard-body').innerHTML = `
    <p class="cc-sub">${esc(cur.seat || '')}${disp !== cur.name ? ` · ${esc(cur.name)}` : ''}${p.phone ? ` · ${esc(p.phone)}` : ''}</p>
    ${p.note ? `<p class="crewlog-note" dir="auto"${p.color ? ` style="border-color:${crewColor(p.color)?.hex || ''}"` : ''}>${esc(p.note)}</p>` : ''}
    ${editing ? `<form class="cc-form">
      <label>Name on this flight<input name="name" value="${esc(cur.name)}" autocapitalize="characters" autocomplete="off" autocorrect="off" spellcheck="false"></label>
      <label>Nickname<input name="nick" value="${esc(p.nickname || '')}" autocomplete="off" autocorrect="off" spellcheck="false" placeholder="Shown instead of the name"></label>
      <label>Phone<input name="phone" type="tel" value="${esc(p.phone || '')}" autocomplete="off" placeholder="+972541234567"></label>
      <div class="cc-btns"><button type="button" class="btn cc-rm" data-cc="remove">Take off this flight</button><button type="submit" class="btn primary">Save</button></div>
    </form>` : `<div class="more-tiles">
      ${tile('note', IC.note, p.note ? 'Note' : 'Add note')}
      ${tile('msg', IC.msg, p.phone ? 'WhatsApp' : 'Add phone')}
      ${tile('log', IC.log, n ? `${n} flight${n === 1 ? '' : 's'}` : 'Flights')}
      ${tile('edit', IC.edit, 'Edit')}
    </div>`}`;
}

function setName(name) {
  if (cur.dhIdx != null) storage.setDataField('dh', replaceDh(storage.getCurrent().dataCard.dh, cur.dhIdx, name));
  else storage.setDataField(cur.key, name);
}
function save(form) {
  const v = (k) => form.elements[k].value.trim();
  const name = v('name').toUpperCase();
  if (!name) { form.elements.name.focus(); return; }     // taking someone off has its own button
  if (name !== cur.name) { setName(name); cur.name = name; }
  storage.setCrewNickname(name, v('nick'));
  storage.setCrewPhone(name, v('phone'));
  act.changed?.();
  paint(false);
}

function wire() {
  if (wired) return;
  wired = true;
  const ov = $('crewcard-overlay');
  ov.addEventListener('submit', (e) => { e.preventDefault(); save(e.target); });
  ov.addEventListener('click', (e) => {
    if (e.target === ov || e.target.closest('#crewcard-close')) { close(); return; }
    const a = e.target.closest('[data-cc]')?.dataset.cc;
    if (!a) return;
    if (a === 'edit') { paint(true); return; }
    if (a === 'msg' && !storage.getCrew(cur.name)?.phone) { paint(true); $('crewcard-body').querySelector('[name="phone"]').focus(); return; }
    if (a === 'remove') { setName(''); act.changed?.(); }
    close();
    if (a === 'note') act.note(cur.name);
    else if (a === 'msg') act.whatsapp(cur.name);
    else if (a === 'log') act.flights(cur.name);
  });
}
