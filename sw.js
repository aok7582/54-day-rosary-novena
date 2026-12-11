const CACHE_NAME = 'rosary-54-v12';
const ASSETS = [
  './',
  './index.html',
  './styles.css',
  './app.js',
  './prayers.json',
  './prayers-fallback.js',
  './manifest.webmanifest',
  './icons/apple-touch-icon.png',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './images/notre-dame-nave.jpg',
  './images/notre-dame-rose-arch.jpg',
  './images/joyful-1.jpg',
  './images/joyful-2.jpg',
  './images/joyful-3.jpg',
  './images/joyful-4.jpg',
  './images/joyful-5.jpg',
  './images/sorrowful-1.jpg',
  './images/sorrowful-2.jpg',
  './images/sorrowful-3.jpg',
  './images/sorrowful-4.jpg',
  './images/sorrowful-5.jpg',
  './images/glorious-1.jpg',
  './images/glorious-2.jpg',
  './images/glorious-3.jpg',
  './images/glorious-4.jpg',
  './images/glorious-5.jpg',
  './images/luminous-1.jpg',
  './images/luminous-2.jpg',
  './images/luminous-3.jpg',
  './images/luminous-4.jpg',
  './images/luminous-5.jpg'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(ASSETS))
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((key) => key !== CACHE_NAME)
          .map((key) => caches.delete(key))
      )
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;

  event.respondWith(
    caches.match(event.request).then((cached) => {
      if (cached) {
        // 오프라인 즉시 응답 + 온라인일 때 백그라운드 갱신
        fetch(event.request)
          .then((response) => {
            if (response && response.status === 200 && response.type === 'basic') {
              caches.open(CACHE_NAME).then((cache) => cache.put(event.request, response));
            }
          })
          .catch(() => {});
        return cached;
      }
      return fetch(event.request)
        .then((response) => {
          if (response && response.status === 200 && response.type === 'basic') {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy));
          }
          return response;
        })
        .catch(() => {
          if (event.request.mode === 'navigate') {
            return caches.match('./index.html');
          }
          return undefined;
        });
    })
  );
});
