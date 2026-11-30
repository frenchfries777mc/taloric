'use strict';
// 답을 기다릴 때 보이는 터미널식 회전 표시: - \ | / 를 돌린다. 말풍선에 data-spin 글자만 바꿔 주고, 그림은 CSS(::after)가 그린다. 말풍선 옆 캐릭터에도 같은 글자를 같은 박자로 넘긴다(TaloricSprite.glyph).
(function (root) {
  var FRAMES = ['-', '\\', '|', '/'], MS = 120;

  function frame(i) { return FRAMES[((i % FRAMES.length) + FRAMES.length) % FRAMES.length]; }

  // box 안의 '.typing .bubble' 에 글자를 넣는다. 기다리는 말풍선이 있는 동안만 돌고, 모션 줄이기면 한 글자로 멈춘다.
  function watch(box, reduce) {
    var i = 0, timer = null;
    function paint() {
      var nodes = box.querySelectorAll('.typing .bubble');
      if (!nodes.length) { clearInterval(timer); timer = null; return; }
      var f = reduce ? FRAMES[0] : frame(i++);
      for (var k = 0; k < nodes.length; k++) nodes[k].setAttribute('data-spin', f);
      // 같은 박자로 말풍선 옆 캐릭터 안(화면·돋보기 렌즈)에도 같은 글자를 그린다
      var SP = root.TaloricSprite || (typeof globalThis !== 'undefined' ? globalThis.TaloricSprite : null);
      if (SP && SP.glyph) {
        var av = box.querySelectorAll('.typing .spr');
        for (var j = 0; j < av.length; j++) SP.glyph(av[j], f);
      }
    }
    function wake() {
      if (timer || !box.querySelector('.typing .bubble')) return;
      paint();
      if (!reduce) timer = setInterval(paint, MS);
    }
    if (typeof MutationObserver === 'function') new MutationObserver(function (recs) {
      // 캐릭터 그림(.spr) 안이 바뀐 것만이면 무시한다: 글자를 그리다 다시 깨어나 무한히 도는 것을 막는다(모션 줄이기엔 타이머가 없다)
      for (var r = 0; r < recs.length; r++) { var t = recs[r].target; if (!(t && t.closest && t.closest('.spr'))) { wake(); return; } }
    }).observe(box, { subtree: true, childList: true, attributes: true, attributeFilter: ['class'] });
    wake();
  }

  var api = { FRAMES: FRAMES, MS: MS, frame: frame, watch: watch };
  if (typeof module === 'object' && module.exports) module.exports = api; else root.TaloricSpinner = api;
})(typeof window !== 'undefined' ? window : this);
