/* Lets CricVerse open without internet. Site files always try the network first,
 * so a new upload is used straight away. */
const CACHE = 'cricverse-v1';
const FILES = ['./', 'index.html', 'score.html', 'match.html', 'css/style.css', 'js/config.js', 'js/scoring-engine.js',
  'js/offline-manager.js', 'js/firebase.js', 'js/app.js', 'js/home.js', 'js/scorecard.js', 'js/live-scoring.js', 'js/match-view.js'];
const SDK = ['app', 'auth', 'database'].map(name => 'https://www.gstatic.com/firebasejs/13.5.1/firebase-' + name + '.js');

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
  const slow = new Promise(resolve => setTimeout(() => resolve(saved), 4000));
  return Promise.race([fresh.catch(() => saved), slow]);
}

self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  if (url.origin === self.location.origin) event.respondWith(networkFirst(url));
  else if (SDK.includes(url.href)) event.respondWith(caches.match(url.href).then(saved => saved || fetch(event.request)));
});
