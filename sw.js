/* Lets CricVerse open without internet. Site files always try the network first,
 * so a new upload is used straight away. */
const CACHE = 'cricverse-v2';
const FILES = ['./', 'index.html', 'new-match.html', 'score.html', 'match.html', 'icon.svg', 'css/style.css', 'css/tournament.css',
  'js/theme.js', 'js/config.js', 'js/scoring-engine.js', 'js/offline-manager.js', 'js/firebase.js', 'js/app.js', 'js/home.js',
  'js/new-match.js', 'js/scorecard.js', 'js/live-scoring.js', 'js/match-view.js'];
const SDK = ['app', 'auth', 'database'].map(name => 'https://www.gstatic.com/firebasejs/13.5.1/firebase-' + name + '.js');
const FONTS = ['https://fonts.googleapis.com', 'https://fonts.gstatic.com'];

self.addEventListener('install', event => event.waitUntil(
  caches.open(CACHE)
    .then(cache => Promise.all([...FILES, ...SDK].map(url => cache.add(new Request(url, { cache: 'reload' })))))
    .then(() => self.skipWaiting())));

self.addEventListener('activate', event => event.waitUntil(
  caches.keys()
    .then(keys => Promise.all(keys.filter(k => k.startsWith('cricverse-') && k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim())));

async function networkFirst(url) {
  const cache = await caches.open(CACHE), key = url.origin + url.pathname;
  const saved = await cache.match(key);
  const fresh = fetch(url.href, { cache: 'no-cache' }).then(response => {
    if (response.ok) cache.put(key, response.clone());
    return response;
  });
  if (!saved) return fresh;
  const slow = new Promise(resolve => setTimeout(() => resolve(saved), 2500));
  return Promise.race([fresh.catch(() => saved), slow]);
}

/* Font and Firebase files never change at the same address, so the saved copy is used at once. */
async function savedFirst(request) {
  const cache = await caches.open(CACHE), saved = await cache.match(request.url);
  if (saved) return saved;
  const response = await fetch(request);
  if (response.ok) cache.put(request.url, response.clone());
  return response;
}

self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  if (url.origin === self.location.origin) event.respondWith(networkFirst(url));
  else if (SDK.includes(url.href) || FONTS.includes(url.origin)) event.respondWith(savedFirst(event.request));
});
