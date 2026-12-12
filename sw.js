// Offline režim: vždy zkusí načíst novou verzi z internetu, bez signálu použije uloženou kopii.
const CACHE = 'gymos-v2';
const FILES = ['./', 'index.html', 'style.css', 'app.js', 'plan.txt', 'manifest.json', 'icon-192.png', 'icon-512.png'];
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(self.clients.claim()); });
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(fetch(e.request).then(r => {
    const copy = r.clone(); const u = new URL(e.request.url); u.search = '';
    caches.open(CACHE).then(c => c.put(u.toString(), copy)); return r;
  }).catch(() => caches.match(e.request, { ignoreSearch: true })));
});
