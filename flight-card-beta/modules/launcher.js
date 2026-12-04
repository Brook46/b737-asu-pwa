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

// Apps offered when adding: ForeFlight, FliteDeck Pro and Content by their own links;
// the others go through a Shortcut named after them.
// "Update all": the pilot's Shortcut that opens every update app together
// (Split Screen for the two FliteDecks, then AvioBook, OPT and Content). Built
// in for every iPad: the first tap offers to add it from its iCloud link.
export const UPDATE_INSTALL = 'https://www.icloud.com/shortcuts/6da01205ece444859cecaf6c85d398d4';
export const OPT_INSTALL = 'https://www.icloud.com/shortcuts/f35f14f039bb4f4597074216bad203cf';
export const UPDATE_APP = { id: 'update', name: 'Update all', kind: 'shortcut', value: 'Update All', icon: 'update', install: UPDATE_INSTALL };
export const PRESETS = [
  UPDATE_APP,
  { name: 'ForeFlight', kind: 'url', value: 'foreflightmobile://', icon: 'foreflight' },
  // Two FliteDecks on the iPad: the App Store one (com.jeppesen.jeppFDProEurope —
  // its Info.plist registers flitedeck.jeppesen, flitedeckx.jeppesen, jdmpro.jeppesen,
  // mvp2.flitedeck.jeppesen) and the airline's in-house copy
  // (com.jeppesen.jeppFDVPPInHouse, not on the App Store), reached by a Shortcut.
  { name: 'FliteDeck Pro', kind: 'url', value: 'flitedeck.jeppesen://', icon: 'flitedeck-blue' },
  { name: 'FD Pro (company)', kind: 'shortcut', value: 'FD Pro company', icon: 'flitedeck' },
  { name: 'SkyPath Pro', kind: 'url', value: 'skypath://', icon: 'skypath' },                     // tried on the pilot's iPad
  { name: 'AvioBook Flight', kind: 'url', value: 'aviobookflight://', icon: 'aviobook' },         // tried on the pilot's iPad
  { name: 'Workspace ONE Content', kind: 'url', value: 'awscl://', icon: 'content' },             // tried on the pilot's iPad
  { name: 'Navigraph Charts', kind: 'shortcut', value: 'Navigraph Charts', icon: 'navigraph' },
  // OPT has no link of its own: the pilot's one-step Shortcut opens it (added
  // from its iCloud link on the first tap, like Update all).
  { name: 'Onboard Performance Tool', kind: 'shortcut', value: 'OPT', icon: 'opt', install: OPT_INSTALL },
  { name: 'Company EFB', kind: 'shortcut', value: 'Company EFB' },
];

// The app's own icon (icons/apps/*.png, from its App Store listing), found
// by its link or name so apps added before icons existed get one too.
const ICON_BY = [
  [/^foreflight/i, 'foreflight'], [/flitedeck|jeppesen|fd ?pro/i, 'flitedeck'], [/skypath/i, 'skypath'],
  [/aviobook/i, 'aviobook'], [/^awscl|workspace one|^content$/i, 'content'], [/navigraph/i, 'navigraph'],
  [/onboard performance|^opt$|boeing opt/i, 'opt'],
];
export function iconOf(app) {
  if (!app) return '';
  if (app.icon === 'update' || app.id === 'update') return './icons/apps/update.svg';
  // The two FliteDecks look alike: the App Store one (opened by its own link)
  // is blue, the company's in-house copy (through a Shortcut) purple.
  if (/flitedeck|jeppesen|fd ?pro/i.test(`${app.value} ${app.name}`)) {
    return app.kind === 'shortcut' || /company|in-?house/i.test(app.name || '') ? './icons/apps/flitedeck.png' : './icons/apps/flitedeck-blue.png';
  }
  if (app.icon) return `./icons/apps/${app.icon}.png`;
  for (const [re, n] of ICON_BY) if (re.test(app.value || '') || re.test(app.name || '')) return `./icons/apps/${n}.png`;
  return '';
}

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
// Two tiles whose links open the same app (FliteDeck answers to both
// flitedeck.jeppesen:// and flitedeckx.jeppesen://): the later one's id.
const SAME_APP = [/^(mvp2\.)?flitedeckx?\.jeppesen:\/\/|^jdmp(ro)?\.jeppesen:\/\//i];
export function duplicateOf(app) {
  const k = (a) => { const l = linkOf(a); const g = SAME_APP.find(re => re.test(l)); return g ? String(g) : l; };
  const first = list().find(x => k(x) === k(app));
  return first && first.id !== app.id ? first : null;
}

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
  const extra = arguments[0] || {};
  if (extra.id === 'update' && !read().some(x => x.id === 'update')) a.id = 'update';
  if (extra.icon) a.icon = String(extra.icon);
  if (extra.install && cleanIcloud(extra.install)) a.install = extra.install;
  if (a.kind === 'url') a.value = cleanUrl(a.value);
  const cur = list();
  if (!valid(a) || cur.length >= MAX || cur.some(x => x.name.toLowerCase() === n.toLowerCase() || linkOf(x) === linkOf(a))) return false;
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
// The whole order at once (after a drag), ids not listed keep their place at the end.
export function setOrder(ids) {
  const cur = list(), by = new Map(cur.map(a => [a.id, a]));
  const out = ids.map(id => by.get(id)).filter(Boolean);
  write([...out, ...cur.filter(a => !ids.includes(a.id))]);
}
export function remove(id) { write(list().filter(x => x.id !== id)); }
export function moveTo(id, to) {
  const cur = list(), a = cur.find(x => x.id === id);
  if (!a) return;
  const rest = cur.filter(x => x !== a);
  rest.splice(Math.max(0, Math.min(to, rest.length)), 0, a);
  write(rest);
}

// ---- The two launch buttons: one for the Brief, one for in flight ----
// Each holds some of the apps above. One app: it opens directly. Two or
// more: a single Shortcut opens them together (iOS can't open two apps from
// a web page, but a Shortcut's "Split Screen Apps" puts two side by side).
const GKEY = 'fc.appGroups';
export const GROUPS = [
  { key: 'brief', label: 'Brief', shortcut: 'Flight Card Brief' },
  { key: 'air', label: 'In flight', shortcut: 'Flight Card In flight' },
];
function readGroups() {
  try { const v = JSON.parse(localStorage.getItem(GKEY) || '{}'); return v && typeof v === 'object' ? v : {}; } catch { return {}; }
}
export function group(key) {
  const g = readGroups()[key] || {}, def = GROUPS.find(x => x.key === key);
  const ids = new Set(list().map(a => a.id));
  return { apps: (Array.isArray(g.apps) ? g.apps : []).filter(id => ids.has(id)), shortcut: String(g.shortcut || def?.shortcut || '').trim(), mode: g.mode === 'seq' ? 'seq' : 'together' };
}
function writeGroup(key, g) {
  const all = readGroups(); all[key] = g;
  try { localStorage.setItem(GKEY, JSON.stringify(all)); } catch {}
  try { window.dispatchEvent(new CustomEvent('fc:apps-changed')); } catch {}
}
// Put an app on a button or take it off (in the order picked: first = left).
export function toggleInGroup(key, id) {
  const g = group(key);
  g.apps = g.apps.includes(id) ? g.apps.filter(x => x !== id) : [...g.apps, id];
  writeGroup(key, g);
}
// 'together': one Shortcut opens them all (side by side for two);
// 'seq': one tap each — the button opens the first, then offers the next.
export function setGroupMode(key, mode) {
  const g = group(key); g.mode = mode === 'seq' ? 'seq' : 'together';
  writeGroup(key, g);
}
export function setGroupShortcut(key, name) {
  const g = group(key); g.shortcut = String(name || '').trim().slice(0, 60) || GROUPS.find(x => x.key === key)?.shortcut;
  writeGroup(key, g);
}
// What the button does: { link, title, apps } — or null when it holds none.
export function groupLaunch(key) {
  const g = group(key), apps = g.apps.map(id => list().find(a => a.id === id)).filter(Boolean);
  if (!apps.length) return null;
  if (apps.length === 1) return { link: linkOf(apps[0]), title: apps[0].name, apps, single: true, app: apps[0] };
  if (g.mode === 'seq') return { link: linkOf(apps[0]), title: apps.map(a => a.name).join(', '), apps, seq: true, app: apps[0] };
  return { link: 'shortcuts://run-shortcut?name=' + encodeURIComponent(g.shortcut), title: apps.map(a => a.name).join(' + '), apps, shortcut: g.shortcut };
}

// ---- "Update all": one iOS Shortcut that opens every update app ----
// A web page can open one app at a time; a Shortcut can open several (Split
// Screen for two, Open App for the rest). The pilot names it here (and may
// keep its iCloud link, to install it on another iPad). Kept on the device
// only — the link names the pilot's apps, so it never goes in the code.
const UKEY = 'fc.appUpdate';
export const UPDATE_DEFAULT = 'Update All';
export function updateShortcut() {
  try {
    const v = JSON.parse(localStorage.getItem(UKEY) || 'null');
    if (v && typeof v === 'object') return { on: v.on !== false, name: String(v.name || UPDATE_DEFAULT).trim() || UPDATE_DEFAULT, link: cleanIcloud(v.link) };
  } catch {}
  return { on: false, name: UPDATE_DEFAULT, link: '' };
}
export function setUpdateShortcut(patch) {
  const cur = updateShortcut(), next = { ...cur, ...patch };
  next.name = String(next.name || '').trim().slice(0, 60) || UPDATE_DEFAULT;
  next.link = cleanIcloud(next.link);
  try { localStorage.setItem(UKEY, JSON.stringify(next)); } catch {}
  try { window.dispatchEvent(new CustomEvent('fc:apps-changed')); } catch {}
  return next;
}
// Only an iCloud Shortcuts share link is kept.
export function cleanIcloud(v) {
  const s = String(v || '').trim();
  return /^https:\/\/www\.icloud\.com\/shortcuts\/[0-9a-f]{32}\/?$/i.test(s) ? s : '';
}
export const updateLink = (name) => 'shortcuts://run-shortcut?name=' + encodeURIComponent(String(name || UPDATE_DEFAULT).trim());

// The iCloud link that adds a Shortcut-type app's Shortcut ('' when none).
export function installOf(app) {
  if (!app || app.kind !== 'shortcut') return '';
  if (app.install && cleanIcloud(app.install)) return app.install;
  const p = PRESETS.find(x => x.kind === 'shortcut' && x.install && x.value.toLowerCase() === String(app.value || '').toLowerCase());
  return p ? p.install : '';
}
// Once per device: Update all goes into the Apps list, first. Removing it
// later is respected (it isn't put back).
export function seed() {
  // An OPT tile from before the shared Shortcut ("Onboard Performance Tool",
  // or the first share, "Open App"): point it at the "OPT" one.
  const cur = read();
  const oldOpt = (a) => a.kind === 'shortcut' && (/^onboard performance tool$/i.test(a.value || '')
    || (/^open app$/i.test(a.value || '') && (a.icon === 'opt' || /opt|onboard/i.test(a.name || ''))));
  if (cur.some(oldOpt)) write(cur.map(a => oldOpt(a) ? { ...a, value: 'OPT', icon: 'opt', install: OPT_INSTALL } : a));
  try {
    if (localStorage.getItem('fc.apps.seeded')) return false;
    localStorage.setItem('fc.apps.seeded', '1');
  } catch { return false; }
  if (read().some(a => a.id === 'update')) return false;
  if (!read().length) {
    // A new list starts with the pilot's line set: Update all, OPT, AvioBook
    // and FliteDeck Pro (App Store), in that order.
    for (const name of ['Update all', 'Onboard Performance Tool', 'AvioBook Flight', 'FliteDeck Pro']) {
      const p = PRESETS.find(x => x.name === name);
      if (p) add(p);
    }
    return true;
  }
  write([{ ...UPDATE_APP }, ...read()]);
  return true;
}
