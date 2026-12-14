/* 답을 기다리는 동안 상태줄에 보이는 재미있는 문구.
   문구는 PHRASES 에만 있다(주인이 쓴 글 그대로). 고르는 규칙은 create() 가 맡고, 화면에 붙이는 일은 attach() 가 맡는다.
   - 처음엔 위키 문구, 검색 결과가 오면 1등 자료의 종류(게임·도구·교육·위키백과·국립국어원…)에 맞는 문구로 바뀐다.
   - 2.5~3초마다 다음 문구로 돌고, 같은 문구가 바로 이어서 나오지 않는다. 가끔 '랜덤' 문구가 끼고, 기억을 읽는 동안은 '기억' 문구가 번갈아 나온다.
   - 5.5초가 넘으면 '오래 걸릴 때' 문구로 바뀐다. */
(function (root) {
  'use strict';

  var PHRASES = {
    wiki: ['하나하나 찾아보는 중...', '많은 문서의 수에 불만을 가지는 중...', '검색하는 중...'],
    game: ['던전의 보스를 격파하는 중...', '죽고 리스폰하는 중...', '한 판만 하고 답변할 계획을 짜는 중...'],
    tool: ['재료 찾는 중...', '망치로 두들기는 중...', '훌륭한 대화수단을 찾는 중...'],
    edu: ['미적분 하는 중...', '21번 서술형 문제 답안 쓰는 중...', '기말고사 벼락치기 중...'],
    wikipedia: ['백과사전 읽는 중...', '100가지의 과일이 죽기 직전에 대해 생각하는 중...', '아인슈타인 따라하는 중...'],
    memory: ['메모리 파일 뒤지는 중...', '기억을 되살리는 중...', '흑역사 떠올리다 그만두는 중...'],
    slow: ['한숨 자는 중...', '늦잠 자는 중...', '귀차니즘에 시달리는 중...'],
    'korean-dictionary': ['꽓의 발음 이해하는 중...', '세종대왕을 찬양하는 중...', '가나다 배우는 중...'],
    code: ['명령어 실행 중...', 'console.log("명령어 실행 중...")', '함수 구성 중...'],
    minecraft: ['엔드 업데이트 기다리는 중...', '물 낙법 시도하는 중...', '엔더 드래곤 잡는 중...'],
    site: ['사이트 들어가보는 중...', '사이트 검색 중...'],
    random: ['아재개그 생각하다 웃는 중...', '심리역사학적으로 인류의 미래를 예측하는 중...', '오늘 점심 생각하는 중...']
  };
  // 돌지 않고 한 문구로 고정되는 상태(웹 검색 중): attach() 의 fix(이름)로 건다.
  var FIXED = { web: '웹 검색 중' };
  var SEARCH_CATEGORIES = ['wiki', 'game', 'tool', 'edu', 'wikipedia', 'korean-dictionary', 'code', 'minecraft', 'site'];

  var ROTATE_MIN = 2500, ROTATE_MAX = 3000;   // 문구를 바꾸는 간격(밀리초)
  var SLOW_MS = 5500;                         // 이 시간이 지나면 '오래 걸릴 때' 문구
  var RANDOM_P = 0.15;                        // 바꿀 때마다 '랜덤' 문구가 끼어들 확률
  var FALLBACK = '생각하는 중…';

  // 검색 결과(서버가 돌려준 results) → 상태줄 종류. 가장 점수가 높은 결과를 본다(점수가 없으면 첫 결과).
  // 게임·도구·위키백과는 출처 카드의 아이콘과 같은 규칙(TaloricKnowledge.kindOf)을 그대로 쓴다.
  // 교육 게임과 국립국어원 자료는 아직 서고에 없을 수 있어서, 생기면 바로 쓰도록 주소·분류·글 번호로 미리 알아본다.
  var EDU_HOST = /^https:\/\/edu\.frenchfries777\.com(\/|$)/;
  var DICT_HOST = /^https:\/\/(?:[a-z0-9-]+\.)?korean\.go\.kr(\/|$)/;
  var DICT_CAT = /국립국어원|표준국어대사전|우리말샘|온용어|^korean-dictionary$/;
  var MC_ID = /^facts\/games-minecraft/;
  var DICT_ID = /^(?:stdict|urimalsaem|opendict|ontology|korean-dictionary)\//;
  function categoryOf(results, kindOf) {
    var top = null, best = -Infinity;
    (Array.isArray(results) ? results : []).forEach(function (r) {
      if (!r || typeof r !== 'object') return;
      var s = typeof r.score === 'number' ? r.score : -1;
      if (!top || s > best) { top = r; best = s; }
    });
    if (!top) return 'wiki';
    var url = String(top.url || ''), cat = String(top.category || ''), id = String(top.id || top.doc_id || '');
    if (DICT_HOST.test(url) || DICT_CAT.test(cat) || DICT_ID.test(id)) return 'korean-dictionary';
    if (MC_ID.test(id)) return 'minecraft';   // 마인크래프트 자료(facts 의 games-minecraft*)는 글 번호로 알아본다
    if (cat === 'code' || /^code\//.test(id)) return 'code';
    if (cat === 'site' || cat === '사이트 소개' || /^site\//.test(id)) return 'site';
    if (EDU_HOST.test(url) || cat === '교육' || /^edu\//.test(id)) return 'edu';
    var kind = typeof kindOf === 'function' ? kindOf(top, url) : '';
    return kind === 'wp' ? 'wikipedia' : kind === 'game' ? 'game' : kind === 'tool' ? 'tool' : 'wiki';
  }

  // 문구를 고르는 상태. rand 는 0 이상 1 미만 수를 주는 함수(시험에서는 가짜로 바꾼다).
  function create(opts) {
    opts = opts || {};
    var rand = typeof opts.rand === 'function' ? opts.rand : Math.random;
    var category = SEARCH_CATEGORIES.indexOf(opts.category) >= 0 ? opts.category : 'wiki';
    var memory = !!opts.memory, ticks = 0, last = '', seen = {};

    function pickFrom(name) {
      var list = PHRASES[name], fresh = list.filter(function (p) { return p !== last && !seen[name + '|' + p]; });
      if (!fresh.length) {   // 한 바퀴 다 돌았으면 처음부터(방금 나온 문구는 빼고)
        list.forEach(function (p) { delete seen[name + '|' + p]; });
        fresh = list.filter(function (p) { return p !== last; });
      }
      if (!fresh.length) fresh = list;
      var p = fresh[Math.min(fresh.length - 1, Math.floor(rand() * fresh.length))];
      seen[name + '|' + p] = 1;
      return p;
    }

    return {
      // 지금 보여 줄 문구. elapsed 는 기다리기 시작한 뒤 흐른 밀리초. 부를 때마다 다음 문구를 돌려준다.
      next: function (elapsed) {
        var name;
        if (elapsed >= SLOW_MS) name = 'slow';
        else if (ticks > 0 && rand() < RANDOM_P) name = 'random';
        else if (memory && ticks % 2 === 1) name = 'memory';   // 기억을 읽는 중이면 첫 문구 다음에 기억 문구를 번갈아
        else name = category;
        var p = pickFrom(name);
        ticks++; last = p;
        return p;
      },
      setCategory: function (c) { if (SEARCH_CATEGORIES.indexOf(c) >= 0) category = c; },
      setMemory: function (on) { memory = !!on; },
      // 다음 문구까지 기다릴 시간(2.5~3초)
      delay: function () { return ROTATE_MIN + Math.floor(rand() * (ROTATE_MAX - ROTATE_MIN + 1)); },
      get category() { return category; }
    };
  }

  // 말풍선(bubble)의 data-label 에 문구를 넣고 돌린다. CSS(.typing .bubble:empty::after)가 그 글을 그린다.
  // - 접근성: 바뀌는 글은 CSS 로만 그려지고 스크린리더에는 읽히지 않는다. 안내는 바뀌지 않는 한 줄(aria-label)로만 한다.
  // - 모션 줄이기: 첫 문구에 고정하고 돌리지 않는다.
  // - 말풍선이 떼어지거나 글이 오기 시작해 'typing' 이 없어지면 스스로 멈춘다.
  var STABLE_LABEL = '답변을 찾는 중';
  function attach(bubble, opts) {
    opts = opts || {};
    var st = create(opts), clock = typeof opts.now === 'function' ? opts.now : Date.now;
    var set = typeof opts.setTimeout === 'function' ? opts.setTimeout : setTimeout;
    var clear = typeof opts.clearTimeout === 'function' ? opts.clearTimeout : clearTimeout;
    var start = clock(), timer = null, stopped = false, fixed = false;
    bubble.setAttribute('role', 'status');
    bubble.setAttribute('aria-label', STABLE_LABEL);
    bubble.setAttribute('data-label', st.next(0));
    function alive() {
      var host = bubble.parentNode, cl = host && host.classList;
      return !stopped && host && (bubble.isConnected !== false) && cl && cl.contains('typing');
    }
    function stop() {
      if (timer) { clear(timer); timer = null; }
      if (stopped) return;
      stopped = true;
      // 글이 오기 시작하면 이 말풍선은 평범한 답이 된다: 상태 표시용 속성을 걷어 낸다(답 글이 상태 알림으로 중복해서 읽히지 않게)
      bubble.removeAttribute('role'); bubble.removeAttribute('aria-label'); bubble.removeAttribute('data-label');
    }
    function loop() {
      timer = set(function () {
        timer = null;
        if (!alive()) { stop(); return; }
        if (fixed) return;
        bubble.setAttribute('data-label', st.next(clock() - start));
        loop();
      }, st.delay());
    }
    if (!opts.reduce) loop();
    // 문구를 하나로 고정하고 더는 돌리지 않는다(FIXED 의 이름). 이미 끝난 말풍선이면 아무 일도 하지 않는다.
    function fix(name) {
      if (stopped || !FIXED[name]) return;
      fixed = true;
      if (timer) { clear(timer); timer = null; }
      bubble.setAttribute('data-label', FIXED[name]);
    }
    return { stop: stop, fix: fix, setCategory: st.setCategory, setMemory: st.setMemory, state: st };
  }

  var api = { PHRASES: PHRASES, FIXED: FIXED, SEARCH_CATEGORIES: SEARCH_CATEGORIES, ROTATE_MIN: ROTATE_MIN, ROTATE_MAX: ROTATE_MAX, SLOW_MS: SLOW_MS, RANDOM_P: RANDOM_P, FALLBACK: FALLBACK, STABLE_LABEL: STABLE_LABEL, categoryOf: categoryOf, create: create, attach: attach };
  if (typeof module === 'object' && module.exports) module.exports = api; else root.TaloricStatus = api;
})(typeof window !== 'undefined' ? window : globalThis);
