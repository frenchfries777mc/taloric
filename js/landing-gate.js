/* 로그인 전 첫 화면(css/landing.css, js/landing.js)을 보일지 정한다.
   <head>에서 바로(defer 없이) 실행해서 첫 화면에 채팅이 깜빡이지 않게 한다.
   보이는 경우: 로그인한 흔적이 없고, [NO THANKS]를 이 탭에서 누른 적이 없고, 로그인에서 돌아온 주소(?code=, #…)가 아닐 때.
   자동화 브라우저(navigator.webdriver)에서는 건너뛴다(기존 화면 테스트용). 확인할 때는 주소 끝에 ?landing=1 을 붙인다. */
(function (root) {
  'use strict';
  var STORE_KEY = 'sb-kebsbuvuutilitwlvxzv-auth-token';   // js/auth.js 와 같은 값: supabase-js 가 세션을 두는 곳
  var DISMISS_KEY = 'taloric.v1.landingDismissed';        // 이 탭에서만 기억한다(sessionStorage)

  function read(store, k) { try { return root[store].getItem(k); } catch (e) { return null; } }

  var loc = root.location || {};
  var forced = /[?&]landing=1(&|$)/.test(loc.search || '');
  var bot = !!(root.navigator && root.navigator.webdriver) && !forced;
  var back = /[?&](code|error_description)=|access_token=/.test((loc.search || '') + (loc.hash || '')) || !!loc.hash;
  var show = !bot && !back && !read('localStorage', STORE_KEY) && !read('sessionStorage', DISMISS_KEY);
  if (show && root.document) root.document.documentElement.classList.add('landing-on');
})(window);
