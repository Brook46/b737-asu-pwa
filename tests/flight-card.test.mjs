// Flight Card regression tests — one per bug the pilot reported, so a fixed
// bug can't quietly come back. Pure logic only (no DOM, no network).
//
//   node --test tests/
//
// Run before every beta (CLAUDE.md → Flight Card: beta first).

import { test } from 'node:test';
import assert from 'node:assert/strict';

// ---- Browser globals the modules touch at import / call time ----
const mem = new Map();
globalThis.localStorage = {
  getItem: (k) => (mem.has(k) ? mem.get(k) : null),
  setItem: (k, v) => mem.set(k, String(v)),
  removeItem: (k) => mem.delete(k),
  clear: () => mem.clear(),
  key: (i) => [...mem.keys()][i] ?? null,
  get length() { return mem.size; },
};
globalThis.window = globalThis;
globalThis.document ||= { addEventListener() {}, querySelector: () => null, querySelectorAll: () => [], getElementById: () => null };
globalThis.addEventListener ||= () => {};
globalThis.dispatchEvent ||= () => true;
globalThis.CustomEvent ||= class CustomEvent { constructor(t, o) { this.type = t; this.detail = o?.detail; } };

const M = '../flight-card-pwa/modules/';
const nb = await import(M + 'notam-brief.js');
const ri = await import(M + 'route-info.js');
const cp = await import(M + 'cpdlc.js');
const av = await import(M + 'avoid.js');
const ad = await import(M + 'atis-diagram.js');
const al = await import(M + 'altn.js');
const seen = await import(M + 'seen.js');

const LLBG = { lat: 32.0114, lon: 34.8867 }, UGTB = { lat: 41.6692, lon: 44.9547 }, LEBL = { lat: 41.2971, lon: 2.0785 };

// v288 — LEBL "RWY 06L/24R AND RWY 02/20 CLSD" read as RWY 02/20 only.
test('a NOTAM closing two runways names both', () => {
  assert.deepEqual(nb.closedRwys('RWY 06L/24R AND RWY 02/20 CLSD. REF AIRAC SUP 142/26').rwys, ['06L/24R', '02/20']);
  assert.deepEqual(nb.closedRwys('RWYS 12, 30 CLOSED').rwys, ['12', '30']);
  assert.equal(nb.closedRwys('TWY T3,T4 CLSD'), null);
});

// v276 — TIA closure shown all day: Item D bare days ("09 2000-0500, 10-12 1700-0500").
test('Item D bare days only count in their hours', () => {
  const n = { start: '2026-11-09T00:00:00Z', end: '2026-11-13T00:00:00Z', sched: '09 2000-0500, 10-12 1700-0500' };
  assert.equal(nb.inForce(n, Date.parse('2026-11-10T12:00:00Z')), false, 'midday on the 10th is open');
  assert.equal(nb.inForce(n, Date.parse('2026-11-10T18:00:00Z')), true, '18Z on the 10th is closed');
  assert.equal(nb.inForce(n, Date.parse('2026-11-09T22:00:00Z')), true, '22Z on the 9th is closed');
});

// v289 — the great circle crossed Syria; it must go round (TLV–TBS).
test('TLV–TBS goes round Syria and the avoided FIRs', () => {
  const r = av.avoidRoute(LLBG, UGTB);
  assert.ok(r && r.wps.length, 'a way round is found');
  const pts = [LLBG, ...r.wps, UGTB];
  for (let i = 0; i + 1 < pts.length; i++) {
    for (let f = 0; f <= 1; f += 0.05) {
      const lat = pts[i].lat + (pts[i + 1].lat - pts[i].lat) * f, lon = pts[i].lon + (pts[i + 1].lon - pts[i].lon) * f;
      const id = cp.firAt(lat, lon);
      assert.ok(!av.avoidedName(id), `leg ${i} passes through ${id} at ${lat.toFixed(2)},${lon.toFixed(2)}`);
    }
  }
});
test('TLV–BCN needs no detour', () => assert.equal(av.avoidRoute(LLBG, LEBL), null));

// v290 — TBS diagram framed the airfield next door: own runways only.
test('the diagram keeps the airport’s own runways', () => {
  const own = { ref: '13/31', pts: [[-1500, 1000], [1500, -1000]] };
  const nextDoor = { ref: '12/30', pts: [[4000, 3000], [6500, 1500]] };
  const joinedPiece = { ref: '', pts: [[1500, -1000], [1600, -1100]] };
  const keep = ad.ownRunways({ rw: [own, nextDoor, joinedPiece] }, ['13/31']);
  assert.ok(keep.has(own) && keep.has(joinedPiece));
  assert.ok(!keep.has(nextDoor));
});

// v280 — wind limits (QRH OI.2.22): tailwind 15 kt, crosswind by RWYCC.
test('wind limits follow the QRH table', () => {
  assert.equal(ri.TAILWIND_MAX, 15);
  assert.equal(ri.tailBand(16), 'r');
  assert.equal(ri.tailBand(12), 'o');
  const dry = ri.xwLimits(6, 148);
  assert.deepEqual([dry.to, dry.ldg], [34, 40]);
  assert.equal(ri.xwBandFor(41, dry), 'r');
  assert.equal(ri.speedBand(65, 0), 'r');
});

// v293/v295 — several alternates; an old single-string save still reads.
test('alternates: old save, per destination and per flight', () => {
  localStorage.clear();
  localStorage.setItem('fc.altn', JSON.stringify({ BCN: 'LEGE' }));
  const leg = { flight: 'LY395', dep_date: '23.11', dep_year: '2026', dep: 'TLV', arr: 'BCN' };
  assert.deepEqual(al.altnsOfLeg(leg), ['LEGE']);
  assert.ok(al.addAltn(leg, 'LERS'));                 // this flight only
  assert.ok(!al.addAltn(leg, 'lege'), 'no duplicates');
  assert.deepEqual(al.altnsOfLeg(leg), ['LEGE', 'LERS']);
  assert.deepEqual(al.altnsOfLeg({ ...leg, dep_date: '30.11' }), ['LEGE'], 'another BCN flight has the destination’s only');
  al.moveAltn(leg, 'LERS', 'dest');
  assert.deepEqual(al.altnsFor('BCN'), ['LEGE', 'LERS']);
  al.removeAltn(leg, 'LEGE');
  assert.deepEqual(al.altnsOfLeg(leg), ['LERS']);
});

// v295 — "changed since you last looked": a re-issued TAF with the same
// forecast isn't a change; a new group is.
test('TAF changes ignore the header, catch new groups', () => {
  localStorage.clear();
  const t1 = 'TAF LEBL 231100Z 2312/2412 35008KT 9999 FEW030 BECMG 2312/2314 VRB04KT TEMPO 2318/2324 13010KT';
  const t2 = 'TAF LEBL 231700Z 2318/2418 35008KT 9999 FEW030 BECMG 2312/2314 VRB04KT TEMPO 2318/2324 13010KT';
  const t3 = t2 + ' PROB30 TEMPO 2406/2412 RA SHRA FEW020TCU';
  assert.equal(seen.changes('LEBL', t1, []), null, 'first look is just remembered');
  assert.equal(seen.changes('LEBL', t2, []), null, 'same forecast, new issue time');
  const c = seen.changes('LEBL', t3, [{ id: 'A1', line: 'RWY 02/20 closed' }]);
  assert.deepEqual(c.taf, ['PROB30 TEMPO 2406/2412 RA SHRA FEW020TCU']);
  assert.equal(c.notams.length, 1);
  seen.gotIt('LEBL', t3, [{ id: 'A1' }]);
  assert.equal(seen.changes('LEBL', t3, [{ id: 'A1' }]), null);
});

// v295 — CPDLC: every FIR / sector along TLV–BCN, in order.
test('FIRs along TLV–BCN in order', () => {
  const route = ri.routePoints(LLBG, LEBL);
  const ids = cp.firsAlong(route.pts).map(s => s.id).filter(Boolean);
  const order = ['LCCC', 'LGGG', 'LECB'].map(id => ids.indexOf(id));
  assert.ok(order.every(i => i >= 0), `got ${ids.join(' ')}`);
  assert.ok(order[0] < order[1] && order[1] < order[2]);
  assert.equal(cp.cpdlcOf('LECB').code, 'LECB');
  assert.equal(cp.cpdlcOf('LGGG').on, false);
});

// v292 — restoring a backup filled nothing on flights the calendar had
// already added: roles, crew names, notes and ticks must come across.
test('backup merge fills flights already on the iPad', async () => {
  localStorage.clear();
  const st = await import(M + 'storage.js');
  const base = { flight: 'ELY395', dep: 'TLV', arr: 'BCN', dep_date: '23.11', dep_year: '2026', dep_time: '10:00' };
  st.setLegs([{ ...base, flight: 'LY395', dataCard: { to_role: 'PF', ldg_role: 'PM', cpt: 'TEST CAPTAIN' }, notes: { a: 'note' }, ticks: { a: 1 } }]);
  st.flush();
  const backup = localStorage.getItem('fc.state');
  st.setLegs([{ ...base, dataCard: { cpt: 'ALREADY HERE' }, notes: {}, ticks: {} }]);
  st.flush();
  const added = st.mergeStateFrom(backup);
  const leg = st.getLegs()[0];
  assert.equal(added.filled, 1);
  assert.equal(st.getLegs().length, 1, 'LY395 and ELY395 are one flight');
  assert.equal(leg.dataCard.to_role, 'PF');
  assert.equal(leg.dataCard.cpt, 'ALREADY HERE', 'never overwrites');
  assert.equal(leg.notes.a, 'note');
  assert.equal(leg.ticks.a, 1);
});

// v300 — preset PAs emptied once (Welcome kept); an edited preset and the
// pilot's own PA are never touched.
test('preset PAs trimmed, the pilot’s own kept', async () => {
  const st = await import(M + 'storage.js?trim');
  localStorage.clear();
  const presets = st.PRESET_SPEECHES.map(p => ({ ...p }));
  presets.find(p => p.id === 'sp-ditching').bodyEn += ' MY OWN EDIT';
  presets.push({ id: 'sp-mine', name: 'My own PA', bodyEn: 'Hello from me', bodyHe: '' });
  localStorage.setItem('fc.state', JSON.stringify({ v: 999, speeches: presets }));
  const s2 = await import(M + 'storage.js?trim2');
  const got = Object.fromEntries(s2.getSpeeches().map(x => [x.id, x]));
  assert.ok(got['sp-welcome'].bodyEn.length > 50, 'Welcome kept');
  assert.equal(got['sp-emergency'].bodyEn, '', 'untouched preset emptied');
  assert.equal(got['sp-emergency'].name, 'Emergency', 'tab kept');
  assert.match(got['sp-ditching'].bodyEn, /MY OWN EDIT/, 'edited preset kept');
  assert.equal(got['sp-mine'].bodyEn, 'Hello from me', 'own PA kept');
});

// v305 — high-terrain grid: never below the real summit + the MORA margin.
// The first build read Mont Blanc ~2,000 ft low (coarse tiles shave peaks).
test('grid MSA covers the known summits', async () => {
  const { readFileSync } = await import('node:fs');
  const d = JSON.parse(readFileSync(new URL('../flight-card-pwa/data/msadb.json', import.meta.url)));
  const msa = (lat, lon) => d.cells[`${Math.floor(lat)},${Math.floor(lon)}`] * 100;
  const peaks = [['Mont Blanc', 45.8326, 6.8652, 15774], ['Elbrus', 43.3499, 42.4453, 18510],
                 ['Damavand', 35.9555, 52.1100, 18406], ['Ararat', 39.7019, 44.2983, 16854], ['Everest', 27.9881, 86.9250, 29032]];
  for (const [name, lat, lon, ft] of peaks) {
    // MORA: highest terrain + 2,000 ft (above 5,000 ft). Allow 100 ft for rounding of the summit figure.
    assert.ok(msa(lat, lon) >= ft + 2000 - 100, `${name}: grid ${msa(lat, lon)} ft, summit ${ft} ft`);
  }
});

// v322 — the pilot picks the bottom bar's buttons: Brief always stays, 7 at
// most, nothing twice, a bad save still gives a working bar.
test('bottom bar: own buttons, Brief kept, 7 at most', async () => {
  localStorage.clear();
  const tb = await import(M + 'tabbar.js');
  assert.deepEqual(tb.get(), tb.DEFAULT);
  assert.ok(!tb.toggle('brief'), 'Brief can’t be taken off');
  assert.ok(tb.toggle('pa'));
  assert.ok(!tb.get().includes('pa'));
  assert.ok(tb.toggle('logbook') && tb.toggle('settings'));
  assert.equal(tb.get().length, 7);
  assert.ok(!tb.toggle('pay'), 'full at 7');
  tb.moveTo('logbook', 0);
  assert.equal(tb.get()[0], 'logbook');
  localStorage.setItem('fc.tabbar', JSON.stringify(['notes', 'nonsense', 'notes', 'pa']));
  assert.deepEqual(tb.get(), ['brief', 'notes', 'pa']);
  tb.reset();
  assert.ok(tb.isDefault());
});

// v326 — off the bar, a button is in ••• or hidden; Settings never hidden;
// back on the bar and off again, it's in ••• (not still hidden).
test('bottom bar: hide from the ••• menu', async () => {
  localStorage.clear();
  const tb = await import(M + 'tabbar.js?hide');
  assert.ok(tb.toggle('pa'));
  assert.equal(tb.where('pa'), 'menu');
  tb.setHidden('pa', true);
  assert.equal(tb.where('pa'), 'hidden');
  assert.ok(!tb.setHidden('settings', true), 'Settings stays reachable');
  tb.set([...tb.get(), 'pa']);
  assert.equal(tb.where('pa'), 'bar');
  tb.toggle('pa');
  assert.equal(tb.where('pa'), 'menu');
  tb.setHidden('pay', true);
  assert.ok(!tb.isDefault());
  tb.reset();
  assert.ok(tb.isDefault() && tb.where('pay') === 'menu');
});

// v330 — Apps panel: only an app's own link or a web page (never a script
// link), a Shortcut by name, no duplicates.
test('apps launcher: safe links, shortcuts, no duplicates', async () => {
  localStorage.clear();
  const la = await import(M + 'launcher.js');
  assert.equal(la.cleanUrl('javascript:alert(1)'), '');
  assert.equal(la.cleanUrl(' data:text/html,x'), '');
  assert.equal(la.cleanUrl('foreflightmobile://'), 'foreflightmobile://');
  assert.equal(la.cleanUrl('windy.com'), 'https://windy.com');
  assert.ok(la.add(la.PRESETS.find(p => p.name === 'ForeFlight')));
  assert.ok(!la.add({ name: 'foreflight', kind: 'url', value: 'foreflightmobile://' }), 'same name twice');
  assert.ok(!la.add({ name: 'Bad', kind: 'url', value: 'javascript:void 0' }));
  const nav = la.add({ name: 'Navigraph Charts', kind: 'shortcut', value: 'Navigraph Charts' });
  assert.equal(la.linkOf(nav), 'shortcuts://run-shortcut?name=Navigraph%20Charts');
  la.moveTo(nav.id, 0);
  assert.deepEqual(la.list().map(a => a.name), ['Navigraph Charts', 'ForeFlight']);
  la.remove(nav.id);
  assert.equal(la.list().length, 1);
});

// v331 — the Brief / In-flight buttons: one app opens directly; two go
// through one Shortcut (Split Screen Apps); removed apps drop out.
test('apps launcher: Brief and In-flight buttons', async () => {
  localStorage.clear();
  const la = await import(M + 'launcher.js?groups');
  const ff = la.add(la.PRESETS.find(p => p.name === 'ForeFlight'));
  const nav = la.add({ name: 'Navigraph Charts', kind: 'shortcut', value: 'Navigraph Charts' });
  const fd = la.add({ name: 'FliteDeck Pro', kind: 'shortcut', value: 'FliteDeck Pro' });
  assert.equal(la.groupLaunch('brief'), null);
  la.toggleInGroup('air', fd.id);
  assert.equal(la.groupLaunch('air').link, 'shortcuts://run-shortcut?name=FliteDeck%20Pro');
  la.toggleInGroup('brief', ff.id); la.toggleInGroup('brief', nav.id);
  const b = la.groupLaunch('brief');
  assert.equal(b.link, 'shortcuts://run-shortcut?name=Flight%20Card%20Brief');
  assert.deepEqual(b.apps.map(a => a.name), ['ForeFlight', 'Navigraph Charts']);
  la.setGroupShortcut('brief', 'My brief');
  assert.match(la.groupLaunch('brief').link, /name=My%20brief$/);
  la.remove(nav.id);
  assert.ok(la.groupLaunch('brief').single, 'one app left: opens directly');
});

// v336 — app icons by link or name; "one after another" needs no Shortcut;
// a single app can sit on the bottom bar and drops off when removed.
test('apps: icons, one-after-another, an app on the bar', async () => {
  localStorage.clear();
  const la = await import(M + 'launcher.js?v336');
  const tb = await import(M + 'tabbar.js?v336');
  const ff = la.add({ name: 'My ForeFlight', kind: 'url', value: 'foreflightmobile://' });
  const sp = la.add({ name: 'Turbulence', kind: 'url', value: 'skypath://' });
  assert.equal(la.iconOf(ff), './icons/apps/foreflight.png');
  assert.equal(la.iconOf(sp), './icons/apps/skypath.png');
  assert.equal(la.iconOf({ name: 'Weather', value: 'https://windy.com' }), '');
  la.toggleInGroup('brief', ff.id); la.toggleInGroup('brief', sp.id);
  la.setGroupMode('brief', 'seq');
  const g = la.groupLaunch('brief');
  assert.ok(g.seq && g.link === 'foreflightmobile://', 'opens the first one directly');
  tb.setExtra([{ id: 'app:' + sp.id, label: 'Turbulence', appId: sp.id }]);
  assert.ok(tb.toggle('app:' + sp.id));
  assert.ok(tb.get().includes('app:' + sp.id));
  assert.equal(tb.where('app:' + sp.id), 'bar');
  assert.ok(!tb.setHidden('app:' + sp.id, true), 'apps are never "hidden"');
  tb.setExtra([]);                       // the app was removed from Apps
  assert.ok(!tb.get().includes('app:' + sp.id));
});

// v337 — no second tile with the same link; the two FliteDeck links are one
// app; a dragged order is kept.
test('apps: duplicates flagged, drag order saved', async () => {
  localStorage.clear();
  const la = await import(M + 'launcher.js?v337');
  const a = la.add({ name: 'FliteDeck Pro', kind: 'url', value: 'flitedeck.jeppesen://' });
  assert.ok(!la.add({ name: 'FD again', kind: 'url', value: 'flitedeck.jeppesen://' }), 'same link refused');
  const b = la.add({ name: 'FliteDeck Pro X', kind: 'url', value: 'flitedeckx.jeppesen://' });
  assert.equal(la.duplicateOf(b)?.id, a.id, 'flitedeckx opens the same app');
  assert.equal(la.duplicateOf(a), null);
  const c = la.add({ name: 'SkyPath', kind: 'url', value: 'skypath://' });
  la.setOrder([c.id, a.id, b.id]);
  assert.deepEqual(la.list().map(x => x.name), ['SkyPath', 'FliteDeck Pro', 'FliteDeck Pro X']);
});

// v343 — "Updated …" on notes: my notes and the personal airport note are
// dated when edited (not when re-saved unchanged); the social note takes the
// feed's Apple Notes dates.
test('notes carry their updated date', async () => {
  localStorage.clear();
  const st = await import(M + 'storage.js?v343');
  const n = st.addMyNote('LVP');
  st.setMyNoteHtml(n.id, 'RVR 75 m');
  const t1 = st.getMyNote(n.id).updatedAt;
  assert.ok(t1 > 0);
  st.getMyNote(n.id).updatedAt = 1;            // pretend it was long ago
  st.setMyNoteHtml(n.id, 'RVR 75 m');          // same text: no new date
  assert.equal(st.getMyNote(n.id).updatedAt, 1);
  st.setAirportNote('LLBG', 'Stand 5');
  assert.ok(st.airportNoteAt('llbg') > 0);
  st.setAirportNote('LLBG', '');
  assert.equal(st.airportNoteAt('LLBG'), 0);
  st.setAirportSocialDates({ AMS: '2026-11-13T10:03:10.000Z', BAD: 'x' });
  assert.equal(st.airportSocialAt('AMS'), Date.parse('2026-11-13T10:03:10.000Z'));
  assert.equal(st.airportSocialAt('BAD'), 0);
});

// v345 — "Update all" runs the pilot's Shortcut by name; only an iCloud
// Shortcuts link is kept (to install it), never anything else.
test('apps: Update all shortcut', async () => {
  localStorage.clear();
  const la = await import(M + 'launcher.js?v345');
  assert.equal(la.updateShortcut().on, false);
  la.setUpdateShortcut({ on: true });
  assert.equal(la.updateLink(la.updateShortcut().name), 'shortcuts://run-shortcut?name=Update%20All');
  la.setUpdateShortcut({ link: 'javascript:alert(1)' });
  assert.equal(la.updateShortcut().link, '');
  la.setUpdateShortcut({ link: 'https://www.icloud.com/shortcuts/0123456789abcdef0123456789abcdef' });
  assert.ok(la.updateShortcut().link);
  la.setUpdateShortcut({ name: '' });
  assert.equal(la.updateShortcut().name, 'Update All');
});

// v346 — Update all is built in: added once (first), opens the Shortcut by
// name, carries its iCloud link to add it; removing it is respected.
test('apps: Update all is built in', async () => {
  localStorage.clear();
  const la = await import(M + 'launcher.js?v346');
  assert.ok(la.seed());
  const up = la.list()[0];
  assert.equal(up.id, 'update');
  assert.equal(la.linkOf(up), 'shortcuts://run-shortcut?name=Update%20All');
  assert.equal(la.installOf(up), la.UPDATE_INSTALL);
  assert.equal(la.iconOf(up), './icons/apps/update.svg');
  assert.ok(!la.seed(), 'only once');
  la.remove('update');
  assert.ok(!la.seed() && !la.list().some(a => a.id === 'update'), 'stays removed');
  assert.ok(la.add(la.UPDATE_APP));
  assert.equal(la.list().find(a => a.value === 'Update All').id, 'update', 'added back from the list');
});

// v348 — OPT opens through the shared "OPT" Shortcut (added from its iCloud
// link on the first tap); older OPT tiles ("Onboard Performance Tool", or the
// first share "Open App") are switched over.
test('apps: OPT through its shared Shortcut', async () => {
  localStorage.clear();
  localStorage.setItem('fc.apps', JSON.stringify([
    { id: 'x1', name: 'Onboard Performance Tool', kind: 'shortcut', value: 'Onboard Performance Tool' },
    { id: 'x2', name: 'OPT', kind: 'shortcut', value: 'Open App', icon: 'opt' },
    { id: 'x3', name: 'Lights', kind: 'shortcut', value: 'Open App' },
  ]));
  const la = await import(M + 'launcher.js?v348');
  la.seed();
  for (const id of ['x1', 'x2']) {
    const opt = la.list().find(a => a.id === id);
    assert.equal(la.linkOf(opt), 'shortcuts://run-shortcut?name=OPT');
    assert.equal(la.installOf(opt), la.OPT_INSTALL);
  }
  assert.equal(la.list().find(a => a.id === 'x3').value, 'Open App', 'another "Open App" is left alone');
});

// v349 — the App Store FliteDeck (its own link) is blue, the company's
// in-house copy (a Shortcut) purple.
test('apps: the two FliteDecks have their own colours', async () => {
  const la = await import(M + 'launcher.js?v349');
  assert.equal(la.iconOf({ name: 'FliteDeck Pro', kind: 'url', value: 'flitedeck.jeppesen://', icon: 'flitedeck' }), './icons/apps/flitedeck-blue.png');
  assert.equal(la.iconOf({ name: 'FD Pro (company)', kind: 'shortcut', value: 'FD Pro company' }), './icons/apps/flitedeck.png');
});

// v351 — What's new: the newest unseen tour shows once; a fresh install
// counts them all as seen.
test('what’s new shows once, not on a fresh install', async () => {
  localStorage.clear();
  const wn = await import(M + 'whatsnew.js?v351');
  assert.ok(wn.pending(), 'an existing user has a tour to see');
  const shown = [];
  for (let t = wn.pending(); t; t = wn.pending()) { assert.ok(!shown.includes(t.id), 'each tour once'); shown.push(t.id); wn.markSeen(t.id); }
  assert.equal(shown.length, wn.TOURS.length);
  assert.equal(wn.pending(), null, 'seen once is enough');
  localStorage.clear();
  wn.seedFresh();
  assert.equal(wn.pending(), null, 'a fresh install skips it');
  assert.ok(wn.TOURS.every(t => t.steps.length <= 3), 'quick: three steps at most');
});

// v354 — the defaults are the pilot's set: bar Brief · In flight · PA · ASU ·
// Notes · Apps; apps Update all, OPT, AvioBook, FliteDeck Pro. A list that
// already has apps only gets Update all added.
test('defaults: bottom bar and apps', async () => {
  localStorage.clear();
  const tb = await import(M + 'tabbar.js?v354');
  assert.deepEqual(tb.get(), ['brief', 'air', 'pa', 'asu', 'notes', 'ride']);
  const la = await import(M + 'launcher.js?v354');
  la.seed();
  assert.deepEqual(la.list().map(a => a.name), ['Update all', 'Onboard Performance Tool', 'AvioBook Flight', 'FliteDeck Pro']);
  localStorage.clear();
  localStorage.setItem('fc.apps', JSON.stringify([{ id: 'x', name: 'SkyPath Pro', kind: 'url', value: 'skypath://' }]));
  la.seed();
  assert.deepEqual(la.list().map(a => a.name), ['Update all', 'SkyPath Pro']);
});

// v356 — backup on an Android phone: "Backup failed: permission denied"
// (Chrome won't share .json); a backup sent on through Mail / WhatsApp
// couldn't be read on another device (BOM / .txt / picker filter).
test('backup file shares on Android as .txt, else downloads; parse tolerates a BOM', async () => {
  const sf = await import('../flight-card-pwa/modules/share-file.js');
  const shared = [];
  const nav = { userAgent: 'Mozilla/5.0 (Linux; Android 14) Chrome/130', platform: 'Linux armv8l', maxTouchPoints: 5,
    canShare: ({ files }) => true,
    share: async ({ files }) => { if (/json/.test(files[0].type)) { const e = new Error('Permission denied'); e.name = 'NotAllowedError'; throw e; } shared.push(files[0]); } };
  const saved = globalThis.navigator;
  Object.defineProperty(globalThis, 'navigator', { value: nav, configurable: true });
  try {
    assert.equal(await sf.shareFile('{"a":1}', 'flightcard-backup-2026-12-06-3legs.json'), 'shared');
    assert.equal(shared[0].name, 'flightcard-backup-2026-12-06-3legs.txt');
    assert.equal(shared[0].type, 'text/plain');
    assert.equal(await shared[0].text(), '{"a":1}', 'same content');
    // The pilot closing the sheet is not an error to report.
    nav.share = async () => { const e = new Error('x'); e.name = 'AbortError'; throw e; };
    await assert.rejects(sf.shareFile('{}', 'b.json'), { name: 'AbortError' });
  } finally { Object.defineProperty(globalThis, 'navigator', { value: saved, configurable: true }); }
  const bk = await import('../flight-card-pwa/modules/backup.js');
  const b = bk.parse('﻿  {"app":"flightcard-backup","v":1,"at":"","counts":{},"keys":{}}\n');
  assert.equal(b.app, 'flightcard-backup');
});

test('airport Info tab finds an airport opened by its IATA code (CDG → LFPG)', async () => {
  const { readFileSync } = await import('node:fs');
  const read = (f) => readFileSync(new URL('../flight-card-pwa/' + f, import.meta.url), 'utf8');
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (u) => {
    const f = String(u).replace(/^\.\//, '').replace(/\?.*$/, '');
    return { ok: true, json: async () => JSON.parse(read(f)) };
  };
  try {
    const ai = await import(M + 'apt-info.js');
    const iata = await ai.infoHtml('CDG');
    assert.match(iata, /Elevation/);
    assert.match(iata, /Clearance/);
    assert.doesNotMatch(iata, /No general information/);
    assert.equal(await ai.infoHtml('LFPG'), iata);
    assert.equal(await ai.hasInfo('CDG'), true);
  } finally { globalThis.fetch = realFetch; }
});

test('ATIS: "EXPECT ILS 26L" is not an ILS fault because of a NOT AVBL lines later', async () => {
  const { readFileSync } = await import('node:fs');
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (u) => ({ ok: true, json: async () => JSON.parse(readFileSync(new URL('../flight-card-pwa/' + String(u).replace(/^\.\//, '').replace(/\?.*$/, ''), import.meta.url), 'utf8')) });
  try {
    const ru = await import(M + 'route-ui.js');
    const atis = '0831Z\nEXPECT 1W ILS 27R AND 1W ILS 26L\nARR RWY 27R AND 26L DEP RWY 27L AND 26R SID 7A\n7B 7Z\nDE-ICING STNS IN OPERATION\nRWY STATUS LIGHTS RWY 26R PARTIALLY NOT AVBL\nWIND 230/06 KT';
    const items = [];
    await ru.colouredWx('LFPG', { atis, items });
    assert.equal(items.filter(i => i.kind === 'ILS').length, 0, JSON.stringify(items));
    const bad = [];
    await ru.colouredWx('LFPG', { atis: 'ILS RWY 26L NOT AVBL.', items: bad });
    assert.deepEqual(bad.map(i => i.key), ['ILS:26L']);
  } finally { globalThis.fetch = realFetch; }
});

test('filed route: a namesake near the great circle (STEPA by Belgrade) does not throw out the real fixes', async () => {
  const pr = await import(M + 'plan-route.js');
  const m = new Map(Object.entries({
    SUVAS: [{ lat: 32.17, lon: 33.98 }], STEPA: [{ lat: 44.53, lon: 20.28 }, { lat: 55.70, lon: 38.48 }],
    RIPLI: [{ lat: 37.28, lon: 25.36 }], BITLA: [{ lat: 40.88, lon: 21.36 }], DOBAR: [{ lat: 41.33, lon: 20.49 }, { lat: -18.54, lon: 46.50 }],
    BAXON: [{ lat: 44.42, lon: 13.46 }], GIBLO: [{ lat: 45.36, lon: 9.87 }], TINIL: [{ lat: 47.6, lon: 5.1 }],
  }));
  const A = { icao: 'LLBG', lat: 32.01, lon: 34.89 }, B = { icao: 'LFPG', lat: 49.01, lon: 2.55 };
  const r = pr.parse('LLBG SUVAS L53 STEPA/N0434F300 L53 ANIDE DCT RIPLI DCT BITLA DCT DOBAR DCT BAXON DCT GIBLO DCT TINIL TINIL9E LFPG', A, B, m);
  assert.deepEqual(r.pts.map(p => p.n), ['LLBG', 'SUVAS', 'RIPLI', 'BITLA', 'DOBAR', 'BAXON', 'GIBLO', 'TINIL', 'LFPG']);
  assert.deepEqual(r.missing, ['STEPA', 'ANIDE']);
});

// Social note said "changed" but showed nothing: a change of spacing only
// (Apple Notes adds/drops blank lines) was counted, with nothing to mark.
test('Social changes: spacing-only edits are not an update; real ones are listed', async () => {
  const mem = {};
  globalThis.localStorage ??= { getItem: k => mem[k] ?? null, setItem: (k, v) => { mem[k] = String(v); }, removeItem: k => { delete mem[k]; } };
  const sc = await import('../flight-card-pwa/modules/social-changes.js');
  localStorage.removeItem('fc.social.changes');
  assert.equal(sc.record({ LFPG: 'Gate K\nAPU ok' }, { LFPG: 'Gate K\n\nAPU ok \n' }), 0);
  assert.equal(sc.get('LFPG'), null);
  assert.equal(sc.record({ LFPG: 'Gate K\nAPU ok' }, { LFPG: 'Gate L\nAPU ok until 2200' }), 1);
  const cur = 'Gate L\nAPU ok until 2200';
  const list = sc.summary(cur, sc.diff(sc.get('LFPG').base, cur));
  assert.deepEqual(list.map(x => x.kind + (x.old ? x.old + '>' : '') + x.text), ['~K>L', '+until 2200']);
  assert.equal(list[1].before, 'Gate L APU ok');
});

// Approaches per runway (data/approaches.json): real runway ends only, known tags.
test('airport approaches: every runway is a real runway end, every tag known', async () => {
  const fs = await import('node:fs');
  const app = JSON.parse(fs.readFileSync(new URL('../flight-card-pwa/data/approaches.json', import.meta.url)));
  const info = JSON.parse(fs.readFileSync(new URL('../flight-card-pwa/data/aptinfo.json', import.meta.url)));
  const db = JSON.parse(fs.readFileSync(new URL('../flight-card-pwa/data/divdb.json', import.meta.url))).a;
  const TAG = /^(ILS (I|II|III)|ILS offset|ILS|LOC|RNP|VOR|NDB|GLS|VPT|SRA)$/;
  let n = 0;
  for (const [code, a] of Object.entries(app.a)) {
    const ends = new Set((db[code]?.[8] || []).flatMap(r => String(r[0]).split('/')));
    for (const [rwy, tags] of Object.entries(a)) {
      assert.ok(ends.has(rwy), `${code} ${rwy} is not a runway end`);
      for (const t of tags) assert.match(t, TAG, `${code} ${rwy}: ${t}`);
      n++;
    }
  }
  assert.ok(n > 80);
  assert.deepEqual(app.a.LFPG['26L'], ['ILS III', 'RNP']);
  // Not in the airport limits fold any more (pilot: diversion + ATIS pages only).
  assert.ok(!Object.values(info.a).some(e => e.app));
});

// Pilot: no CAT III on the runway in use −1, no ILS at all −1 more.
test('diversion rating: approach to the runway for the wind', () => {
  const base = { icao: 'TEST', lat: 0, lon: 0, elev: 100, cc: 'XX', country: 'X', size: 2, nav: [],
    rwy: [['09/27', 10000, 148, 90, 1], ['04/22', 9000, 148, 40, 1]] };
  const wx = (wdir) => ({ metar: { wdir, wspd: 15, visib: 10, clouds: [] } });
  const run = (app, wdir) => ri.rate({ ...base, app }, { distNm: 0, eta: Date.now(), wxEntry: wx(wdir), mode: 'browse' });
  const none = run(null, 270);
  const app = { '27': ['ILS III', 'RNP'], '09': ['ILS I'], '22': ['RNP', 'VOR'], '04': ['ILS III'] };
  const w27 = run(app, 270), w09 = run(app, 90), w22 = run(app, 220);
  assert.equal(w27.appEnd, '27'); assert.equal(w27.score, none.score);
  assert.equal(w09.appEnd, '09'); assert.ok(w09.lost.some(l => l.pts === 1 && /No CAT III on RWY 09/.test(l.what)));
  assert.equal(w22.appEnd, '22'); assert.ok(w22.lost.some(l => l.pts === 2 && /No ILS on RWY 22/.test(l.what)));
  assert.ok(w22.score <= w27.score - 2 + 0.5);
});

// Pilot: on the airport drawing, the best approach per runway ("26 CAT I");
// if the ATIS or a NOTAM says the ILS is out, the next best (RNP, VOR).
test('best approach per runway end, next best when the ILS is out', () => {
  const app = { '26': ['ILS I', 'RNP', 'VOR'], '08': ['RNP', 'VOR'], '09': ['ILS III', 'GLS'], '27': ['VOR', 'NDB'] };
  assert.deepEqual(ri.approachBest(app, '26'), { txt: 'CAT I', lv: 2, down: false });
  assert.equal(ri.approachBest(app, '09').txt, 'CAT III');
  assert.equal(ri.approachBest(app, '08').txt, 'RNP');
  assert.equal(ri.approachBest(app, '27').txt, 'VOR');
  assert.equal(ri.approachBest(app, '18'), null);
  const out = ri.ilsOutEnds(['EXPECT RNP APCH RWY 26. ILS RWY 26 NOT AVBL. RWY 08 IN USE', 'LOC 09 U/S']);
  assert.deepEqual([...out].sort(), ['09', '26']);
  assert.deepEqual(ri.approachBest(app, '26', out), { txt: 'RNP', lv: 1, down: true });
  assert.equal(ri.approachBest(app, '09', out).txt, 'GLS');
  assert.equal(ri.approachBest(app, '08', out).down, false);
  assert.equal(ri.ilsOutEnds(['ILS RWY 26 AVBL. RWY 08 CLSD']).size, 0);
  assert.deepEqual([...ri.ilsOutEnds(['RWY 27R ILS UNSERVICEABLE'])], ['27R']);
});
test('diversion rating: ILS out by NOTAM on the runway for the wind', () => {
  const ap = { icao: 'TEST', lat: 0, lon: 0, elev: 100, cc: 'XX', country: 'X', size: 2, nav: [],
    rwy: [['09/27', 10000, 148, 90, 1], ['04/22', 9000, 148, 40, 1]], app: { '27': ['ILS III', 'RNP'], '09': ['ILS III'], '04': ['ILS III'], '22': ['ILS III'] } };
  const notams = [{ text: 'ILS RWY 27 U/S', start: new Date(Date.now() - 3600e3).toISOString(), end: new Date(Date.now() + 3600e3).toISOString() }];
  const r = ri.rate(ap, { distNm: 0, eta: Date.now(), wxEntry: { metar: { wdir: 270, wspd: 15, visib: 10, clouds: [] } }, notams, mode: 'browse' });
  assert.equal(r.appEnd, '27');
  assert.ok(r.lost.some(l => l.pts === 2 && /ILS RWY 27 out \(NOTAM\) — RNP/.test(l.what)), JSON.stringify(r.lost));
  assert.ok(!r.lost.some(l => /ILS \/ LOC unserviceable/.test(l.what)));
});
test('ATIS landing runways: both of a pair, not the departure ones or the RSCD lines', async () => {
  const ru = await import(M + 'route-ui.js');
  const ids = new Set(['08L', '26R', '08R', '26L', '09L', '27R', '09R', '27L']);
  const atis = '0742Z\nEXPECT 1W ILS 27R AND 1W ILS 26L\nARR RWY 27R AND 26L DEP RWY 27L AND 26R SID 7A\n/RSCD\n27R 555 0137 Z WET WET WET\n27L 555 0152 Z WET';
  assert.deepEqual(ru.atisLandingRunways(atis, ids).sort(), ['26L', '27R']);
});
// LLBG ATIS "HLDG POINT WHISKY 2 CLSD" wasn't on the map: holding points,
// spoken names (WHISKY 2 → W2).
test('ATIS: a closed holding point spoken as WHISKY 2 is W2, marked on the map', async () => {
  const { readFileSync } = await import('node:fs');
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (u) => ({ ok: true, json: async () => JSON.parse(readFileSync(new URL('../flight-card-pwa/' + String(u).replace(/^\.\//, '').replace(/\?.*$/, ''), import.meta.url), 'utf8')) });
  try {
    const ru = await import(M + 'route-ui.js');
    const items = [];
    const r = await ru.colouredWx('LLBG', { atis: 'ARR RWY 21.\nHLDG POINT WHISKY 2 CLSD.\nCLEARANCE DELIVERY IS OPERATING ON 121 DECIMAL 950.', items });
    assert.deepEqual(items.map(i => [i.key, i.label]), [['HP:W2', 'Holding point W2 closed']]);
    assert.equal((r.atis.match(/data-atis-ref="HP:W2"/g) || []).length, 2);
    const t = [];
    await ru.colouredWx('LLBG', { atis: 'TWY ALPHA AND B3 CLSD.', items: t });
    assert.deepEqual(t.map(i => i.key), ['TWY:A', 'TWY:B3']);
  } finally { globalThis.fetch = realFetch; }
});
// Logbook search offered aircraft "B3": a roster placeholder taken as a tail.
test('roster: a placeholder like B3 is not a tail; three letters are 4X-', async () => {
  const ro = await import(M + 'roster.js');
  assert.equal(ro.badTail('B3'), true);
  assert.equal(ro.badTail('EKK'), false);
  assert.equal(ro.badTail('4X-EKK'), false);
  const r = ro.parseRoster('Slip details (UTC):\n1) 0340 B3 ZRH-TLV [31.10 08:00 - 31.10 11:45 , 03:45 Hrs]\n2) 0343 EKK TLV-ZRH [29.10 06:00 - 29.10 10:13 , 04:13 Hrs]', { anchorMs: Date.UTC(2026, 9, 29) });
  assert.deepEqual(r.flights.map(f => f.tail), ['', '4X-EKK']);
});
// Pay check: the agreement's payments in pay hours (synthetic rule values —
// the real rules file never goes in the repo).
test('pay check: night quickies running, night landings, late landing, Moscow, Friday sim, questions', async () => {
  const pay = await import(M + 'pay.js');
  const rules = { app: 'flightcard-pay-rules', hourDivisor: 10, creditDays: [[0, 9999, 1]], comp: {
    nightQuickie3: { sec: 'A', h: 1 }, nightLandings: { sec: 'B', h: 2, from: '03:01', to: '07:59', fromNo: 3 },
    lateLanding: { sec: 'C', h: 0.5 }, moscow: { sec: 'D', h: 3, airports: ['SVO'] }, simFridayEve: { sec: 'E', h: 4 },
    twoWeekends: { sec: 'F', h: 5 }, other: { title: 'Other', h: null, manual: true } } };
  const L = (flight, dep, arr, dd, dt, ad, at, extra = {}) => ({ flight, dep, arr, dep_date: dd, dep_time: dt, arr_date: ad, arr_time: at, dep_year: '2026', arr_year: '2026', dataCard: {}, ...extra });
  const legs = [];
  for (const d of [3, 4, 5]) {
    const a = String(d).padStart(2, '0'), b = String(d + 1).padStart(2, '0');
    legs.push(L('541', 'TLV', 'ATH', `${a}.11`, '23:00', `${b}.11`, '00:30'));
    legs.push(L('542', 'ATH', 'TLV', `${b}.11`, '02:30', `${b}.11`, '04:30', d === 5 ? { dataCard: { off_block: '02:30', on_block: '05:30' } } : {}));
  }
  legs.push(L('605', 'TLV', 'SVO', '20.11', '08:00', '20.11', '12:00'), L('606', 'SVO', 'TLV', '20.11', '13:00', '20.11', '17:00'));
  const duties = [{ kind: 'sim', allDay: false, code: 'SIM', start: Date.UTC(2026, 10, 13, 6), end: Date.UTC(2026, 10, 13, 10) }];
  const run = (answers = {}, manual = []) => pay.monthReport({ legs, duties, rules, card: { base: 1000 }, year: 2026, month: 11, now: Date.UTC(2026, 11, 1), answers, manual }).extra;
  const x = run();
  const by = (id) => x.items.filter(i => i.id === id);
  assert.equal(by('nightQuickie3').length, 1);
  assert.equal(by('nightLandings').length, 1);
  assert.equal(by('lateLanding')[0].h, 0.5);
  assert.equal(by('moscow').length, 1);
  assert.equal(by('simFridayEve').length, 1);
  assert.equal(x.hourly, 100);
  assert.equal(x.hours, 1 + 2 + 0.5 + 3 + 4);
  assert.equal(x.open, 0);   // no flight in a Shabbat window (Fri 20:00 – Sat 16:00): nothing asked
  const y = run({}, [{ id: 'other', note: 'x', h: 2, at: 1 }]);
  assert.equal(y.hours, x.hours + 2);
  assert.equal(y.amount, y.hours * 100);
});
// Pay check asked "was it in the schedule?" for every flight: the duty plan
// PDF is the published month (synthetic text here, never a real plan).
test('pay check: the duty plan is the published month; final salary with overtime', async () => {
  const dp = await import(M + 'duty-plan.js');
  const pay = await import(M + 'pay.js');
  const text = 'TLVELY/CREW/1 Individual duty plan for TEST, PILOT NetLine/Crew(ELY) printed by E1 21May26 15:20 Page 1 Period: 01Jun26 - 30Jun26 Local times '
    + 'date H duty R dep arr AC info '
    + 'Mon01 PICKUP TLV 0450 0500 DH/LY 337 TLV 0650 !1105 AMS LY 338 AMS !1215 1800 TLV B737 [FT 04:45] [TAB 11:10] '
    + 'Tue02 DUMMY R TLV Wed03 X Thu04 Fri05 PICKUP TLV 0450 0500 LY 573 TLV 0630 0920 OTP B737 LY 574 OTP 1025 1305 TLV B737 [FT 05:30] '
    + 'Sat06 VAC_FLD R TLV [TAB 11:00] '
    + 'Flight time 10:15 Vacation 0:00 Sickness 0:00 Sum (net) 10:15 Fict. flight time 6:45 Sum 17:00 Off days 0';
  const t = dp.planTotals(text);
  assert.equal(t.creditH, 17); assert.equal(t.fictH, 6.75); assert.deepEqual(t.printed, [2026, 5, 21, 15, 20]);
  const rules = { app: 'flightcard-pay-rules', hourDivisor: 10, overtime: { fromH: 5, factor: 1.5 }, credit: { vacationDayH: 6.75 },
    creditDays: [[0, 9999, 3]], freeDay: { countCodes: ['DUMMY'], countKinds: ['vacation'] }, comp: { unplannedDay: { sec: 'X', h: 2 } } };
  const plan = pay.planFromDutyPlan({ parsed: dp.parseDutyPlan(text), totals: t, rules, card: {} });
  assert.equal(plan.year, 2026); assert.equal(plan.month, 6);
  assert.ok(plan.free.includes('2026-06-02') && plan.free.includes('2026-06-04') && !plan.free.includes('2026-06-05'));
  assert.equal(plan.legs.filter(l => l.leg.dh).length, 1);
  // Flown: the plan, plus a flight on the 4th (free in the plan).
  const L = (flight, dep, arr, dd, dt, at) => ({ flight, dep, arr, dep_date: dd, dep_time: dt, arr_date: dd, arr_time: at, dep_year: '2026', arr_year: '2026', dataCard: { off_block: dt, on_block: at } });
  const legs = [L('337', 'TLV', 'AMS', '01.06', '03:50', '08:05'), L('338', 'AMS', 'TLV', '01.06', '09:15', '15:00'),
    L('573', 'TLV', 'OTP', '05.06', '03:30', '06:20'), L('574', 'OTP', 'TLV', '05.06', '07:25', '10:05'), L('315', 'TLV', 'LCA', '04.06', '06:00', '07:00')];
  const x = pay.monthReport({ legs, duties: [], rules, card: { base: 100 }, year: 2026, month: 6, plan, now: Date.UTC(2026, 6, 1) }).extra;
  assert.deepEqual(x.items.filter(i => i.id === 'unplannedDay').map(i => i.day), ['2026-06-04']);
  assert.equal(x.open, 0);                       // nothing asked: the plan settles it
  // Credit: every leg's scheduled block, the deadhead leg included.
  const block = (4 * 60 + 15 + 5 * 60 + 45 + 2 * 60 + 50 + 2 * 60 + 40 + 60) / 60;
  assert.ok(Math.abs(x.credit.creditH - block) < 1e-9);
  assert.ok(Math.abs(x.overtime.overH - (block - 5)) < 1e-9);
  assert.ok(Math.abs(x.salary - (100 + 10 * (2 + (block - 5) * 1.5))) < 0.01);
});
// Logbook search froze the iPad: every row carried its hidden detail panel
// (a world map each). The panels are built on opening; the search waits for
// a pause in typing.
test('logbook: detail panels are built on opening, not for every row', async () => {
  const { readFileSync } = await import('node:fs');
  const src = readFileSync(new URL('../flight-card-pwa/app.js', import.meta.url), 'utf8');
  const list = src.slice(src.indexOf('function renderLogbookList('), src.indexOf('function lbFillDetail('));
  assert.ok(list.length > 100);
  assert.doesNotMatch(list, /lbRouteMap\(|lbCrewHtml\(|lbTimelineHtml\(/);
  assert.match(src, /lbSearchTimer = setTimeout\(lbApplySearch/);
});

// Checked against "מה מגיע לי": credit by scheduled block, a duty at least
// 5 h, day credits by code, late landing past a grace hour in started hours.
test('pay check: credit by code and minimum duty; late landing grace', async () => {
  const pay = await import(M + 'pay.js');
  const rules = { app: 'flightcard-pay-rules', hourDivisor: 10, overtime: { fromH: 0, factor: 1 },
    credit: { from: 'scheduled', minFdpH: 5, days: [{ prefixes: ['DUM'], h: 0 }, { prefixes: ['SBY_S'], h: 4.25 }, { prefixes: ['SIM'], h: 3.75 }, { prefixes: ['VAC'], h: 2.5, balance: true }],
      vacationBalance: { perDay: 1.25, fullDays: 20 } },
    comp: { lateLanding: { sec: 'L', h: 0.5, graceMin: 60, stepMin: 60 } } };
  const L = (flight, dep, arr, dd, dt, at, ob, ib) => ({ flight, dep, arr, dep_date: dd, dep_time: dt, arr_date: dd, arr_time: at, dep_year: '2026', arr_year: '2026', dataCard: ob ? { off_block: ob, on_block: ib } : {} });
  const legs = [L('315', 'TLV', 'LCA', '02.06', '06:00', '07:00', '06:00', '07:00'), L('316', 'LCA', 'TLV', '02.06', '08:00', '09:00', '08:00', '11:10')];
  const day = (k, code, kind) => ({ kind, code, allDay: true, start: Date.UTC(2026, 5, k), end: Date.UTC(2026, 5, k + 1) });
  const duties = [day(3, 'SBY_S', 'standby'), day(4, 'DUMMY', 'standby'), day(5, 'VAC_FLD', 'vacation'), day(6, 'VAC_FLD', 'vacation'),
    { kind: 'sim', code: 'SIM', allDay: false, start: Date.UTC(2026, 5, 8, 6), end: Date.UTC(2026, 5, 8, 10) }];
  const x = pay.monthReport({ legs, duties, rules, card: { base: 100 }, year: 2026, month: 6, now: Date.UTC(2026, 6, 1) }).extra;
  // 2 h scheduled → 5 h; SBY_S 4.25; DUMMY 0; two vacation days 2 × (2.5 + 1.25); SIM 3.75.
  assert.ok(Math.abs(x.credit.creditH - (5 + 4.25 + 7.5 + 3.75)) < 1e-9, String(x.credit.creditH));
  // Landed 2:10 late: past the first hour, two started hours → 1 h.
  assert.deepEqual(x.items.filter(i => i.id === 'lateLanding').map(i => i.h), [1]);
});

// Crew portal pay details (synthetic layout): columns by position, totals,
// legs; then per diem, the stay ratio and the company comparison.
test('pay details PDF: days, legs, totals; per diem and company vs check', async () => {
  const cpd = await import(M + 'crew-pay-details.js');
  const pay = await import(M + 'pay.js');
  const I = (s, x, y) => ({ s, x, y, w: 10 });
  const row = (y, cells) => cells.map(([s, x]) => I(s, x, y));
  const items = [
    I('Rainmaker – CrewPayDetails', 10, 10), I('Period: 202606', 10, 20), I('Status: Closed', 200, 20),
    ...row(40, [['Day', 10], ['Src', 40], ['Details', 80], ['Credit', 160], ['FLT', 200], ['COM', 240], ['S/C', 280], ['ABR', 320], ['PDFT', 360], ['NHTL', 400]]),
    ...row(50, [['2', 10], ['P', 40], ['TLV-LCA', 80], ['5:00', 160], ['2:00', 200], ['2:30', 240]]),
    ...row(55, [['Details', 80], ['Flt', 110], ['ORG', 140], ['DST', 170], ['STD', 200], ['STA', 230], ['ATD', 260], ['ATA', 290]]),
    ...row(60, [['LEG', 80], ['315', 110], ['TLV', 140], ['LCA', 170], ['06:00', 200], ['07:00', 230], ['06:00', 260], ['07:00', 290]]),
    ...row(70, [['3', 10], ['P', 40], ['SBY_S', 80], ['4:15', 160]]),
    ...row(90, [['9:15', 160], ['2:00', 200], ['2:30', 240], ['0:00', 280], ['30:00', 320], ['2:00', 360]]),
  ];
  const x = cpd.parsePayDetails([{ items }]);
  assert.equal(x.year, 2026); assert.equal(x.month, 6); assert.ok(x.closed);
  assert.equal(x.days['2026-06-02'].legs[0].dep, 'TLV');
  assert.equal(x.totals.Credit, 9 * 60 + 15);
  const rules = { app: 'flightcard-pay-rules', hourDivisor: 10, overtime: { fromH: 0, factor: 1 },
    comp: { twoRoundTrips: { sec: 'x', h: 2.5 } },
    perDiem: { rates: [{ from: '2026-04-01', stay: { CP: 10 }, flight: 20 }], centPerStayHour: 0.01 },
    stayRatio: { maxRatio: 3, lowFlightH: 70, lowMaxStayH: 210 } };
  const L = (flight, dep, arr, dd, dt, ad, at) => ({ flight, dep, arr, dep_date: dd, dep_time: dt, arr_date: ad, arr_time: at, dep_year: '2026', arr_year: '2026' });
  const legs = [L('1', 'TLV', 'AMS', '10.06', '06:00', '10.06', '10:00'), L('2', 'AMS', 'TLV', '11.06', '06:00', '11.06', '10:00')];
  const own = pay.monthReport({ legs, duties: [], rules, card: { base: 100 }, year: 2026, month: 6, now: Date.UTC(2026, 6, 1) }).extra;
  // Away 28 h (06:00 to 10:00 next day), 8 h flying: 280 + 160 − 0.28.
  assert.ok(Math.abs(own.perDiem.usd - 439.72) < 1e-9, String(own.perDiem.usd));
  assert.ok(!own.stayRatio.over);                    // under 70 h flying: up to 210 h away
  const withPdf = pay.monthReport({ legs, duties: [], rules, card: { base: 100 }, year: 2026, month: 6, now: Date.UTC(2026, 6, 1), exec: x }).extra;
  assert.ok(withPdf.perDiem.fromPdf);
  assert.ok(Math.abs(withPdf.perDiem.usd - (300 + 40 - 0.3)) < 1e-9, String(withPdf.perDiem.usd));
  assert.equal(withPdf.company.creditH, 9.25);
  assert.ok(withPdf.company.diffs.some(d => d.day === '2026-06-02' && d.theirs === 2.5));
});

// Google Calendar directly: an API event reads like an iCal one (UTC stamps,
// all-day DATE values), and the sign-in answer is only kept with our state.
test('google calendar: API events as iCal events; sign-in answer checked', async () => {
  const mem = () => { const m = new Map(); return { getItem: k => m.has(k) ? m.get(k) : null, setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k) }; };
  globalThis.sessionStorage = globalThis.sessionStorage || mem();
  if (!globalThis.localStorage) globalThis.localStorage = mem();
  const g = await import(M + 'gcal-api.js');
  const e = g.toIcalEvent({ id: 'x', iCalUID: 'u1@google.com', summary: 'SBY_S', description: 'd', updated: '2026-06-01T10:00:00.000Z',
    start: { dateTime: '2026-06-03T08:00:00+03:00' }, end: { dateTime: '2026-06-03T20:00:00+03:00' } });
  assert.equal(e.uid, 'u1@google.com'); assert.equal(e.dtstart, '20260603T050000Z'); assert.equal(e.lastModified, '20260601T100000Z');
  const d = g.toIcalEvent({ id: 'y', summary: 'VAC', start: { date: '2026-06-05' }, end: { date: '2026-06-06' } });
  assert.equal(d.dtstart, '20260605'); assert.ok(d.dtstartIsDate);
  const hist = { replaceState() {} };
  assert.equal(g.readRedirect({ hash: '', pathname: '/', search: '' }, hist), null);
  sessionStorage.setItem('fc.gcal.state', 'abc');
  assert.ok(g.readRedirect({ hash: '#state=zzz&access_token=t&expires_in=3600', pathname: '/', search: '' }, hist).error);
  assert.equal(g.token(), null);
  sessionStorage.setItem('fc.gcal.state', 'abc');
  assert.ok(g.readRedirect({ hash: '#state=abc&access_token=tok1&expires_in=3600', pathname: '/', search: '' }, hist).ok);
  assert.equal(g.token(), 'tok1');
  assert.equal(g.redirectUri({ origin: 'https://brook46.github.io', pathname: '/b737-asu-pwa/flight-card-beta/index.html' }), 'https://brook46.github.io/b737-asu-pwa/flight-card-beta/');
});

// Duty timeline: Today keeps the limit label and folds a crowded first
// departure into the report label; Month runs to the month's end at least,
// marks today, and Earlier starts on the 1st of a month back.
test('duty timeline: today labels and month rows', async () => {
  const dl = await import(M + 'duty-line.js');
  const H = 3600000, t0 = Date.UTC(2026, 11, 16, 10);
  const leg = (dep, arr, s, e) => ({ leg: { flight: '1', dep, arr, dep_date: '16.12', dep_year: '2026' }, start: t0 + s * H, end: t0 + e * H, flown: false });
  const fdp = { report: t0, release: t0 + 4.5 * H, legs: [leg('TLV', 'LCA', 1, 2), leg('LCA', 'TLV', 3, 4)] };
  const html = dl.todayHtml({ fdp, lim: { limit: t0 + 13 * H }, spare: 9, now: t0 + 0.5 * H });
  assert.match(html, /Report <b>10:00<\/b>/);
  assert.match(html, /Limit <b>23:00<\/b>/);
  assert.match(html, /9:00 spare/);                                  // the pill
  assert.match(html, /dl-spare[^>]*><em>9:00 spare/);                 // the zone: last on-blocks → limit
  assert.match(html, /<b>Today<\/b>/);
  const m = dl.monthHtml({ fdps: [fdp], now: t0 });
  assert.equal((m.match(/class="dl-row/g) || []).length, 31);          // 1 → 31 Dec
  assert.match(m, new RegExp(`dl-row is-today[^"]*" data-dl-duty="${t0}"`));   // a row opens its duty in Day
  // One list from the first month with a duty: a duty in October makes the
  // list start on 1 Oct, still reaching to 31 Dec.
  const oct = { report: Date.UTC(2026, 9, 5, 6), release: Date.UTC(2026, 9, 5, 12), legs: [leg('TLV', 'ATH', -1704, -1702)] };
  const all = dl.monthHtml({ fdps: [oct, fdp], now: t0 });
  assert.match(all, /October 2026[\s\S]*November 2026[\s\S]*December 2026/);
  assert.equal((all.match(/class="dl-row/g) || []).length, 31 + 30 + 31);
  assert.doesNotMatch(all, /data-dl-back/);
  // Day: a page per duty.
  const deck = dl.dayDeckHtml({ items: [{ fdp: oct, lim: { limit: oct.report + 13 * H } }, { fdp, lim: { limit: t0 + 13 * H } }], now: t0 });
  assert.equal((deck.match(/data-dl-card=/g) || []).length, 2);
  const strip = dl.stripHtml({ fdp, lim: { limit: t0 + 13 * H }, now: t0 + 0.5 * H });
  assert.match(strip, /Report <b>10:00<\/b>/); assert.match(strip, /dls-now/); assert.match(strip, /23:00/);
  assert.match(dl.stripHtml({ fdp, near: false, next: fdp }), /Next duty <b>Wed 16 Dec<\/b> · TLV–LCA–TLV/);
});

// Access-request push: the worker's Web Push encryption decrypts the way a
// phone does (RFC 8291), and its VAPID token verifies with its public key.
test('access push: aes128gcm payload decrypts, VAPID JWT verifies', async () => {
  const a = await import('../flight-card-pwa/cloudflare-worker/access.js');
  const S = crypto.subtle, te = new TextEncoder();
  const ua = await S.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const uaPub = new Uint8Array(await S.exportKey('raw', ua.publicKey));
  const auth = crypto.getRandomValues(new Uint8Array(16));
  const sub = { endpoint: 'https://web.push.apple.com/x', keys: { p256dh: a.b64u(uaPub), auth: a.b64u(auth) } };
  const msg = JSON.stringify({ title: 'Google Calendar access', body: 'Dana asked' });
  const body = await a.encryptPayload(sub, msg);
  // Receiver side.
  const salt = body.slice(0, 16), idlen = body[20], asPub = body.slice(21, 21 + idlen), ct = body.slice(21 + idlen);
  const hm = async (k, d) => new Uint8Array(await S.sign('HMAC', await S.importKey('raw', k, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']), d));
  const cat = (...x) => { const o = new Uint8Array(x.reduce((s, y) => s + y.length, 0)); let i = 0; for (const y of x) { o.set(y, i); i += y.length; } return o; };
  const asKey = await S.importKey('raw', asPub, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const shared = new Uint8Array(await S.deriveBits({ name: 'ECDH', public: asKey }, ua.privateKey, 256));
  const ikm = await hm(await hm(auth, shared), cat(te.encode('WebPush: info\0'), uaPub, asPub, new Uint8Array([1])));
  const prk = await hm(salt, ikm);
  const cek = (await hm(prk, cat(te.encode('Content-Encoding: aes128gcm\0'), new Uint8Array([1])))).slice(0, 16);
  const nonce = (await hm(prk, cat(te.encode('Content-Encoding: nonce\0'), new Uint8Array([1])))).slice(0, 12);
  const pt = new Uint8Array(await S.decrypt({ name: 'AES-GCM', iv: nonce }, await S.importKey('raw', cek, 'AES-GCM', false, ['decrypt']), ct));
  assert.equal(pt[pt.length - 1], 2);
  assert.equal(new TextDecoder().decode(pt.slice(0, -1)), msg);
  // VAPID.
  const kp = await S.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const v = { priv: await S.exportKey('jwk', kp.privateKey), pub: a.b64u(await S.exportKey('raw', kp.publicKey)) };
  const h = await a.vapidAuth(sub.endpoint, v);
  const [, jwt, k] = /^vapid t=([^,]+), k=(.+)$/.exec(h);
  assert.equal(k, v.pub);
  const [hd, cl, sg] = jwt.split('.');
  assert.equal(JSON.parse(new TextDecoder().decode(a.unb64u(cl))).aud, 'https://web.push.apple.com');
  const pk = await S.importKey('raw', a.unb64u(v.pub), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
  assert.ok(await S.verify({ name: 'ECDSA', hash: 'SHA-256' }, pk, a.unb64u(sg), te.encode(`${hd}.${cl}`)));
});

// Ride to the airport: the worker reads the ride page (synthetic HTML, never
// a real ride), and the app picks the driver out of its lines.
test('ride page and driver', async () => {
  const w = await import('../flight-card-pwa/cloudflare-worker/ride.js');
  assert.ok(w.rideUrl('https://webapps.appbyweb.net/VisaPass/1.0/index.php?k=ABCDEF123456'));
  assert.equal(w.rideUrl('https://evil.example/VisaPass/1.0/index.php?k=ABCDEF123456'), null);
  assert.equal(w.rideUrl('https://webapps.appbyweb.net/VisaPass/1.0/index.php?k=../x'), null);
  const html = `<div id="bTop"><div><span>נהג: ישראל ישראלי</span></div></div>
    <div id="bBottom"><div>טויוטה קורולה 11-222-33</div><a id="bBottomDrvPhone">050-0000000</a></div>
    <div id="passengerPanel"><button>×</button><h3>נוסעים בנסיעה</h3><ul><li>נוסע א</li><li>נוסע ב</li></ul><button>סגור</button></div>
    <script>window.passConfig = {"sD":{"trkID":"9","dvHS":"x","Token":"t"},"sR":{}};</script>`;
  const p = w.parsePage(html);
  assert.equal(p.active, true);
  assert.equal(p.phone, '050-0000000');
  assert.deepEqual(p.passengers, ['נוסע א', 'נוסע ב']);
  const r = await import('../flight-card-pwa/modules/ride.js');
  const d = r.driverFrom(p);
  assert.equal(d.name, 'ישראל ישראלי');
  assert.equal(d.plate, '11-222-33');
  assert.match(d.car, /טויוטה קורולה/);
  assert.equal(r.driverKey(d), 'p500000000');
  assert.ok(Math.abs(r.km({ lat: 32, lng: 34.87 }, { lat: 32.1, lng: 34.87 }) - 11.1) < 0.1);
});

// v406 — aircraft change: a tail typed by hand stays through re-syncs of the
// same roster, but when the roster changes the aircraft after it, the newer
// (roster) change wins; a later hand edit wins again.
test('tail: the last change wins', async () => {
  localStorage.clear();
  const st = await import(M + 'storage.js?v406');
  const leg = (tail) => ({ flight: '315', dep: 'TLV', arr: 'LCA', dep_date: '20.12', dep_time: '09:00',
    arr_date: '20.12', arr_time: '10:00', dep_year: '2026', arr_year: '2026', tail, dataCard: { tail } });
  st.appendLegs([leg('4X-EKA')]);
  st.setLegIndex(0);
  st.setDataField('tail', '4X-EKB');                       // typed by hand
  st.appendLegs([leg('4X-EKA')]);                          // same roster re-synced
  assert.equal(st.getLegs()[0].tail, '4X-EKB');
  st.appendLegs([leg('4X-EKC')]);                          // roster changed the aircraft
  assert.equal(st.getLegs()[0].tail, '4X-EKC');
  assert.equal(st.getCurrent().dataCard.tail, '4X-EKC');
  st.setDataField('tail', '4X-EKD');                       // hand edit again
  st.appendLegs([leg('4X-EKC')]);
  assert.equal(st.getLegs()[0].tail, '4X-EKD');
});

// v409 — Ride: the passenger panel came glued into one run ("× נוסעים
// בנסיעה לא נמצאו נוסעים להצגה סגור" as one chip); and times without a
// TomTom key take the usual traffic for the hour.
test('ride: passengers apart, usual traffic', async () => {
  const w = await import('../flight-card-pwa/cloudflare-worker/ride.js');
  const html = `<div id="passengerPanel"><label>×</label><label>נוסעים בנסיעה</label><label>דנה לוי</label><label>רון <b>כץ</b></label><label>סגור</label></div>`;
  assert.deepEqual(w.parsePage(html).passengers, ['דנה לוי', 'רון כץ']);
  const r = await import('../flight-card-pwa/modules/ride.js');
  assert.deepEqual(r.cleanPassengers(['×נוסעים בנסיעהלא נמצאו נוסעים להצגהסגור']), []);
  assert.deepEqual(r.cleanPassengers(['×נוסעים בנסיעהדנה לויסגור']), ['דנה לוי']);
  // Sunday 08:00 Israel (05:00Z in winter) is rush hour; Saturday 04:00 is free.
  const sun8 = Date.UTC(2026, 11, 20, 6, 0), sat4 = Date.UTC(2026, 11, 19, 2, 0);
  assert.ok(r.usualTraffic(sun8) > 1.6, String(r.usualTraffic(sun8)));
  assert.ok(r.usualTraffic(sat4) < 1.15);
});

// v416 — Ride: Google's route line comes as an encoded polyline.
test('ride: Google polyline decodes', async () => {
  const r = await import('../flight-card-pwa/modules/ride.js');
  assert.deepEqual(r.decodePolyline('_p~iF~ps|U_ulLnnqC_mqNvxq`@'), [[38.5, -120.2], [40.7, -120.95], [43.252, -126.453]]);
});

// v420 — the roster's pickup (Israel time) from the slip head, and the alarm.
test('pickup: read from the slip, layover default per airport', async () => {
  const { parsePickups } = await import('../flight-card-pwa/modules/calendar.js');
  const slip = 'Updated at: 21.12.26 16:12\r\nPickup (LT): 22.12 03:35 (transportation)\r\nLanding (LT):23.12 15:30\r\nPickup home (LT): 23.12 15:40\r\n';
  const p = parsePickups(slip, Date.UTC(2026, 11, 22, 1, 35));
  assert.equal(new Date(p.pickup).toISOString(), '2026-12-22T01:35:00.000Z');   // 03:35 Israel = 01:35Z
  assert.equal(p.pickup_taxi, true);
  assert.equal(new Date(p.pickup_home).toISOString(), '2026-12-23T13:40:00.000Z');
  assert.equal(p.pickup_home_taxi, false);
  // A slip dated 01.01 in an event anchored on 31 Dec takes the next year.
  const q = parsePickups('Pickup (LT): 01.01 05:00', Date.UTC(2026, 11, 31, 22));
  assert.equal(new Date(q.pickup).toISOString(), '2027-01-01T03:00:00.000Z');
  const pa = await import('../flight-card-pwa/modules/pickup-alarm.js');
  const now = Date.UTC(2026, 11, 21, 18);
  assert.equal(pa.lt(p.pickup), '03:35');
  assert.equal(pa.nextPickup([{ pickup: p.pickup }, { pickup_home: p.pickup_home }], now).at, p.pickup);
  // After a layover: the time before the STD is kept per airport.
  const mem = {}; globalThis.localStorage ??= { getItem: k => mem[k] ?? null, setItem: (k, v) => { mem[k] = String(v); }, removeItem: k => { delete mem[k]; } };
  assert.equal(pa.leadFor('BER'), 0);
  pa.setLead('ber', 120);
  assert.equal(pa.leadFor('BER'), 120);
  assert.equal(pa.hmDur(120), '2:00');
  pa.setLead('BER', 0);
  assert.equal(pa.leadFor('BER'), 0);
});

// v428 — local time beside Z for layover pickups: country → zone.
test('airport time zones', async () => {
  const { zoneForTest: z, localHm } = await import('../flight-card-pwa/modules/airport-tz.js');
  assert.equal(z('EHAM', 'NL', 52.3, 4.8), 'Europe/Amsterdam');
  assert.equal(z('GCTS', 'ES', 28, -16.6), 'Atlantic/Canary');
  assert.equal(z('LEMD', 'ES', 40.5, -3.6), 'Europe/Madrid');
  assert.equal(z('LPPD', 'PT', 37.7, -25.7), 'Atlantic/Azores');
  assert.equal(z('XXXX', 'ZZ', 0, 0), null);
  assert.equal(localHm(Date.UTC(2026, 11, 24, 9, 30), 'Europe/Berlin'), '10:30');   // winter, UTC+1
  assert.equal(localHm(Date.UTC(2026, 6, 24, 9, 30), 'Europe/Berlin'), '11:30');    // summer, UTC+2
});

// v431 — the real ride page is a grid: a row of headings, then their values.
// (Made-up names and numbers.)
test('ride page grid: driver, car number, count', async () => {
  const r = await import('../flight-card-pwa/modules/ride.js');
  const page = { top: ['—', 'ויזה 12345', '—', 'נוסעים', 'זמן משוער', 'מרחק ק"מ', '2', '-', '-'],
    bottom: ['מס נהג', 'שם נהג', 'לחץ לחיוג', '777', 'ישראלי ישראל', '—'], phone: '050-0000000', passengers: ['א כהן', 'דנה לוי'] };
  const d = r.driverFrom(page);
  assert.equal(d.name, 'ישראל ישראלי');
  assert.equal(d.no, '777');
  assert.equal(d.plate, '');
  assert.equal(r.ridersOf(page), 2);
  assert.equal(r.ridersOf({ passengers: ['דנה לוי'] }), 1);
  assert.equal(r.ridersOf({}), 1);
  assert.equal(r.pageGrid({ top: ['נוסעים', 'זמן משוער', 'מרחק ק"מ', '1', '14:20', '3.5'] }).eta, '14:20');
});

// v431 — a VOR-only field with thunderstorms in the TAF isn't an 8, whatever
// an old or fine METAR says, near it or not.
test('diversion rating: worse of METAR and TAF, no ILS', async () => {
  const ri = await import('../flight-card-pwa/modules/route-info.js');
  const now = Date.now(), s = now / 1000, H = 3600;
  const ap = { icao: 'XXXX', cc: 'GR', elev: 50, size: 1, ils: false, nav: [['VOR-DME', 'XX', 112]], rwy: [['18/36', 11000, 148, 180, 1, 'ASP', 0, 0]], lat: 38, lon: 21 };
  const taf = { from: s - 6 * H, to: s + 18 * H, f: [
    { from: s - 6 * H, to: s + 18 * H, wdir: 90, wspd: 12, visib: '6+', wx: '', clouds: [{ cover: 'BKN', base: 2000 }] },
    { from: s - 2 * H, to: s + 4 * H, chg: 'TEMPO', prob: 40, visib: 1.24, wx: 'TSRA', clouds: [{ cover: 'BKN', base: 2000 }] }] };
  const metar = (ageH) => ({ time: s - ageH * H, wdir: 0, wspd: 0, visib: 3.11, wx: '-RA', clouds: [{ cover: 'BKN', base: 3000 }] });
  for (const mode of ['near', 'plan']) for (const age of [0.3, 3]) {
    const r = ri.rate(ap, { distNm: 5, eta: now + 30 * 60e3, wxEntry: { metar: metar(age), taf }, mode });
    assert.ok(r.score <= 6, `${mode} ${age} h: ${r.score}`);
    assert.equal(r.wx.src, 'TAF');
    assert.ok(r.lost.some(l => /No ILS/.test(l.what)));
  }
  const noList = ri.rate({ ...ap, ils: true }, { distNm: 5, eta: now, wxEntry: { metar: metar(0.3) }, mode: 'browse' });
  assert.ok(!noList.lost.some(l => /No ILS/.test(l.what)));
});

// v431 — altitude steps from the pasted route.
test('filed levels', async () => {
  const p = await import('../flight-card-pwa/modules/plan-route.js');
  const pts = [['AAAA', 0], ['BBBBB', 3], ['CCCCC', 8], ['DDDDD', 14], ['ZZZZ', 20]].map(([n, lon]) => ({ n, lat: 0, lon }));
  const st = p.stepsOf({ pts, text: '-N0450F340 DCT BBBBB UL53 CCCCC/N0450F360 DCT LOSTT/N0440F380 DCT DDDDD ZZZZ' });
  assert.deepEqual(st.map(x => [x.n, x.fl]), [['AAAA', 340], ['CCCCC', 360], ['LOSTT', 380]]);
  assert.equal(p.levelOf('K0830S1130'), 371);
  const total = 1200;
  assert.equal(p.plannedFt(st, 0, total), 0);
  assert.equal(p.plannedFt(st, 300, total), 34000);
  assert.equal(p.plannedFt(st, 600, total), 36000);
  assert.equal(p.plannedFt(st, 1200, total), 0);
  assert.deepEqual(p.offLevel(st, 300, 35240), { fl: 340, d: 1200 });
  assert.deepEqual(p.offLevel(st, 600, 35000), { fl: 360, d: -1000 });
  assert.equal(p.offLevel([], 0, 100), null);
  assert.deepEqual(p.stepsOf({ pts, text: 'BBBBB CCCCC' }), []);
});

// v431 — spoofing FIRs: in, ahead, just out; a wild GPS position isn't used.
test('spoofing FIR status', async () => {
  const s = await import('../flight-card-pwa/modules/spoof.js');
  const segs = [{ id: 'LLLL', from: 0, to: 60 }, { id: 'LCCC', from: 60, to: 300 }, { id: 'LTAA', from: 300, to: 400 }, { id: 'LGGG', from: 400, to: 900 }];
  const list = ['LCCC', 'LTAA'], runs = s.runsOf(segs, list);
  assert.deepEqual(runs.map(r => [r.from, r.to]), [[60, 400]]);
  const at = (x, o = {}) => s.status({ runs, s: x, gs: 420, list, ...o });
  assert.equal(at(30, { hereId: 'LLLL' }).state, 'ahead');
  assert.equal(at(200, { hereId: 'LCCC' }).state, 'in');
  assert.equal(at(200, { hereId: 'LCCC' }).nm, 200);
  assert.equal(at(430, { hereId: 'LGGG' }).state, 'out');
  assert.equal(at(700, { hereId: 'LGGG' }), null);
  const w = s.whereAlong({ gps: { s: 10, off: 300 }, timeS: 200 });
  assert.deepEqual([w.s, w.by, w.doubt], [200, 'time', true]);
  assert.equal(s.status({ runs, ...w, list }).state, 'in');
});

// v434 — levels on the map were wrong: fixes the list doesn't have pushed
// their level onto the next known one, and the descent was marked as a step.
test('filed levels with unknown fixes, and only real cruise steps', async () => {
  const p = await import('../flight-card-pwa/modules/plan-route.js');
  const pts = [['LLBG', 0], ['SUVAS', 2], ['TRL', 14], ['SUXER', 22], ['VLC', 38], ['LEMD', 41]].map(([n, lon]) => ({ n, lat: 0, lon }));
  const text = 'LLBG SUVAS L53 STEPA/N0450F340 L53 ANIDE/N0445F360 DCT TRL DCT SUXER/N0446F370 DCT VLC/N0430F320 DCT LEMD SUXER/N0400F200 LEBL';
  const st = p.stepsOf({ pts, text });
  assert.deepEqual(st.map(x => [x.n, x.fl, Math.round(x.lon)]), [['STEPA', 340, 6], ['ANIDE', 360, 10], ['SUXER', 370, 22], ['VLC', 320, 38]]);
  const total = 41 * 60;
  assert.deepEqual(p.cruiseSteps(st, total).map(x => x.fl), [340, 360, 370]);
  const mk = (l) => l.map(([s, fl]) => ({ s, fl }));
  assert.deepEqual(p.cruiseSteps(mk([[0, 360], [600, 340], [620, 360]]), total).map(x => x.fl), [360]);   // a moment's dip
  assert.deepEqual(p.cruiseSteps(mk([[0, 360], [900, 320]]), total).map(x => x.fl), [360, 320]);          // a real step down
  assert.deepEqual(p.cruiseSteps([], total), []);
});

// v435 — STEPA and ANIDE weren't in the list, so the first level showed far
// down the route; it starts about half an hour after take-off from TLV.
test('new fixes join a saved route where they belong', async () => {
  const p = await import('../flight-card-pwa/modules/plan-route.js');
  const old = { text: 'LLBG SUVAS L53 STEPA/N0450F340 L53 ANIDE/N0445F360 DCT TRL DCT LEMD', missing: ['STEPA', 'ANIDE', 'IXUPA'], found: 2,
    pts: [['LLBG', 32.01, 34.89], ['SUVAS', 32.17, 33.98], ['TRL', 37.4, 22.34], ['LEMD', 40.47, -3.56]].map(([n, lat, lon]) => ({ n, lat, lon })) };
  const q = p.withNew(old);
  assert.deepEqual(q.pts.map(x => x.n), ['LLBG', 'SUVAS', 'STEPA', 'ANIDE', 'TRL', 'LEMD']);
  assert.deepEqual(q.missing, ['IXUPA']);
  const st = p.stepsOf(q);
  assert.ok(st[0].n === 'STEPA' && st[0].s > 120 && st[0].s < 160, `STEPA at ${st[0].s} nm`);
  assert.ok(st[1].n === 'ANIDE' && st[1].s > 260 && st[1].s < 310, `ANIDE at ${st[1].s} nm`);
  assert.equal(p.withNew(q), q);
});

// v439 — the ride's drive time is asked of Google for when the trip starts.
test('Google route time is for the pickup time', async () => {
  globalThis.localStorage ||= { getItem: () => null, setItem() {}, removeItem() {} };
  const { googleRoutes } = await import('../flight-card-pwa/modules/ride.js');
  const real = globalThis.fetch, asked = [];
  globalThis.fetch = async (u, o) => { asked.push(JSON.parse(o.body)); return { ok: true, status: 200, json: async () => ({ routes: [{ duration: '2100s', staticDuration: '1500s', distanceMeters: 31000, polyline: { encodedPolyline: '' } }] }) }; };
  try {
    const a = { lat: 32.1, lng: 34.8 }, b = { lat: 31.99, lng: 34.89 }, dep = Date.now() + 3 * 3600e3;
    const [rt] = await googleRoutes(a, b, 'k', dep);
    assert.equal(rt.s, 2100); assert.equal(rt.src, 'google');
    assert.ok(Math.abs(Date.parse(asked[0].departureTime) - dep) < 1000);
    await googleRoutes(a, b, 'k', 0);
    assert.equal(asked[1].departureTime, undefined);
  } finally { globalThis.fetch = real; }
});

// v441 — Google's times for everyone: the worker holds the key, only answers
// the app, only for Israel, and stops at the daily limit.
test('shared Google routes: origin, area, cap, key stays in the worker', async () => {
  const { handleGoogle, DAY_MAX } = await import('../flight-card-pwa/cloudflare-worker/groutes.js');
  const store = new Map(), env = { GOOGLE_ROUTES_KEY: 'secret-r', GOOGLE_MAPS_KEY: 'map-k', LOGBOOK: { get: async k => store.get(k) ?? null, put: async (k, v) => { store.set(k, v); } } };
  const json = (o, status) => new Response(JSON.stringify(o), { status });
  const ask = (body, origin = 'https://brook46.github.io', ip = '1') => { const u = new URL('https://w/groutes'); return handleGoogle(new Request(u, { method: 'POST', body: JSON.stringify(body), headers: { origin, 'cf-connecting-ip': ip } }), env, u, { json }); };
  const ok = { from: [32.1, 34.8], to: [31.99, 34.89], dep: 0 };
  const real = globalThis.fetch; let sent = null, n = 0;
  globalThis.fetch = async (u, o) => { n++; sent = o; return new Response(JSON.stringify({ routes: [{ duration: '900s' }] })); };
  try {
    assert.equal((await ask(ok, 'https://evil.example')).status, 403);
    assert.equal((await ask({ ...ok, to: [48.8, 2.3] })).status, 400);
    const r = await ask(ok), t = await r.text();
    assert.equal(r.status, 200); assert.ok(!t.includes('secret-r')); assert.equal(sent.headers['x-goog-api-key'], 'secret-r');
    store.set(`groutes:${new Date().toISOString().slice(0, 10)}`, String(DAY_MAX));
    assert.equal((await ask(ok, undefined, '2')).status, 429); assert.equal(n, 1);
    assert.equal((await handleGoogle(new Request('https://w/groutes', { method: 'POST', body: '{}', headers: { origin: 'https://brook46.github.io' } }), {}, new URL('https://w/groutes'), { json })).status, 503);
  } finally { globalThis.fetch = real; }
});

// v442 — an old flight finds its two rides, by time, over a layover too.
test('a flight finds its rides both ways', async () => {
  const { tripsOf, tripIndex, tripRides, slotTime, driverText, matches } = await import('../flight-card-pwa/modules/ride-trip.js');
  const H = 3600e3, D = 24 * H, T = Date.UTC(2026, 10, 1, 5);
  const leg = (dep, arr, std, h) => ({ leg: { flight: `${dep}${arr}`, dep, arr }, std, sta: std + h * H, start: std, end: std + h * H });
  const times = [leg('TLV', 'AMS', T, 5), leg('AMS', 'TLV', T + D, 4), leg('TLV', 'LCA', T + 3 * D, 1), leg('LCA', 'TLV', T + 3 * D + 2 * H, 1), leg('TLV', 'ATH', T + 3 * D + 13 * H, 2)];
  const trips = tripsOf(times), key = (l) => l.flight;
  assert.deepEqual(trips.map(t => t.legs.length), [2, 2, 1]);
  const i = tripIndex(trips, 'AMSTLV', key);
  assert.equal(i, 0);
  const ride = (id, at, dir) => ({ key: id, p: { name: id }, r: { trk: id, at, dir } });
  const rides = [ride('a', T - 3 * H, 't3'), ride('b', T + D + 5 * H, 'home'), ride('c', T + 3 * D - 3 * H, 'home'), ride('d', T + 3 * D + 4 * H, 'home'), ride('e', T + 3 * D + 10 * H, 't3')];
  const ids = (n) => { const g = tripRides(rides, trips, n); return [g.t3.map(x => x.key), g.home.map(x => x.key)]; };
  assert.deepEqual(ids(0), [['a'], ['b']]);
  assert.deepEqual(ids(1), [['c'], ['d']]);       // by time, even with the direction switch wrong
  assert.deepEqual(ids(2), [['e'], []]);
  for (const side of ['t3', 'home']) { const x = ride('m', slotTime(trips[0], side), side); assert.equal(tripRides([x], trips, 0)[side].length, 1); }
  assert.ok(matches(driverText({ name: 'ישראל ישראלי', no: '159' }), 'ישראלי 159'));
});

// v443 — Ride instead of Apps by default; what each page shows.
test('bottom bar default has Ride, and a chosen bar stays', async () => {
  const tb = await import('../flight-card-pwa/modules/tabbar.js');
  for (const k of ['fc.tabbar', 'fc.tabbarV', 'fc.tabbarHidden']) localStorage.removeItem(k);
  assert.deepEqual(tb.get(), ['brief', 'air', 'pa', 'asu', 'notes', 'ride']);
  localStorage.setItem('fc.tabbar', JSON.stringify(['brief', 'air', 'pa', 'asu', 'notes', 'apps']));
  assert.ok(tb.get().includes('ride'));                       // the old default, never chosen
  tb.set(['brief', 'air', 'pa', 'asu', 'notes', 'apps']);
  assert.ok(tb.get().includes('apps'));                       // chosen now: kept
  tb.set(['brief', 'logbook']);
  assert.deepEqual(tb.get(), ['brief', 'logbook']);
  tb.reset();
});
test('pages: a part switched off stays off, others untouched', async () => {
  const pg = await import('../flight-card-pwa/modules/pages.js');
  const cls = new Set(), body = { classList: { toggle: (c, on) => (on ? cls.add(c) : cls.delete(c)) } };
  localStorage.removeItem('fc.altView'); localStorage.removeItem('fc.pages.off');
  globalThis.document ??= {}; const was = document.body; document.body = body;
  pg.set('history', false); pg.set('altview', false); pg.set('nonsense', false);
  assert.deepEqual(pg.off(), ['history', 'altview']);
  assert.ok(cls.has('off-history') && !cls.has('off-ready'));
  assert.equal(localStorage.getItem('fc.altView'), '0');      // the side view's own setting
  pg.set('history', true);
  assert.deepEqual(pg.off(), ['altview']);
  pg.reset(); assert.deepEqual(pg.off(), []); assert.equal(cls.size, 0);
  document.body = was;
});

// v444 — the header's own facts aren't repeated; a deadhead is changed alone.
test('flight boxes: route and block only when the header lacks them', async () => {
  const { inHeader } = await import('../flight-card-pwa/modules/data-card.js');
  const d = { dep: 'TLV', arr: 'ATH', block_time: '02:10', flight_time: '02:10' };
  for (const k of ['dep', 'arr', 'block_time']) assert.equal(inHeader(k, d, 1), true);
  assert.equal(inHeader('dep', d, 0), false);                              // no flight in the header
  assert.equal(inHeader('arr', { ...d, arr: '' }, 1), false);              // still to be typed
  assert.equal(inHeader('block_time', { ...d, flight_time: '01:50' }, 1), false);   // header shows the typed time
  assert.equal(inHeader('flight_time', d, 1), false);
});
test('crew card: one deadhead renamed or taken off', async () => {
  const { replaceDh } = await import('../flight-card-pwa/modules/crew-card.js');
  assert.equal(replaceDh('A ONE, B TWO, C THREE', 1, 'NEW'), 'A ONE, NEW, C THREE');
  assert.equal(replaceDh('A ONE, B TWO', 0, ''), 'B TWO');
});

// v445 — CTOT out of the flight's own ACARS clearance (made-up flights, real format).
test('CTOT from the ACARS clearance', async () => {
  const { parseCtot, decide } = await import('../flight-card-pwa/modules/ctot.js');
  const std = Date.UTC(2026, 11, 25, 8, 20), q = { flight: '999', dep: 'EHAM', std };
  const msg = (at, tail, cs = 'ELY999') => ({ timestamp: at, text: `/SPLCDYA.DC1/CLD 0812 261225 EHAM PDC\r\n 546\r\n${cs} CLRD TO LLBG OFF\r\n 18L VIA REND3E\r\n${tail}` });
  const a = msg('2026-12-25T08:12:49Z', 'CTOT 0838-CLRD FL060\r\nMON. 121.655');
  assert.equal(parseCtot([a], q).hhmm, '08:38');
  assert.equal(parseCtot([a], { ...q, dep: 'LFPG' }), null);
  assert.equal(parseCtot([a], { ...q, flight: '99' }), null);
  assert.equal(parseCtot([msg('2026-12-24T08:12:49Z', 'CTOT 0838')], q), null);            // yesterday's
  assert.equal(parseCtot([msg('2026-12-25T08:12:49Z', 'ACCORDING EOBT/CTOT0324')], q), null);  // check code
  assert.equal(parseCtot([msg('2026-12-25T08:12:49Z', 'CTOT 08389D61')], q).hhmm, '08:38');  // time + check code
  const b = msg('2026-12-25T08:30:00Z', 'CTOT 0905 ATIS S');
  assert.equal(parseCtot([a, b], q).hhmm, '09:05');                                      // the newest
  assert.equal(parseCtot([a, msg('2026-12-25T08:31:00Z', 'NO SLOT')], q), null);         // re-cleared without one
  const n = parseCtot([msg('2026-12-25T23:50:00Z', 'CTOT 0010')], { ...q, std: Date.UTC(2026, 11, 25, 23, 55) });
  assert.equal(n.ts, Date.UTC(2026, 11, 26, 0, 10));
  const f = { kind: 'CTOT', hhmm: '08:38' };
  assert.equal(decide(f, '', null), 'fill');
  assert.equal(decide(f, '08:30', null), 'tell');                                         // typed stays
  assert.equal(decide(f, '08:30', { hhmm: '08:30', filled: true }), 'fill');              // the app's own, revised
  assert.equal(decide(f, '', { hhmm: '08:38', filled: true }), '');                       // cleared by the pilot
});

// v446 — no CTOT in the clearance: its TSAT, else ADT, under its own name.
test('TSAT or ADT when the clearance has no CTOT', async () => {
  const { parseCtot, decide } = await import('../flight-card-pwa/modules/ctot.js');
  const q = { flight: '999', dep: 'LFPG', std: Date.UTC(2026, 11, 24, 13, 45) };
  const p = (tail) => parseCtot([{ timestamp: '2026-12-24T13:31:21Z', text: `/BODLNYA.DC1/CLD 1331 261224 LFPG PDC 514\r\nELY999 CLRD TO LLBG OFF 26R VIA LANVI7B\r\n${tail}` }], q);
  const got = (tail) => { const f = p(tail); return f && `${f.kind} ${f.hhmm}`; };
  assert.equal(got('SQUAWK 0675 ADT 1401/1416 NEXT FREQ 121.640 TSAT 13:51 CONFIRM FULLY READY ON 121.7304D03'), 'TSAT 13:51');
  assert.equal(got('ADT 1401/1416 NEXT FREQ 121.640'), 'ADT 14:01');
  assert.equal(got('TSAT 1351 CTOT 1405 ATIS V'), 'CTOT 14:05');
  assert.equal(got('MON. 121.655 REPORT RDY IN TSAT WINDOW1420'), null);
  const t = p('TSAT 1351 ATIS V');
  assert.equal(decide(t, '', null), 'show');
  assert.equal(decide(t, '14:05', null), '');                                             // a CTOT is there already
  assert.equal(decide(t, '', { kind: 'TSAT', hhmm: '13:51' }), '');
  assert.equal(decide({ kind: 'CTOT', hhmm: '13:51' }, '', { kind: 'TSAT', hhmm: '13:51' }), 'fill');
});

// v447 — no purser on the roster: the purser's seat stays empty. The first
// flight attendant used to be shown as the purser.
test('crew: no purser on the list leaves the purser empty', async () => {
  const ro = await import(M + 'roster.js');
  const slip = (cabin) => `Cockpit:\r\nOPR 000001 CAP ALEF ADAM    [phone:,ASN]\r\n\r\nCabin:\r\n${cabin.map(([r, n], i) => `OPR 00001${i} ${r.padEnd(3)} ${n}    [phone:,ASN]`).join('\r\n')}\r\n\r\nSlip details (UTC):\r\n1) 0315 EKA TLV-LCA [20.12 09:00 - 20.12 10:00 , 01:00 Hrs]\r\n`;
  const at = { anchorMs: Date.UTC(2026, 11, 20) };
  const cc = (l) => [1, 2, 3, 4].map(i => l['cc' + i] || '');
  const none = () => ro.parseRoster(slip([['ST', 'BET BELLA'], ['ST', 'GIMEL GAIA'], ['JU', 'DALET DANA']]), at).flights;
  assert.deepEqual(cc(none()[0]), ['', 'BELLA BET', 'GAIA GIMEL', 'DANA DALET']);
  const pur = ro.parseRoster(slip([['ST', 'BET BELLA'], ['PUR', 'GIMEL GAIA'], ['JU', 'DALET DANA']]), at).flights;
  assert.deepEqual(cc(pur[0]), ['GAIA GIMEL', 'BELLA BET', 'DANA DALET', '']);
  const json = ro.parseRoster(JSON.stringify([{ flt: '0315 EKA', edd: '20.12.2026', dep: 'TLV 09:00', arr: 'LCA 10:00', crew: { CPT: 'ALEF ADAM', CC2: 'BET BELLA', CC3: 'GIMEL GAIA' } }])).flights;
  assert.deepEqual(cc(json[0]), ['', 'BELLA BET', 'GAIA GIMEL', '']);

  // A flight saved by an older version is put right by the next sync, and
  // what the pilot typed keeps its own seat.
  const old = () => ({ ...none()[0], cc1: 'BELLA BET', cc2: 'GAIA GIMEL', cc3: 'DANA DALET', cc4: '' });
  for (const [typed, want] of [
    [{}, ['', 'BELLA BET', 'GAIA GIMEL', 'DANA DALET']],
    [{ cc2: 'HILA HEY' }, ['', 'BELLA BET', 'HILA HEY', 'DANA DALET']],
    [{ cc1: 'VERA VAV' }, ['VERA VAV', 'BELLA BET', 'GAIA GIMEL', 'DANA DALET']],
  ]) {
    localStorage.clear();
    const st = await import(M + 'storage.js?v447' + Object.keys(typed).join());
    st.appendLegs([old()]); st.setLegIndex(0);
    for (const [k, v] of Object.entries(typed)) st.setDataField(k, v);
    st.appendLegs(none()); st.appendLegs(none());
    assert.deepEqual(cc(st.getLegs()[0]), want);
    assert.deepEqual(cc(st.getCurrent().dataCard), want);
  }
});

// v448 — a closed runway leads; its ILS folds in; an obstacle light on the
// glide path mast is no ILS fault; "take-off only" is closed for LANDING.
// (Real public NOTAM texts, LGAV and LGTS, December 2026.)
test('notams: the closed runway comes first and reads the right way round', async () => {
  const nb = await import(M + 'notam-brief.js'), ri = await import(M + 'route-info.js');
  const T = Date.parse('2026-12-27T13:00:00Z');
  const n = (id, text, start = '2026-12-01T00:00:00Z', end = '2027-02-01T00:00:00Z') => ({ id, text, start, end, est: false, sched: '' });
  const gp = n('A1', 'RWY 10 GLIDEPATH OBSTACLE BEACON LIGHT ON 403120N 0225704E U/S.');
  assert.equal(nb.bottomLine(gp), null);
  assert.deepEqual(ri.notamFlags([gp], T).ilsOut, []);
  const night = n('A2', 'RWY 16/34 CLSD DUE TO WIP.', '2026-12-27T21:00:00Z', '2026-12-28T04:00:00Z');
  const vor = n('A3', 'FISKA VOR/DME FSK 116.40MHZ/CH111X U/S.');
  const thes = nb.briefs([gp, vor, night], T, 3600e3, null, T);
  assert.deepEqual(thes.map(l => l.text), ['RWY 16/34 closed', 'VOR/DME FSK U/S']);
  assert.equal(thes[0].tag, 'Later');
  assert.equal(thes[0].sev, 'r');                                      // v450: red, though not at your time
  assert.deepEqual(nb.nearClosures([gp, night, night], T, T).map(x => [x.rwys, x.how, x.when]), [[['16/34'], 'full', '21:00 – 28.12 04:00']]);
  assert.deepEqual(nb.nearClosures([night], T + 10 * 3600e3, T), []);  // in force then: the normal closure
  assert.deepEqual(ri.notamFlags([night], T).rwyClosed, []);            // shown, not rated
  assert.deepEqual(ri.notamFlags([night], T + 10 * 3600e3).rwyClosed, ['16/34']);

  const tko = n('A4', 'RWY 03L/21R AVBL FOR TKOF ONLY.LDG PROHIBITED.\nRWY 03L/21R CLSD WHEN LOW VISIBILITY PROCEDURES(LVP) ARE IN FORCE.');
  const ils = n('A5', 'ATHINAI ILS/DME CAT II RWY 21R (IEVR) 110.50MHZ,329.60MHZ,CH42X (375509.84N 0235500.84E (LGAV AD 2.19) U/S.');
  const ath = nb.briefs([ils, tko], T, 3600e3, null, T);
  assert.deepEqual(ath.map(l => [l.text, l.incl]), [['RWY 03L/21R closed for landing', ['ILS 21R U/S']]]);
  const f = ri.notamFlags([ils, tko], T);
  assert.deepEqual([f.rwyClosed, f.ilsOut, f.ilsOutEnds], [['03L/21R'], [], ['21R']]);
  assert.equal(ri.notamFlags([ils], T).ilsOut.length, 1);               // open runway: still a fault
  const how = (t) => nb.closure(nb.norm(t))?.how;
  assert.equal(how('RWY 12/30 CLSD FOR TKOF'), 'tkof');
  assert.equal(how('RWY 12/30 CLSD FOR LDG'), 'ldg');
  assert.equal(how('RWY 12/30 CLSD FOR TKOF AND LDG'), 'full');
  assert.equal(how('RWY 12 AVBL FOR LDG ONLY'), 'tkof');
  assert.equal(how('RWY 12/30 CLSD WHEN LVP IN FORCE'), 'lvp');
  assert.equal(nb.bottomLine(n('A6', 'THE FOLLOWING TWYS AND TWY LINKS CLSD:\n TWY LINK A14\n TWY Z\n TWY A BTN TWY LINKS A13 AND A14.')).text, 'TWY A14, Z, A (part) closed');
});

test('plain words: weather codes and NOTAM abbreviations', async () => {
  const p = await import(M + 'plain.js');
  const w = Object.entries({ RA: 'Rain', '+RA': 'Heavy rain', '-SHRA': 'Light rain showers', '+TSRA': 'Thunderstorm with heavy rain', FZFG: 'Freezing fog', BR: 'Mist', XX: '' });
  for (const [k, v] of w) assert.equal(p.wxWord(k), v, k);
  assert.match(p.wxWord('VCTS'), /vicinity/);
  const s = p.decode('TAF LGAV 271100Z 2712/2818 02015G28KT CAVOK TEMPO 2802/2806 3000 RA BKN010 QQQ1=', Date.parse('2026-12-27T12:00:00Z'));
  const rows = Object.fromEntries(s.flatMap(x => x.rows));
  assert.equal(rows['02015G28KT'], 'Wind from 020°, 15 kt, gusting 28 kt');
  assert.match(rows.CAVOK, /^Cloud and visibility OK/);
  assert.equal(rows.BKN010, 'Broken clouds (5–7 eighths) at 1,000 ft');
  assert.equal(rows.QQQ1, '');                                          // never guessed
  assert.equal(s[1].from, Date.parse('2026-12-28T02:00:00Z'));
  assert.equal(p.plainNotam('RWY 16/34 CLSD DUE TO WIP.'), 'Runway 16/34 closed due to work in progress.');
  assert.match(p.plainNotam('TWY A, B AND C CLSD. SID KEA 1M. LOW VISIBILITY PROCEDURES(LVP)'), /Taxiway A, B and C closed\. SID KEA 1M\. Low visibility procedures\(LVP\)/);
});

// v449 — strong and gusty winds coloured from any direction, rating untouched.
test('wind: strong and gusty winds have a colour', async () => {
  const f = (s, g) => ri.windForce(s, g);
  assert.deepEqual([f(12, 0), f(24, 0), f(10, 20), f(25, 0), f(18, 28), f(5, 20), f(35, 0), f(30, 40), f(64, 0), f(40, 65)],
    ['', '', '', 'y', 'y', 'y', 'o', 'o', 'o', 'r']);
  assert.equal(ri.speedBand(40, 60), '');                 // what the rating and red flags use
  const ru = await import(M + 'route-ui.js');
  const c = await ru.colouredWx('ZZZZ', { metar: 'METAR ZZZZ 271250Z 35020G31KT 9999 Q1011', taf: 'TAF ZZZZ 271100Z 2712/2812 36018KT 9999 TEMPO 2712/2715 02030G42KT' });
  assert.match(c.metar, /wx-y">35020G31KT/);
  assert.match(c.taf, /wx-o">02030G42KT/);
  assert.doesNotMatch(c.taf, /">36018KT/);
});

// v451 — the ride's ETA is for the pickup, not for now: also a day ahead, and
// also when a taxi already shows a position long before the pickup.
test('ride: the trip starts at the pickup', async () => {
  const { tripStart } = await import(M + 'ride.js');
  const now = Date.parse('2026-12-27T07:00:00Z'), H = 3600e3, pu = Date.parse('2026-12-27T15:05:00Z');
  const s = (o) => { const r = tripStart({ now, ...o }); return [r.at, r.by]; };
  assert.deepEqual(s({ roster: pu }), [pu, 'roster']);
  assert.deepEqual(s({ roster: pu + 48 * H }), [pu + 48 * H, 'roster']);
  assert.deepEqual(s({ roster: pu, pickAt: now + 600000 }), [pu, 'roster']);              // early taxi waits
  assert.deepEqual(s({ roster: pu, pickAt: pu + 600000 }), [pu + 720000, 'taxi']);        // late taxi
  assert.deepEqual(s({ roster: now - 600000, pickAt: now + 300000 }), [now + 420000, 'taxi']);
  assert.deepEqual(s({ roster: now - 600000, release: now + H }), [0, 'now']);
  assert.deepEqual(s({ release: pu }), [pu, 'release']);
  assert.deepEqual(s({ inCar: true, roster: pu }), [0, 'now']);
  assert.deepEqual(s({}), [0, 'now']);
});

// v452 — the ride map: house and LY blinked (markers rebuilt on every GPS fix)
// and the taxi slid across the screen after a drag (a CSS glide on its pixels).
test('ride map: markers stay, the taxi glides on the map and not the screen', async () => {
  const { glideAt } = await import(M + 'ride.js');
  const a = { lat: 32, lng: 34 }, b = { lat: 32.1, lng: 34.2 };
  assert.deepEqual(glideAt(a, b, -1), a);
  assert.ok(Math.abs(glideAt(a, b, .5).lng - 34.1) < 1e-9);
  assert.ok(Math.abs(glideAt(a, b, 2).lat - 32.1) < 1e-9);
  const { readFileSync } = await import('node:fs');
  const css = readFileSync(new URL('../flight-card-pwa/app.css', import.meta.url), 'utf8');
  for (const r of css.match(/\.rv-(gtaxi|taxi-ic)[^{]*\{[^}]*\}/g)) assert.ok(!/transition/.test(r), r);
  assert.ok(!/\.setIcon\(/.test(readFileSync(new URL('../flight-card-pwa/modules/ride.js', import.meta.url), 'utf8')));
});

// v453 — a one-time address lasts for its own ride, then home is back.
test('ride: a one-time address ends after its ride', async () => {
  const { onceUntil, pinSvg } = await import(M + 'ride.js');
  const now = Date.parse('2026-12-27T07:00:00Z'), H = 3600e3;
  assert.equal(onceUntil('t3', { pickup: now + 10 * H, report: now + 11 * H }, now), now + 14 * H);
  assert.equal(onceUntil('home', { pickup: now + 10 * H, release: now + 20 * H }, now), now + 24 * H);
  assert.equal(onceUntil('home', { pickupHome: now - H / 2 }, now), now + 4 * H);
  assert.equal(onceUntil('t3', { report: now - 30 * H }, now), now + 4 * H);
  assert.equal(onceUntil('t3', {}, now), now + 4 * H);
  for (const k of ['home', 'once', 'elal', 't3']) assert.match(pinSvg(k), /^<svg xmlns/);
});

// v454 — METAR / TAF or another runway on an airport card moved the page: the
// rebuild must hold what was tapped, and the button reads Decode.
test('airport card: a rebuild holds the page', async () => {
  const { readFileSync } = await import('node:fs');
  const src = readFileSync(new URL('../flight-card-pwa/modules/route-ui.js', import.meta.url), 'utf8');
  assert.match(src, /openCard\(icao, \{ keepView: true, tapped: wp \}\)/);
  assert.match(src, /openCard\(icao, \{ keepView: true, tapped: end \}\)/);
  const { plainBtn } = await import(M + 'route-ui.js');
  assert.match(plainBtn({ code: 'LTAL' }), />Decode</);
});

// v455 — a taxi waiting at the door 15 min early made the ETA "leaving now":
// in the taxi only after driving off together, and never into the next ride.
test('ride: in the taxi only once it drives off with you', async () => {
  const { rideTogether } = await import(M + 'ride.js');
  const T = Date.parse('2026-12-28T07:00:00Z'), at = (k, t) => ({ lat: 32 + k / 111.2, lng: 34.8, at: t });
  let s = {};
  for (let i = 0; i < 40; i++) s = rideTogether(s, { me: at(0.02 * (i % 2), T + i * 12e3), pos: at(0.05, 0), now: T + i * 12e3 });
  assert.ok(!s.riding);                                                       // 8 min at the door
  s = rideTogether(s, { me: at(0, T + 5e5), pos: at(0.5, 0), now: T + 5e5 });  // it moves, you don't
  assert.ok(!s.riding);
  s = {};
  for (let i = 0; i < 5; i++) s = rideTogether(s, { me: at(0.2 * i, T + i * 12e3), pos: at(Math.max(0, 0.2 * i - .15), 0), now: T + i * 12e3 });
  assert.ok(s.riding);                                                        // driving, its position trailing
  const t = T + 60e3;
  assert.ok(rideTogether(s, { me: at(1, t), pos: null, now: t }).riding);      // position lost for a moment
  assert.ok(!rideTogether(s, { me: at(1, t + 7e5), pos: null, now: t + 7e5 }).riding);   // ride over
  assert.ok(!rideTogether(s, { me: at(1, t), pos: at(4, 0), now: t }).riding);           // it drove on
  assert.ok(!rideTogether({}, { me: at(0, T - 3e5), pos: at(0, 0), now: T }).riding);
});

// v456 — the taxi at the door, not yet boarded, showed the 15 km to the
// destination: "Here" until you drive off in it.
test('ride: the taxi at the door reads Here', async () => {
  const { awayText } = await import(M + 'ride.js');
  assert.equal(awayText(0.04, false), 'Here');
  assert.equal(awayText(0.3, false), '300 m');
  assert.equal(awayText(15.2, true), '15 km');
  assert.equal(awayText(0.1, true), '100 m');
  assert.equal(awayText(null, false), '');
});

// v457 — the Ride card's margin is to the departure, not the report.
test('ride: the ETA margin is to the STD', async () => {
  const { toDeparture } = await import(M + 'ride.js');
  const H = 3600e3, std = Date.UTC(2026, 11, 28, 16, 0), rep = std - H;
  assert.deepEqual(toDeparture(std - 1.75 * H, std, rep), { min: 105, warn: false });
  assert.deepEqual(toDeparture(std - 70 * 60e3, std, rep), { min: 70, warn: true });
  assert.deepEqual(toDeparture(std + 5 * 60e3, std, rep), { min: -5, warn: true });
});

// v458 — OPT / FMC pictures: wrong numbers were filled in. A number counts only
// when several reads agree; anything else is left for the pilot to type.
test('takeoff picture: a number is sure only when the reads agree', async () => {
  const { vote, agree, speedsOk } = await import('../flight-card-pwa/modules/takeoff-read.js');
  assert.deepEqual([vote(['152', '152', '152', '152']).v, vote(['152', '152', '152', '152']).sure], ['152', true]);
  assert.equal(vote(['152', '182', '152', '182']).sure, false);
  assert.equal(vote(['', '', '', '']).sure, false);
  // The FMC's slashed 0: digit shapes and text engine must both say so.
  assert.equal(agree(['150', '150', '150', '150'], ['150', '150', '', '150']).sure, true);
  assert.equal(agree(['150', '150', '150', '150'], ['156', '156', '156', '156']).sure, false);
  assert.equal(agree(['', '', '', ''], ['146', '146', '146', '146']).sure, false);
  assert.ok(speedsOk('144', '149', '155'));
  assert.ok(!speedsOk('152', '149', '155'));
});
test('takeoff picture: a page seen at an angle is straightened', async () => {
  const { perspective } = await import('../flight-card-pwa/modules/takeoff-read.js');
  const at = (x, y) => { const w = 1 + 1e-4 * x - 5e-5 * y; return { x, y, X: (0.5 * x + 0.02 * y + 600) / w, Y: (-0.03 * x + 0.46 * y + 370) / w }; };
  const T = perspective([at(370, 372), at(1080, 372), at(1080, 960), at(370, 960)]);
  const p = at(700, 600), w = 1 + T.g * 700 + T.h * 600;
  assert.ok(Math.abs((T.a * 700 + T.b * 600 + T.c) / w - p.X) < 1e-6);
  assert.ok(Math.abs((T.d * 700 + T.e * 600 + T.f) / w - p.Y) < 1e-6);
});
test('takeoff picture: a picture with no takeoff page fills in no takeoff numbers', async () => {
  const { readFileSync } = await import('node:fs');
  const app = readFileSync(new URL('../flight-card-pwa/app.js', import.meta.url), 'utf8');
  assert.match(app, /if \(picture\) for \(const k of headline\) if \(k !== 'ctot'\) delete parsed\[k\]/);
});

// v459 — in the taxi the map zoomed right in on it: it frames you, the taxi
// and the destination, and never two points side by side.
test('ride map: in the taxi, you and the destination are in the frame', async () => {
  const { framePts } = await import(M + 'ride.js');
  const home = { lat: 32.08, lng: 34.78 }, taxi = { lat: 32.0801, lng: 34.7801 }, ly = { lat: 31.992, lng: 34.894 };
  const has = (l, p) => l.some(q => q.lat === p.lat && q.lng === p.lng);
  const ride = framePts({ me: home, pos: taxi, pu: null, from: taxi, ds: ly, whole: true });
  assert.ok(has(ride, home) && has(ride, taxi) && has(ride, ly));
  const come = framePts({ me: home, pos: { lat: 32.1, lng: 34.8 }, pu: home, ds: ly, whole: false });
  assert.ok(has(come, home) && !has(come, ly));
  const tight = framePts({ me: home, pos: taxi, pu: home, ds: ly, whole: false }).map(p => p.lat);
  assert.ok(Math.max(...tight) - Math.min(...tight) > 0.009);
  assert.deepEqual(framePts({ whole: true }), []);
});

// v459 — on the motorway the taxi's late position is far behind yours; that
// is still one car. A taxi that leaves without you still isn't.
test('ride: a taxi trailing by its own delay is the one you are in', async () => {
  const { rideTogether } = await import(M + 'ride.js');
  const T = 1.8e12, at = (k, t) => ({ lat: 32 + k / 111.2, lng: 34.8, at: t });
  const run = (withMe) => { let s = {}, trail = []; for (let i = 0; i < 20; i++) {
    const now = T + i * 12e3, me = at(withMe ? i * 0.36 : 0, now); trail = [...trail, me].filter(p => now - p.at < 60000);   // 108 km/h
    s = rideTogether(s, { me, pos: at(Math.max(0, i - 2) * 0.36, 0), trail, now }); } return !!s.riding; };
  assert.equal(run(true), true);
  assert.equal(run(false), false);
});

// v460 — coming back to the map, the taxi and its label floated from the old
// place to the new one: seen again after a break, it's put straight there.
test('ride map: back on the map, the taxi is where it is', async () => {
  const { snaps } = await import(M + 'ride.js');
  const o = { now: { lat: 32, lng: 34 }, src: 1000 };
  assert.equal(snaps({}, 0, 0), true);             // first time
  assert.equal(snaps(o, 2000, 5000), true);        // last placed before you came back
  assert.equal(snaps({ ...o, src: 2500 }, 2000, 12000), false);   // following it
  assert.equal(snaps({ ...o, src: 2500 }, 2000, 60000), true);    // a long gap
});

// v461 — only a mid-route level filed: the first one is taken 2,000 ft lower.
test('first level assumed 2,000 ft below a mid-route one', async () => {
  const p = await import('../flight-card-pwa/modules/plan-route.js');
  const mk = (l) => l.map(([s, fl]) => ({ s, fl, n: 'AAAAA' })), fls = (l) => l.map(x => x.fl);
  const st = p.withFirst(mk([[900, 380]]), 1800);
  assert.deepEqual(fls(st), [360, 380]); assert.equal(st[0].assumed, true);
  assert.deepEqual(fls(p.cruiseSteps(st, 1800)), [360, 380]);
  assert.equal(p.plannedFt(st, 500, 1800), 36000);
  assert.deepEqual(p.offLevel(st, 500, 36000), { fl: 360, d: 0, assumed: true });
  assert.deepEqual(p.offLevel(st, 1000, 38000), { fl: 380, d: 0 });
  assert.deepEqual(fls(p.withFirst(mk([[0, 380]]), 1800)), [380]);               // filed at the start
  assert.deepEqual(fls(p.withFirst(mk([[140, 340], [280, 360]]), 2000)), [340, 360]);   // half an hour out
  assert.deepEqual(fls(p.withFirst(mk([[1700, 320]]), 1800)), [320]);            // the descent
  assert.deepEqual(p.withFirst([], 1800), []);
});

// v462 — a pickup changed in the calendar showed at the top at once, but on
// the Ride button only up to a minute later (its own timer).
test('pickup: the header and the Ride button are painted together', async () => {
  const { readFileSync } = await import('node:fs');
  const src = readFileSync(new URL('../flight-card-pwa/app.js', import.meta.url), 'utf8');
  const fn = src.slice(src.indexOf('async function paintPickup('), src.indexOf('// Setting the layover pickup on a dial'));
  assert.match(fn, /paintRideGlance\(/);
  assert.match(fn, /updateDuty\(rideDuty\(\)\)/);
});
