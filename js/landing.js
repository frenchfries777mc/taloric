/* 로그인 전 첫 화면(index.html 의 #landing). 보일지는 js/landing-gate.js 가 정한다.
   - [SIGN IN / SIGN UP]: 기존 로그인 창(js/login-ui.js)을 연다. 로그인되면 이 화면은 사라진다.
   - [NO THANKS]: 이 화면을 닫고 로그인 없이 쓰는 지금 화면으로 간다. 이 탭에서만 기억한다(sessionStorage). */
(function () {
  'use strict';
  var DISMISS_KEY = 'taloric.v1.landingDismissed';
  var root = document.documentElement, box = document.getElementById('landing');
  if (!box) return;
  var app = document.getElementById('app');
  var go = document.getElementById('landingGo'), no = document.getElementById('landingNo');

  function on() { return root.classList.contains('landing-on'); }
  function hide() {
    root.classList.remove('landing-on');
    if (app) app.removeAttribute('inert');
    box.setAttribute('aria-hidden', 'true');
  }
  function lock() { if (app) app.setAttribute('inert', ''); box.removeAttribute('aria-hidden'); }

  if (on()) lock();
  else { box.setAttribute('aria-hidden', 'true'); return; }

  if (go) go.addEventListener('click', function () {
    if (window.TaloricLogin) window.TaloricLogin.open({});
  });
  if (no) no.addEventListener('click', function () {
    try { sessionStorage.setItem(DISMISS_KEY, '1'); } catch (e) { /* 저장이 막혀도 이 화면에서는 닫힌다 */ }
    hide();
    var t = document.getElementById('newBtn') || document.getElementById('app');
    if (t && t.focus) t.focus({ preventScroll: true });
  });

  // 로그인 창이 떠 있는 동안 이 화면 뒤는 눌리지 않게 하고, 로그인되면 이 화면을 걷는다
  document.addEventListener('login:open', function () { if (on()) box.setAttribute('inert', ''); });
  document.addEventListener('login:close', function () {
    if (!on()) return;
    box.removeAttribute('inert');
  });
  if (window.TaloricAuth) window.TaloricAuth.onChange(function (s) { if (s && s.signedIn && on()) hide(); });
})();
