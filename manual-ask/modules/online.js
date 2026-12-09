// online.js — an online AI with the pilot's OWN key (Gemini, OpenAI, Claude,
// Groq). The key is kept only on this device (localStorage, never in a backup
// or the repo) and the iPad talks straight to that provider. With internet the
// question and the few manual passages found go to the provider; without it
// the on-device model (ai.js) answers instead.
import * as answer from './answer.js?v=37';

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
  let st = res.status;
  if (st === 400 && /api.?key|permission|billing/i.test(msg)) st = 401;   // Gemini says a bad key with a 400
  if (st === 401 || st === 403) msg = 'the key was not accepted' + (msg ? ` (${msg})` : '');
  if (res.status === 429) msg = 'limit reached for now' + (msg ? ` (${msg})` : '');
  const e = new Error(`${PROVIDERS[p].name}: ${msg || 'error ' + res.status}`); e.status = st; throw e;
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
// Time limits, so a failure is known in seconds, not minutes: the first byte
// within `first` ms, then no gap over 20 s, and `total` ms at most. A busy,
// rate-limited or silent model is tried again once on the next model the
// key offers (Flash → Flash-Lite and the like) before giving up.
export const LIMITS = { first: 15000, gap: 20000, total: 60000, qFirst: 6000, qTotal: 9000 };   // ms
const RETRY = (e) => e && (e.timeout || e.net || [429, 500, 502, 503, 504].includes(e.status));
async function chat(msgs, onText, opts = {}) {
  const c = cfg();
  const tried = [c.model];
  const alts = (c.models || []).filter(m => m !== c.model && !/pro|opus|preview|exp/i.test(m)).slice(0, 2);
  let err;
  for (const model of opts.once ? [c.model] : [c.model, ...alts]) {
    try {
      if (model !== c.model) opts.onRetry?.(model);
      return await chatOnce({ ...c, model }, msgs, onText, opts);
    } catch (e) {
      err = e;
      if (opts.signal?.aborted || !RETRY(e)) throw e;
      tried.push(model);
    }
  }
  throw err;
}
async function chatOnce(c, msgs, onText, { signal, first = LIMITS.first, total = LIMITS.total } = {}) {
  const p = c.provider;
  const sys = msgs.filter(m => m.role === 'system').map(m => m.content).join('\n\n');
  const rest = msgs.filter(m => m.role !== 'system');
  let text = '';
  const add = (t) => { if (t) { text += t; onText?.(text); } };
  // One controller for the caller's stop and our own clocks.
  const ac = new AbortController();
  let why = '';
  const stop = (w) => { if (!ac.signal.aborted) { why = w; ac.abort(); } };
  signal?.addEventListener('abort', () => stop('stopped'));
  let idle = setTimeout(() => stop('timeout'), first);
  const all = setTimeout(() => stop('timeout'), total);
  const tick = () => { clearTimeout(idle); idle = setTimeout(() => stop('timeout'), LIMITS.gap); };
  const wrap = async (fn) => {
    try { return await fn(); }
    catch (e) {
      if (why === 'timeout') { const t = new Error(`${PROVIDERS[p].name}: no reply in time (${c.model})`); t.timeout = true; throw t; }
      if (why === 'stopped') throw e;
      if (e instanceof TypeError) { const t = new Error(`${PROVIDERS[p].name}: no connection`); t.net = true; throw t; }
      throw e;
    } finally { clearTimeout(idle); clearTimeout(all); }
  };
  return wrap(async () => {
    const sig = ac.signal;
    if (p === 'gemini') {
      // Newer Gemini models think first, and thinking counts against the output
      // limit — so no low limit, and thinking kept short where the model allows.
      const think = /2\.5-flash/.test(c.model) ? { thinkingBudget: 0 } : /gemini-3/.test(c.model) ? { thinkingLevel: 'low' } : null;
      const send = (withThink) => fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(c.model)}:streamGenerateContent?alt=sse`, {
        method: 'POST', headers: headers(p, c.key), signal: sig,
        body: JSON.stringify({ systemInstruction: { parts: [{ text: sys }] }, contents: rest.map(m => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] })),
          generationConfig: { temperature: 0, ...(withThink && think ? { thinkingConfig: think } : {}) } }),
      });
      let res = await send(true);
      if (res.status === 400 && think) res = await send(false);   // a model that doesn't take the thinking setting
      if (!res.ok) await fail(res, p);
      tick();
      let fin = '';
      await sse(res, (j) => {
        tick();
        const cand = j.candidates?.[0];
        for (const part of cand?.content?.parts || []) if (!part.thought) add(part.text);
        if (cand?.finishReason && cand.finishReason !== 'STOP') fin = cand.finishReason;
        if (j.promptFeedback?.blockReason) fin = j.promptFeedback.blockReason;
      });
      if (!text.trim()) { const e = new Error(`Gemini sent no answer${fin ? ' (' + fin.toLowerCase().replace(/_/g, ' ') + ')' : ''}`); e.status = fin ? 0 : 503; throw e; }
    } else if (p === 'anthropic') {
      const res = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST', headers: headers(p, c.key), signal: sig,
        body: JSON.stringify({ model: c.model, max_tokens: 1500, system: sys, messages: rest, stream: true }),
      });
      if (!res.ok) await fail(res, p);
      tick();
      await sse(res, (j) => { tick(); if (j.type === 'content_block_delta' && j.delta?.type === 'text_delta') add(j.delta.text); });
    } else {
      const res = await fetch(OPENAI_BASE[p] + '/chat/completions', {
        method: 'POST', headers: headers(p, c.key), signal: sig,
        body: JSON.stringify({ model: c.model, messages: msgs, stream: true }),
      });
      if (!res.ok) await fail(res, p);
      tick();
      await sse(res, (j) => { tick(); add(j.choices?.[0]?.delta?.content); });
    }
    const out = text.replace(/<think>[\s\S]*?(<\/think>|$)/g, '').trim();
    if (!out) { const e = new Error(`${PROVIDERS[p].name} sent no answer`); e.status = 503; throw e; }
    return out;
  });
}

// The search rewritten in the manual's terms: quick or not at all.
export async function queries(q, opt) { return answer.parseQueries(await chat(answer.queryMessages(q, opt), null, { first: LIMITS.qFirst, total: LIMITS.qTotal, once: true })); }
export async function write(q, sources, onText, signal, onRetry) { return chat(answer.messages(q, sources, { big: true }), onText, { signal, onRetry }); }
// A quick check that key and model work.
export async function test() { return chat([{ role: 'user', content: 'Reply with the single word OK.' }], null, { first: LIMITS.first, total: LIMITS.first + 5000 }); }
