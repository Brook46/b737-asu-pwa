// An airport's time zone, for local times next to Z: the country from
// data/divdb.json (OurAirports) → its IANA zone. Countries with one zone
// map straight; the few that matter with more (Spain's Canaries, Portugal's
// Azores and Madeira, Russia's Kaliningrad, and the big ones by longitude)
// are sorted out by ICAO prefix or position. Unknown → null (Z only).

const ONE = {
  IL:'Asia/Jerusalem', PS:'Asia/Hebron', CY:'Asia/Nicosia', GR:'Europe/Athens', TR:'Europe/Istanbul', EG:'Africa/Cairo', JO:'Asia/Amman',
  LB:'Asia/Beirut', SY:'Asia/Damascus', IQ:'Asia/Baghdad', SA:'Asia/Riyadh', AE:'Asia/Dubai', BH:'Asia/Bahrain', QA:'Asia/Qatar', KW:'Asia/Kuwait',
  OM:'Asia/Muscat', YE:'Asia/Aden', IR:'Asia/Tehran', GE:'Asia/Tbilisi', AM:'Asia/Yerevan', AZ:'Asia/Baku', UZ:'Asia/Tashkent', TM:'Asia/Ashgabat',
  TJ:'Asia/Dushanbe', KG:'Asia/Bishkek', IN:'Asia/Kolkata', LK:'Asia/Colombo', MV:'Indian/Maldives', NP:'Asia/Kathmandu', TH:'Asia/Bangkok',
  VN:'Asia/Ho_Chi_Minh', SG:'Asia/Singapore', MY:'Asia/Kuala_Lumpur', PH:'Asia/Manila', CN:'Asia/Shanghai', HK:'Asia/Hong_Kong', JP:'Asia/Tokyo', KR:'Asia/Seoul', TW:'Asia/Taipei',
  GB:'Europe/London', IE:'Europe/Dublin', FR:'Europe/Paris', BE:'Europe/Brussels', NL:'Europe/Amsterdam', LU:'Europe/Luxembourg', DE:'Europe/Berlin',
  CH:'Europe/Zurich', AT:'Europe/Vienna', IT:'Europe/Rome', MT:'Europe/Malta', SM:'Europe/San_Marino', MC:'Europe/Monaco', DK:'Europe/Copenhagen',
  NO:'Europe/Oslo', SE:'Europe/Stockholm', FI:'Europe/Helsinki', IS:'Atlantic/Reykjavik', EE:'Europe/Tallinn', LV:'Europe/Riga', LT:'Europe/Vilnius',
  PL:'Europe/Warsaw', CZ:'Europe/Prague', SK:'Europe/Bratislava', HU:'Europe/Budapest', SI:'Europe/Ljubljana', HR:'Europe/Zagreb', BA:'Europe/Sarajevo',
  RS:'Europe/Belgrade', ME:'Europe/Podgorica', MK:'Europe/Skopje', AL:'Europe/Tirane', XK:'Europe/Belgrade', BG:'Europe/Sofia', RO:'Europe/Bucharest',
  MD:'Europe/Chisinau', UA:'Europe/Kyiv', BY:'Europe/Minsk', MA:'Africa/Casablanca', DZ:'Africa/Algiers', TN:'Africa/Tunis', LY:'Africa/Tripoli',
  ET:'Africa/Addis_Ababa', KE:'Africa/Nairobi', TZ:'Africa/Dar_es_Salaam', SC:'Indian/Mahe', ZA:'Africa/Johannesburg', NG:'Africa/Lagos', GH:'Africa/Accra',
  SN:'Africa/Dakar', CV:'Atlantic/Cape_Verde', GI:'Europe/Gibraltar', AD:'Europe/Andorra', LI:'Europe/Vaduz', FO:'Atlantic/Faroe',
};
function zoneOf(icao, cc, lat, lon) {
  if (cc === 'ES') return /^GC/.test(icao) ? 'Atlantic/Canary' : 'Europe/Madrid';
  if (cc === 'PT') return /^LPP[DLITGFCHS]|^LPLA|^LPAZ/.test(icao) ? 'Atlantic/Azores' : /^LPM|^LPPS/.test(icao) ? 'Atlantic/Madeira' : 'Europe/Lisbon';
  if (cc === 'RU') return icao === 'UMKK' ? 'Europe/Kaliningrad' : lon < 48 ? 'Europe/Moscow' : lon < 55 ? 'Europe/Samara' : lon < 70 ? 'Asia/Yekaterinburg' : null;
  if (cc === 'KZ') return lon < 60 ? 'Asia/Aqtau' : 'Asia/Almaty';
  if (cc === 'US') return lon > -87 ? 'America/New_York' : lon > -102 ? 'America/Chicago' : lon > -115 ? 'America/Denver' : 'America/Los_Angeles';
  if (cc === 'CA') return lon > -80 ? 'America/Toronto' : lon > -102 ? 'America/Winnipeg' : lon > -120 ? 'America/Edmonton' : 'America/Vancouver';
  return ONE[cc] || null;
}

let idx = null;
async function index() {
  if (idx) return idx;
  const db = await (await fetch('./data/divdb.json')).json();
  idx = {};
  for (const [icao, a] of Object.entries(db.a || {})) {
    const iata = a[7];
    const z = zoneOf(icao, a[5], a[0], a[1]);
    if (!z) continue;
    idx[icao] = z;
    if (iata && !idx[iata]) idx[iata] = z;
  }
  return idx;
}
// IATA or ICAO → IANA zone (or null).
export async function tzOf(code) {
  const c = String(code || '').toUpperCase();
  if (c === 'TLV' || c === 'LLBG') return 'Asia/Jerusalem';
  try { return (await index())[c] || null; } catch { return null; }
}
export const zoneForTest = zoneOf;
// "10:30" in that zone.
export function localHm(t, tz) {
  if (!tz) return '';
  try { return new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(t)); } catch { return ''; }
}
// "Amsterdam" from "Europe/Amsterdam".
export const cityOf = (tz) => String(tz || '').split('/').pop().replace(/_/g, ' ');
