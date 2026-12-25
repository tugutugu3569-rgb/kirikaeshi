// オフライン対応。まず保存済みを返し、裏で新しい版を取りに行く。
const CACHE = 'kirikaeshi-v13.1';
const FILES = ['./', 'index.html', 'reader.js', 'vocab.js', 'ai.js', 'voice.js', 'train-data.js', 'train.js', 'train-ai.js', 'train-view.js', 'sync.js', 'link.js', 'audio-pack.js', 'offline-audio.js', 'core.js', 'decisions.js', 'study.js', 'dialogue.js', 'prosody.js', 'haikei.js', 'theme.js', 'manifest.json', 'icon.svg', 'icon.png'];
self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES.map(f => new Request(f, {cache: 'reload'})))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('kirikaeshi-v') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  // 自分のファイルだけ保存する。AI（api.anthropic.com）や動画への通信には手を出さない。
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  const url = new URL(e.request.url);
  if (!FILES.some(f => new URL(f,self.registration.scope).pathname === url.pathname)) return;
  e.respondWith(caches.open(CACHE).then(async c => {
    const hit = await c.match(e.request, {ignoreSearch: true});
    const net = fetch(e.request).then(r => { if (r.ok) c.put(e.request, r.clone()); return r; }).catch(() => hit);
    return hit || net;
  }));
});
