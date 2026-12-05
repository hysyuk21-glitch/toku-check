// アプリ本体はキャッシュして圏外でも開けるように。データは毎回新しいものを取りに行き、だめなら前回のものを使う。
const CACHE = 'tokubai-check-v1';
const SHELL = ['./', 'index.html', 'manifest.webmanifest', 'icons/icon.svg', 'icons/icon-192.png', 'icons/icon-512.png'];
self.addEventListener('install', (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => { e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  const isData = url.pathname.includes('/data/');
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    if (isData || e.request.mode === 'navigate') {
      try { const res = await fetch(e.request); if (res.ok) cache.put(e.request, res.clone()); return res; }
      catch { return (await cache.match(e.request, { ignoreSearch: true })) || (await cache.match('index.html')); }
    }
    return (await cache.match(e.request)) || fetch(e.request);
  })());
});
