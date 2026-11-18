// Local speech-to-text with Whisper (transformers.js). Runs fully on the device.
// The model downloads once from Hugging Face and is cached by the browser.
let lib = null;
let transcriber = null;
let loadedModel = null;

async function loadLib() {
  if (lib) return lib;
  try {
    lib = await import('https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.7.0');
  } catch (e) {
    lib = await import('https://cdn.jsdelivr.net/npm/@huggingface/transformers@3');
  }
  lib.env.allowLocalModels = false;
  lib.env.useBrowserCache = true;
  return lib;
}

async function getTranscriber(model) {
  if (transcriber && loadedModel === model) return transcriber;
  const { pipeline } = await loadLib();
  const files = {};
  transcriber = await pipeline('automatic-speech-recognition', model, {
    dtype: 'q8',
    device: 'wasm',
    progress_callback: (p) => {
      if (p.status === 'progress' && p.total) {
        files[p.file] = { loaded: p.loaded, total: p.total };
        let l = 0, t = 0;
        for (const f of Object.values(files)) { l += f.loaded; t += f.total; }
        self.postMessage({ type: 'progress', pct: Math.floor((l / t) * 100) });
      }
    },
  });
  loadedModel = model;
  return transcriber;
}

self.onmessage = async ({ data }) => {
  const t0 = Date.now();
  try {
    const asr = await getTranscriber(data.model);
    self.postMessage({ type: 'ready' });
    const isEnglishOnly = /\.en$/.test(data.model);
    const opts = {
      chunk_length_s: 30,
      stride_length_s: 5,
      return_timestamps: false,
    };
    if (!isEnglishOnly) {
      opts.task = 'transcribe';
      if (data.language) opts.language = data.language;
    }
    // Rough chunk counter for user feedback
    const total = Math.max(1, Math.ceil(data.audio.length / 16000 / 25));
    let done = 0;
    opts.chunk_callback = () => { done++; self.postMessage({ type: 'chunk', done: Math.min(done, total), total }); };
    const out = await asr(data.audio, opts);
    const text = Array.isArray(out) ? out.map((o) => o.text).join(' ') : out.text;
    self.postMessage({ type: 'done', text, secs: Math.round((Date.now() - t0) / 1000) });
  } catch (e) {
    self.postMessage({ type: 'error', msg: (e && e.message) || String(e) });
  }
};
