/* Orbit Golf service worker: plays offline. Online it always fetches fresh files (so updates arrive at once)
   and keeps a copy; offline, or if the network takes over 4 s, it serves the copy. */
const CACHE = 'orbit-golf-v1';
const CORE = ['./', 'index.html', 'physics.js', 'mech.js', 'forge.js', 'levels2.js', 'levels3.js', 'levels4.js', 'levels.js', 'daily.js', 'audio.js',
  'solutions.js', 'game.js', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png', 'apple-touch-icon.png'];
self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => Promise.all(CORE.map(u => c.add(u).catch(() => null)))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  const font = /fonts\.(googleapis|gstatic)\.com$/.test(url.hostname);
  if (url.origin !== location.origin && !font) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const key = url.origin === location.origin ? url.pathname + (url.pathname.endsWith('/') ? '' : '') : req.url;
    const net = fetch(req).then(res => { if (res && (res.ok || res.type === 'opaque')) cache.put(key, res.clone()); return res; });
    const cached = await cache.match(key, { ignoreSearch: true });
    if (font && cached) { net.catch(() => null); return cached; }
    try {
      return await Promise.race([net, new Promise((_, rej) => setTimeout(() => rej(new Error('slow')), cached ? 4000 : 15000))]);
    } catch (err) {
      return cached || (await cache.match('index.html')) || Response.error();
    }
  })());
});
