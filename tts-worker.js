// High-quality on-device English text-to-speech (Kokoro, via kokoro-js).
// The library and voice model download once and are cached by the browser.
let tts = null;
let loading = null;
let latestJob = 0;

async function load() {
  if (tts) return tts;
  if (!loading) {
    loading = (async () => {
      // Pinned to one exact version so the code cannot change under you.
      const { KokoroTTS } = await import('https://cdn.jsdelivr.net/npm/kokoro-js@1.2.0/+esm');
      const files = {};
      tts = await KokoroTTS.from_pretrained('onnx-community/Kokoro-82M-v1.0-ONNX', {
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
      self.postMessage({ type: 'ready' });
      return tts;
    })();
  }
  return loading;
}

// Messages: {type:'speak', job, key, items:[{i,text}], voice, speed} → posts {type:'audio', key, i, pcm, sr} per item
//           {type:'cancel', job} → stops any earlier job
self.onmessage = async ({ data }) => {
  if (data.type === 'cancel') { latestJob = data.job; return; }
  if (data.type !== 'speak') return;
  latestJob = data.job;
  try {
    const engine = await load();
    for (const item of data.items) {
      if (latestJob !== data.job) return;
      const text = (item.text || '').trim();
      if (!text) continue;
      const audio = await engine.generate(text, { voice: data.voice, speed: data.speed || 1 });
      if (latestJob !== data.job) return;
      const pcm = new Float32Array(audio.audio);
      self.postMessage({ type: 'audio', key: data.key, i: item.i, pcm, sr: audio.sampling_rate }, [pcm.buffer]);
    }
  } catch (e) {
    loading = null; tts = null;
    self.postMessage({ type: 'error', msg: (e && e.message) || String(e) });
  }
};
