/* 扫码签到 · 离线缓存
   策略：导航请求网络优先（拿最新页面），静态资源缓存优先（快且离线可用）。
   改了文件把 VER 一起改掉，旧缓存会在 activate 时清理。 */
var VER = '20261214m';
var CACHE = 'studio-checkin-' + VER;
var CORE = [
  './',
  './assets/studio-store.js?v=' + VER,
  './index.html',
  './manifest.json',
  './assets/style.css?v=' + VER,
  './assets/tool.css?v=' + VER,
  './assets/tool-checkin.css?v=' + VER,
  './assets/main.js?v=' + VER,
  './assets/store-checkin.js?v=' + VER,
  './assets/tool-checkin.js?v=' + VER,
  './assets/app-icon-192.png',
  './assets/app-icon-512.png'
];

self.addEventListener('install', function (e) {
  e.waitUntil(
    caches.open(CACHE).then(function (c) {
      // 逐个缓存，单个文件 404 不至于让整个安装失败
      return Promise.all(CORE.map(function (u) {
        return c.add(new Request(u, { cache: 'reload' })).catch(function () {});
      }));
    }).then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener('activate', function (e) {
  e.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.filter(function (k) {
        return k.indexOf('studio-checkin-') === 0 && k !== CACHE;
      }).map(function (k) { return caches.delete(k); }));
    }).then(function () { return self.clients.claim(); })
  );
});

self.addEventListener('fetch', function (e) {
  var req = e.request;
  if (req.method !== 'GET') return;
  var url = new URL(req.url);
  if (url.origin !== location.origin) return;

  if (req.mode === 'navigate') {
    e.respondWith(
      fetch(req).then(function (res) {
        var copy = res.clone();
        caches.open(CACHE).then(function (c) { c.put(req, copy); });
        return res;
      }).catch(function () {
        return caches.match('./index.html').then(function (hit) { return hit || caches.match('./'); });
      })
    );
    return;
  }

  e.respondWith(
    caches.match(req).then(function (hit) {
      if (hit) return hit;
      return fetch(req).then(function (res) {
        if (res && res.status === 200) {
          var copy = res.clone();
          caches.open(CACHE).then(function (c) { c.put(req, copy); });
        }
        return res;
      }).catch(function () { return caches.match('./index.html'); });
    })
  );
});
