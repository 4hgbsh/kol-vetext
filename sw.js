// App-shell cache so the app opens offline. Whisper models are cached separately by transformers.js.
const CACHE = 'kol-vetext-v8';
const SHELL = ['./', './index.html', './worker.js', './tts-worker.js', './manifest.webmanifest', './icon-192.png', './icon-512.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  // Share target: WhatsApp (or any app) shares voice notes / text into the app.
  // Items are held in a temporary cache only until the page picks them up and deletes them.
  if (e.request.method === 'POST' && url.origin === location.origin && url.pathname.endsWith('/share-target')) {
    e.respondWith((async () => {
      try {
        const fd = await e.request.formData();
        const cache = await caches.open('share-inbox');
        const files = fd.getAll('audio').filter((f) => f && f.size);
        for (let i = 0; i < files.length; i++) {
          const f = files[i];
          await cache.put('./__shared_audio_' + i, new Response(f, { headers: { 'content-type': f.type || 'audio/ogg', 'x-name': encodeURIComponent(f.name || 'voice.opus') } }));
        }
        const text = [fd.get('title'), fd.get('text')].filter(Boolean).join('\n').trim();
        if (text && !files.length) await cache.put('./__shared_text', new Response(text));
      } catch (err) {}
      return Response.redirect('./?share=1', 303);
    })());
    return;
  }
  if (e.request.method !== 'GET') return;
  // Let transformers.js handle model files itself
  if (url.hostname.endsWith('huggingface.co') || url.hostname.endsWith('hf.co')) return;
  const isShell = url.origin === location.origin;
  const isLib = url.hostname === 'cdn.jsdelivr.net';
  if (!isShell && !isLib) return;
  e.respondWith(
    caches.match(e.request).then((hit) => {
      const net = fetch(e.request).then((res) => {
        if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); }
        return res;
      }).catch(() => hit);
      // Shell: network first (get updates), fallback to cache. Library: cache first.
      return isLib ? (hit || net) : net.then((r) => r || hit);
    })
  );
});
