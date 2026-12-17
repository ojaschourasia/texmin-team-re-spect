/* Service worker — makes the whole site work with no internet after the first visit. */
const CACHE = 'respect-v1';
const ASSETS = [
  './', 'index.html', 'manifest.webmanifest', 'css/style.css',
  'js/data.js', 'js/cave.js', 'js/router.js', 'js/telemetry.js', 'js/tracker.js', 'js/sim.js', 'js/render3d.js', 'js/connect.js', 'js/app.js',
  'assets/dashboard.webp', 'assets/dashboard.jpg', 'assets/icon-192.png', 'assets/icon-512.png',
  'arduino/respect_probe/respect_probe.ino', 'arduino/README_ARDUINO.md'
];
self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  // cache-first, refresh in background (stale-while-revalidate)
  e.respondWith(caches.match(req, { ignoreSearch: true }).then((hit) => {
    const net = fetch(req).then((res) => {
      if (res && res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); }
      return res;
    }).catch(() => hit || (req.mode === 'navigate' ? caches.match('index.html') : undefined));
    return hit || net;
  }));
});
