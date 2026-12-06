// The on-device AI runs here, off the page's thread (WebLLM on WebGPU).
import { WebWorkerMLCEngineHandler } from '../vendor/web-llm/index.js?v=32';
const handler = new WebWorkerMLCEngineHandler();
self.onmessage = (msg) => handler.onmessage(msg);
