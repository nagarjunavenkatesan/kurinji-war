/* Kurinji War — Offline Service Worker (iOS Safari PWA + Desktop) */
const CACHE = 'kurinji-war-v1';
const ASSETS = [
  './',
  './index.html',
  './manifest.json',
  './css/style.css',
  './img/logo-128.png',
  './img/logo-256.png',
  './img/logo-512.png',
  './fonts/Orbitron.ttf',
  './fonts/Rajdhani-Bold.ttf',
  './fonts/Rajdhani-Medium.ttf',
  './fonts/Rajdhani-SemiBold.ttf',
  './js/three.min.js',
  './js/shared.js',
  './js/audio.js',
  './js/arena.js',
  './js/armory3d.js',
  './js/avatars.js',
  './js/fx.js',
  './js/relay.js',
  './js/net.js',
  './js/ar.js',
  './js/vision-ar.js',
  './js/calibrate.js',
  './js/enemies-ar.js',
  './js/hud.js',
  './js/game.js',
  './js/combat.js',
  './js/bots.js',
  './js/remote.js',
  './js/ui.js',
  './js/app.js'
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  e.respondWith(caches.match(e.request).then((hit) => hit || fetch(e.request)));
});
