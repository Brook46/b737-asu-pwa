// hebrew.js — Hebrew questions against English manuals. Pure logic, no DOM.
// A pilot's Hebrew words are turned into the manual's English words with a
// small aviation glossary (two-word terms first, then single words, with the
// Hebrew prefixes ו ה ב ל מ ש כ peeled off). Words it doesn't know are kept,
// so a Hebrew manual (OM A) still matches them.

export const isHebrew = (s) => /[֐-׿]/.test(String(s || ''));

const PHRASES = {
  'רוח צד': 'crosswind', 'רוח גב': 'tailwind', 'רוח פנים': 'headwind', 'טייס אוטומטי': 'autopilot', 'מצערת אוטומטית': 'autothrottle',
  'היפוך דחף': 'thrust reverser', 'יחידת כוח עזר': 'apu', 'כוח עזר': 'apu', 'מרכז כובד': 'cg', 'רשימת תיוג': 'checklist', 'כן נסע': 'gear',
  'כני נסע': 'gear', 'מזג אוויר': 'weather', 'גובה תא': 'cabin altitude', 'לחץ תא': 'cabin pressure', 'כשל מנוע': 'engine failure',
  'אש במנוע': 'engine fire', 'שריפת מנוע': 'engine fire', 'מהירות יתר': 'overspeed', 'זווית התקפה': 'angle of attack', 'מעגל חשמלי': 'circuit',
  'מפסק זרם': 'circuit breaker', 'גישה מוחמצת': 'missed approach', 'גו אראונד': 'go-around', 'הסטת מסלול': 'diversion', 'ירידת חירום': 'emergency descent',
  'נחיתה בהולכה ידנית': 'manual landing', 'נחיתה אוטומטית': 'autoland', 'מערכת הידראולית': 'hydraulic system', 'דלק נמוך': 'low fuel',
  'אובדן לחץ': 'depressurization', 'עשן בתא': 'smoke', 'נורת אזהרה': 'warning light', 'מאוורר סחרור': 'recirculation fan', 'לחצן אש': 'fire switch',
  'שני המנועים': 'both engines', 'שני הפקים': 'both packs', 'שני המזגנים': 'both packs',
};
const WORDS = {
  'מנוע': 'engine', 'מנועים': 'engine', 'אש': 'fire', 'שריפה': 'fire', 'עשן': 'smoke', 'אדים': 'fumes', 'דלק': 'fuel', 'מיכל': 'tank',
  'הידראוליקה': 'hydraulic', 'הידראולי': 'hydraulic', 'הידראולית': 'hydraulic', 'חשמל': 'electrical', 'חשמלי': 'electrical', 'גנרטור': 'generator',
  'מצבר': 'battery', 'סוללה': 'battery', 'לחץ': 'pressure', 'לחוץ': 'pressurization', 'תא': 'cabin', 'גובה': 'altitude', 'מהירות': 'speed',
  'נחיתה': 'landing', 'המראה': 'takeoff', 'גישה': 'approach', 'גלגלים': 'gear', 'בלמים': 'brake', 'בלם': 'brake', 'מדפים': 'flaps', 'מדף': 'flaps',
  'סלאטים': 'slats', 'הגה': 'rudder', 'מאזנות': 'aileron', 'מייצב': 'stabilizer', 'טרים': 'trim', 'מצערת': 'thrust lever', 'מצערות': 'thrust lever',
  'דחף': 'thrust', 'קרח': 'ice', 'הקרחה': 'icing', 'הפשרה': 'anti-ice', 'מיזוג': 'pack', 'מזגן': 'pack', 'מזגנים': 'pack', 'פק': 'pack', 'פקים': 'pack',
  'אוויר': 'air', 'דימום': 'bleed', 'בליד': 'bleed', 'שסתום': 'valve', 'שסתומים': 'valve', 'משאבה': 'pump', 'משאבות': 'pump', 'חיישן': 'sensor',
  'אזהרה': 'warning', 'התראה': 'caution', 'נורה': 'light', 'נורית': 'light', 'אורות': 'lights', 'מתג': 'switch', 'מתגים': 'switch', 'פאנל': 'panel',
  'ניווט': 'navigation', 'רדיו': 'radio', 'מכ״ם': 'radar', 'מכם': 'radar', 'רוח': 'wind', 'מסלול': 'runway', 'נסיעה': 'taxi', 'הסעה': 'taxi',
  'דחיפה': 'pushback', 'כבוי': 'off', 'כבויים': 'off', 'דלוק': 'on', 'כשל': 'failure', 'תקלה': 'failure', 'חירום': 'emergency', 'פינוי': 'evacuation',
  'חמצן': 'oxygen', 'מסכה': 'mask', 'מסכות': 'mask', 'דלת': 'door', 'דלתות': 'door', 'חלון': 'window', 'מטען': 'cargo', 'נוסעים': 'passenger',
  'צוות': 'crew', 'משקל': 'weight', 'מאוורר': 'fan', 'מאווררים': 'fan', 'טמפרטורה': 'temperature', 'חום': 'temperature', 'התחממות': 'overheat',
  'רעידות': 'vibration', 'רעידה': 'vibration', 'שמן': 'oil', 'הצתה': 'ignition', 'התנעה': 'start', 'הנעה': 'start', 'כיבוי': 'shutdown',
  'מפסק': 'breaker', 'אוטומטי': 'auto', 'ידני': 'manual', 'גיבוי': 'standby', 'סטנדביי': 'standby', 'חלופי': 'alternate', 'חלופית': 'alternate',
  'ראשי': 'main', 'שמאל': 'left', 'שמאלי': 'left', 'ימין': 'right', 'ימני': 'right', 'שני': 'both', 'שניהם': 'both', 'שתי': 'both',
  'מערכת': 'system', 'מערכות': 'system', 'נוהל': 'procedure', 'נהלים': 'procedure', 'מגבלות': 'limitations', 'מגבלה': 'limit',
  'ירידה': 'descent', 'טיפוס': 'climb', 'שיוט': 'cruise', 'סחרור': 'recirculation', 'אוורור': 'ventilation', 'כנף': 'wing', 'כנפיים': 'wing',
  'היגוי': 'steering', 'צמיג': 'tire', 'צמיגים': 'tire', 'מגבים': 'wiper', 'פיטו': 'pitot', 'הזדקרות': 'stall', 'ספויילרים': 'spoiler', 'ספוילר': 'spoiler',
  'מנגנון': 'actuator', 'מחשב': 'computer', 'תצוגה': 'display', 'מסך': 'display', 'מצפן': 'compass', 'גירוסקופ': 'gyro', 'אינרציאלי': 'irs',
  'אנטי': 'anti', 'גשם': 'rain', 'ברקים': 'lightning', 'מערבולת': 'turbulence', 'טורבולנציה': 'turbulence', 'כוח': 'power', 'מתח': 'voltage',
  'זרם': 'current', 'תדר': 'frequency', 'קצב': 'rate', 'בקרה': 'control', 'שליטה': 'control', 'הנמכה': 'descent', 'אבטחה': 'security',
};
const PREFIX = /^[והבלמשכ]/;

// One Hebrew word → its English, peeling up to two prefixes ("והמנוע" → engine).
function word(w) {
  let x = w;
  for (let k = 0; k < 3; k++) {
    if (WORDS[x]) return WORDS[x];
    if (x.length > 3 && PREFIX.test(x)) x = x.slice(1); else break;
  }
  return null;
}

// A question → { english: 'both pack off', rest: [Hebrew words it didn't know] }
export function toEnglish(q) {
  let s = String(q || '').replace(/"/g, '״').replace(/[?!.,:;()]/g, ' ');
  const out = [];
  // Two- and three-word terms first, with or without a prefix on the first word.
  for (const [he, en] of Object.entries(PHRASES).sort((a, b) => b[0].length - a[0].length)) {
    const re = new RegExp(`(^|\\s)[והבלמשכ]{0,2}${he}(?=\\s|$)`, 'g');
    if (re.test(s)) { out.push(en); s = s.replace(re, ' '); }
  }
  const rest = [];
  for (const w of s.split(/\s+/).filter(Boolean)) {
    if (!isHebrew(w)) { out.push(w); continue; }           // "APU", "FMC" typed in Latin
    const en = word(w);
    if (en) out.push(en); else if (w.length > 2) rest.push(w);
  }
  return { english: [...new Set(out)].join(' '), rest };
}

// Hebrew words in the manuals (OM A): fold the prefixes off for matching.
export function stemHe(w) {
  let x = String(w || '');
  for (let k = 0; k < 2 && x.length > 3 && PREFIX.test(x); k++) x = x.slice(1);
  return x;
}

// English → Hebrew, the same glossary read backwards: an English question can
// then also find a Hebrew document (OM A). → 'מנוע אש' or '' when no word is known.
let REV = null;
export function toHebrew(q) {
  if (!REV) {
    REV = new Map();
    for (const [he, en] of [...Object.entries(PHRASES), ...Object.entries(WORDS)]) if (!REV.has(en)) REV.set(en, he);
  }
  let s = ' ' + String(q || '').toLowerCase().replace(/[?!.,:;()"]/g, ' ').replace(/\s+/g, ' ') + ' ';
  const out = [];
  for (const en of [...REV.keys()].filter(k => k.includes(' ')).sort((a, b) => b.length - a.length)) {
    if (s.includes(' ' + en + ' ')) { out.push(REV.get(en)); s = s.replace(' ' + en + ' ', ' '); }
  }
  for (let w of s.split(' ').filter(Boolean)) {
    const he = REV.get(w) || REV.get(w.replace(/(es|s)$/, '')) || REV.get(w.replace(/(ed|ing)$/, ''));
    if (he) out.push(he);
  }
  return [...new Set(out)].join(' ');
}
