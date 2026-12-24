// tabbar.js — which buttons the bottom bar holds, and in what order
// (Settings → Bottom bar). Kept on this device (fc.tabbar, so it rides in
// the backup). Brief always stays: it's the way home. Whatever isn't on the
// bar is in the ••• menu, so nothing is ever out of reach.

const KEY = 'fc.tabbar';
export const MAX = 7;          // a phone's width at 11 px labels
export const LOCKED = 'brief';

// id → label, and where its ••• entry is (menu: the ••• button's id, for
// the icon and to hide it while it's on the bar). `bar` items live only on
// the bar today; off the bar they get a ••• entry made for them.
export const ITEMS = [
  { id: 'brief',     label: 'Brief',     bar: true },
  { id: 'checklist', label: 'Checklist', bar: true },
  { id: 'air',       label: 'In flight', bar: true },
  { id: 'pa',        label: 'PA',        bar: true },
  { id: 'asu',       label: 'ASU',       bar: true, title: 'Airspeed Unreliable' },
  { id: 'notes',     label: 'Notes',     bar: true },
  { id: 'apps',      label: 'Apps',      menu: 'apps-btn',    action: 'apps', title: 'Apps — open your flying apps' },
  { id: 'logbook',   label: 'Logbook',   menu: 'logbook-btn', action: 'logbook' },
  { id: 'ftl',       label: 'Limits',    menu: 'ftl-btn',     action: 'ftl', title: 'Flight time limits' },
  { id: 'pay',       label: 'Pay',       menu: 'pay-btn',     action: 'pay', title: 'Pay check' },
  { id: 'ride',      label: 'Ride',      menu: 'ride-btn',    action: 'ride', title: 'Ride to the airport' },
  { id: 'newflight', label: 'New flight', menu: 'new-flight', action: 'new-flight' },
  { id: 'print',     label: 'Print',     menu: 'print-btn',   action: 'checklist-print', title: 'Print checklist' },
  { id: 'radar',     label: 'Radar',     menu: 'radar-btn',   action: 'radar' },
  { id: 'systems',   label: '737 NG',    menu: 'systems-btn', action: 'systems', title: '737 NG Inside' },
  { id: 'ask',       label: 'Manuals',   menu: 'ask-btn',     action: 'ask', title: 'Ask the manuals (FCOM, FCTM)' },
  { id: 'settings',  label: 'Settings',  menu: 'share-toggle', action: 'settings' },
];
export const DEFAULT = ['brief', 'air', 'pa', 'asu', 'notes', 'ride'];
// The default until v442. A bar saved exactly like it was never really
// chosen, so it follows the new default.
const OLD_DEFAULT = 'brief,air,pa,asu,notes,apps', VKEY = 'fc.tabbarV';   // V: chosen since
// Single apps from the Apps window can sit on the bar too ('app:<id>');
// app.js hands the current list over (setExtra) before the bar is built.
let EXTRA = [];
export function setExtra(list) { EXTRA = (list || []).filter(x => x && /^app:/.test(x.id)); }
export const items = () => [...ITEMS, ...EXTRA];
const isKnown = (id) => ITEMS.some(i => i.id === id) || EXTRA.some(i => i.id === id);
export const isApp = (id) => /^app:/.test(id || '');

// Any saved list made good: known ids, once each, Brief in, at most MAX.
export function normalize(list) {
  const out = [];
  for (const id of Array.isArray(list) ? list : []) if (isKnown(id) && !out.includes(id)) out.push(id);
  if (!out.includes(LOCKED)) out.unshift(LOCKED);
  return out.slice(0, MAX).includes(LOCKED) ? out.slice(0, MAX) : [LOCKED, ...out.filter(x => x !== LOCKED).slice(0, MAX - 1)];
}
export function get() {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || 'null');
    return v && (String(v) !== OLD_DEFAULT || localStorage.getItem(VKEY)) ? normalize(v) : [...DEFAULT];
  } catch { return [...DEFAULT]; }
}
export function set(list) {
  const clean = normalize(list);
  try { localStorage.setItem(KEY, JSON.stringify(clean)); localStorage.setItem(VKEY, '2'); } catch {}
  // On the bar now: off the hidden list, so taking it off puts it in •••.
  const h = readHidden();
  if (h.some(x => clean.includes(x))) try { localStorage.setItem(HKEY, JSON.stringify(h.filter(x => !clean.includes(x)))); } catch {}
  try { window.dispatchEvent(new CustomEvent('fc:tabbar-changed')); } catch {}
  return clean;
}
export const reset = () => { try { localStorage.removeItem(KEY); localStorage.removeItem(HKEY); } catch {} return set(DEFAULT); };
export const isDefault = () => get().join() === DEFAULT.join() && !hidden().length;

// Off the bar, a button is in the ••• menu unless hidden there too
// (fc.tabbarHidden). The bar always wins. Settings can't be hidden: it's
// where all this is undone.
const HKEY = 'fc.tabbarHidden';
export const NEVER_HIDE = 'settings';
function readHidden() {
  try { const v = JSON.parse(localStorage.getItem(HKEY) || '[]'); return Array.isArray(v) ? v : []; } catch { return []; }
}
export function hidden() {
  const on = get();
  return readHidden().filter(id => isKnown(id) && !isApp(id) && id !== LOCKED && id !== NEVER_HIDE && !on.includes(id));
}
export function setHidden(id, hide) {
  if (hide && (id === LOCKED || id === NEVER_HIDE || isApp(id) || !isKnown(id))) return false;
  const h = readHidden().filter(x => x !== id && isKnown(x));
  if (hide) h.push(id);
  try { localStorage.setItem(HKEY, JSON.stringify(h)); } catch {}
  try { window.dispatchEvent(new CustomEvent('fc:tabbar-changed')); } catch {}
  return true;
}
// 'bar' | 'menu' | 'hidden'
export const where = (id) => get().includes(id) ? 'bar' : isApp(id) ? 'apps' : hidden().includes(id) ? 'hidden' : 'menu';

// Add (at the end) or take off. False when it can't: Brief, or a full bar.
export function toggle(id) {
  const cur = get();
  if (cur.includes(id)) {
    if (id === LOCKED) return false;
    set(cur.filter(x => x !== id));
    return true;
  }
  if (!isKnown(id) || cur.length >= MAX) return false;
  if (readHidden().includes(id)) setHidden(id, false);
  set([...cur, id]);
  return true;
}
// Put `id` at position `to` among the bar's buttons.
export function moveTo(id, to) {
  const cur = get().filter(x => x !== id);
  if (cur.length === get().length) return get();
  cur.splice(Math.max(0, Math.min(to, cur.length)), 0, id);
  return set(cur);
}
