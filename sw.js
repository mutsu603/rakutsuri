// 自分のファイルは通信を優先し、圏外では保存済みを使う
const CDN = 'https://cdnjs.cloudflare.com/ajax/libs/sql.js/1.10.3/';
const FILES = ['./', 'index.html', 'app.js', 'add.js', 'model.js', 'extra.js', 'tide.js', 'fit.js', 'weather.js', 'sync.js', 'fill.js', 'manifest.json', 'icon.png', CDN + 'sql-wasm.js', CDN + 'sql-wasm.wasm'];
self.addEventListener('install', e => e.waitUntil(caches.open('v13').then(c => c.addAll(FILES)).then(() => skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(clients.claim()));
self.addEventListener('fetch', e => {
  const r = e.request;
  if (r.method !== 'GET' || !(r.url.startsWith(self.location.origin) || r.url.startsWith(CDN))) return;
  const net = () => fetch(r).then(res => { if (res.ok) { const copy = res.clone(); caches.open('v13').then(c => c.put(r, copy)); } return res; });
  e.respondWith(r.url.startsWith(CDN)
    ? caches.match(r).then(hit => hit || net())
    : net().catch(() => caches.match(r, {ignoreSearch: true})));
});
