/* 오프라인 화면: 인터넷이 다시 연결되면 원래 화면으로 돌아간다. */
(function (root) {
  'use strict';
  root.addEventListener('online', function () { root.location.reload(); });
})(window);
