// ctot.js — the CTOT from the flight's own departure clearance, heard over
// ACARS (Airframes.io, keyless — the same feed as the ATIS).
//
// There is no open CTOT list: EUROCONTROL gives slots only to operators. But
// some airports write the slot into the datalink clearance, e.g. Amsterdam:
//   /SPLCDYA.DC1/CLD 0812 261225 EHAM PDC 546
//   ELY338 CLRD TO LLBG OFF 18L VIA REND3E … CTOT 0838-CLRD FL060 …
// Others write a TSAT (start-up approval, Helsinki, Paris) or an ADT (approved
// departure time, Edinburgh) instead. Each is shown under its own name and only
// a CTOT is ever used as a take-off slot.
// So it comes when the clearance does, only where the airport sends it and a
// volunteer's receiver heard it. No message says nothing about a slot.

const H = 3600e3;

// { kind:'CTOT'|'TSAT'|'ADT', hhmm:'08:38', ts, at } from the newest clearance
// of this flight, best kind first, or null.
// flight digits, dep ICAO, std ms.
export function parseCtot(msgs, { flight, dep, std }) {
  const n = String(flight || '').replace(/\D/g, '').replace(/^0+/, '');
  if (!n || !dep || !Number.isFinite(std) || !Array.isArray(msgs)) return null;
  const mine = new RegExp(`\\bELY0*${n} CLRD TO\\b`);
  let last = null;
  for (const m of msgs) {
    const text = String(m?.text || '').replace(/\s+/g, ' ');      // blocks wrap lines anywhere
    const at = Date.parse(m?.timestamp || m?.createdAt || '');
    if (!(at > std - 3 * H && at < std + 8 * H)) continue;       // yesterday's flight has the same number
    if (!/\/CLD \d{4} /.test(text) || !new RegExp(`\\b${dep} PDC\\b`).test(text) || !mine.test(text)) continue;
    if (!last || at > last.at) last = { at, text };
  }
  if (!last) return null;
  // "EOBT/CTOTCA24" is a phrase with the message's check code glued on, not a time.
  for (const kind of ['CTOT', 'TSAT', 'ADT']) {
    const t = new RegExp(`(?:^| )${kind}[ :]+([01]\\d|2[0-3]):?([0-5]\\d)(?=[0-9A-F]{4} ?$|\\D|$)`).exec(last.text);
    if (!t) continue;
    const d = new Date(last.at);
    let ts = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), +t[1], +t[2]);
    if (ts < last.at - 12 * H) ts += 24 * H;
    if (ts < last.at - 0.5 * H || ts > last.at + 8 * H) continue;
    return { kind, hhmm: `${t[1]}:${t[2]}`, ts, at: last.at };
  }
  return null;
}

export async function fetchCtot(q) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 12000);
  try {
    const n = String(q.flight || '').replace(/\D/g, '').replace(/^0+/, '');
    // Clearances write the number as 3 digits (ELY082) or as it is.
    const res = await fetch(`https://api.airframes.io/messages?limit=100&text=ELY${n.padStart(3, '0')}`,
      { cache: 'no-store', signal: ctl.signal });
    return res.ok ? parseCtot(await res.json(), q) : null;
  } catch { return null; }
  finally { clearTimeout(timer); }
}

// What to do with a slot that was heard: 'fill' an empty box or one the app
// filled itself; 'tell' when the pilot typed another time (theirs stays);
// 'show' a TSAT / ADT while no CTOT is there; nothing when it's already dealt with.
export function decide(found, typed, auto) {
  if (!found || (auto && auto.hhmm === found.hhmm && (auto.kind || 'CTOT') === found.kind)) return '';
  if (found.kind !== 'CTOT') return typed ? '' : 'show';
  if (typed === found.hhmm) return '';
  return !typed || (auto && auto.filled && auto.hhmm === typed) ? 'fill' : 'tell';
}
