// ai.js — the optional on-device AI (WebLLM). Downloaded once on Wi-Fi from
// the model's public host (Hugging Face) and kept on this iPad; after that it
// works offline. Your manuals' text only ever goes into this local model.
import * as answer from './answer.js?v=38';

export const MODELS = {
  standard: { id: 'Qwen2.5-1.5B-Instruct-q4f16_1-MLC', name: 'Standard', size: '≈1 GB', note: 'Hebrew and English' },
  smart: { id: 'Qwen3-4B-q4f16_1-MLC', name: 'Smartest', size: '≈2.3 GB', note: 'Best with complex questions, Hebrew and English — iPad Pro (M chip, 8 GB+)' },
  best: { id: 'Qwen2.5-3B-Instruct-q4f16_1-MLC', name: 'Best', size: '≈2 GB', note: 'Clearest answers, Hebrew and English — iPad Pro / Air (M chip)' },
  light: { id: 'Llama-3.2-1B-Instruct-q4f16_1-MLC', name: 'Light', size: '≈0.7 GB', note: 'English, for smaller iPads' },
};
const KEY = 'ma.ai';
const cfg = () => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } };
const save = (c) => { try { localStorage.setItem(KEY, JSON.stringify(c)); } catch {} };

let webllm = null, engine = null, loading = null, loadedId = null;
export const supported = () => !!navigator.gpu;
export const enabled = () => !!cfg().on;
export const modelKey = () => cfg().model || 'standard';
export const ready = () => !!engine && loadedId === MODELS[modelKey()].id;
export const busyLoading = () => !!loading;

async function lib() { return webllm ||= await import('../vendor/web-llm/index.js?v=38'); }
export async function downloaded(key = modelKey()) {
  try { return await (await lib()).hasModelInCache(MODELS[key].id); } catch { return false; }
}

// Load (downloading the first time). onProgress(fraction 0..1, text).
export function load(onProgress = () => {}) {
  const id = MODELS[modelKey()].id;
  if (engine && loadedId === id) return Promise.resolve(engine);
  if (loading) return loading;
  loading = (async () => {
    if (!supported()) throw new Error('This iPad’s Safari has no WebGPU (needs iPadOS 26).');
    const w = await lib();
    try { await navigator.storage?.persist?.(); } catch {}
    if (engine) { try { await engine.unload(); } catch {} engine = null; }
    const worker = new Worker(new URL('./llm-worker.js', import.meta.url), { type: 'module' });
    engine = await w.CreateWebWorkerMLCEngine(worker, id, {
      initProgressCallback: (r) => onProgress(r.progress ?? 0, r.text || ''),
    }, { context_window_size: 4096 });
    loadedId = id;
    save({ ...cfg(), on: true });
    return engine;
  })().finally(() => { loading = null; });
  return loading;
}

export function setModel(key) { save({ ...cfg(), model: key }); }
export async function turnOff(remove) {
  save({ ...cfg(), on: false });
  if (engine) { try { await engine.unload(); } catch {} engine = null; loadedId = null; }
  if (remove) { try { const w = await lib(); for (const m of Object.values(MODELS)) await w.deleteModelAllInfoInCache(m.id); } catch {} }
}

// A complex (or Hebrew) question → a few searches in the manual's terms.
export async function queries(q, opt) {
  const e = await load();
  const msgs = answer.queryMessages(q, opt);
  if (/^Qwen3/.test(loadedId)) msgs[msgs.length - 1].content += ' /no_think';
  const r = await e.chat.completions.create({ messages: msgs, temperature: 0, max_tokens: 60 });
  return answer.parseQueries(r.choices[0]?.message?.content || '');
}

// English keywords for a Hebrew question.
export async function keywords(q) {
  const e = await load();
  const r = await e.chat.completions.create({ messages: answer.keywordMessages(q), temperature: 0, max_tokens: 24 });
  return (r.choices[0]?.message?.content || '').replace(/<think>[\s\S]*?<\/think>/g, '').replace(/[^\w\s/-]/g, ' ').trim();
}

// The written answer, streamed: onText(full text so far).
export async function write(q, sources, onText, signal) {
  const e = await load();
  const msgs = answer.messages(q, sources);
  if (/^Qwen3/.test(loadedId)) msgs[msgs.length - 1].content += ' /no_think';   // answer straight away, no long thinking
  const stream = await e.chat.completions.create({ messages: msgs, temperature: 0, frequency_penalty: 0.3, max_tokens: 320, stream: true });
  let text = '';
  for await (const chunk of stream) {
    if (signal?.aborted) { try { e.interruptGenerate(); } catch {} break; }
    text += chunk.choices[0]?.delta?.content || '';
    onText(text);
  }
  return text;
}
