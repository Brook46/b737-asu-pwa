// storage.js — localStorage-backed state for Flight Card.
//
// Schema (single key "fc.state" v2):
// {
//   v: 2,
//   template: { sections: [{ id, name, items: [{ id, label }] }] },
//   speeches: [{ id, name, body }],
//   current:  { id, started, dataCard:{}, ticks:{ itemId: ts }, notes:{ itemId: string } },
//   history:  [ same shape as current, latest first, capped to HISTORY_MAX ]
// }

import { flipName } from './roster.js?v=448';
import { dateTs, legTs } from './dates.js?v=448';
import { CREW_KEYS, CREW_FIELDS, EXTRA_CPT_KEYS, EXTRA_FO_KEYS, CABIN_KEYS, intoSlots } from './crew.js?v=448';
// The relief-pilot slots before v18 (see the v18 migration).
const RELIEF_KEYS = ['rp1', 'rp2', 'rp3'];

const KEY = 'fc.state';
// v7: per-leg dataCard/ticks/notes. Each leg in current.legs[] owns its own
// bag of data, so switching legs swaps fuel / SOB / ATIS / TO performance /
// checklist with it. Top-level current.dataCard/ticks/notes stays as the
// fallback "single-flight" store when there are no legs at all.
// v8: default checklist reseeded — Preflight moved into Papers and Perf,
// items reordered to match how the documents stack actually gets walked
// on the flight deck. The migrate() path replaces .template on any
// version bump so the new default takes effect on existing installs.
// v9: PA library rewritten — QRH-style Welcome / Delay / Turbulence /
// Top of descent / Diversion / Welcome home. Migrate force-reseeds
// .speeches when crossing v9 so existing installs pick up the new set.
// v10: PA library re-shuffled at the user's request — Welcome kept,
// Top of descent / Turbulence / Diversion / Welcome home removed,
// Go around / Emergency / Ditching / Smoke-fire / Malfunction / Delays
// added. Reseed triggers again on this bump.
// v11: Welcome body rewritten in the new El Al house style, and a new
// "IOE" PA added (delivered by the First Officer). Migration patches the
// existing Welcome in-place and inserts IOE after it so any user-renamed
// PAs survive — no full reseed.
// v12: crew names flipped from El Al's "SURNAME FIRSTNAME" convention to
// the everyday "FIRSTNAME SURNAME" order. Future syncs flip at the parse
// boundary (roster.js); v11→v12 also runs flipName over every stored
// crew name (legs + active dataCard) so the existing data is consistent
// with what new syncs will produce.
// v13: new top-level fc.state.crew registry — { [CANONICAL_NAME]:
// { nickname, phone, flights } } — backs nickname-aware PA tokens, the
// WhatsApp deep-link, and the "last flight with X" popover. v12→v13
// migration walks every stored leg's crew fields (cpt/fo/cc1..cc5) and
// pre-seeds empty entries so the analytics flight-count is accurate.
// Also drops the 3h crew/flight_time merge lock — calendar always wins
// going forward.
// v14: per-leg logbook fields land in dataCard: block_time (scheduled,
// pinned at first sync), actual_flight_time (HH:MM, GPS or manual),
// to_role / ldg_role (PF / PM / ''), max_g (peak landing G). Migration
// seeds block_time = current flight_time on every existing leg so the
// logbook export has consistent block numbers from day one.
// v17: an overnight leg over a month end (31.10 → 01.11) had arr_year one too
// high, from a text comparison in roster.js. Such a leg "landed" a year later,
// so it stayed the leg for now and never counted as flown. Repaired in place.
// v18: no relief pilots — pilots are captains and first officers (crew.js).
// rp1..rp3 move to cpt2 when that name sat as captain on any stored leg,
// otherwise to fo2 / fo3.
const VERSION = 18;
const HISTORY_MAX = 20;

// Fields whose values are tied to the leg's *identity* (route, schedule,
// flight number, tail). When new legs come in from a roster, these get
// seeded into the leg's dataCard so the data card reads from a single
// source of truth and the user's manual edits per-leg are preserved.
const LEG_IDENTITY_KEYS = ['flight','tail','dep','arr','flight_time','ctot'];

const DEFAULT_TEMPLATE = {
  sections: [
    { id: 's-cabin', name: 'Cabin', items: [
      { id: 'i-waste', label: 'Water waste' },
      { id: 'i-2c',    label: '2C' },
    ]},
    // Preflight moved here — it's a paperwork item, not a phase-of-flight
    // checklist. Order matches how a B737NG pilot actually walks the
    // documents stack on the flight deck.
    { id: 's-papers', name: 'Papers and performance', items: [
      { id: 'i-preflight',  label: 'Preflight' },
      { id: 'i-atl',        label: 'ATL' },
      { id: 'i-notoc',      label: 'NOTOC' },
      { id: 'i-clearance',  label: 'Clearance' },
      { id: 'i-ls',         label: 'LS' },
      { id: 'i-opt',        label: 'OPT' },
    ]},
    { id: 's-chk', name: 'Checklist', items: [
      { id: 'i-before-start',   label: 'Before start' },
      { id: 'i-cabin-ready',    label: 'Cabin ready' },
      { id: 'i-before-takeoff', label: 'Before takeoff' },
    ]},
  ],
};

// PA library — bilingual, ordered for the typical phase-of-flight sequence
// a 737NG pilot reads them in. The wording leans on the QRH "Passenger
// Announcements" supplement (welcome / turbulence / diversion / descent /
// landing) rather than ad-libbed phrasing, so it's something the user can
// read off the iPad and have it sound like a real airline PA.
export const PRESET_SPEECHES = [
  {
    id: 'sp-welcome', name: 'Welcome',
    bodyEn:
`Dear passengers good @tod, welcome on board El Al flight to @arr. This is the Captain my name is @cpt. Joining me on the flight deck today is First Officer @fo. Our Inflight Service Manager,@PU, and the cabin crew will do everything they can to ensure you have a safe and enjoyable flight. Our flight time today is expected to be @flighttime, and the weather along our route is mostly fair. For your safety, we highly recommend keeping your seat belt fastened whenever you are seated. On behalf of El Al and the entire crew, I wish you a pleasant flight, and thank you for choosing to fly with us.`,
    bodyHe:
`נוסעות‏ ונוסעים יקרים @tod טוב, ברוכים הבאים לטיסת אל על ל@arr. כאן הקברניט,שמי @cpt. ויחד איתי בתא הטייסים היום עמיתי הקצין הראשון, @fo. מנהלת השירות בטיסה, @PU, וצוות הדיילים יעשו הכל כדי להבטיח לכם טיסה נעימה ובטוחה. זמן הטיסה המשוער היום הוא @flighttime, ומזג האוויר בנתיב צפוי להיות נוח ברובו. למען בטיחותכם, אנו ממליצים לחגור את חגורות הבטיחות לאורך הטיסה כשהנכם ישובים. בשם חברת אל על והצוות כולו, אני מאחל לכם טיסה נעימה ותודה שבחרתם איתנו.`
  },
  {
    // IOE — delivered by the First Officer (e.g. during Initial Operating
    // Experience), so the speaker line names the FO first and the captain
    // second. Same variable tokens as Welcome so the data-card fill-ins
    // (@cpt / @fo / @PU / @tod / @arr / @flighttime) work unchanged.
    id: 'sp-ioe', name: 'IOE',
    bodyEn:
`Dear passengers good @tod, welcome on board El Al flight to @arr.
This is First Officer @fo. With me on the flight deck is Captain @cpt.
Our Service Manager,@PU, and the cabin crew will do everything they can to ensure you have a safe and enjoyable flight.
Our flight time today is expected to be @flighttime, The weather along our route is mostly fair.
On behalf of El Al and the entire crew, thank you for choosing to fly with us.
Wish you all a pleasant flight.`,
    bodyHe:
`נוסעות‏ ונוסעים יקרים @tod טוב, ברוכים הבאים לטיסתנו ל@arr. כאן קצין הראשון, @fo. יחד איתי בתא הטייסים היום עמיתי הקברניט, @cpt.
מנהלת השירות בטיסתינו, @PU וצוות הדיילים יעשו הכל כדי להבטיח לכם טיסה בטוחה ונעימה.
זמן הטיסה הצפוי היום הוא @flighttime, ומזג האוויר בנתיב צפוי להיות נאה.
בשם חברת אל על והצוות כולו, אני מאחל לכם טיסה טובה.
ותודה שבחרתם איתנו.`
  },
  {
    id: 'sp-goaround', name: 'Go around',
    bodyEn:
`Ladies and gentlemen, this is Captain @cpt. We've performed a go-around. This is a standard manoeuvre that we use whenever the approach doesn't meet our criteria for a safe landing — it is not an emergency.

We're climbing away from the runway and will set up for another approach. Expected landing time is approximately @time local. The cabin crew will keep you updated. Please remain seated with your seatbelt fastened.`,
    bodyHe:
`גבירותיי ורבותיי, מדבר הקפטן @cpt. ביצענו "Go Around" — מהלך תקני שאנו מבצעים בכל פעם שהגישה אינה עומדת בקריטריונים שלנו לנחיתה בטוחה. זה אינו מצב חירום.

אנו מטפסים מהמסלול ונערך לגישה נוספת. שעת הנחיתה הצפויה בסביבות @time שעה מקומית. צוות הקבינה ימשיך לעדכן. נא להישאר חגורים במקומותיכם.`
  },
  {
    id: 'sp-emergency', name: 'Emergency',
    bodyEn:
`Attention. Attention. This is the captain.

We have an emergency on board and will be making an emergency landing in approximately [X] minutes. Listen carefully to the cabin crew and follow their instructions at all times.

When you hear me call "BRACE, BRACE" — assume the brace position the cabin crew has shown you, and stay in it until the aircraft comes to a complete stop. After landing, leave everything behind and follow the cabin crew's evacuation commands.

Cabin crew, prepare the cabin for emergency landing.`,
    bodyHe:
`שימו לב. שימו לב. מדבר הקפטן.

יש לנו מצב חירום במטוס ואנו עומדים לבצע נחיתת חירום בעוד כ-[X] דקות. הקשיבו היטב לצוות הקבינה ופעלו לפי הוראותיו בכל עת.

כאשר תשמעו אותי קורא "BRACE, BRACE" — קחו את עמדת ה־Brace שצוות הקבינה הראה לכם, והישארו בה עד שהמטוס יעצור לחלוטין. לאחר הנחיתה, השאירו הכל מאחור ופעלו לפי הוראות הפינוי של הצוות.

צוות, הכינו את הקבינה לנחיתת חירום.`
  },
  {
    id: 'sp-ditching', name: 'Ditching',
    bodyEn:
`Attention. Attention. This is the captain.

We will be ditching — landing on water — in approximately [X] minutes. Listen carefully to the cabin crew and follow their instructions at all times.

Put on your life vest NOW. Do NOT inflate it inside the aircraft — only after you have left the aircraft. The cabin crew will help anyone who needs assistance.

When you hear me call "BRACE, BRACE" — assume the brace position and stay in it until the aircraft comes to a complete stop on the water. After landing, leave everything behind, follow the cabin crew to the exits, and board the life rafts.

Cabin crew, prepare the cabin for ditching.`,
    bodyHe:
`שימו לב. שימו לב. מדבר הקפטן.

אנו עומדים לבצע נחיתה במים — Ditching — בעוד כ-[X] דקות. הקשיבו היטב לצוות הקבינה ופעלו לפי הוראותיו בכל עת.

לבשו את חגורת ההצלה עכשיו. אל תנפחו אותה בתוך המטוס — רק לאחר היציאה ממנו. צוות הקבינה יסייע לכל מי שזקוק לעזרה.

כאשר תשמעו אותי קורא "BRACE, BRACE" — קחו את עמדת ה־Brace והישארו בה עד שהמטוס יעצור לחלוטין על המים. לאחר הנחיתה, השאירו הכל מאחור, פעלו לפי הוראות צוות הקבינה ליציאות, ועלו לרפסודות ההצלה.

צוות, הכינו את הקבינה ל־Ditching.`
  },
  {
    id: 'sp-smokefire', name: 'Smoke / fire',
    bodyEn:
`Attention. Attention. This is the captain.

We have smoke / fire on board. We are descending and will land as soon as possible. Listen carefully to the cabin crew and follow their instructions at all times.

If you are in or near smoke, breathe through a wet cloth and stay low. Remain in your seats with your seatbelt fastened. The cabin crew will help anyone who needs assistance.

When you hear me call "BRACE, BRACE" — assume the brace position and stay in it until the aircraft comes to a complete stop. After landing, leave everything behind and follow the cabin crew's evacuation commands.

Cabin crew, prepare the cabin for landing.`,
    bodyHe:
`שימו לב. שימו לב. מדבר הקפטן.

יש עשן / אש במטוס. אנו יורדים וננחת בהקדם האפשרי. הקשיבו היטב לצוות הקבינה ופעלו לפי הוראותיו בכל עת.

אם אתם נמצאים בתוך עשן או בקרבתו, נשמו דרך בד רטוב והישארו במצב נמוך. הישארו במקומותיכם חגורים. צוות הקבינה יסייע לכל מי שזקוק לעזרה.

כאשר תשמעו אותי קורא "BRACE, BRACE" — קחו את עמדת ה־Brace והישארו בה עד שהמטוס יעצור לחלוטין. לאחר הנחיתה, השאירו הכל מאחור ופעלו לפי הוראות הפינוי של הצוות.

צוות, הכינו את הקבינה לנחיתה.`
  },
  {
    id: 'sp-malfunction', name: 'Malfunction',
    bodyEn:
`Ladies and gentlemen, this is Captain @cpt. We've encountered a technical issue with the aircraft. There is no immediate danger, but as a precaution we'll be returning to @dep / diverting to [alternate].

Expected landing time is approximately @time local. Ground services will be standing by on arrival. Please follow the cabin crew's instructions and remain seated with your seatbelt fastened. We will update you as soon as we have more information.`,
    bodyHe:
`גבירותיי ורבותיי, מדבר הקפטן @cpt. נתקלנו בתקלה טכנית במטוס. אין סכנה מיידית, אך מטעמי זהירות אנו חוזרים ל-@dep / מטים את הטיסה ל-[שדה חלופי].

שעת הנחיתה הצפויה בסביבות @time שעה מקומית. צוות הקרקע יהיה מוכן לסייע עם הנחיתה. נא לפעול לפי הוראות צוות הקבינה ולהישאר חגורים במקומותיכם. נעדכן אתכם ברגע שיהיה לנו מידע נוסף.`
  },
  {
    id: 'sp-delays', name: 'Delays',
    bodyEn:
`Ladies and gentlemen, this is Captain @cpt. We've been informed of a delay due to [ATC slot / weather / inbound aircraft / technical]. Our revised departure / landing time is approximately @time local. We apologise for the inconvenience and we'll proceed as soon as we're cleared.

Please remain seated with your seatbelt fastened. The cabin crew will keep you updated as soon as we have more information.`,
    bodyHe:
`גבירותיי ורבותיי, מדבר הקפטן @cpt. קיבלנו עדכון על עיכוב בגלל [תור המראה / מזג אוויר / מטוס נכנס / תקלה טכנית]. שעת ההמראה / הנחיתה המעודכנת היא בסביבות @time שעה מקומית. אנו מתנצלים על אי הנוחות ונמשיך ברגע שנקבל אישור.

נא להישאר חגורים במקומותיכם. צוות הקבינה ימשיך לעדכן אתכם ברגע שיהיה מידע נוסף.`
  },
];
// What a new install starts with: the basic Welcome PA written out, and the
// rest as named, empty tabs for each pilot to write in their own words.
const DEFAULT_SPEECHES = PRESET_SPEECHES.map(sp => sp.id === 'sp-welcome' ? sp : { ...sp, bodyEn: '', bodyHe: '' });
// Once per device: a preset PA still word-for-word as shipped is emptied the
// same way (Welcome kept). One the pilot edited, and every PA they made
// themselves, is left exactly as it is.
function trimPresetPAs(st) {
  if (st.paTrim || !Array.isArray(st.speeches)) return false;
  const same = (a, b) => String(a || '').replace(/\s+/g, ' ').trim() === String(b || '').replace(/\s+/g, ' ').trim();
  for (const sp of st.speeches) {
    const p = PRESET_SPEECHES.find(x => x.id === sp.id);
    if (!p || p.id === 'sp-welcome') continue;
    if (same(sp.bodyEn, p.bodyEn) && same(sp.bodyHe, p.bodyHe)) { sp.bodyEn = ''; sp.bodyHe = ''; }
  }
  st.paTrim = 1;
  return true;
}

function newFlightRecord() {
  return {
    id: makeFlightId(),
    started: Date.now(),
    dataCard: {},
    ticks: {},
    notes: {},
    legs: [],
    legIndex: 0,
  };
}
function makeFlightId() {
  return 'f-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 6);
}
function clone(x) { return JSON.parse(JSON.stringify(x)); }

function freshState() {
  return {
    v: VERSION,
    template: clone(DEFAULT_TEMPLATE),
    speeches: clone(DEFAULT_SPEECHES),
    current: newFlightRecord(),
    history: [],
    // Legs backfilled from a crew-portal sector CSV. They live OUTSIDE
    // current.legs (which is the active duty period, and drives the leg
    // switcher) and outside history[] (which is capped to HISTORY_MAX whole
    // duty records). Hundreds of one-off flown sectors are neither, so they
    // get their own flat bucket that every "walk all my legs" reader picks
    // up via everyLeg().
    imported: [],
    // Non-flight duties from the calendar (sims, training, standby, days off…)
    // — see duties.js. Their own list: they have no data card, crew or
    // checklist, so they are not legs.
    duties: [],
    // Crew registry: { [CANONICAL_NAME]: { nickname, phone, flights } }.
    // Keyed by the uppercased canonical name the calendar produces (e.g.
    // "YUVAL KOLAN"). Populated by appendLegs() as new legs land + by the
    // v12→v13 migration for existing legs.
    crew: {},
  };
}

let cache = null;

function read() {
  if (cache) return cache;
  let raw;
  try { raw = localStorage.getItem(KEY); } catch { raw = null; }
  // A fresh install goes through the same defaults below (it used to return
  // here, without the Notes tab's starter notes — Notes then failed to open).
  if (!raw) cache = freshState();
  else try {
    const parsed = JSON.parse(raw);
    cache = migrate(parsed);
  } catch {
    cache = freshState();
  }
  // Defensive defaults
  cache.template = cache.template || clone(DEFAULT_TEMPLATE);
  cache.speeches = Array.isArray(cache.speeches) && cache.speeches.length ? cache.speeches : clone(DEFAULT_SPEECHES);
  if (trimPresetPAs(cache)) scheduleWrite();
  cache.current  = cache.current  || newFlightRecord();
  cache.current.dataCard = cache.current.dataCard || {};
  cache.current.ticks    = cache.current.ticks    || {};
  cache.current.notes    = cache.current.notes    || {};
  cache.current.legs     = Array.isArray(cache.current.legs) ? cache.current.legs : [];
  cache.current.legIndex = Number.isInteger(cache.current.legIndex) ? cache.current.legIndex : 0;
  cache.history  = Array.isArray(cache.history) ? cache.history : [];
  cache.imported = Array.isArray(cache.imported) ? cache.imported : [];
  cache.duties   = Array.isArray(cache.duties) ? cache.duties : [];
  if (!cache.crew || typeof cache.crew !== 'object') cache.crew = {};
  if (dropBadTails(cache)) scheduleWrite();
  // The pilot's own named notes (Notes tab) — general, not tied to an
  // airport. First time: a few empty ones to start from.
  if (!Array.isArray(cache.myNotes)) cache.myNotes = ['LVP', 'MEL', 'Diversion', 'Radio'].map((name, i) => ({ id: 'n' + (i + 1), name, html: '' }));
  return cache;
}

// Placeholder tails the roster once gave as aircraft ("B3"): removed from
// every saved leg. Same rule as roster.js badTail.
function badTailCode(t) { const r = String(t || '').trim().toUpperCase(); return !!r && /^[A-Z0-9]{1,3}$/.test(r) && !/^[A-Z]{3}$/.test(r); }
function dropBadTails(s) {
  let n = 0;
  const fix = (leg) => {
    if (!leg || typeof leg !== 'object') return;
    if (badTailCode(leg.tail)) { leg.tail = ''; n++; }
    if (leg.dataCard && badTailCode(leg.dataCard.tail)) { leg.dataCard.tail = ''; n++; }
  };
  fix(s.current); (s.current.legs || []).forEach(fix);
  for (const h of s.history) { fix(h); (h.legs || []).forEach(fix); }
  s.imported.forEach(fix);
  return n > 0;
}

function migrate(s) {
  if (!s || typeof s !== 'object') return freshState();
  if (s.v === VERSION) return s;
  // POLICY: the user's edits are never overwritten. Earlier versions
  // reseeded the PA library wholesale on a schema bump and used a 📌 pin to
  // spare individual entries; the pins are gone and so is the reseed. Stored
  // speeches are kept verbatim, and defaults are only used when there are
  // none at all. The single exception is the v2→v3 shape upgrade
  // ({ body } → { bodyEn, bodyHe }), which converts rather than replaces.
  let upgradedSpeeches;
  if (Array.isArray(s.speeches) && s.speeches.length) {
    upgradedSpeeches = s.speeches.map(sp => {
      const { pinned, ...rest } = sp;          // drop the vestigial flag
      if (rest.bodyEn || rest.bodyHe) return rest;
      const dflt = PRESET_SPEECHES.find(d => d.name === rest.name);
      return {
        id: rest.id,
        name: rest.name || 'PA',
        bodyEn: rest.body || dflt?.bodyEn || '',
        bodyHe: dflt?.bodyHe || '',
      };
    });
  } else {
    upgradedSpeeches = clone(DEFAULT_SPEECHES);
  }
  // (A v10→v11 patch used to rewrite the Welcome PA's body and insert IOE.
  // Removed: under the never-overwrite policy the app does not edit a PA the
  // user owns, even to hand them newer default wording.)
  // v3→v4: reseed checklist template (new defaults).
  // v4→v5: seed legs: [] + legIndex: 0 on current flight.
  // v5→v6: add settings.calendar block (defaults if missing) — non-destructive.
  // v6→v7: per-leg bags. Each leg gets its own dataCard/ticks/notes. Existing
  //        top-level current.dataCard/ticks/notes get copied into the active
  //        leg (if any) so in-flight data stays attached to that leg.
  const current = s.current || newFlightRecord();
  current.legs = Array.isArray(current.legs) ? current.legs : [];
  current.legIndex = Number.isInteger(current.legIndex) ? current.legIndex : 0;
  current.dataCard = current.dataCard || {};
  current.ticks    = current.ticks    || {};
  current.notes    = current.notes    || {};
  if (current.legs.length) {
    // Make sure every leg has its own bags.
    for (const leg of current.legs) {
      if (!leg.dataCard || typeof leg.dataCard !== 'object') leg.dataCard = {};
      if (!leg.ticks    || typeof leg.ticks    !== 'object') leg.ticks    = {};
      if (!leg.notes    || typeof leg.notes    !== 'object') leg.notes    = {};
      // Seed the leg's dataCard with its own identity fields if absent so
      // the data card reads from a single source of truth.
      for (const k of LEG_IDENTITY_KEYS) {
        if (leg.dataCard[k] == null && leg[k] != null && leg[k] !== '') {
          leg.dataCard[k] = leg[k];
        }
      }
    }
    // Pour the pre-v7 top-level dataCard/ticks/notes into the active leg.
    // The user was clearly editing the active leg before the upgrade, so
    // the data belongs there. After migration, top-level stays empty.
    const idx = Math.max(0, Math.min(current.legs.length - 1, current.legIndex));
    const tgt = current.legs[idx];
    for (const [k, v] of Object.entries(current.dataCard)) if (tgt.dataCard[k] == null) tgt.dataCard[k] = v;
    for (const [k, v] of Object.entries(current.ticks))    if (tgt.ticks[k]    == null) tgt.ticks[k]    = v;
    for (const [k, v] of Object.entries(current.notes))    if (tgt.notes[k]    == null) tgt.notes[k]    = v;
    current.dataCard = {};
    current.ticks    = {};
    current.notes    = {};
  }
  // v11 → v12: crew names flip from "SURNAME FIRSTNAME" to "FIRSTNAME SURNAME".
  // Walk every leg's dataCard + top-level identity fields, plus the active
  // current.dataCard if there are no legs, and apply the parser's flipName.
  // Idempotency on later runs is guaranteed by the s.v < 12 gate.
  if (s.v && s.v < 12) {
    const flipBag = (bag) => {
      if (!bag || typeof bag !== 'object') return;
      for (const k of CREW_KEYS) {
        if (bag[k]) bag[k] = flipName(bag[k]);
      }
    };
    if (current.legs.length) {
      for (const leg of current.legs) {
        flipBag(leg);          // top-level cpt/fo/cc1..cc5 on the leg
        flipBag(leg.dataCard); // the per-leg data card bag
      }
    } else {
      flipBag(current.dataCard);
    }
  }
  // v13 → v14: seed block_time = current flight_time on every existing leg.
  // The logbook export reads block_time as the authoritative scheduled block,
  // so back-filling now keeps history honest. Idempotent via the s.v < 14 gate.
  // v15 → v16: relief pilots got real slots (rp1..rp3, see crew.js). The
  // MySectors.csv import had stored them as one comma-joined dataCard.relief;
  // split that into the slots so they show and edit like everyone else.
  if (s.v && s.v < 16) {
    const bags = [...(current.legs || [])];
    for (const f of (s.history || [])) bags.push(...(f.legs || []));
    for (const leg of (s.imported || [])) bags.push(leg);
    for (const leg of bags) {
      const d = leg && leg.dataCard;
      if (!d || !d.relief) continue;
      if (!RELIEF_KEYS.some(k => d[k] || leg[k])) {
        const names = String(d.relief).split(/\s*,\s*/).filter(Boolean);
        RELIEF_KEYS.forEach((k, i) => {
          const v = i === RELIEF_KEYS.length - 1 ? names.slice(i).join(', ') : (names[i] || '');
          if (v) { d[k] = v; leg[k] = v; }
        });
      }
      delete d.relief;
    }
  }
  // v16 → v17: see the note at VERSION. Only a real new year keeps a later
  // arrival year: 31.12 → 01.01 has an earlier month.
  if (s.v && s.v < 17) {
    const bags = [...(current.legs || [])];
    for (const f of (s.history || [])) bags.push(...(f.legs || []));
    for (const leg of (s.imported || [])) bags.push(leg);
    for (const leg of bags) {
      const dy = Number(leg && leg.dep_year), ay = Number(leg && leg.arr_year);
      if (!dy || !ay || ay === dy) continue;
      const month = (ddmm) => Number(String(ddmm || '').split('.')[1]);
      leg.arr_year = month(leg.arr_date) < month(leg.dep_date) ? dy + 1 : dy;
    }
  }  // v17 → v18: see the note at VERSION.
  if (s.v && s.v < 18) {
    const bags = [...(current.legs || [])];
    for (const f of (s.history || [])) bags.push(...(f.legs || []));
    for (const leg of (s.imported || [])) bags.push(leg);
    const up = (n) => String(n || '').trim().toUpperCase();
    const captains = new Set();
    for (const leg of bags) for (const n of [leg && leg.cpt, leg && leg.dataCard && leg.dataCard.cpt]) if (up(n)) captains.add(up(n));
    for (const leg of bags) {
      if (!leg) continue;
      for (const bag of [leg, leg.dataCard].filter(Boolean)) {
        const names = RELIEF_KEYS.flatMap(k => String(bag[k] || '').split(/\s*,\s*/)).filter(Boolean);
        RELIEF_KEYS.forEach(k => { delete bag[k]; });
        if (!names.length) continue;
        const keep = (keys) => keys.flatMap(k => String(bag[k] || '').split(/\s*,\s*/)).filter(Boolean);
        const cpt = [...keep(EXTRA_CPT_KEYS), ...names.filter(n => captains.has(up(n)))];
        const fo  = [...keep(EXTRA_FO_KEYS),  ...names.filter(n => !captains.has(up(n)))];
        for (const [k, v] of Object.entries({ ...intoSlots(cpt, EXTRA_CPT_KEYS), ...intoSlots(fo, EXTRA_FO_KEYS) })) {
          if (v) bag[k] = v; else delete bag[k];
        }
      }
    }
  }

  if (s.v && s.v < 14) {
    if (current.legs.length) {
      for (const leg of current.legs) {
        leg.dataCard = leg.dataCard || {};
        if (!leg.dataCard.block_time) {
          leg.dataCard.block_time = leg.flight_time || (leg.dataCard.flight_time || '');
        }
      }
    } else if (current.dataCard) {
      if (!current.dataCard.block_time) {
        current.dataCard.block_time = current.dataCard.flight_time || '';
      }
    }
  }
  // v12 → v13: seed the global crew registry from every existing leg's crew
  // fields. Each entry starts with empty nickname/phone and a flight count
  // equal to the number of legs the name appears in. Idempotency via s.v
  // gate; existing registry entries are preserved if a partial migration
  // happened earlier.
  const crew = (s.crew && typeof s.crew === 'object') ? s.crew : {};
  if (s.v && s.v < 13) {
    const allLegBags = [];
    if (current.legs.length) {
      for (const leg of current.legs) {
        allLegBags.push(leg);
        if (leg.dataCard) allLegBags.push(leg.dataCard);
      }
    } else if (current.dataCard) {
      allLegBags.push(current.dataCard);
    }
    // Count appearances per canonical name. A name showing on both the
    // top-level leg.cpt AND leg.dataCard.cpt is the same leg, so dedupe
    // within each leg by collecting a set first.
    if (current.legs.length) {
      for (const leg of current.legs) {
        const seen = new Set();
        for (const k of CREW_KEYS) {
          const top = (leg[k] || '').trim();
          const card = ((leg.dataCard && leg.dataCard[k]) || '').trim();
          const name = (top || card).toUpperCase();
          if (name) seen.add(name);
        }
        for (const name of seen) {
          if (!crew[name]) crew[name] = { nickname: '', phone: '', flights: 0 };
          crew[name].flights = (crew[name].flights | 0) + 1;
        }
      }
    } else if (current.dataCard) {
      for (const k of CREW_KEYS) {
        const name = ((current.dataCard[k] || '')).trim().toUpperCase();
        if (!name) continue;
        if (!crew[name]) crew[name] = { nickname: '', phone: '', flights: 0 };
        crew[name].flights = (crew[name].flights | 0) + 1;
      }
    }
  }
  // POLICY: the checklist is the user's, and is never reseeded. We keep it
  // whenever the stored shape is usable, falling back to defaults only when
  // there is nothing recognisable to keep. (Section/item pinning existed to
  // survive reseeds; no reseed path ever actually read those flags, so they
  // protected nothing — they are stripped below.)
  let upgradedTemplate;
  const storedSections = s.template && Array.isArray(s.template.sections)
    ? s.template.sections : null;
  const usable = storedSections && storedSections.every(
    sec => sec && typeof sec === 'object' && Array.isArray(sec.items));
  if (usable && storedSections.length) {
    upgradedTemplate = {
      ...s.template,
      sections: storedSections.map(({ pinned, ...sec }) => ({
        ...sec,
        items: sec.items.map(({ pinned: _p, ...it }) => it),
      })),
    };
  } else {
    upgradedTemplate = clone(DEFAULT_TEMPLATE);
  }
  return {
    v: VERSION,
    template: upgradedTemplate,
    speeches: upgradedSpeeches,
    current,
    history: Array.isArray(s.history) ? s.history : [],
    imported: Array.isArray(s.imported) ? s.imported : [],
    duties:   Array.isArray(s.duties) ? s.duties : [],
    crew,
    // Per-airport free-text notes, keyed by ICAO. Preserved across migrations.
    // airportNotes  = the pilot's own "Personal" note (hand-edited).
    // airportSocial = the "Social" note, auto-refreshed weekly from an
    //                 external feed (see the social-feed sync in app.js).
    airportNotes:  (s.airportNotes  && typeof s.airportNotes  === 'object') ? s.airportNotes  : {},
    airportSocial: (s.airportSocial && typeof s.airportSocial === 'object') ? s.airportSocial : {},
    // When each was last updated (ms): the personal note when edited here,
    // the social note from Apple Notes' own modification date (the feed).
    airportNotesAt:  (s.airportNotesAt  && typeof s.airportNotesAt  === 'object') ? s.airportNotesAt  : {},
    airportSocialAt: (s.airportSocialAt && typeof s.airportSocialAt === 'object') ? s.airportSocialAt : {},
    // The Notes tab's named notes (read() seeds them when absent).
    ...(Array.isArray(s.myNotes) ? { myNotes: s.myNotes } : {}),
  };
}

let writeT = null;
function scheduleWrite() {
  if (writeT) clearTimeout(writeT);
  writeT = setTimeout(flush, 120);
}
export function flush() {
  if (writeT) { clearTimeout(writeT); writeT = null; }
  if (!cache) return;
  try { localStorage.setItem(KEY, JSON.stringify(cache)); } catch (e) { console.warn('storage write failed', e); }
  // Broadcast so decoupled features (logbook auto-push) can react to any
  // persisted change without storage.js knowing they exist. Fires on ALL
  // writes by design — listeners do their own change detection.
  try { window.dispatchEvent(new CustomEvent('fc:state-flushed')); } catch {}
}

// ---------- State accessors ----------
export function getState() { return read(); }
export function getTemplate() { return read().template; }
export function setTemplate(t) { read().template = t; scheduleWrite(); }

// ---------- Template editing ----------
export function addSection(name) {
  const s = read();
  const id = 's-' + Math.random().toString(36).slice(2, 8);
  s.template.sections.push({ id, name: name || 'New section', items: [] });
  scheduleWrite();
  return id;
}

export function renameSection(id, name) {
  const sec = read().template.sections.find(x => x.id === id);
  if (sec) { sec.name = name; scheduleWrite(); }
}
export function deleteSection(id) {
  const s = read();
  s.template.sections = s.template.sections.filter(x => x.id !== id);
  scheduleWrite();
}
export function moveSection(id, delta) {
  const list = read().template.sections;
  const i = list.findIndex(x => x.id === id);
  const j = i + delta;
  if (i < 0 || j < 0 || j >= list.length) return;
  [list[i], list[j]] = [list[j], list[i]];
  scheduleWrite();
}
export function addItem(sectionId, label) {
  const sec = read().template.sections.find(x => x.id === sectionId);
  if (!sec) return null;
  const id = 'i-' + Math.random().toString(36).slice(2, 8);
  sec.items.push({ id, label: label || 'New item' });
  scheduleWrite();
  return id;
}
export function renameItem(id, label) {
  for (const sec of read().template.sections) {
    const it = sec.items.find(x => x.id === id);
    if (it) { it.label = label; scheduleWrite(); return; }
  }
}
export function deleteItem(id) {
  const s = read();
  for (const sec of s.template.sections) {
    const before = sec.items.length;
    sec.items = sec.items.filter(x => x.id !== id);
    if (sec.items.length !== before) {
      delete s.current.ticks[id];
      delete s.current.notes[id];
      scheduleWrite();
      return;
    }
  }
}
export function moveItem(sectionId, itemId, delta) {
  const sec = read().template.sections.find(x => x.id === sectionId);
  if (!sec) return;
  const i = sec.items.findIndex(x => x.id === itemId);
  const j = i + delta;
  if (i < 0 || j < 0 || j >= sec.items.length) return;
  [sec.items[i], sec.items[j]] = [sec.items[j], sec.items[i]];
  scheduleWrite();
}

// ---------- Current flight ----------
//
// Per-leg model: when current.legs[] is non-empty, every read of dataCard /
// ticks / notes routes through the active leg. The top-level current.dataCard
// is only used when there are no legs (single-flight mode). This keeps the
// rest of the app (data-card.js, checklist.js, speeches.js) blissfully
// unaware of the legs concept — they just call getCurrent().dataCard etc.

function activeLeg() {
  const c = read().current;
  if (!Array.isArray(c.legs) || !c.legs.length) return null;
  const i = Math.max(0, Math.min(c.legs.length - 1, c.legIndex | 0));
  const leg = c.legs[i];
  if (!leg) return null;
  // Lazy-create bags so legs imported pre-v7 (or from share-target) still work.
  if (!leg.dataCard || typeof leg.dataCard !== 'object') leg.dataCard = {};
  if (!leg.ticks    || typeof leg.ticks    !== 'object') leg.ticks    = {};
  if (!leg.notes    || typeof leg.notes    !== 'object') leg.notes    = {};
  // Seed identity fields once so the data card reads consistently.
  for (const k of LEG_IDENTITY_KEYS) {
    if (leg.dataCard[k] == null && leg[k] != null && leg[k] !== '') {
      leg.dataCard[k] = leg[k];
    }
  }
  return leg;
}
function dataCardBag()  { return (activeLeg() || read().current).dataCard; }
function ticksBag()     { return (activeLeg() || read().current).ticks; }
function notesBag()     { return (activeLeg() || read().current).notes; }

export function getCurrent() {
  const c = read().current;
  const leg = activeLeg();
  if (!leg) return c;
  // Synthesise a view that points at the active leg's bags. Returning a
  // fresh object each call is cheap and keeps callers from accidentally
  // mutating the top-level current.dataCard.
  return {
    id: c.id,
    started: c.started,
    legs: c.legs,
    legIndex: c.legIndex,
    dataCard: leg.dataCard,
    ticks: leg.ticks,
    notes: leg.notes,
  };
}
export function setTick(itemId, on) {
  const bag = ticksBag();
  if (on) bag[itemId] = Date.now();
  else delete bag[itemId];
  scheduleWrite();
}
export function setNote(itemId, text) {
  const bag = notesBag();
  if (text && text.trim()) bag[itemId] = text.trim();
  else delete bag[itemId];
  scheduleWrite();
}
// Fields a calendar sync would otherwise overwrite. One the pilot TYPES is
// pinned on that leg (leg.pinned) and every later sync leaves it alone — a
// corrected flight time used to snap back to the roster's on the next
// refresh. Clearing the field unpins it, so the next sync fills it in again.
// Crew slots pin too — a corrected purser's name used to snap back on every
// sync — but only while the roster keeps naming the same person in that
// seat: a real swap on the roster still wins (see mergeLeg, rosterCrew).
const PIN_KEYS = new Set(['flight_time', 'tail', 'ctot', 'dep', 'arr', ...CREW_KEYS]);

export function setDataField(key, value) {
  // The leg is looked up ONCE, before anything is deleted. activeLeg() seeds
  // an empty dataCard identity field from the leg's top-level copy — so
  // calling it again after the delete below put the old value straight back,
  // and clearing a CTOT (or flight time, tail…) silently did nothing.
  const leg = activeLeg();
  const bag = dataCardBag();
  const empty = value === '' || value == null;
  if (empty) delete bag[key];
  else bag[key] = value;
  // Keep the leg's top-level identity fields in sync with the data card so
  // the leg-switcher chip and the depTs() sort still see edits made in the
  // data card (e.g. fixing a dep airport on the fly).
  // Crew lives at the leg's top level too, and the logbook reads that first —
  // an edit left only in the data card never reached it.
  if (leg && (LEG_IDENTITY_KEYS.includes(key) || CREW_KEYS.includes(key))) {
    if (empty) leg[key] = '';
    else leg[key] = value;
  }
  if (leg && PIN_KEYS.has(key)) {
    const pins = (leg.pinned && typeof leg.pinned === 'object') ? leg.pinned : (leg.pinned = {});
    // Flight time only. The block is the calendar's and stays the calendar's
    // (it used to be overwritten with a typed flight time and pinned).
    if (empty) delete pins[key]; else pins[key] = true;
    delete pins.block_time;
    if (!Object.keys(pins).length) delete leg.pinned;
  }
  scheduleWrite();
}
export function isPinned(key) {
  const leg = activeLeg();
  return !!(leg && leg.pinned && leg.pinned[key]);
}
export function setDataBulk(fields) {
  const bag = dataCardBag();
  const leg = activeLeg();
  for (const [k, v] of Object.entries(fields)) {
    if (v === '' || v == null) delete bag[k];
    else bag[k] = v;
    if (leg && LEG_IDENTITY_KEYS.includes(k)) {
      if (v === '' || v == null) leg[k] = '';
      else leg[k] = v;
    }
  }
  scheduleWrite();
}

// ---------- Crew registry ----------
// One global map keyed by uppercased canonical name (the calendar's
// "FIRSTNAME SURNAME" string). Each entry holds the per-person nickname,
// phone (E.164), and a flight count incremented every time a new leg
// names them. Single source of truth for what gets *displayed* anywhere
// — data card cells, leg-switcher chips, PA token expansion.

function canon(name) {
  return String(name || '').trim().toUpperCase();
}

function ensureCrewEntry(s, name) {
  if (!s.crew || typeof s.crew !== 'object') s.crew = {};
  if (!s.crew[name]) s.crew[name] = { nickname: '', phone: '', flights: 0 };
  return s.crew[name];
}

export function getCrew(name) {
  const k = canon(name);
  if (!k) return null;
  const entry = read().crew?.[k];
  if (!entry) return null;
  return {
    name: k,
    nickname: entry.nickname || '',
    phone: entry.phone || '',
    note: entry.note || '',
    color: entry.color || '',
    flights: entry.flights | 0,
  };
}
// The colour tag the pilot gave this person (crew.js CREW_COLORS id, '' none).
export function setCrewColor(name, color) {
  const k = canon(name);
  if (!k) return;
  const s = read();
  const entry = ensureCrewEntry(s, k);
  if (color) entry.color = String(color); else delete entry.color;
  scheduleWrite();
}
// Everyone in the registry, for the crew notes window: name, nickname,
// note, colour, flights together.
export function allCrew() {
  return Object.keys(read().crew || {}).map(getCrew).filter(Boolean);
}

// The pilot's own note about a crew member — kept with the person, so it's
// there on every flight with them.
export function setCrewNote(name, note) {
  const k = canon(name);
  if (!k) return;
  const s = read();
  const entry = ensureCrewEntry(s, k);
  const t = String(note || '').trim();
  if (t) entry.note = t; else delete entry.note;
  scheduleWrite();
}

export function setCrewNickname(name, nickname) {
  const k = canon(name);
  if (!k) return;
  const s = read();
  const entry = ensureCrewEntry(s, k);
  entry.nickname = String(nickname || '').trim();
  scheduleWrite();
}

export function setCrewPhone(name, phone) {
  const k = canon(name);
  if (!k) return;
  const s = read();
  const entry = ensureCrewEntry(s, k);
  // Strip everything that isn't a digit or leading +; WhatsApp's wa.me
  // wants digits only, but storing the + lets the editor round-trip.
  entry.phone = String(phone || '').trim().replace(/[^\d+]/g, '');
  scheduleWrite();
}

// Display this crew member's nickname if one is set, otherwise the
// canonical name. Single funnel — speeches.js, data-card.js, and the
// leg-switcher all use this so nicknames stay consistent everywhere.
export function displayCrew(name) {
  const k = canon(name);
  if (!k) return '';
  const nick = read().crew?.[k]?.nickname;
  return (nick && nick.trim()) || k;
}

// Walk every stored leg (current + history) and return ALL legs that
// named `name`. Most recent first. Used by the "last flight with" popup.
// Every past (flown) leg that ARRIVED at the given airport, newest first —
// powers the airport-info popup's "past flights to here" list. Future legs
// are excluded so upcoming duty doesn't show as history.
export function allLegsToAirport(icao) {
  const k = String(icao || '').trim().toUpperCase();
  if (!k) return [];
  const now = Date.now();
  const all = everyLeg();
  const hits = all.filter(leg => {
    if (String(leg.arr || '').trim().toUpperCase() !== k) return false;
    const ts = depTs(leg);
    return !Number.isFinite(ts) || ts <= now;
  });
  hits.sort((a, b) => (depTs(b) || 0) - (depTs(a) || 0));
  return hits;
}

// Per-airport notes (keyed by ICAO). Free text the pilot keeps about a
// station — parking, customs, good coffee, whatever.
export function getAirportNote(icao) {
  const k = String(icao || '').trim().toUpperCase();
  if (!k) return '';
  const notes = read().airportNotes || {};
  return notes[k] || '';
}
export function setAirportNote(icao, text) {
  const k = String(icao || '').trim().toUpperCase();
  if (!k) return;
  const s = read();
  if (!s.airportNotes || typeof s.airportNotes !== 'object') s.airportNotes = {};
  const t = String(text || '');
  if (!s.airportNotesAt || typeof s.airportNotesAt !== 'object') s.airportNotesAt = {};
  if (t !== (s.airportNotes[k] || '')) { if (t) s.airportNotesAt[k] = Date.now(); else delete s.airportNotesAt[k]; }
  if (t) s.airportNotes[k] = t;
  else delete s.airportNotes[k];
  scheduleWrite();
}
// When a note was last updated (ms, or 0 when unknown).
export function airportNoteAt(icao) { return Number((read().airportNotesAt || {})[String(icao || '').trim().toUpperCase()]) || 0; }
export function airportSocialAt(icao) { return Number((read().airportSocialAt || {})[String(icao || '').trim().toUpperCase()]) || 0; }
// The feed's dates (Apple Notes' modification time), replacing the old set.
export function setAirportSocialDates(map) {
  const out = {};
  for (const [code, v] of Object.entries(map || {})) {
    const t = typeof v === 'number' ? v : Date.parse(v);
    if (code && t > 0) out[String(code).trim().toUpperCase()] = t;
  }
  read().airportSocialAt = out;
  scheduleWrite();
}

// "Social" per-airport note — mirror of the personal note but fed by the
// weekly external sync. Also editable by hand until a feed overwrites it.
export function getAirportSocial(icao) {
  const k = String(icao || '').trim().toUpperCase();
  if (!k) return '';
  const notes = read().airportSocial || {};
  return notes[k] || '';
}
export function setAirportSocial(icao, text) {
  const k = String(icao || '').trim().toUpperCase();
  if (!k) return;
  const s = read();
  if (!s.airportSocial || typeof s.airportSocial !== 'object') s.airportSocial = {};
  const t = String(text || '');
  if (t) s.airportSocial[k] = t;
  else delete s.airportSocial[k];
  scheduleWrite();
}
// Bulk-replace the whole social map — used by the weekly feed sync. Keys
// normalise to UPPERCASE ICAO; empty values are dropped.
export function setAirportSocialAll(map) {
  if (!map || typeof map !== 'object') return;
  const next = {};
  for (const [code, val] of Object.entries(map)) {
    const k = String(code || '').trim().toUpperCase();
    const t = String(val == null ? '' : val).trim();
    if (k && t) next[k] = t;
  }
  read().airportSocial = next;
  scheduleWrite();
}

// Every leg this pilot owns, wherever it lives: the active duty period,
// the archived duty records, and the CSV backfill. Returns the LIVE objects
// (not copies) so callers that write through a leg still persist.
//
// Five readers used to open-code this walk and each one would have needed
// teaching about a new bucket. They all come through here now.
export function everyLeg() {
  const s = read();
  const out = [];
  for (const leg of s.current.legs || []) out.push(leg);
  for (const flight of s.history || []) {
    for (const leg of flight.legs || []) out.push(leg);
  }
  for (const leg of s.imported || []) out.push(leg);
  return out;
}

export function getImportedLegs() { return read().imported || []; }

// ---------- Duties (non-flight calendar events) ----------
export function getDuties() { return read().duties || []; }

// Same authority rule as flights: the calendar owns the FUTURE, the device
// owns the past. A duty still in the feed is replaced by its latest version;
// a future one gone from the feed was cancelled, so it goes; a past one is
// history and stays even after the feed stops listing it.
export function syncDuties(incoming, now = Date.now()) {
  const s = read();
  const old = Array.isArray(s.duties) ? s.duties : [];
  const inc = new Map();
  // A merged run (mergeRuns: twelve one-day vacation events → one entry)
  // answers for every member's uid, so single days saved before the merge
  // existed are replaced, not kept beside it as past history.
  const memberOf = new Map();
  for (const d of incoming || []) {
    if (!d || !d.uid) continue;
    inc.set(d.uid, d);
    for (const u of d.uids || []) memberOf.set(u, d.uid);
  }
  const out = [];
  let added = 0, removed = 0;
  for (const d of old) {
    if (inc.has(d.uid)) { out.push(inc.get(d.uid)); inc.delete(d.uid); continue; }
    if (memberOf.has(d.uid)) continue;
    if ((d.end || d.start) < now) { out.push(d); continue; }
    removed++;
  }
  for (const d of inc.values()) { out.push(d); added++; }
  out.sort((a, b) => a.start - b.start);
  s.duties = out;
  scheduleWrite();
  return { added, removed, total: out.length };
}

// Drop the whole CSV backfill. Legs that were merged INTO an existing leg
// are not undone — those edits are indistinguishable from the pilot's own
// by the time they land — so the toast tells the truth about that.
export function clearImportedLegs() {
  const s = read();
  const n = (s.imported || []).length;
  s.imported = [];
  scheduleWrite();
  return n;
}

// Backfill flown history from a sector CSV.
//
// Deliberately NOT appendLegs(): that function exists to land the next duty
// period, so it moves legIndex onto what it added and treats incoming data as
// authoritative. A backfill wants the opposite of both. Here the CSV only ever
// FILLS GAPS on a leg the app already knows — a SID typed in after the flight,
// or a crew correction, outranks a bulk import every time — and the active leg
// is left exactly where it was.
export function addImportedLegs(legs) {
  if (!Array.isArray(legs) || !legs.length) return { added: 0, updated: 0 };
  const s = read();
  if (!Array.isArray(s.imported)) s.imported = [];
  const pool = everyLeg();
  const SEED = ['cpt', 'fo'];
  let added = 0, updated = 0;
  const fresh = [];

  for (const leg of legs) {
    if (!leg || typeof leg !== 'object') continue;
    if (!leg.dataCard || typeof leg.dataCard !== 'object') leg.dataCard = {};
    if (!leg.ticks    || typeof leg.ticks    !== 'object') leg.ticks    = {};
    if (!leg.notes    || typeof leg.notes    !== 'object') leg.notes    = {};
    // The data-card editor reads crew off dataCard, the logbook off either.
    for (const k of SEED) {
      if (!leg.dataCard[k] && leg[k]) leg.dataCard[k] = leg[k];
    }
    // Checked against the batch as well as the store: a sector genuinely can
    // appear twice in one export (an augmented crew files one record each).
    const dupIdx = pool.findIndex(l => sameSector(l, leg));
    if (dupIdx >= 0) {
      const have = pool[dupIdx];
      // An earlier import kept a rescheduled copy that never flew (no
      // off-block): the flown copy's times, tail and actuals replace it.
      if (have.src === 'csv' && !(have.dataCard && have.dataCard.off_block) && leg.dataCard.off_block) {
        for (const k of ['dep_time', 'arr_date', 'arr_time', 'arr_year', 'tail', 'flight_time']) if (leg[k]) have[k] = leg[k];
        have.dataCard = { ...(have.dataCard || {}), ...leg.dataCard };
        updated++;
        continue;
      }
      if (fillEmptyFrom(have, leg)) updated++;
      continue;
    }
    fresh.push(leg);
    pool.push(leg);
    added++;
  }

  s.imported = s.imported.concat(fresh);
  s.imported.sort((a, b) => (depTs(a) || 0) - (depTs(b) || 0));
  // Crew registry: same bump appendLegs does, so "most flown with" and the
  // nickname/phone book see everyone from the backfill too.
  for (const leg of fresh) {
    const seen = new Set();
    for (const k of CREW_KEYS) {
      const v = ((leg[k] || (leg.dataCard && leg.dataCard[k]) || '')).trim().toUpperCase();
      if (v) seen.add(v);
    }
    for (const name of seen) {
      const entry = ensureCrewEntry(s, name);
      entry.flights = (entry.flights | 0) + 1;
    }
  }
  scheduleWrite();
  return { added, updated };
}

// Same flight number, same DAY, same ROUTE.
//
// Stricter than findDuplicateLegIdx (what the roster sync uses) in two ways,
// both learned from real data:
//
//  • It never matches on flight number alone. findDuplicateLegIdx falls back
//    to that when either side is undated — right for a roster re-paste, badly
//    wrong for a backfill, where an undated leg sitting in the app swallowed
//    the oldest sector in the CSV carrying that number and was retro-dated to
//    it (a TLV-BCN with no date became a 2020 flight on the first test run).
//
//  • It compares the route. One flight number really can fly two different
//    sectors in a day: LY322 on 20.03.2023 operated MRS-TLV *and* FCO-TLV,
//    and LY343 on 01.12.2022 has a TLV-ZRH plus a TLV-TLV air-turnback.
//    Matching on number and date alone threw the second one away.
//
// Same number, same day, SAME route is still treated as one flight even when
// the times differ — that is a schedule revision filed twice (LY1002 JFK-TLV
// appears at 19:40 and 21:40 on the same tail), not two flights, because
// nobody flies the same aircraft over the same route twice in two hours.
function sameSector(a, b) {
  const fa = digitsOf(a.flight);
  if (!fa || fa !== digitsOf(b.flight)) return false;
  if (!a.dep_date || !b.dep_date || a.dep_date !== b.dep_date) return false;
  // Years are stored as numbers by the roster and as strings by older
  // migrations, so compare numerically or 2026 !== '2026' splits a match.
  if (a.dep_year && b.dep_year && Number(a.dep_year) !== Number(b.dep_year)) return false;
  const code = (v) => String(v || '').trim().toUpperCase();
  if (code(a.dep) && code(b.dep) && code(a.dep) !== code(b.dep)) return false;
  if (code(a.arr) && code(b.arr) && code(a.arr) !== code(b.arr)) return false;
  return true;
}

// Copy anything `source` carries into slots `target` has left empty. Never
// overwrites. Returns true when it actually changed something.
function fillEmptyFrom(target, source) {
  let touched = false;
  const isEmpty = (v) => v === '' || v == null;
  for (const [k, v] of Object.entries(source)) {
    if (k === 'dataCard' || k === 'ticks' || k === 'notes') continue;
    if (isEmpty(v)) continue;
    if (isEmpty(target[k])) { target[k] = v; touched = true; }
  }
  if (source.dataCard && typeof source.dataCard === 'object') {
    if (!target.dataCard || typeof target.dataCard !== 'object') target.dataCard = {};
    for (const [k, v] of Object.entries(source.dataCard)) {
      if (isEmpty(v)) continue;
      if (isEmpty(target.dataCard[k])) { target.dataCard[k] = v; touched = true; }
    }
  }
  return touched;
}

export function allLegsWith(name) {
  const k = canon(name);
  if (!k) return [];
  const namesInLeg = (leg) => {
    const set = new Set();
    for (const f of CREW_KEYS) {
      const v = (leg?.[f] || (leg?.dataCard && leg.dataCard[f]) || '').trim().toUpperCase();
      if (v) set.add(v);
    }
    return set;
  };
  const allLegs = everyLeg();
  // Sort by dep_date+dep_time DESC, fall back to lexical so legs with no
  // schedule still come through stable.
  allLegs.sort((a, b) => (depTs(b) || 0) - (depTs(a) || 0));
  return allLegs.filter(leg => namesInLeg(leg).has(k));
}

// Convenience wrapper — kept for callers that just want the most-recent.
export function lastLegWith(name) {
  return allLegsWith(name)[0] || null;
}

// ---------- Legs (multi-flight roster) ----------
export function getLegs() { return read().current.legs || []; }

// Set a dataCard field on ANY stored leg — the active duty's legs or one in
// history — matched by the same identity the logbook rows use. The logbook is
// where a pilot naturally records what was actually flown (SID / STAR) after
// the fact, and that leg is usually not the active one.
// Crew lives on the leg AND on its dataCard, and every reader checks the
// top-level slot first — so writing only the dataCard leaves the edit
// invisible. These keys get mirrored to both.
const MIRROR_TO_LEG = new Set(CREW_FIELDS);

export function setStoredLegField(match, key, value) {
  const same = (l) =>
    String(l.flight   || '') === String(match.flight   || '') &&
    String(l.dep_date || '') === String(match.dep_date || '') &&
    String(l.dep      || '') === String(match.dep      || '') &&
    String(l.arr      || '') === String(match.arr      || '') &&
    // Year, or a backfilled logbook edits the wrong flight: LY5 TLV-LAX
    // flew on 10.06 in BOTH 2024 and 2025, and without this the two are
    // one record and whichever sorts first swallows the other's edits.
    // Only compared when both sides carry one, so legacy undated legs
    // still match.
    (!match.dep_year || !l.dep_year
      || Number(match.dep_year) === Number(l.dep_year));
  const leg = everyLeg().find(same);
  if (!leg) return false;
  if (!leg.dataCard || typeof leg.dataCard !== 'object') leg.dataCard = {};
  const blank = (value === '' || value == null);
  if (blank) delete leg.dataCard[key];
  else leg.dataCard[key] = value;
  if (MIRROR_TO_LEG.has(key)) {
    if (blank) delete leg[key];
    else leg[key] = value;
  }
  scheduleWrite();
  return true;
}
export function getLegIndex() { return read().current.legIndex || 0; }

// Used by app.js's maybeAutoJumpToCurrentLeg cooldown. Persisted so a quick
// page reload doesn't keep overriding a manual leg pick the user just made.
// Additive — no schema bump; absent key reads as 0.
export function getLastBootJumpAt() { return Number(read().lastBootJumpAt || 0); }
export function setLastBootJumpAt(ts) {
  const s = read();
  s.lastBootJumpAt = Number(ts) || 0;
  scheduleWrite();
}
export function getLeg(i) {
  const c = read().current;
  const idx = (typeof i === 'number') ? i : (c.legIndex || 0);
  return c.legs?.[idx] || null;
}
export function setLegs(legs) {
  const c = read().current;
  c.legs = Array.isArray(legs) ? legs.slice() : [];
  c.legIndex = 0;
  scheduleWrite();
}
export function setLegIndex(i) {
  const c = read().current;
  const max = (c.legs?.length || 1) - 1;
  c.legIndex = Math.max(0, Math.min(max, i | 0));
  scheduleWrite();
}
export function clearLegs() {
  const c = read().current;
  c.legs = [];
  c.legIndex = 0;
  scheduleWrite();
}

// Append new legs to the persistent list, sort the whole list by UTC dep
// time, then point legIndex at the most-recent of the new entries so the
// data card switches to it.
//
// Each new leg gets its own dataCard/ticks/notes bags. Identity fields
// (flight/tail/dep/arr/flight_time/ctot) and crew fields (cpt/fo/cc1..cc5)
// are seeded into the leg's dataCard so the data card has somewhere to
// read from on first switch.
//
// DEDUPE: if an incoming leg matches an existing leg by flight number
// (and dep_date, when both sides have one) the incoming data is MERGED
// into the existing leg instead of creating a duplicate. Merge rule:
// incoming values win for any non-empty field, so the QR scanner / roster
// re-paste act as "use the updated information" without wiping data the
// existing leg already carries.
//
// Returns { index, added, replaced } so the caller can craft the right
// toast ("Added 3 flights" vs "Updated ELY27") without inspecting state.
export function appendLegs(newLegs) {
  if (!Array.isArray(newLegs) || !newLegs.length) {
    return { index: read().current.legIndex || 0, added: 0, replaced: 0 };
  }
  const c = read().current;
  const existing = Array.isArray(c.legs) ? c.legs : [];
  // Seed bags on each incoming leg up front so the merge has something
  // to copy from on the dataCard side.
  // 'dh' belongs here too — without it deadhead crew never reached the
  // dataCard, so it was lost the moment a leg was merged by a later sync.
  const SEED_KEYS = LEG_IDENTITY_KEYS.concat(CREW_FIELDS);
  for (const leg of newLegs) {
    if (!leg.dataCard || typeof leg.dataCard !== 'object') leg.dataCard = {};
    if (!leg.ticks    || typeof leg.ticks    !== 'object') leg.ticks    = {};
    if (!leg.notes    || typeof leg.notes    !== 'object') leg.notes    = {};
    // block_time is the SCHEDULED block from the roster, refreshed on every
    // sync so a dispatch correction reaches the logbook. actual_flight_time /
    // to_role / ldg_role / max_g start empty; the GPS detector fills them.
    if (!leg.dataCard.block_time) {
      leg.dataCard.block_time = leg.flight_time || leg.dataCard.flight_time || '';
    }
    for (const k of SEED_KEYS) {
      if (leg.dataCard[k] == null && leg[k] != null && leg[k] !== '') {
        leg.dataCard[k] = leg[k];
      }
    }
  }

  // Partition incoming: merge into existing dupes vs. truly new entries.
  const toAdd = [];
  let mostRecentlyTouched = null;  // reference to whatever leg lives in the
                                   // combined array — used to land legIndex
                                   // on the right thing after the sort.
  let replaced = 0;
  for (const fresh of newLegs) {
    const dupIdx = findDuplicateLegIdx(fresh, existing);
    if (dupIdx >= 0) {
      mergeLeg(existing[dupIdx], fresh);
      mostRecentlyTouched = existing[dupIdx];
      replaced++;
      continue;
    }
    // ...and against the legs queued by THIS call. One sync can hand us the
    // same flight twice — the roster commonly carries a provisional entry with
    // no times and a later one with the schedule (often a different tail after
    // an aircraft change). Comparing only against `existing` let both through,
    // so the list ended up with the flight twice: the dated copy in its right
    // place and the dateless copy dumped at the very end, which is exactly the
    // out-of-sequence mess this looked like.
    const queuedIdx = findDuplicateLegIdx(fresh, toAdd);
    if (queuedIdx >= 0) {
      mergeLeg(toAdd[queuedIdx], fresh);
      mostRecentlyTouched = toAdd[queuedIdx];
      replaced++;
      continue;
    }
    // Remember whom the roster named in each seat, so a later hand edit can
    // tell a roster swap from the same roster re-synced (mergeLeg).
    const freshTail = String(fresh.tail || fresh.dataCard.tail || '').trim().toUpperCase();
    if (freshTail) fresh.rosterTail = freshTail;
    if (CREW_KEYS.some(k => String(fresh[k] || fresh.dataCard[k] || '').trim())) {
      fresh.rosterCrew = Object.fromEntries(CREW_KEYS.map(k => [k, String(fresh[k] || fresh.dataCard[k] || '')]));
    }
    toAdd.push(fresh);
    mostRecentlyTouched = fresh;
  }

  // Sort the combined list by UTC dep time so the switcher stays ordered.
  const combined = existing.concat(toAdd);
  combined.sort((a, b) => depTs(a) - depTs(b));

  // Land legIndex: prefer a newly-added leg if there is one (existing
  // behaviour — that's the most useful focus point), otherwise land on
  // the last leg we replaced so the user can see the updated values.
  let landIdx = 0;
  if (toAdd.length) {
    landIdx = combined.indexOf(toAdd[0]);
  } else if (mostRecentlyTouched) {
    landIdx = combined.indexOf(mostRecentlyTouched);
  }
  c.legs = combined;
  c.legIndex = Math.max(0, landIdx);
  // Bump the crew registry's flight count for every name on each newly
  // added leg. Replaced legs don't bump — the count already covered them.
  // Dedupe per leg so the same person showing on top-level and dataCard
  // doesn't count twice.
  if (toAdd.length) {
    const s = read();
    for (const leg of toAdd) {
      const seen = new Set();
      for (const k of CREW_KEYS) {
        const v = ((leg[k] || (leg.dataCard && leg.dataCard[k]) || '')).trim().toUpperCase();
        if (v) seen.add(v);
      }
      for (const name of seen) {
        const entry = ensureCrewEntry(s, name);
        entry.flights = (entry.flights | 0) + 1;
      }
    }
  }
  scheduleWrite();
  return { index: c.legIndex, added: toAdd.length, replaced };
}

// Find an existing leg that "is the same flight" as the incoming one.
// Match by digits-only flight number primarily; if BOTH sides also have
// a dep_date, require that to match too — that handles the "same flight
// number on a different day" edge case (rare but possible across a long
// duty period).
function findDuplicateLegIdx(incoming, existing) {
  const fl = digitsOf(incoming.flight);
  if (!fl) return -1;
  for (let i = 0; i < existing.length; i++) {
    const e = existing[i];
    if (digitsOf(e.flight) !== fl) continue;
    if (incoming.dep_date && e.dep_date && incoming.dep_date !== e.dep_date) continue;
    // Same flight number, same dd.mm, DIFFERENT year = a different flight.
    if (incoming.dep_year && e.dep_year && incoming.dep_year !== e.dep_year) continue;
    return i;
  }
  return -1;
}
function digitsOf(s) {
  return String(s == null ? '' : s).replace(/\D/g, '').replace(/^0+/, '');
}

// Merge `source` into `target` in place. Used when an incoming leg dupes
// an existing one — incoming data wins for anything it actually carries,
// but the existing values stay for whatever the incoming side left empty.
//
// No pre-departure lock — the user asked for the calendar to always be
// authoritative. If dispatch updates crew or flight_time minutes before
// pushback, the resync overrides the local copy. Manual edits made in
// the cockpit will be re-overwritten on the next sync; that's the
// trade-off, and it's correct for this pilot's workflow.
function mergeLeg(target, source) {
  // An OLDER issue of this duty than the one already merged (roster_at, the
  // slip's "Updated at"): Google's iCal export can hand back a stale copy
  // for a while after a roster change. It may fill a gap, never overwrite —
  // otherwise it put back the crew member the roster had swapped out and
  // wiped the pilot's edit with them.
  const srcAt = Number(source.roster_at) || 0, tgtAt = Number(target.roster_at) || 0;
  if (srcAt && tgtAt && srcAt < tgtAt) {
    for (const k of ['flight','tail','dep','arr','flight_time','dep_date','dep_time','arr_date','arr_time','dep_year','arr_year']) {
      if ((target[k] == null || target[k] === '') && source[k] != null && source[k] !== '') target[k] = source[k];
    }
    target.dataCard = target.dataCard || {};
    for (const [k, v] of Object.entries(source.dataCard || {})) {
      if (CREW_FIELDS.includes(k)) continue;
      if ((target.dataCard[k] == null || target.dataCard[k] === '') && v != null && v !== '') target.dataCard[k] = v;
    }
    return;
  }
  if (srcAt > tgtAt) target.roster_at = srcAt;
  // Top-level identity + schedule fields — incoming wins for non-empty.
  // Crew belongs here too: it lives at the top level of a leg AND in the
  // dataCard, and leaving the top-level copy behind meant a re-sync showed the
  // OLD crew (the logbook reads top-level first).
  // Fields the pilot typed by hand (target.pinned, see setDataField) are
  // left exactly as typed.
  const pinned = (target.pinned && typeof target.pinned === 'object') ? target.pinned : {};
  // Tail: the last change wins. A tail typed by hand stays while the roster
  // keeps the tail it had then (rosterTail); when the roster changes the
  // aircraft after that, the roster's is the newer change — it wins and the
  // pin goes. (A leg from before rosterTail keeps its edit this once.)
  const tailIn = String(source.tail || (source.dataCard && source.dataCard.tail) || '').trim().toUpperCase();
  if (tailIn) {
    if (pinned.tail && target.rosterTail && target.rosterTail !== tailIn) {
      delete pinned.tail;
      if (target.dataCard) target.dataCard.tail = tailIn;
    }
    target.rosterTail = tailIn;
    if (target.pinned && !Object.keys(target.pinned).length) delete target.pinned;
  }
  for (const k of ['flight','tail','dep','arr','flight_time','ctot',
                   'dep_date','dep_time','arr_date','arr_time','dep_year','arr_year',
                   'pickup','pickup_taxi','pickup_home','pickup_home_taxi',
                   ...CREW_FIELDS]) {
    if (pinned[k]) continue;
    if (source[k] != null && source[k] !== '') target[k] = source[k];
  }
  // dataCard merge — incoming wins per key for non-empty values. block_time
  // used to be frozen at whatever the leg first showed, which left the logbook
  // stuck on a stale block even after dispatch corrected it; the calendar is
  // the authority, so it now refreshes like everything else. actual_flight_time
  // is NOT touched here — it's airborne time, measured (GPS) or typed. What the
  // calendar does report after a flight is off-block / on-block, which arrives
  // as off_block / on_block / actual_block_time and merges like any field.
  target.dataCard = target.dataCard || {};
  // block_time is the calendar's whatever an older version pinned: a typed
  // flight time used to be copied into it and locked, and the next sync now
  // puts the calendar's block back.
  if (pinned.block_time) delete pinned.block_time;
  for (const [k, v] of Object.entries(source.dataCard || {})) {
    if (pinned[k]) continue;
    if (v != null && v !== '') target.dataCard[k] = v;
  }
  // Crew: when the incoming leg names ANYONE, its list is the whole crew.
  // Merging only non-empty values meant a slot was never cleared — someone
  // taken off the roster (a swap, a dropped extra pilot, a smaller cabin)
  // stayed on the card for good beside their replacement. An incoming leg
  // with no crew at all (a provisional roster entry) leaves the crew alone.
  //
  // Deadheads are different: the pilot adds them by hand, and the roster
  // rarely lists them, so "the roster's list is the whole list" would wipe a
  // hand-typed deadhead on every calendar sync. Keep everyone already there
  // and add whoever the roster names.
  //
  // A slot the pilot typed (pinned) keeps the typed name while the roster
  // still names whoever it named before; `rosterCrew` remembers that. When
  // the roster names someone else there, that's a real change — it wins and
  // the pin goes. (A leg from before rosterCrew existed keeps its edit.)
  const srcCrew = (k) => String(source[k] || (source.dataCard && source.dataCard[k]) || '');
  if (CREW_KEYS.some(k => srcCrew(k).trim())) {
    const seen = (target.rosterCrew && typeof target.rosterCrew === 'object') ? target.rosterCrew : {};
    const same = (a, b) => String(a || '').trim().toUpperCase() === String(b || '').trim().toUpperCase();
    // Before v447 a cabin with no purser was stored one seat up (its first
    // flight attendant as cc1). Now that the roster's cc1 is empty and that
    // same person is its cc2, move what the pilot typed down with its seat;
    // a purser typed into cc1 stays the purser.
    if (!srcCrew('cc1').trim() && String(seen.cc1 || '').trim() && same(seen.cc1, srcCrew('cc2'))) {
      for (let i = CABIN_KEYS.length - 1; i > 0; i--) {
        const k = CABIN_KEYS[i], up = CABIN_KEYS[i - 1];
        seen[k] = seen[up] || '';
        if (i > 1 && pinned[up]) {
          pinned[k] = true; delete pinned[up];
          target[k] = target.dataCard[k] = target[up] || target.dataCard[up] || '';
        }
      }
      seen.cc1 = '';
    }
    for (const k of CREW_KEYS) {
      const v = srcCrew(k);
      if (pinned[k]) {
        if (!(k in seen) || same(seen[k], v)) { seen[k] = v; continue; }
        delete pinned[k];
      }
      seen[k] = v;
      target[k] = v;
      if (v) target.dataCard[k] = v; else delete target.dataCard[k];
    }
    target.rosterCrew = seen;
    if (target.pinned && !Object.keys(target.pinned).length) delete target.pinned;
  }
  const dhIn = srcCrew('dh').split(',').map(x => x.trim()).filter(Boolean);
  if (dhIn.length) {
    const have = String(target.dh || target.dataCard.dh || '').split(',').map(x => x.trim()).filter(Boolean);
    const seen = new Set(have.map(x => x.toUpperCase()));
    for (const n of dhIn) if (!seen.has(n.toUpperCase())) { have.push(n); seen.add(n.toUpperCase()); }
    target.dh = target.dataCard.dh = have.join(', ');
  }
  // Ticks: union — a tick on either side stays. Otherwise an incoming
  // empty checklist would wipe the local one.
  target.ticks = target.ticks || {};
  for (const [k, v] of Object.entries(source.ticks || {})) {
    if (v) target.ticks[k] = v;
  }
  // Notes: incoming wins for non-empty.
  target.notes = target.notes || {};
  for (const [k, v] of Object.entries(source.notes || {})) {
    if (v && String(v).trim()) target.notes[k] = v;
  }
  // Re-mirror identity fields into dataCard so the data card / leg
  // switcher see a single source of truth.
  for (const k of ['flight','tail','dep','arr','flight_time','ctot']) {
    if (target[k] != null && target[k] !== '') target.dataCard[k] = target[k];
  }
}

// Authoritative calendar sync — calendar is the source of truth for
// FUTURE roster-style legs only. Past legs (already flown) are kept
// forever regardless of whether they're still in the calendar, so the
// pilot's logbook never silently shrinks.
//
// Steps:
//   1. appendLegs(incoming) — dedupe + merge as before.
//   2. PRUNE: a leg with a roster fingerprint (flight + dep_date) AND
//      a future arr_time gets removed only if it's not in `incoming`.
//      Past legs are always kept. Manually-typed legs (no dep_date)
//      are always kept.
//
// The previous auto-archive was wrong — it hid past flights from the
// leg switcher. Removed. All legs (history + future) stay in
// current.legs so the leg switcher walks the whole career.
//
// Pruning is local-only. Nothing is ever pushed back to Google Calendar
// or to ops — secret iCal URLs are read-only by design.
//
// Returns { index, added, replaced, pruned } so the UI can craft an
// honest summary toast.
// The calendar's actual off/on-block times, copied onto every stored copy of
// that sector. appendLegs merges only into the current duty's legs, but the
// same flight can also sit in History or the CSV backfill, and the logbook
// may be showing that copy. Actuals are measured fact, so they overwrite.
const ACTUAL_KEYS = ['off_block', 'on_block', 'actual_block_time'];
function spreadActuals(incoming) {
  const withActual = (incoming || []).filter(l => l && l.dataCard && l.dataCard.actual_block_time);
  if (!withActual.length) return 0;
  let n = 0;
  const pool = everyLeg();
  for (const src of withActual) {
    for (const leg of pool) {
      if (!sameSector(leg, src)) continue;
      if (!leg.dataCard || typeof leg.dataCard !== 'object') leg.dataCard = {};
      for (const k of ACTUAL_KEYS) {
        const v = src.dataCard[k];
        if (v && leg.dataCard[k] !== v) { leg.dataCard[k] = v; n++; }
      }
    }
  }
  return n;
}

export function syncFromCalendar(incoming) {
  const append = appendLegs(incoming || []);
  spreadActuals(incoming);

  const c = read().current;
  const now = Date.now();
  const incomingKeys = new Set(
    (Array.isArray(incoming) ? incoming : [])
      .map(l => fingerprintLeg(l))
      .filter(Boolean)
  );
  const feedAt = Math.max(0, ...(Array.isArray(incoming) ? incoming : []).map(l => Number(l && l.roster_at) || 0));
  let pruned = 0;
  if (incomingKeys.size) {
    const keep = [];
    (c.legs || []).forEach((leg) => {
      const fp = fingerprintLeg(leg);
      // No fingerprint = manually entered → always keep.
      if (!fp) { keep.push(leg); return; }
      // Roster leg in the incoming set → keep (will have been merged).
      if (incomingKeys.has(fp)) { keep.push(leg); return; }
      // Roster leg NOT in the incoming set: only prune if it's still in
      // the future. Past flights stay forever — they're the logbook.
      const arrAt = arrTs(leg);
      if (Number.isFinite(arrAt) && arrAt < now) { keep.push(leg); return; }
      // Issued more recently than anything in this feed, within the last
      // day: the feed is a stale copy that predates this duty, not a roster
      // that dropped it (see mergeLeg / roster_at).
      const at = Number(leg.roster_at) || 0;
      if (at && at > feedAt && now - at < 24 * 3600000) { keep.push(leg); return; }
      pruned++;
    });
    if (pruned) {
      c.legs = keep;
      if (c.legIndex >= keep.length) c.legIndex = Math.max(0, keep.length - 1);
    }
  }

  scheduleWrite();
  return {
    index:    c.legIndex,
    added:    append.added,
    replaced: append.replaced,
    pruned,
  };
}

// Stable fingerprint for a roster-shaped leg — used by syncFromCalendar's
// prune step. Manually-typed legs (no dep_date) return '' so they're
// always kept. The flight number is digit-only so leading zeros + LY/ELY
// prefix differences don't cause spurious mismatches.
function fingerprintLeg(leg) {
  const flight = String(leg?.flight || '').replace(/\D/g, '').replace(/^0+/, '');
  const date   = String(leg?.dep_date || '');
  if (!flight || !date) return '';
  // The year belongs in the fingerprint: without it ELY337 on 14.07.2025 and
  // ELY337 on 14.07.2026 hash to the same key, so the sync treats one as a
  // duplicate of the other and the prune step can delete the wrong leg.
  const year = String(leg?.dep_year || '');
  return year ? `${flight}@${date}.${year}` : `${flight}@${date}`;
}

function arrTs(leg) {
  return legTs(leg?.arr_date, leg?.arr_time, leg?.arr_year || leg?.dep_year);
}

// Delete a single leg by index. Adjusts legIndex if the deleted leg was
// before or at the current one.
export function deleteLeg(idx) {
  const c = read().current;
  if (!Array.isArray(c.legs) || idx < 0 || idx >= c.legs.length) return;
  c.legs.splice(idx, 1);
  if (idx < c.legIndex) c.legIndex--;
  if (c.legIndex >= c.legs.length) c.legIndex = Math.max(0, c.legs.length - 1);
  scheduleWrite();
}

// Combine a leg's dep_date (dd.mm) + dep_time (HH:MM UTC) into a comparable
// timestamp. Used by appendLegs to keep the list time-sorted. Unsortable
// legs go to the END of the list (MAX_SAFE_INTEGER, not NaN).
function depTs(leg) {
  // legTs, not dateTs: a leg with no stored year is legacy history and must
  // resolve into the PAST. Using the forward-rolling guess here is what put
  // old flights at the end of the list — see the note in dates.js.
  const ts = legTs(leg?.dep_date, leg?.dep_time, leg?.dep_year);
  if (Number.isFinite(ts)) return ts;
  // A hand-made blank leg has no dep_date yet — sort it by when it was
  // created so it lands among "now" flights (after everything already
  // flown, before scheduled future legs), not dumped at the very end.
  if (leg?.created_at) return Number(leg.created_at);
  return Number.MAX_SAFE_INTEGER;
}

// Clear just the ticks (and notes) on the *active leg* (or top-level
// current if there are no legs) — used by the checklist card's reset
// button and the "Reset all" flow. Other legs keep their ticks.
export function resetTicks() {
  const leg = activeLeg();
  const tgt = leg || read().current;
  tgt.ticks = {};
  tgt.notes = {};
  scheduleWrite();
}

// Wipe the active leg's data card (V-speeds, fuel, ATIS, SOB, route, crew, …).
// Used by "Reset all" — caller is responsible for re-applying the active
// leg's metadata afterwards if they want the flight identity preserved.
export function clearDataCard() {
  const leg = activeLeg();
  const tgt = leg || read().current;
  tgt.dataCard = {};
  scheduleWrite();
}

// Append a brand-new empty leg (everything typed by hand) and make it the
// active one. Used by the "Blank flight" option in the New-flight sheet —
// distinct from calendar/roster legs so it has no identity fields to seed.
// Appends at the end (empty dep_date sorts last) so it never disturbs the
// real roster order. Returns the new leg's index.
export function addBlankLeg() {
  const c = read().current;
  if (!Array.isArray(c.legs)) c.legs = [];
  const leg = {
    flight: '', tail: '', dep: '', arr: '', flight_time: '', ctot: '',
    dep_date: '', dep_time: '', arr_date: '', arr_time: '',
    dep_year: '', arr_year: '',
    ...Object.fromEntries(CREW_FIELDS.map(k => [k, ''])),
    // Creation time — used to position the undated blank leg chronologically
    // in the switcher (see depTs) so it sits among "now" flights.
    created_at: Date.now(),
    dataCard: {}, ticks: {}, notes: {},
  };
  c.legs.push(leg);
  c.legIndex = c.legs.length - 1;
  scheduleWrite();
  return c.legIndex;
}

// ---------- Speeches ----------
// ---------- My notes (Notes tab) ----------
export function getMyNotes() { return read().myNotes; }
export function getMyNote(id) { return read().myNotes.find(n => n.id === id) || null; }
export function addMyNote(name) {
  const n = { id: 'n' + Date.now().toString(36), name: String(name || 'Note').trim() || 'Note', html: '', updatedAt: Date.now() };
  read().myNotes.push(n);
  scheduleWrite();
  return n;
}
export function renameMyNote(id, name) {
  const n = getMyNote(id);
  if (n && String(name || '').trim()) { n.name = String(name).trim(); scheduleWrite(); }
}
// A tab's colour (a palette key, '' for none) and subject (free text, '' for none).
export function setMyNoteMeta(id, { color, group } = {}) {
  const n = getMyNote(id);
  if (!n) return;
  if (color !== undefined) { if (color) n.color = String(color); else delete n.color; }
  if (group !== undefined) { const g = String(group || '').trim(); if (g) n.group = g; else delete n.group; }
  scheduleWrite();
}
export function setMyNoteHtml(id, html) {
  const n = getMyNote(id);
  if (!n) return;
  const h = String(html || '');
  if (h !== n.html) n.updatedAt = Date.now();
  n.html = h; scheduleWrite();
}
export function deleteMyNote(id) {
  const s = read();
  s.myNotes = s.myNotes.filter(n => n.id !== id);
  scheduleWrite();
}
// Notes from a file (Notes → Edit → Import notes…): a note whose name
// matches one of the pilot's tabs is added BELOW what's there, under a
// divider; any other becomes a new tab. Nothing is replaced.
// An export file (export.js) added to this iPad. Only adds: a note or tab
// that isn't here comes in; one that is, with different text, gets the
// new text under a divider; the same text twice is skipped. Crew notes,
// colours and nicknames fill what's empty; flights merge like a sector
// import (past) or a roster (future). Returns what was added.
export function mergeExport(parts, divider = '<b>— imported —</b>') {
  const s = read();
  const out = { notes: 0, airportNotes: 0, crew: 0, speeches: 0, legs: 0 };
  const has = (whole, part) => String(whole || '').includes(String(part || '').trim());
  const norm = (x) => String(x || '').trim().toLowerCase();
  for (const n of parts.myNotes || []) {
    const name = String(n && n.name || '').trim(), html = String(n && n.html || '');
    if (!name || !html) continue;
    const mine = s.myNotes.find(m => norm(m.name) === norm(name));
    if (mine && has(mine.html, html)) continue;
    if (mine) mine.html = mine.html ? `${mine.html}<br><br>${divider}<br>${html}` : html;
    else s.myNotes.push({ id: 'n' + Date.now().toString(36) + out.notes, name, html });
    out.notes++;
  }
  for (const k of ['airportNotes', 'airportSocial']) {
    if (!s[k] || typeof s[k] !== 'object') s[k] = {};
    for (const [code, v] of Object.entries(parts[k] || {})) {
      if (!v) continue;
      const cur = s[k][code];
      if (cur && has(cur, v)) continue;
      s[k][code] = cur ? `${cur}<br><br>${divider}<br>${v}` : v;
      if (k === 'airportNotes') out.airportNotes++;
    }
  }
  for (const [name, c] of Object.entries(parts.crew || {})) {
    const k = canon(name);
    if (!k || !c) continue;
    const e = ensureCrewEntry(s, k);
    let touched = false;
    if (c.note && !has(e.note, c.note)) { e.note = e.note ? `${e.note}\n— imported —\n${c.note}` : c.note; touched = true; }
    for (const f of ['color', 'nickname', 'phone']) if (c[f] && !e[f]) { e[f] = c[f]; touched = true; }
    if (touched) out.crew++;
  }
  for (const sp of parts.speeches || []) {
    if (!sp || !sp.name) continue;
    const same = s.speeches.find(x => x.id === sp.id || (norm(x.name) === norm(sp.name) && x.bodyEn === sp.bodyEn && x.bodyHe === sp.bodyHe));
    if (same) continue;
    s.speeches.push({ ...sp, id: s.speeches.some(x => x.id === sp.id) ? 'sp-' + Math.random().toString(36).slice(2, 8) : sp.id });
    out.speeches++;
  }
  // Flights already here get the file's typed data in their empty fields.
  const legs = fillExisting((parts.legs || []).filter(l => l && l.dep_date), out);
  const now = Date.now();
  const future = legs.filter(l => (depTs(l) || 0) > now), past = legs.filter(l => !((depTs(l) || 0) > now));
  if (past.length) out.legs += addImportedLegs(past.map(l => ({ ...l }))).added;
  if (future.length) out.legs += appendLegs(future.map(l => ({ ...l }))).added || 0;
  flush();
  return out;
}

export function importMyNotes(list, divider = '') {
  const s = read(), out = { appended: 0, added: 0 };
  const norm = (x) => String(x || '').trim().toLowerCase();
  for (const n of list || []) {
    const name = String(n && n.name || '').trim(), html = String(n && n.html || '');
    if (!name || !html) continue;
    const mine = s.myNotes.find(m => norm(m.name) === norm(name));
    if (mine) {
      mine.html = mine.html ? `${mine.html}<br><br>${divider}<br>${html}` : html;
      out.appended++;
    } else {
      s.myNotes.push({ id: 'n' + Date.now().toString(36) + out.added, name, html });
      out.added++;
    }
  }
  flush();
  return out;
}
// An imported file's airport notes go into each airport's Personal note:
// below what's there (under the divider), or as the note; the same text
// already in the note is skipped, so importing twice adds nothing.
export function importAirportNotes(map, divider = '') {
  const out = { appended: 0, added: 0, same: 0 };
  for (const [code0, html0] of Object.entries(map || {})) {
    const code = String(code0 || '').trim().toUpperCase(), html = String(html0 || '').trim();
    if (!/^[A-Z0-9]{3,4}$/.test(code) || !html) continue;
    const cur = getAirportNote(code);
    if (cur && cur.includes(html)) { out.same++; continue; }
    setAirportNote(code, cur ? `${cur}<br><br>${divider}<br>${html}` : html);
    if (cur) out.appended++; else out.added++;
  }
  return out;
}
export function orderMyNotes(ids) {
  const s = read(), by = new Map(s.myNotes.map(n => [n.id, n]));
  const out = ids.map(id => by.get(id)).filter(Boolean);
  for (const n of s.myNotes) if (!out.includes(n)) out.push(n);
  s.myNotes = out;
  scheduleWrite();
}

export function getSpeeches() { return read().speeches; }
export function getSpeech(id) { return read().speeches.find(s => s.id === id); }
export function addSpeech(name) {
  const s = read();
  const id = 'sp-' + Math.random().toString(36).slice(2, 8);
  s.speeches.push({ id, name: name || 'New PA', bodyEn: '', bodyHe: '' });
  scheduleWrite();
  return id;
}
export function renameSpeech(id, name) {
  const sp = read().speeches.find(x => x.id === id);
  if (sp) { sp.name = name; scheduleWrite(); }
}
export function setSpeechBody(id, lang, body) {
  const sp = read().speeches.find(x => x.id === id);
  if (!sp) return;
  if (lang === 'he') sp.bodyHe = body;
  else sp.bodyEn = body;
  scheduleWrite();
}
export function deleteSpeech(id) {
  const s = read();
  s.speeches = s.speeches.filter(x => x.id !== id);
  scheduleWrite();
}
export function moveSpeech(id, delta) {
  const list = read().speeches;
  const i = list.findIndex(x => x.id === id);
  const j = i + delta;
  if (i < 0 || j < 0 || j >= list.length) return;
  [list[i], list[j]] = [list[j], list[i]];
  scheduleWrite();
}

// ---------- New Flight / history ----------
export function newFlight() {
  const s = read();
  const hadContent =
    Object.keys(s.current.ticks).length > 0 ||
    Object.keys(s.current.dataCard).length > 0 ||
    Object.keys(s.current.notes).length > 0;
  if (hadContent) {
    s.history.unshift({ ...s.current, ended: Date.now() });
    s.history = s.history.slice(0, HISTORY_MAX);
  }
  s.current = newFlightRecord();
  scheduleWrite();
  return s.current;
}
export function getHistory() { return read().history; }
export function deleteHistoryEntry(id) {
  const s = read();
  s.history = s.history.filter(h => h.id !== id);
  scheduleWrite();
}

// ---------- Export / Import / Reset ----------
export function exportJson() { return JSON.stringify(read(), null, 2); }

// "Add what's missing" from a backup: nothing on this device is changed or
// removed — flights, duties, crew, notes and PAs the backup has and this
// device doesn't are added. Same rule as the calendar: the device's own edits
// win. Returns what was added, for the toast.
// A flight that's on both sides (the calendar put it here before the backup
// came in): what the pilot typed on it — T/O and LDG roles, crew names, the
// data card, notes, ticks — fills whatever's empty here. Never overwrites.
const blank = (v) => v == null || v === '';
function fillLegFrom(mine, theirs) {
  let n = 0;
  for (const bag of ['dataCard', 'ticks', 'notes']) {
    const src = theirs && theirs[bag];
    if (!src || typeof src !== 'object') continue;
    if (!mine[bag] || typeof mine[bag] !== 'object') mine[bag] = {};
    for (const [k, v] of Object.entries(src)) if (!blank(v) && blank(mine[bag][k])) { mine[bag][k] = v; n++; }
  }
  for (const [k, v] of Object.entries(theirs || {})) {
    if (k === 'dataCard' || k === 'ticks' || k === 'notes' || blank(v) || typeof v === 'object') continue;
    if (blank(mine[k])) { mine[k] = v; n++; }
  }
  return n;
}
const legKeyOf = (l) => [String(l.flight || '').replace(/\D/g, '').replace(/^0+/, ''), l.dep_date, l.dep_year, l.dep, l.arr].join('|');
// Fill the flights already here from `list`; returns the ones that aren't.
function fillExisting(list, out) {
  const here = new Map(everyLeg().map(l => [legKeyOf(l), l]));
  const rest = [];
  for (const l of list) {
    const mine = here.get(legKeyOf(l));
    if (!mine) { rest.push(l); continue; }
    if (fillLegFrom(mine, l)) out.filled = (out.filled || 0) + 1;
  }
  return rest;
}

export function mergeStateFrom(raw) {
  const other = migrate(JSON.parse(raw));
  const s = read();
  const added = { legs: 0, duties: 0, crew: 0, notes: 0, airportNotes: 0, speeches: 0, filled: 0 };
  const key = legKeyOf;
  // Flights on both sides: the backup's typed data fills the empty fields.
  fillExisting([
    ...(other.history || []).flatMap(h => h.legs || []),
    ...(other.imported || []),
    ...((other.current && other.current.legs) || []),
  ], added);
  const have = new Set(everyLeg().map(key));
  // Duty records: a whole record when it's new, else only its missing legs.
  const histIds = new Set(s.history.map(h => h.id));
  for (const h of other.history || []) {
    const legs = (h.legs || []).filter(l => !have.has(key(l)));
    if (!legs.length) continue;
    legs.forEach(l => have.add(key(l)));
    added.legs += legs.length;
    if (!histIds.has(h.id)) s.history.push({ ...h, legs });
    else s.imported.push(...legs);
  }
  for (const l of [...(other.imported || []), ...((other.current && other.current.legs) || [])]) {
    if (have.has(key(l))) continue;
    have.add(key(l)); s.imported.push(l); added.legs++;
  }
  const dutyIds = new Set(s.duties.map(d => d.uid));
  for (const d of other.duties || []) if (d && !dutyIds.has(d.uid)) { s.duties.push(d); added.duties++; }
  s.duties.sort((a, b) => a.start - b.start);
  for (const [name, c] of Object.entries(other.crew || {})) {
    const mine = s.crew[name];
    if (!mine) { s.crew[name] = c; added.crew++; continue; }
    for (const f of ['nickname', 'phone', 'note', 'color']) if (!mine[f] && c[f]) mine[f] = c[f];
  }
  for (const k of ['airportNotes', 'airportSocial']) {
    s[k] = s[k] || {};
    for (const [code, v] of Object.entries(other[k] || {})) if (v && !s[k][code]) { s[k][code] = v; if (k === 'airportNotes') added.airportNotes++; }
  }
  const myIds = new Set((s.myNotes || []).map(n => n.id));
  for (const n of other.myNotes || []) if (!myIds.has(n.id)) { s.myNotes.push(n); added.notes++; }
  const spIds = new Set(s.speeches.map(x => x.id));
  for (const x of other.speeches || []) if (!spIds.has(x.id)) { s.speeches.push(x); added.speeches++; }
  flush();
  return added;
}
export function importJson(json) {
  const parsed = JSON.parse(json);
  cache = migrate(parsed);
  flush();
  return cache;
}

// Single-leg export/import — used by the QR share path. Each payload is
// just one flight's worth of data: identity, dataCard, ticks. History and
// template aren't included (those are device-local concepts and shouldn't
// follow a single flight across devices).
//
// The wire format is aggressively compact so the QR stays at a low
// version and scans reliably from across the cockpit. Two tricks:
//   1. Long field names → 2-letter short keys (see K_SHORT). Cuts ~40%.
//   2. Empty/null/'' values are dropped entirely.
// Ticks become a flat array of ticked item ids (timestamps stripped — the
// receiving device just needs to know the box is checked). Notes are
// dropped unless non-empty.
//
// Wire shape:
//   { v: 7, k: 'l', l: { <compact-leg-fields>, tk: [...item-ids] } }

const K_SHORT = {
  // Identity / scheduling
  flight: 'f',  tail: 't',  dep: 'd',  arr: 'a',
  flight_time: 'ft', ctot: 'c',
  dep_date:'dd', dep_time:'dt', arr_date:'ad', arr_time:'at',
  dep_year:'dy', arr_year:'ay',
  // Takeoff perf
  v1: 'v1', vr: 'vr', v2: 'v2', n1: 'n1', flaps: 'fl',
  // Fuel
  trip_fuel: 'tf', block_fuel: 'bf',
  // SOB / ATIS
  sob_total: 'sb', atis: 'as', atis_note: 'an', atis_read: 'ar',
  // Crew
  // Crew — generated from crew.js so a new slot travels in share links
  // automatically. cc9+ / rp / dh had no code, and packLeg drops any field
  // without one: deadheads never made it into a shared flight at all.
  cpt: 'cp', fo: 'fo', dh: 'dh',
  ...Object.fromEntries(CABIN_KEYS.map((k, i) => [k, 'c' + (i + 1)])),
  cpt2: 'p2', fo2: 'f2', fo3: 'f3',
};
const K_LONG = Object.fromEntries(Object.entries(K_SHORT).map(([l, s]) => [s, l]));
// Links shared before v18 carried relief pilots as r1..r3: first officers.
Object.assign(K_LONG, { r1: 'fo2', r2: 'fo3', r3: 'fo3' });

function packLeg(leg) {
  const out = {};
  // Data card + identity only. The user asked for the smallest QR that
  // still carries the flight: tail, flight #, and the data card content
  // (V-speeds, N1, flaps, fuel, ATIS, SOB, dep/arr/flight_time/ctot,
  // crew). Checklist ticks are intentionally NOT shipped — the receiving
  // pilot runs their own checklist; sending ticks would just bloat the
  // QR and push the version up out of camera-scannable range.
  for (const k of ['flight','tail','dep','arr','flight_time','ctot']) {
    const v = leg[k];
    if (v != null && v !== '') out[K_SHORT[k]] = v;
  }
  for (const [k, v] of Object.entries(leg.dataCard || {})) {
    if (v == null || v === '') continue;
    const sk = K_SHORT[k];
    if (sk && out[sk] == null) out[sk] = v;
  }
  return out;
}

function unpackLeg(packed) {
  // Build the full leg shape the rest of the code expects.
  const leg = {
    flight: '', tail: '', dep: '', arr: '', flight_time: '',
    dep_date: '', dep_time: '', arr_date: '', arr_time: '',
    ctot: '',
    dataCard: {}, ticks: {}, notes: {},
  };
  // Identity / scheduling fields land both at top-level and in dataCard
  // (storage.appendLegs would do this anyway, but we do it here so the
  // pack→unpack round-trip is loss-free).
  const identityKeys = ['flight','tail','dep','arr','flight_time','ctot','dep_date','dep_time','arr_date','arr_time'];
  for (const [sk, v] of Object.entries(packed)) {
    if (sk === 'tk' || sk === 'nt') continue;
    const longKey = K_LONG[sk];
    if (!longKey) continue;
    if (identityKeys.includes(longKey)) leg[longKey] = v;
    leg.dataCard[longKey] = v;
  }
  if (Array.isArray(packed.tk)) {
    const now = Date.now();
    for (const s of packed.tk) {
      // Inverse of packLeg's "i-" stripping: bare ids get "i-" prepended,
      // anything that was custom is prefixed with "!" in packLeg and we
      // strip that here.
      const id = (s && s[0] === '!') ? s.slice(1) : ('i-' + s);
      leg.ticks[id] = now;
    }
  }
  if (packed.nt && typeof packed.nt === 'object') {
    Object.assign(leg.notes, packed.nt);
  }
  return leg;
}

export function exportLeg(idx) {
  const c = read().current;
  const i = (typeof idx === 'number')
    ? idx
    : Math.max(0, c.legIndex | 0);
  let leg;
  if (!Array.isArray(c.legs) || !c.legs.length) {
    // No legs → synthesise one from the top-level current bag so single-
    // flight users can still share what they've got.
    leg = {
      flight:      c.dataCard.flight || '',
      tail:        c.dataCard.tail   || '',
      dep:         c.dataCard.dep    || '',
      arr:         c.dataCard.arr    || '',
      flight_time: c.dataCard.flight_time || '',
      ctot:        c.dataCard.ctot   || '',
      dep_date: '', dep_time: '', arr_date: '', arr_time: '',
      dataCard: c.dataCard,
      ticks:    c.ticks,
      notes:    c.notes,
    };
  } else {
    leg = c.legs[Math.max(0, Math.min(c.legs.length - 1, i))];
  }
  return JSON.stringify({ v: VERSION, k: 'l', l: packLeg(leg) });
}

// Accepts a leg payload (as produced by exportLeg) and appends it to the
// current flight's legs[]. Returns the new leg's index so the caller can
// switch to it. Throws if the payload doesn't look like a leg envelope.
export function importLeg(json) {
  const parsed = (typeof json === 'string') ? JSON.parse(json) : json;
  if (!parsed || !parsed.l || (parsed.k !== 'l' && parsed.kind !== 'leg')) {
    throw new Error('Not a Flight Card leg payload');
  }
  // Back-compat: older exports used the verbose envelope { kind:'leg', leg:{...} }.
  // We can still import those by treating .leg as the unpacked shape.
  const packedOrFull = parsed.l || parsed.leg;
  const leg = (parsed.k === 'l') ? unpackLeg(packedOrFull) : clone(packedOrFull);
  return appendLegs([leg]);
}
export function resetAll() {
  cache = freshState();
  flush();
  return cache;
}

window.addEventListener('pagehide', flush);
window.addEventListener('beforeunload', flush);
