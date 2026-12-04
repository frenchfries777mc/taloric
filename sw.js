/* Taloric 설치용 서비스 워커.
   하는 일은 딱 하나: 인터넷이 끊겼을 때 빈 화면 대신 offline.html 을 보여 준다.
   - 화면 이동(navigate)은 늘 네트워크로 가고, 네트워크가 실패했을 때만 offline.html 로 바꿔 준다.
   - 다른 요청(API, 로그인, OAuth, 채팅, 연결, 스크립트, 이미지…)은 건드리지 않는다. 저장도 하지 않는다.
   - 저장하는 것은 아래 SHELL 목록(오프라인 화면 하나에 필요한 파일)뿐이다.
   파일 목록이나 내용을 바꾸면 CACHE 이름의 번호를 올려서 옛 저장분을 지운다. */
'use strict';
var CACHE = 'taloric-offline-v1';
var SHELL = ['offline.html', 'css/offline.css', 'js/theme.js', 'js/offline.js', 'assets/logo-dark-360.png', 'assets/logo-light-360.png', 'favicon.png'];

function abs(p) { return new URL(p, self.registration.scope).href; }
var SHELL_URLS = SHELL.map(abs);

self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(CACHE).then(function (c) {
    return Promise.all(SHELL_URLS.map(function (u) { return c.add(new Request(u, { cache: 'reload' })); }));
  }).then(function () { return self.skipWaiting(); }));
});

self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (k) { return k !== CACHE; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});

self.addEventListener('fetch', function (e) {
  var req = e.request;
  if (req.method !== 'GET') return;
  var url = new URL(req.url);
  if (url.origin !== self.location.origin) return;           // 다른 사이트(API, Supabase, Worker…)는 그대로 둔다
  if (req.mode === 'navigate') {
    e.respondWith(fetch(req).catch(function () {              // 네트워크가 실패했을 때만
      return caches.match(abs('offline.html')).then(function (r) { return r || Response.error(); });
    }));
    return;
  }
  var key = url.origin + url.pathname;                        // 오프라인 화면이 쓰는 파일만 끊겼을 때 저장분을 준다
  if (SHELL_URLS.indexOf(key) >= 0) {
    e.respondWith(fetch(req).catch(function () {
      return caches.match(key).then(function (r) { return r || Response.error(); });
    }));
  }
});
