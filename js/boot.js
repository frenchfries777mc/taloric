/* 켜질 때 덮는 화면(css/boot.css)을 걷는다. 로딩이 끝났을 때(load) 걷고, 앱 시작은 기다리지 않는다.
   - 로딩이 아주 빨리 끝나면(0.16초 안) 그림을 보여 주지 않고 바로 짧게 걷는다.
   - 그 뒤에 끝나면 그림이 다 그려지는 시간(0.72초)까지만 더 두고 구멍을 연다. 느리면 끝날 때까지 고리만 그려진 채로 둔다. */
(function (w, d) {
  'use strict';
  var el = d.getElementById('boot');
  if (!el) return;
  var DRAW = 720, QUICK = 160, gone = false;
  function now() { return w.performance && w.performance.now ? w.performance.now() : Date.now(); }
  var t0 = now();
  function remove() { if (!gone) { gone = true; if (el.parentNode) el.parentNode.removeChild(el); } }
  el.addEventListener('animationend', function (e) { if (e.animationName === 'bootfade' || e.animationName === 'bootsafe') remove(); });
  function ready() {
    var t = now() - t0;
    if (t < QUICK) { el.className += ' skip'; }
    else { setTimeout(function () { el.className += ' open'; }, Math.max(0, DRAW - t)); }
    setTimeout(remove, Math.max(0, DRAW - t) + 1200);   // animationend 가 안 와도 걷는다
  }
  if (d.readyState === 'complete') ready(); else w.addEventListener('load', ready);
})(window, document);
