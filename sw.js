/* Service worker : garde l'appli en mémoire pour qu'elle s'ouvre sans Internet. */
const CACHE = 'volazato-v1.11.0';
const FICHIERS = ['./', 'index.html', 'style.css', 'app.js', 'manifest.webmanifest', 'icons/logo.png', 'fonts/lato-300.woff2', 'fonts/lato-400.woff2', 'fonts/lato-700.woff2', 'icons/icon-192.png', 'icons/icon-512.png'];

self.addEventListener('install', (e) => {
  // Fichier par fichier : un fichier manquant n'empêche plus l'appli de marcher hors ligne.
  e.waitUntil(caches.open(CACHE).then((c) => Promise.all(FICHIERS.map((f) => c.add(f).catch(() => console.warn('Fichier manquant :', f))))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((k) => Promise.all(k.filter((n) => n !== CACHE).map((n) => caches.delete(n)))).then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return; // la synchro vers Google passe directement
  // Réseau d'abord (pour avoir les mises à jour), sinon la copie gardée en mémoire.
  e.respondWith(
    fetch(e.request).then((r) => {
      const copie = r.clone();
      caches.open(CACHE).then((c) => c.put(e.request, copie));
      return r;
    }).catch(() => caches.match(e.request, { ignoreSearch: true }).then((r) => r || caches.match('index.html')))
  );
});

// Toucher une notification ouvre (ou ramène) l'appli
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((l) => (l.length ? l[0].focus() : self.clients.openWindow('./'))));
});
