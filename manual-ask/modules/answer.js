// answer.js — the on-device AI's job, as pure logic (no model here):
// the prompt it gets (only the numbered sources from your manuals), and the
// [1] [2] references in what it writes turned into tappable numbers.
import { isHebrew } from './hebrew.js?v=11';

export function messages(q, sources) {
  const he = isHebrew(q);
  const sys = [
    'You help a Boeing 737 pilot study the company manuals.',
    'Answer ONLY from the numbered sources below. They are exact pages of the pilot\'s FCOM / FCTM.',
    'After each sentence put the number of the source it comes from in square brackets, like [1] or [2].',
    'If the sources do not answer the question, say that the manuals shown do not cover it. Never add facts from memory.',
    'Be brief: 2 to 4 short sentences, or a few short bullet points for steps.',
    'Keep switch names, limits, numbers and abbreviations exactly as written in the sources.',
    he ? 'The question is in Hebrew: answer in Hebrew, keeping the technical terms in English.' : 'Answer in English.',
  ].join(' ');
  const ctx = sources.map((s, i) => `[${i + 1}] ${s.manual}${s.label ? ' ' + s.label : ''}${s.section ? ' — ' + s.section : ''}\n${s.text}`).join('\n\n');
  return [
    { role: 'system', content: sys },
    { role: 'user', content: `Sources:\n\n${ctx}\n\nQuestion: ${q}` },
  ];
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
export function attachCites(text, sources) {
  const clean = String(text || '').replace(/<think>[\s\S]*?(<\/think>|$)/g, '').trim();
  const src = (sources || []).map(x => words(x.text || ''));
  const CITE = /\[(\d+(?:\s*[,–-]\s*\d+)*)\]/;
  return clean.split('\n').map(line => {
    if (/^\s*(\[\d+(?:\s*[,–-]\s*\d+)*\]\s*)+$/.test(line)) return null;
    // "[1] The valve…" — a number in front: the sentence's own match decides.
    line = line.replace(/^(\s*(?:[-*•]|\d+[.)])?\s*)(?:\[\d+(?:\s*[,–-]\s*\d+)*\]\s*)+/, '$1');
    // "…light. [1] It closes" — the number belongs to the sentence before its full stop.
    line = line.replace(/([.!?])\s*((?:\[\d+(?:\s*[,–-]\s*\d+)*\]\s*)+)/g, (m, p, c) => ` ${c.trim()}${p} `).replace(/\s+$/, '');
    return line.replace(/[^.!?\n]+[.!?]*/g, (sent) => {
      if (CITE.test(sent) || !/[A-Za-z\u05D0-\u05EA]{3}/.test(sent)) return sent;
      const w = [...words(sent)];
      if (w.length < 3) return sent;
      let best = -1, score = 0;
      src.forEach((sw, i) => { const n = w.filter(x => sw.has(x)).length / w.length; if (n > score) { score = n; best = i; } });
      return score >= 0.45 ? sent.replace(/([.!?]*)(\s*)$/, ` [${best + 1}]$1$2`) : sent;
    });
  }).filter(l => l !== null).join('\n');
}

// Text with [n] → safe HTML with cite buttons; numbers outside 1..max dropped.
export function citeHtml(text, max, btn) {
  const esc = (s) => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const clean = String(text || '').replace(/<think>[\s\S]*?(<\/think>|$)/g, '').trim();
  const lines = clean.split(/\n+/).map(l => l.trim()).filter(Boolean);
  const inline = (l) => esc(l)
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/\s*\[(\d+(?:\s*[,–-]\s*\d+)*)\]/g, (m, g) => ' ' + g.split(/\s*[,–-]\s*/).map(Number).filter(n => n >= 1 && n <= max).map(n => btn(n - 1)).join(''));
  const bullets = lines.filter(l => /^[-*•]\s|^\d+[.)]\s/.test(l));
  if (bullets.length >= 2 && bullets.length >= lines.length - 1) {
    const head = lines.filter(l => !bullets.includes(l));
    return head.map(l => `<p>${inline(l)}</p>`).join('') + `<ul>${bullets.map(l => `<li>${inline(l.replace(/^[-*•]\s|^\d+[.)]\s/, ''))}</li>`).join('')}</ul>`;
  }
  return lines.map(l => `<p>${inline(l)}</p>`).join('');
}

// What is read aloud: no reference numbers, no markup.
export function speakable(text) {
  return String(text || '').replace(/<think>[\s\S]*?(<\/think>|$)/g, '').replace(/\s*\[\d+(?:\s*[,–-]\s*\d+)*\]/g, '').replace(/\*\*/g, '').replace(/^[-*•]\s/gm, '').replace(/\s+/g, ' ').trim();
}
