// pages.js — what each page shows (Settings → Pages). A part switched off is
// hidden by a class on <body> (off-<id>; the rules are in app.css), so its
// own painter never has to know. Kept on this device (fc.pages.off, in the
// backup). Everything is on until the pilot switches it off, and a part
// added in a later version shows up on.

const KEY = 'fc.pages.off';
export const PAGES = [
  { id: 'top', title: 'Top of every page', parts: [
    { id: 'ctot',   label: 'CTOT box' },
    { id: 'duty',   label: 'Duty strip', sub: 'Report, legs, now and the FDP limit' },
    { id: 'fdp',    label: 'Spare FDP' },
    { id: 'board',  label: 'Ben Gurion flight board', sub: 'Gate, status and new times' },
  ] },
  { id: 'brief', title: 'Brief', parts: [
    { id: 'ready',  label: 'Ready ticks', sub: 'Weather, NOTAMs, diagrams, backup' },
    { id: 'glance', label: 'Airport chips', sub: 'Rating and what’s worth a look' },
    { id: 'g-crew', label: 'Flight crew' },
    { id: 'g-dh',   label: 'Deadhead' },
    { id: 'g-cabin', label: 'Cabin crew' },
    { id: 'g-flt',  label: 'Flight', sub: 'Flight time, actual block, airborne' },
    { id: 'wx',     label: 'Weather and alternate' },
    { id: 'g-sob',  label: 'Souls on board', move: true },
    { id: 'g-atis', label: 'ATIS', move: true },
    { id: 'g-to',   label: 'Takeoff performance', move: true },
    { id: 'g-fuel', label: 'Fuel', move: true },
    { id: 'history', label: 'History', sub: 'Also in Logbook and the flight strip' },
  ] },
  { id: 'air', title: 'In flight', parts: [
    { id: 'ri-ready', label: 'Saved-for-offline ticks', sub: 'Under the map' },
    { id: 'ri-mapwx', label: 'Map weather menu', sub: 'Auto, METAR or TAF' },
    { id: 'ri-cpdlc', label: 'CPDLC bar' },
    { id: 'altview', label: 'Altitude side view' },
    { id: 'ri-sig',  label: 'SIGMET list', sub: 'The areas stay on the map' },
    { id: 'ri-key',  label: 'Weather symbols key' },
  ] },
];
const IDS = new Set(PAGES.flatMap(p => p.parts.map(x => x.id)));
export const MOVABLE = PAGES[1].parts.filter(x => x.move).map(x => x.id);

export function off() {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || '[]');
    const l = Array.isArray(v) ? v.filter(x => IDS.has(x) && x !== 'altview') : [];
    // The side view had its own switch before this page (fc.altView).
    return localStorage.getItem('fc.altView') === '0' ? [...l, 'altview'] : l;
  } catch { return []; }
}
export const isOn = (id) => !off().includes(id);
export function set(id, on) {
  if (!IDS.has(id)) return;
  try {
    if (id === 'altview') localStorage.setItem('fc.altView', on ? '1' : '0');
    else {
      const l = off().filter(x => x !== id && x !== 'altview');
      localStorage.setItem(KEY, JSON.stringify(on ? l : [...l, id]));
    }
  } catch {}
  apply();
}
export function reset() {
  try { localStorage.removeItem(KEY); localStorage.removeItem('fc.altView'); } catch {}
  apply();
}
export function apply(body = document.body) {
  const l = off();
  for (const id of IDS) body.classList.toggle('off-' + id, l.includes(id));
}
