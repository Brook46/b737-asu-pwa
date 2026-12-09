// answer.js — the on-device AI's job, as pure logic (no model here):
// the prompt it gets (only the numbered sources from your manuals), and the
// [1] [2] references in what it writes turned into tappable numbers.
import { isHebrew } from './hebrew.js?v=39';

// The AI's instructions. Small models need them short, firm and shown by
// example: the direct answer first, then only the details that matter.
const RULES = `You answer a Boeing 737 pilot's question using ONLY the numbered excerpts from the pilot's manuals.
Rules:
1. Answer in 2 to 4 short, plain sentences. The first sentence answers the question directly. The next ones explain it: why it happens, what the pilot sees, or what to do — only what the excerpts say.
2. Write like a captain explaining to a first officer: simple words, no introductions, no general statements, no page or revision numbers.
3. Keep the manual's names for switches, lights, systems and limits.
4. After every sentence put the excerpt number in square brackets, like [1].
5. If the excerpts answer only part of the question, give that part and say in one short sentence what they do not cover.
6. Only if the excerpts have nothing at all to do with the question, reply only: NOT_FOUND`;
const EXAMPLE = [
  { role: 'user', content: 'Excerpts:\n\n[1] FCOM 9.9.9 — EXAMPLE SYSTEM\nThe example pump runs when its switch is ON. With the switch OFF, the standby supply takes over after 10 seconds. A LOW PRESSURE light shows pressure below 1,000 psi.\n\n[2] FCOM 9.9.8 — EXAMPLE SYSTEM\nThe example system has two pumps.\n\nQuestion: what happens when the example pump switch is off?' },
  { role: 'assistant', content: 'The standby supply takes over after 10 seconds [1]. Until it does, pressure can drop, and the LOW PRESSURE light comes on below 1,000 psi [1].' },
];
// For the online models (Gemini, GPT, Claude, Groq's big ones): they read
// more pages, so they're asked for a complete answer — the direct answer,
// then the conditions, numbers and crew actions the pages give — still only
// from the pages, each point with its page number.
const RULES_BIG = `You answer a Boeing 737 NG pilot's question using ONLY the numbered excerpts from the pilot's own FCOM / FCTM.
How to answer:
- First sentence: the direct answer.
- Then what a pilot needs from the excerpts: conditions, limits and numbers, what the crew sees (lights, messages, indications) and what to do. Use short bullet points ("- ") when there are several facts or steps; at most 6 bullets.
- Keep the manual's exact names for switches, lights, systems and limits, and its exact numbers.
- Put the excerpt number in square brackets after every sentence or bullet, like [2]. Use only numbers of excerpts that say it.
- Several excerpts may be about other things: ignore those.
- If the excerpts answer only part of the question, answer that part and say in one sentence what they do not cover. Do not add anything from general knowledge.
- Only if no excerpt is about the question at all, reply only: NOT_FOUND`;
export function messages(q, sources, { big = false } = {}) {
  const he = isHebrew(q);
  const ctx = sources.map((s, i) => `[${i + 1}] ${s.manual}${s.label ? ' ' + s.label : ''}${s.section ? ' — ' + s.section : ''}\n${s.text}`).join('\n\n');
  return [
    { role: 'system', content: (big ? RULES_BIG : RULES) + (he ? '\nThe question is in Hebrew: answer in Hebrew, keeping switch names, limits and abbreviations in English.' : '') },
    ...(big ? [] : EXAMPLE),
    { role: 'user', content: `Excerpts:\n\n${ctx}\n\nQuestion: ${q}` },
  ];
}
export const notFound = (text) => /^\s*NOT[_ ]?FOUND\b/i.test(String(text || '').replace(/<think>[\s\S]*?(<\/think>|$)/g, ''));

// A complex question → a few short searches in the manual's own terms
// (system and component names), one per line.
export function queryMessages(q, { hebrew = false } = {}) {
  const he = hebrew ? [{ role: 'system', content: 'Some of the documents are in Hebrew (the operations manual): add a 4th line, a short Hebrew search of 2 to 4 words.' }] : [];
  return [
    { role: 'system', content: 'You help search a Boeing 737 NG FCOM / FCTM. Turn the pilot\'s question into 3 short English search queries of 2 to 5 words, using the manual\'s system and component names (for example: "landing gear transfer unit", "hydraulic system A pumps", "engine failure after V1"). One query per line, nothing else.' },
    { role: 'user', content: 'Question: with both packs off what happens to the cabin pressure?' },
    { role: 'assistant', content: 'both packs off\ncabin pressurization loss\nrecirculation fans ventilation' },
    ...he,
    { role: 'user', content: 'Question: ' + q },
  ];
}
export function parseQueries(text) {
  return String(text || '').replace(/<think>[\s\S]*?(<\/think>|$)/g, '').split('\n')
    .map(l => l.replace(/^[\s\-*•\d.)"']+|["']+$/g, '').trim()).filter(l => l && l.split(/\s+/).length <= 8).slice(0, 4);
}

// For a Hebrew question the AI can also give the English search words.
export function keywordMessages(q) {
  return [
    { role: 'system', content: 'Translate the pilot\'s question into English Boeing 737 FCOM search keywords. Reply with 2 to 6 keywords only, no sentence.' },
    { role: 'user', content: q },
  ];
}

// Every sentence carries its source: the model's own [n] when it gave one,
// otherwise the source whose words the sentence shares most (small models
// often put the numbers on a line of their own). Lines of bare numbers go.
const words = (s) => new Set((String(s).toLowerCase().match(/[a-z0-9\u05D0-\u05EA]{3,}/g) || []));
export function attachCites(text, sources, { drop = true } = {}) {
  seenS = new Set();
  const clean = String(text || '').replace(/<think>[\s\S]*?(<\/think>|$)/g, '').trim();
  const src = (sources || []).map(x => words(x.text || ''));
  const CITE = /\[(\d+(?:\s*[,–-]\s*\d+)*)\]/;
  return clean.split('\n').map(line => {
    if (/^\s*(\[\d+(?:\s*[,–-]\s*\d+)*\]\s*)+$/.test(line)) return null;
    // An echoed excerpt title ("FCOM 2.20.5 — AIR SYSTEMS", "Excerpts:").
    if (line.length < 80 && /^\s*(\[\d+\]\s*)?(FCOM|FCTM|QRH|OM ?A|Other)\b/.test(line) && !/[.!?]\s*(\[\d+\])?\s*$/.test(line)) return null;
    if (/^\s*(excerpts?|answer)\s*:?\s*$/i.test(line)) return null;
    // "[1] The valve…" — a number in front: the sentence's own match decides.
    line = line.replace(/^(\s*(?:[-*•]|\d+[.)])?\s*)(?:\[\d+(?:\s*[,–-]\s*\d+)*\]\s*)+/, '$1');
    // "…light. [1] It closes" — the number belongs to the sentence before its full stop.
    line = line.replace(/([.!?])\s*((?:\[\d+(?:\s*[,–-]\s*\d+)*\]\s*)+)/g, (m, p, c) => ` ${c.trim()}${p} `).replace(/\s+$/, '');
    return line.replace(/[^.!?\n]+[.!?]*/g, (sent) => {
      if (CITE.test(sent) || isHebrew(sent) || !/[A-Za-z]{3}/.test(sent)) return sent;   // Hebrew: can't be matched to English pages
      const w = [...words(sent)];
      if (w.length < 3) return sent;
      let best = -1, score = 0;
      src.forEach((sw, i) => { const n = w.filter(x => sw.has(x)).length / w.length; if (n > score) { score = n; best = i; } });
      if (score >= 0.45) return sent.replace(/([.!?]*)(\s*)$/, ` [${best + 1}]$1$2`);
      // Not in the excerpts: a long sentence the model made up is left out.
      return drop && w.length >= 8 && score < 0.2 ? '' : sent;
    });
  }).filter(l => l !== null && l.replace(/^[\s\-*•\d.)]*$/, '') !== '').map(l => dedupePhrase(l)).join('\n')
    // The same sentence twice (models copy a heading or repeat a line): once.
    .replace(/[^.!?\n]+[.!?]*/g, (sent) => { const k = norm(sent); if (k.length < 12) return sent; if (seenS.has(k)) return ''; seenS.add(k); return sent; })
    .split('\n').filter(l => l.replace(/^[\s\-*•\d.)]*$/, '') !== '').join('\n');
}
const norm = (s) => String(s).toLowerCase().replace(/\[\d+(?:\s*[,–-]\s*\d+)*\]/g, '').replace(/[^a-z0-9\u05D0-\u05EA]+/g, ' ').trim();
let seenS = new Set();
const dedupePhrase = (s) => { let out = s, prev; do { prev = out; out = out.replace(/\b((?:[\w./-]+\s+){0,7}[\w./-]+)\s+\1\b/gi, (m, g) => m.slice(m.length - g.length)); } while (out !== prev); return out; };

// Text with [n] → safe HTML with cite buttons; numbers outside 1..max dropped.
export function citeHtml(text, max, btn) {
  const esc = (s) => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const clean = String(text || '').replace(/<think>[\s\S]*?(<\/think>|$)/g, '').trim();
  const lines = clean.split(/\n+/).map(l => l.trim()).filter(Boolean);
  const inline = (l) => esc(l)
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/\s*\[(\d+(?:\s*[,–-]\s*\d+)*)\]/g, (m, g) => { const b = g.split(/\s*[,–-]\s*/).map(Number).filter(n => n >= 1 && n <= max).map(n => btn(n - 1)).join(''); return b ? ' ' + b : ''; });
  const bullets = lines.filter(l => /^[-*•]\s|^\d+[.)]\s/.test(l));
  if (bullets.length >= 1 && bullets.length >= lines.length - 1) {
    const head = lines.filter(l => !bullets.includes(l));
    return head.map(l => `<p>${inline(l)}</p>`).join('') + `<ul>${bullets.map(l => `<li>${inline(l.replace(/^[-*•]\s|^\d+[.)]\s/, ''))}</li>`).join('')}</ul>`;
  }
  return lines.map(l => `<p>${inline(l)}</p>`).join('');
}

// What is read aloud: no reference numbers, no markup.
export function speakable(text) {
  return String(text || '').replace(/<think>[\s\S]*?(<\/think>|$)/g, '').replace(/\s*\[\d+(?:\s*[,–-]\s*\d+)*\]/g, '').replace(/\*\*/g, '').replace(/^[-*•]\s/gm, '').replace(/\s+/g, ' ').trim();
}

// Which sources the answer leans on, in order, with the sentences each one
// backs: [{ n: 0-based source, said: 'sentence…' }].
export function usedSources(text) {
  const out = new Map();
  for (const sent of String(text || '').split(/(?<=[.!?\]])\s+|\n+/)) {
    const ns = [...sent.matchAll(/\[(\d+(?:\s*[,–-]\s*\d+)*)\]/g)].flatMap(m => m[1].split(/\s*[,–-]\s*/).map(Number));
    const said = sent.replace(/\s*\[\d+(?:\s*[,–-]\s*\d+)*\]/g, '').replace(/^[-*•]\s*/, '').trim();
    for (const n of ns) { if (!out.has(n - 1)) out.set(n - 1, []); if (said) out.get(n - 1).push(said); }
  }
  return [...out].filter(([n]) => n >= 0).map(([n, said]) => ({ n, said: said.join(' ') }));
}
