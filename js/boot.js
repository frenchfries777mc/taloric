/* 켜질 때 덮는 화면(css/boot.css)을 걷는다. 로딩이 끝났을 때(load) 걷고, 앱 시작은 기다리지 않는다.
   - 인트로는 필수라서 로딩이 아무리 빨리 끝나도 그림이 다 그려지는 시간(0.72초)까지 보여 준 뒤 구멍을 연다.
   - 로딩이 더 늦으면 끝날 때까지 그려진 채로 두었다가 끝나면 바로 연다. */
(function (w, d) {
  'use strict';
  var el = d.getElementById('boot');
  if (!el) return;
  var DRAW = 720, gone = false;
  function now() { return w.performance && w.performance.now ? w.performance.now() : Date.now(); }
  var t0 = now();
  function remove() { if (!gone) { gone = true; if (el.parentNode) el.parentNode.removeChild(el); } }
  el.addEventListener('animationend', function (e) { if (e.animationName === 'bootfade' || e.animationName === 'bootsafe') remove(); });
  function ready() {
    var t = now() - t0;
    setTimeout(function () { el.className += ' open'; }, Math.max(0, DRAW - t));
    setTimeout(remove, Math.max(0, DRAW - t) + 1200);   // animationend 가 안 와도 걷는다
  }
  if (d.readyState === 'complete') ready(); else w.addEventListener('load', ready);
})(window, document);
