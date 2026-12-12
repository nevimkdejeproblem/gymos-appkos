// Offline režim: vždy zkusí načíst novou verzi z internetu, bez signálu použije uloženou kopii.
const CACHE = 'gymos-v5';
const FILES = ['./', 'index.html', 'style.css', 'app.js', 'plan.txt', 'plan-zena.txt', 'manifest.json', 'icon-192.png', 'icon-512.png', 'cviky.json'];
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(async c => {
  await c.addAll(FILES);
  // fotky cviků do offline paměti (aby šly i v posilovně bez signálu)
  try { const d = await (await fetch('cviky.json')).json(); await c.addAll([...new Set(Object.values(d).flatMap(x => x.img))]); } catch (err) { /* nevadí */ }
}).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(fetch(e.request).then(r => {
    const copy = r.clone(); const u = new URL(e.request.url); u.search = '';
    caches.open(CACHE).then(c => c.put(u.toString(), copy)); return r;
  }).catch(() => caches.match(e.request, { ignoreSearch: true })));
});
