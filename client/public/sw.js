// Stores the whole app so it opens without a signal.
// Vite copies this file as is, then vite.config.js fills in the build ID and
// the list of built JS/CSS files.
// The server replaces this line's value when a skin is chosen (server/src/skins.js).
const SKIN = /* __SKIN__ */ { name: 'classic', files: [] };
const CACHE = `shopping-list-__BUILD_ID__-${SKIN.name}`;
const PAGE_WAIT_MS = 2000;
const APP_FILES = ['/', '/manifest.webmanifest', /* __BUILD_FILES__ */].concat(SKIN.files);

self.addEventListener('install', (event) => {
  // 'reload' skips the browser's HTTP cache, so the page matches its files.
  const requests = APP_FILES.map((path) => new Request(path, { cache: 'reload' }));
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(requests)));
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then(keys =>
      Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== self.location.origin) return;

  // The app handles API failures itself, using its own saved list.
  if (url.pathname.startsWith('/api/')) return;

  // Use the newest page when online. It isn't stored here: a newer page needs
  // newer files, so the offline copy only changes as a complete set on install.
  // On a weak signal, don't wait long before opening the stored app.
  if (event.request.mode === 'navigate') {
    const network = fetch(event.request);
    const stored = () => caches.match('/');
    const giveUp = new Promise((resolve) => setTimeout(resolve, PAGE_WAIT_MS));
    event.respondWith(
      Promise.race([network, giveUp.then(stored)])
        .then((res) => res || network) // nothing stored yet
        .catch(stored)
    );
    return;
  }

  // Vite's hashed filenames change with their content, so stored copies are safe.
  event.respondWith(caches.match(event.request).then(c => c || fetch(event.request)));
});
