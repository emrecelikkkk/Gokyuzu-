// Uygulama kabuğu önbelleği. Canlı hava verisi, radar ve harita karoları ASLA önbelleğe alınmaz
// (eski veriyi sessizce göstermemek için). Yalnızca aynı kökenden gelen dosyalar tutulur.
// Yeni sürümde: buradaki v11 ile index.html ve SHELL içindeki ?v=11 birlikte artırılır (eski/yeni dosya karışmasın)
const CACHE = 'hava-radar-shell-v11';
const SHELL = ['./', './index.html', './styles.css?v=11', './core.js?v=11', './istasyon.js?v=11', './app.js?v=11', './manifest.webmanifest', './icon.svg'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL.map(u => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (!req.url.startsWith(self.registration.scope)) return; // dış API'ler ve diğer depolar doğrudan ağa gider
  // Önce ağ; ağ yoksa kabuk önbelleğinden yanıt ver
  e.respondWith(
    fetch(req, { cache: 'no-cache' })
      .then(res => {
        if (res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(req, copy)); }
        return res;
      })
      .catch(() => caches.match(req))
  );
});

self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(cs => {
      if (cs.length) return cs[0].focus();
      return self.clients.openWindow('./');
    })
  );
});
