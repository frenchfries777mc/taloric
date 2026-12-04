/* 설치(앱처럼 쓰기)용 서비스 워커를 등록한다. 화면도 설정도 없다.
   설치 버튼은 브라우저가 주소창·공유 메뉴에 보여 주는 것을 쓴다.
   서비스 워커(sw.js)는 인터넷이 끊겼을 때 보여 줄 화면만 맡는다. */
(function (root) {
  'use strict';
  var nav = root.navigator;
  if (!nav || !nav.serviceWorker) return;
  function go() { nav.serviceWorker.register('sw.js').catch(function () { /* 등록이 안 돼도 사이트는 그대로 쓴다 */ }); }
  if (root.document && root.document.readyState === 'complete') go(); else root.addEventListener('load', go);
})(typeof window !== 'undefined' ? window : globalThis);
