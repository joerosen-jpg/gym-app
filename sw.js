// Service Worker: speichert die App auf dem Gerät, damit sie ohne Internet startet.
// Trainingsdaten liegen in der Datenbank und werden hier nie angefasst.

// Prüfsumme aller Dateien unten. Der Test „Service Worker“ meldet, wenn sie nicht mehr stimmt,
// und nennt den neuen Wert. Ohne neue Version würde das iPhone die alte App behalten.
const VERSION = '7b3e4b3cb0';

const DATEIEN = [
  'index.html',
  'manifest.webmanifest',
  'css/style.css',
  'js/app.js',
  'js/auswahl.js',
  'js/backup.js',
  'js/daten.js',
  'js/db.js',
  'js/einstellungen.js',
  'js/fortschritt.js',
  'js/graph.js',
  'js/koerper.js',
  'js/plaene.js',
  'js/plan.js',
  'js/regeln.js',
  'js/start.js',
  'js/statistik.js',
  'js/texte.js',
  'js/training.js',
  'js/ui.js',
  'js/verlauf.js',
  'js/zuhause.js',
  'fonts/archivo-latin.woff2',
  'fonts/archivo-latin-ext.woff2',
  'icons/icon-180.png',
  'icons/icon-192.png',
  'icons/icon-512.png',
];

const CACHE = 'gym-app-' + VERSION;

self.addEventListener('install', (e) => {
  // reload: wirklich vom Server holen, nicht aus dem Zwischenspeicher des Browsers
  e.waitUntil(caches.open(CACHE)
    .then((c) => c.addAll(DATEIEN.map((d) => new Request(d, { cache: 'reload' }))))
    .then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((namen) => Promise.all(namen.filter((n) => n.startsWith('gym-app-') && n !== CACHE).map((n) => caches.delete(n))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith((async () => {
    const c = await caches.open(CACHE);
    const treffer = await c.match(e.request.mode === 'navigate' ? 'index.html' : e.request, { ignoreSearch: true });
    return treffer || fetch(e.request);
  })());
});
