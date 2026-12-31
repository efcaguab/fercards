// Makes the app open without a connection: keeps a copy of its files on the
// device and always serves that copy. Words are not here, see store.js.
//
// Change VERSION whenever any file changes. Devices then fetch the new files in
// the background and use them the next time the app opens.
// `node --test tests/version.test.js` says which VERSION to use.
const VERSION = 'b6f7c93ce1';
const FILES = ['./', 'style.css', 'app.js', 'screens/shared.js', 'screens/review.js', 'screens/swipe.js', 'screens/words.js', 'screens/form.js', 'screens/history.js', 'screens/settings.js', 'screens/decks.js',
  'round.js', 'languages.js', 'settings.js', 'schedule.js', 'store.js', 'format.js', 'import.js', 'sync.js', 'speech.js', 'sound.js', 'vendor/ts-fsrs/ts-fsrs.js', 'manifest.webmanifest',
  'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png', 'fonts/jost-400.woff2', 'fonts/jost-500.woff2', 'fonts/jost-600.woff2'];
const NAME = 'fercards-' + VERSION;

self.addEventListener('install', event => {
  event.waitUntil(caches.open(NAME).then(cache => cache.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', event => {
  event.waitUntil(caches.keys()
    .then(names => Promise.all(names.filter(n => n.startsWith('fercards-') && n !== NAME).map(n => caches.delete(n))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET' || new URL(event.request.url).origin !== location.origin) return;
  event.respondWith(caches.open(NAME).then(cache => cache.match(event.request, { ignoreSearch: true })).then(hit => hit || fetch(event.request)));
});
