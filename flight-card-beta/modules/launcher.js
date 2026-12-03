// launcher.js — the Apps panel: the pilot's flying apps, one tap each.
// Kept on this device (fc.apps, so it rides in the backup).
//
// An app opens one of two ways:
//   'url'      — the app's own link (ForeFlight: foreflightmobile://), or any
//                https page;
//   'shortcut' — an iOS Shortcut of that name (a one-step "Open App"
//                Shortcut opens any app, even one with no link of its own).
// iOS shows one app at a time, so each tap opens one; the panel is how a few
// are reached quickly.

const KEY = 'fc.apps';
export const MAX = 16;

// Apps offered when adding. Only ForeFlight publishes a link to open it;
// the others go through a Shortcut named after them.
export const PRESETS = [
  { name: 'ForeFlight', kind: 'url', value: 'foreflightmobile://' },
  { name: 'Navigraph Charts', kind: 'shortcut', value: 'Navigraph Charts' },
  { name: 'FliteDeck Pro', kind: 'shortcut', value: 'FliteDeck Pro' },
  { name: 'Company EFB', kind: 'shortcut', value: 'Company EFB' },
];

// Never a page-script link: only an app's own scheme or a web page.
const BAD = /^\s*(javascript|data|vbscript|file|blob|about):/i;
export function cleanUrl(v) {
  const s = String(v || '').trim();
  if (!s || BAD.test(s)) return '';
  if (/^[a-z][a-z0-9+.-]*:/i.test(s)) return s;          // foreflightmobile://, https://…
  if (/^[\w-]+(\.[\w-]+)+(\/|$)/.test(s)) return 'https://' + s; // a bare web address
  return '';
}

function read() {
  try { const v = JSON.parse(localStorage.getItem(KEY) || '[]'); return Array.isArray(v) ? v : []; } catch { return []; }
}
function write(list) {
  try { localStorage.setItem(KEY, JSON.stringify(list)); } catch {}
  try { window.dispatchEvent(new CustomEvent('fc:apps-changed')); } catch {}
}
const valid = (a) => a && a.name && (a.kind === 'shortcut' ? String(a.value || '').trim() : cleanUrl(a.value));
export const list = () => read().filter(valid);

// The link that opens it.
export function linkOf(app) {
  if (!app) return '';
  if (app.kind === 'shortcut') return 'shortcuts://run-shortcut?name=' + encodeURIComponent(String(app.value).trim());
  return cleanUrl(app.value);
}

// Add one; false when it's not valid, already there (same name) or full.
export function add({ name, kind, value }) {
  const n = String(name || '').trim().slice(0, 40);
  const a = { id: 'a' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), name: n, kind: kind === 'shortcut' ? 'shortcut' : 'url', value: String(value || '').trim() };
  if (a.kind === 'url') a.value = cleanUrl(a.value);
  const cur = list();
  if (!valid(a) || cur.length >= MAX || cur.some(x => x.name.toLowerCase() === n.toLowerCase())) return false;
  write([...cur, a]);
  return a;
}
export function update(id, patch) {
  const cur = list(), i = cur.findIndex(x => x.id === id);
  if (i < 0) return false;
  const a = { ...cur[i], ...patch };
  a.name = String(a.name || '').trim().slice(0, 40);
  if (a.kind === 'url') a.value = cleanUrl(a.value);
  if (!valid(a)) return false;
  cur[i] = a; write(cur);
  return true;
}
export function remove(id) { write(list().filter(x => x.id !== id)); }
export function moveTo(id, to) {
  const cur = list(), a = cur.find(x => x.id === id);
  if (!a) return;
  const rest = cur.filter(x => x !== a);
  rest.splice(Math.max(0, Math.min(to, rest.length)), 0, a);
  write(rest);
}
