/* 게임 그림 답변 (TaloricArt): 답이 어느 게임의 자료를 읽고 나온 것이고 그 답의 중심이 되는 대상(캐릭터·직업·아이템·섬)이 하나 있으면,
   그 대상을 처음 말한 문단 바로 아래에 큰 그림 한 장(모서리 둥근 그림 + 작은 캡션)을 보여 준다.
   - 이름과 그림은 assets/art/index.json 표에 있는 것만 쓴다(AI 가 고르지 않는다, AI 호출 없음). 표는 처음 필요할 때 한 번만 받는다.
   - 게임은 근거 보기의 자료 id·주소로 정한다. 답에 쓴 자료의 게임이 하나일 때만 그 게임의 이름을 쓴다. 두 게임 이상이면 겹치는 이름은 건너뛴다. 게임 자료를 안 쓴 답에는 안 붙인다.
   - 항목에 p(게임 화면 사진)가 있으면 같은 그림 칸에 지도 그림과 나란히 둔다(좁으면 위아래).
   - 중심 대상: 답에서 가장 많이 나온 이름. 서로 다른 이름이 4개 이상 나오는 답(목록·비교)이나, 한 번만 나왔고 첫 문단 밖인 이름, 가장 많이 나온 이름이 둘 이상인 답도 그림을 안 보인다. 한 답에 한 장.
   - 한 글자 이름도 항목에 w:1 이 있으면(계절 "봄" 처럼 "봄에" 같은 말이 흔한 것) 보통 조사를 모두 허용한다.
   - 앞뒤가 한글이면 이름으로 안 센다("기사단"에는 "기사"가 안 잡힘). 뒤에는 조사만 허용한다. 코드, 링크, 단추 안과 근거 보기 영역은 건너뛴다.
   순수 함수(gamesOf, termsFor, plan, focus)는 Node 에서도 돌아간다(test/art.test.js). */
(function (root) {
  'use strict';

  var MAX = 6, DISTINCT_MAX = 3, BASE = 'assets/art/';
  var HAN = /[가-힣]/;
  // 이름 바로 뒤에 올 수 있는 조사(최대 두 개 이어서). 한 글자 이름은 "에" 같은 장소 조사는 빼서 "칸에"(빈 칸)를 거른다.
  var JOSA = '은|는|이|가|을|를|의|과|와|도|만|에|엔|에게|에서|으로|로|이나|이랑|랑|에는|에도|에만|까지|부터|보다|처럼|이며|이고|이라|이다|입니다|예요|이에요';
  var JOSA_ONE = '은|는|이|가|을|를|의|과|와|도|만';
  var TAIL = new RegExp('^(?:(?:' + JOSA + ')(?:' + JOSA + ')?)?(?![가-힣])');
  var TAIL_ONE = new RegExp('^(?:(?:' + JOSA_ONE + ')(?![가-힣]))?(?![가-힣])');
  var SKIP = { A: 1, CODE: 1, PRE: 1, BUTTON: 1, FIGURE: 1, SCRIPT: 1, STYLE: 1, TEXTAREA: 1, SVG: 1 };

  // ---- 게임 정하기(순수) ----
  // 근거 보기 자료의 id(wiki/게임/…, gamesrc/게임/…)나 주소(…/games/게임/)에서 게임 이름을 읽는다. AI 에게 전달된 자료만 본다.
  function gamesOf(ev, known) {
    var out = [], seen = {};
    if (!ev || !Array.isArray(ev.items)) return out;
    ev.items.forEach(function (it) {
      if (!it || it.sent === false) return;
      var m = /^(?:wiki|gamesrc|game)\/([a-z0-9]+)\//.exec(String(it.id || '')) || /\/games\/([a-z0-9]+)\//.exec(String(it.url || ''));
      if (m && (!known || known[m[1]]) && !seen[m[1]]) { seen[m[1]] = 1; out.push(m[1]); }
    });
    return out;
  }

  // ---- 이름 표(순수) ----
  // index = { g: { 게임: [{ n, f, a?, s? }] } } 에서 games 에 있는 이름들을 긴 것부터 모은다. 둘 이상의 게임에 같은 이름이 있으면 뺀다.
  function termsFor(index, games) {
    var G = index && index.g || {}, by = {}, out = [];
    games.forEach(function (g) {
      (G[g] || []).forEach(function (e) {
        if (!e || typeof e.n !== 'string' || typeof e.f !== 'string') return;
        [e.n].concat(e.a || []).forEach(function (t) {
          if (typeof t !== 'string' || !t) return;
          var k = by[t] || (by[t] = { t: t, games: {}, e: e, g: g });
          k.games[g] = 1;
        });
      });
    });
    Object.keys(by).forEach(function (t) { if (Object.keys(by[t].games).length === 1) out.push(by[t]); });
    out.sort(function (a, b) { return b.t.length - a.t.length; });
    return out;
  }

  // ---- 글에서 찾기(순수) ----
  // texts: 글 조각 배열(화면의 글 노드 순서). 돌려주는 값: [{ i, at, len, e, g }] 문서 순서, 최대 MAX 개.
  function plan(texts, terms, max) {
    max = max || MAX;
    var cand = [], done = {};
    terms.forEach(function (k) {
      if (done[k.e.f]) return;
      var tail = k.t.length === 1 && !k.e.w ? TAIL_ONE : TAIL;
      for (var i = 0; i < texts.length; i++) {
        var s = String(texts[i]), at = s.indexOf(k.t);
        while (at >= 0) {
          var before = at ? s.charAt(at - 1) : '', rest = s.slice(at + k.t.length);
          var hit = at, len = k.t.length;   // 이미 더 긴 이름이 차지한 자리는 건너뛰고 다음 자리를 찾는다
          if (!(HAN.test(before) || /[A-Za-z0-9]/.test(before)) && tail.test(rest) && !cand.some(function (x) { return x.i === i && hit < x.at + x.len && x.at < hit + len; })) { cand.push({ i: i, at: at, len: len, e: k.e, g: k.g }); done[k.e.f] = 1; return; }
          at = s.indexOf(k.t, at + 1);
        }
      }
    });
    var taken = cand.slice().sort(function (a, b) { return a.i - b.i || a.at - b.at; });
    return taken.slice(0, max);
  }

  // 답의 중심 대상 한 개를 고른다. 이름이 나온 모든 자리(긴 이름이 차지한 자리는 제외)를 세어서 가장 많이 나온 것.
  // 돌려주는 값: { i, at, len, e, g, n(나온 횟수) } 또는 null. 서로 다른 대상이 DISTINCT_MAX 를 넘거나, 한 번뿐인데 첫 글 조각 밖이거나, 가장 많이 나온 대상이 둘이면 null.
  function focus(texts, terms) {
    var taken = texts.map(function () { return []; }), by = {};
    terms.forEach(function (k) {
      var tail = k.t.length === 1 && !k.e.w ? TAIL_ONE : TAIL;
      texts.forEach(function (raw, i) {
        var s = String(raw), at = s.indexOf(k.t);
        while (at >= 0) {
          var before = at ? s.charAt(at - 1) : '', len = k.t.length, a = at;
          if (!(HAN.test(before) || /[A-Za-z0-9]/.test(before)) && tail.test(s.slice(at + len)) && !taken[i].some(function (x) { return a < x[0] + x[1] && x[0] < a + len; })) {
            taken[i].push([a, len]);
            var o = by[k.e.f] || (by[k.e.f] = { i: i, at: a, len: len, e: k.e, g: k.g, n: 0 });
            o.n++;
          }
          at = s.indexOf(k.t, at + 1);
        }
      });
    });
    var list = Object.keys(by).map(function (f) { return by[f]; });
    if (!list.length || list.length > DISTINCT_MAX) return null;
    list.sort(function (a, b) { return b.n - a.n || a.i - b.i || a.at - b.at; });
    var top = list[0];
    if (list[1] && list[1].n === top.n) return null;   // 비슷하게 나온 대상이 둘이면 중심이 없다
    return top.n >= 2 || top.i === 0 ? top : null;
  }

  // ---- 표 받기 ----
  var cache = null;
  function load() {
    if (cache) return cache;
    cache = typeof root.fetch !== 'function' ? Promise.resolve(null) : root.fetch(BASE + 'index.json', { credentials: 'omit' }).then(function (r) { return r.ok ? r.json() : null; }).then(function (j) {
      return j && j.v === 1 && j.g && typeof j.g === 'object' ? j : null;
    }).catch(function () { cache = null; return null; });
    return cache;
  }

  // ---- 화면 ----
  function doc() { return root.document; }
  function el(tag, cls) { var e = doc().createElement(tag); if (cls) e.className = cls; return e; }
  function safeFile(f) { return /^[a-z0-9]+\/[a-z]+\/[a-z0-9-]+\.webp$/.test(String(f)) ? BASE + f : ''; }

  function textNodes(box) {
    var w = doc().createTreeWalker(box, 4 /* SHOW_TEXT */, null), out = [], n;
    while ((n = w.nextNode())) {
      var p = n.parentNode, bad = false;
      while (p && p !== box) { if (SKIP[p.nodeName] || (p.classList && (p.classList.contains('art') || p.classList.contains('evidence')))) { bad = true; break; } p = p.parentNode; }
      if (!bad && n.nodeValue) out.push(n);
    }
    return out;
  }

  var GAME = { stickseum: '스틱시움', seumarena: '스움아레나', tumblecrown: '텀블크라운', beaconfall: '비콘폴', isleport: '아일포트', boxtown: '박스타운' };

  // 큰 그림: 사진 한 장과 작은 캡션(이름 · 게임)
  function figure(h) {
    var src = safeFile(h.e.f); if (!src) return null;
    var kind = h.e.s ? 'scene' : /\/(items|structures)\//.test(h.e.f) ? 'item' : 'char';
    var fg = el('figure', 'art-fig ' + kind), im = el('img'), cap = el('figcaption');
    im.src = src; im.alt = h.e.n; im.loading = 'lazy'; im.decoding = 'async';
    cap.textContent = h.e.n + (GAME[h.g] ? ' · ' + GAME[h.g] : '');
    fg.appendChild(im);
    // 지도 그림 옆에 게임 화면 사진이 있으면(예: 섬) 한 장면 안에 나란히 둔다
    var ph = h.e.p && safeFile(h.e.p);
    if (ph) { var im2 = el('img'); im2.src = ph; im2.alt = h.e.n + ' 게임 화면'; im2.loading = 'lazy'; im2.decoding = 'async'; fg.appendChild(im2); fg.className += ' pair'; }
    fg.appendChild(cap);
    return fg;
  }

  // 답 말풍선(node 안의 .bubble)에 큰 그림을 붙인다. ev 는 근거(sanitize 를 거친 것). 붙일 게 없으면 아무것도 안 한다.
  function apply(node, ev) {
    if (!node || !doc() || !ev) return Promise.resolve(0);
    var box = node.querySelector ? node.querySelector(':scope > .bubble') : null;
    if (!box || box.getAttribute('data-art')) return Promise.resolve(0);
    if (!gamesOf(ev).length) return Promise.resolve(0);
    return load().then(function (index) {
      if (!index || !box.isConnected || box.getAttribute('data-art')) return 0;
      var games = gamesOf(ev, index.g);
      if (!games.length) return 0;
      var nodes = textNodes(box), h = focus(nodes.map(function (n) { return n.nodeValue; }), termsFor(index, games));
      box.setAttribute('data-art', '1');
      if (!h) return 0;
      var fg = figure(h); if (!fg) return 0;
      // 이름을 처음 말한 문단(말풍선 바로 아래 칸) 다음에 넣는다. 목록 안이면 목록 전체 다음.
      var blk = nodes[h.i]; while (blk.parentNode && blk.parentNode !== box) blk = blk.parentNode;
      if (blk.parentNode === box) box.insertBefore(fg, blk.nextSibling); else box.appendChild(fg);
      return 1;
    });
  }

  var api = { gamesOf: gamesOf, termsFor: termsFor, plan: plan, focus: focus, apply: apply, load: load, MAX: MAX, TAIL: TAIL };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.TaloricArt = api;
})(typeof window !== 'undefined' ? window : globalThis);
