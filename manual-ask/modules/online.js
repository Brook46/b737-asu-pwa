// online.js — an online AI with the pilot's OWN key (Gemini, OpenAI, Claude,
// Groq). The key is kept only on this device (localStorage, never in a backup
// or the repo) and the iPad talks straight to that provider. With internet the
// question and the few manual passages found go to the provider; without it
// the on-device model (ai.js) answers instead.
import * as answer from './answer.js?v=34';

export const PROVIDERS = {
  gemini: { name: 'Google Gemini', keyUrl: 'https://aistudio.google.com/apikey', note: 'Free key available. On the free tier Google may use what is sent to improve its models; a key with billing on is not used that way.' },
  openai: { name: 'OpenAI (ChatGPT)', keyUrl: 'https://platform.openai.com/api-keys', note: 'Paid per use, from your OpenAI account.' },
  anthropic: { name: 'Anthropic (Claude)', keyUrl: 'https://console.anthropic.com/settings/keys', note: 'Paid per use, from your Anthropic account.' },
  groq: { name: 'Groq', keyUrl: 'https://console.groq.com/keys', note: 'Free key with daily limits; fast open models.' },
};
const KEY = 'ma.online';
const cfg = () => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } };
export const settings = cfg;
export function setSettings(c) { try { localStorage.setItem(KEY, JSON.stringify({ ...cfg(), ...c })); } catch {} }
export const ready = () => { const c = cfg(); return !!(c.on && c.key && c.model && PROVIDERS[c.provider]); };
export const usable = () => ready() && navigator.onLine !== false;
export const label = () => { const c = cfg(); return PROVIDERS[c.provider]?.name.replace(/ \(.*\)$/, '') || 'Online'; };

const OPENAI_BASE = { openai: 'https://api.openai.com/v1', groq: 'https://api.groq.com/openai/v1' };
function headers(p, key) {
  if (p === 'gemini') return { 'content-type': 'application/json', 'x-goog-api-key': key };
  if (p === 'anthropic') return { 'content-type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' };
  return { 'content-type': 'application/json', authorization: 'Bearer ' + key };
}
async function fail(res, p) {
  let msg = '';
  try { const j = await res.json(); msg = j.error?.message || j.error?.type || j.message || ''; } catch {}
  if (res.status === 401 || res.status === 403) msg = 'the key was not accepted' + (msg ? ` (${msg})` : '');
  if (res.status === 429) msg = 'limit reached for now' + (msg ? ` (${msg})` : '');
  const e = new Error(`${PROVIDERS[p].name}: ${msg || 'error ' + res.status}`); e.status = res.status; throw e;
}

// The models this key can use, best default first.
export async function listModels(p, key) {
  let ids = [];
  if (p === 'gemini') {
    const r = await fetch('https://generativelanguage.googleapis.com/v1beta/models?pageSize=200', { headers: headers(p, key) });
    if (!r.ok) await fail(r, p);
    ids = ((await r.json()).models || []).filter(m => (m.supportedGenerationMethods || []).includes('generateContent') && /gemini/.test(m.name) && !/embed|image|tts|audio|live|vision|learnlm|robotics|computer/i.test(m.name)).map(m => m.name.replace(/^models\//, ''));
    return rankIds(ids, [/flash(?!-lite)/, /pro/, /lite/]);
  }
  if (p === 'anthropic') {
    const r = await fetch('https://api.anthropic.com/v1/models?limit=100', { headers: headers(p, key) });
    if (!r.ok) await fail(r, p);
    ids = ((await r.json()).data || []).map(m => m.id);
    return rankIds(ids, [/sonnet/, /haiku/, /opus/], true);
  }
  const r = await fetch(OPENAI_BASE[p] + '/models', { headers: headers(p, key) });
  if (!r.ok) await fail(r, p);
  ids = ((await r.json()).data || []).map(m => m.id).filter(id => !/whisper|tts|audio|realtime|transcribe|image|dall|embed|moderation|guard|search|davinci|babbage|instruct|codex|computer|playai|distil/i.test(id));
  if (p === 'openai') ids = ids.filter(id => /^(gpt|o\d|chatgpt)/.test(id));
  return rankIds(ids, p === 'groq' ? [/gpt-oss-120b/, /70b|maverick|kimi|qwen3/, /./] : [/mini/, /^gpt/, /./]);
}
// Newest-looking first within each preference group (version numbers compared).
function rankIds(ids, prefs, keepOrder) {
  const ver = (id) => (id.match(/\d+(?:\.\d+)?/g) || []).map(Number);
  const cmp = (a, b) => { const x = ver(a), y = ver(b); for (let i = 0; i < Math.max(x.length, y.length); i++) { const d = (y[i] || 0) - (x[i] || 0); if (d) return d; } return a.localeCompare(b); };
  const uniq = [...new Set(ids)];
  const sorted = keepOrder ? uniq : uniq.sort(cmp);
  const grade = (id) => { const i = prefs.findIndex(re => re.test(id)); return (i < 0 ? prefs.length : i) + (/preview|exp|latest|-\d{4}$/.test(id) ? 0.5 : 0); };
  return sorted.map((id, i) => ({ id, i })).sort((a, b) => grade(a.id) - grade(b.id) || a.i - b.i).map(x => x.id);
}

// Read a server-sent-events stream: onData(parsed JSON) for every data line.
async function sse(res, onData) {
  const rd = res.body.getReader(), dec = new TextDecoder();
  let buf = '';
  for (;;) {
    const { value, done } = await rd.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
      if (!line.startsWith('data:')) continue;
      const d = line.slice(5).trim();
      if (!d || d === '[DONE]') continue;
      try { onData(JSON.parse(d)); } catch {}
    }
  }
}

// One chat, streamed: messages in the usual { role, content } form.
async function chat(msgs, onText, { max = 1200, signal } = {}) {
  const c = cfg(), p = c.provider;
  const sys = msgs.filter(m => m.role === 'system').map(m => m.content).join('\n\n');
  const rest = msgs.filter(m => m.role !== 'system');
  let text = '';
  const add = (t) => { if (t) { text += t; onText?.(text); } };
  if (p === 'gemini') {
    // Newer Gemini models think first, and thinking counts against the output
    // limit — so no low limit, and thinking kept short where the model allows.
    const think = /2\.5-flash/.test(c.model) ? { thinkingBudget: 0 } : /gemini-3/.test(c.model) ? { thinkingLevel: 'low' } : null;
    const send = (withThink) => fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(c.model)}:streamGenerateContent?alt=sse`, {
      method: 'POST', headers: headers(p, c.key), signal,
      body: JSON.stringify({ systemInstruction: { parts: [{ text: sys }] }, contents: rest.map(m => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] })),
        generationConfig: { temperature: 0, ...(withThink && think ? { thinkingConfig: think } : {}) } }),
    });
    let res = await send(true);
    if (res.status === 400 && think) res = await send(false);   // a model that doesn't take the thinking setting
    if (!res.ok) await fail(res, p);
    let why = '';
    await sse(res, (j) => {
      const cand = j.candidates?.[0];
      for (const part of cand?.content?.parts || []) if (!part.thought) add(part.text);
      if (cand?.finishReason && cand.finishReason !== 'STOP') why = cand.finishReason;
      if (j.promptFeedback?.blockReason) why = j.promptFeedback.blockReason;
    });
    if (!text.trim()) throw new Error(`Gemini sent no answer${why ? ' (' + why.toLowerCase().replace(/_/g, ' ') + ')' : ''}`);
  } else if (p === 'anthropic') {
    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST', headers: headers(p, c.key), signal,
      body: JSON.stringify({ model: c.model, max_tokens: Math.max(max, 1024), system: sys, messages: rest, stream: true }),
    });
    if (!res.ok) await fail(res, p);
    await sse(res, (j) => { if (j.type === 'content_block_delta' && j.delta?.type === 'text_delta') add(j.delta.text); });
  } else {
    const res = await fetch(OPENAI_BASE[p] + '/chat/completions', {
      method: 'POST', headers: headers(p, c.key), signal,
      body: JSON.stringify({ model: c.model, messages: msgs, stream: true }),
    });
    if (!res.ok) await fail(res, p);
    await sse(res, (j) => add(j.choices?.[0]?.delta?.content));
  }
  const out = text.replace(/<think>[\s\S]*?(<\/think>|$)/g, '').trim();
  if (!out) throw new Error(`${PROVIDERS[p].name} sent no answer`);
  return out;
}

export async function queries(q) { return answer.parseQueries(await chat(answer.queryMessages(q), null, { max: 120 })); }
export async function write(q, sources, onText, signal) { return chat(answer.messages(q, sources), onText, { max: 700, signal }); }
// A quick check that key and model work.
export async function test() { return chat([{ role: 'user', content: 'Reply with the single word OK.' }], null, { max: 20 }); }
