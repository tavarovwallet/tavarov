/* Keeps a copy of the till, so it opens at once and without the internet.
   The till's own files only: nodes and exchange rates always go to the network.
   scripts/till.py puts the version in, made from the files themselves. */
'use strict';
const CACHE = 'till-4704417154a7';
const FILES = ['./', 'till.css', 'core.js', 'words.js', 'app.js', 'lib/qrcode.min.js', 'manifest.json', 'mark.svg', 'icon-192.png',
  'fonts/unbounded-latin.woff2', 'fonts/unbounded-cyrillic.woff2', 'fonts/manrope-latin.woff2', 'fonts/manrope-latin-ext.woff2', 'fonts/manrope-cyrillic.woff2'];
self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES.map(f => new Request(f, { cache:'reload' }))))));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(all => Promise.all(all.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())));
/* The page asks for the new version when the counter is empty. */
self.addEventListener('message', e => { if (e.data === 'go') self.skipWaiting(); });
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  e.respondWith(caches.open(CACHE).then(async c => {
    const hit = await c.match(e.request.mode === 'navigate' ? './' : e.request, { ignoreSearch:true });
    return hit || fetch(e.request);
  }));
});
