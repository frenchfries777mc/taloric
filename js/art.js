/* 게임 그림 답변 (TaloricArt): 답이 어느 게임의 자료를 읽고 나온 것이면, 답 안에 나온 그 게임의 이름(캐릭터·직업·아이템·섬 등) 앞에 작은 그림을 붙인다.
   - 이름과 그림은 assets/art/index.json 표에 있는 것만 붙인다(AI 가 고르지 않는다, AI 호출 없음). 표는 처음 필요할 때 한 번만 받는다.
   - 게임은 근거 보기의 자료 id·주소로 정한다. 답에 쓴 자료의 게임이 하나일 때만 그 게임의 이름을 쓴다. 두 게임 이상이면 겹치는 이름은 건너뛴다. 게임 자료를 안 쓴 답에는 붙이지 않는다.
   - 글자는 그대로 두고 앞에 그림 단추만 끼운다. 앞뒤가 한글이면 안 붙인다("기사단"에는 "기사"가 안 붙음). 뒤에는 조사만 허용한다. 같은 이름은 첫 번째에만, 한 답에 최대 6개.
   - 코드, 링크, 단추 안과 근거 보기 영역은 건너뛴다. 그림을 누르면 크게 보인다(바깥을 누르거나 Esc 로 닫는다).
   순수 함수(gamesOf, termsFor, plan)는 Node 에서도 돌아간다(test/art.test.js). */
(function (root) {
  'use strict';

  var MAX = 6, BASE = 'assets/art/';
  var HAN = /[가-힣]/;
  // 이름 바로 뒤에 올 수 있는 조사(최대 두 개 이어서). 한 글자 이름은 "에" 같은 장소 조사는 빼서 "칸에"(빈 칸)를 거른다.
  var JOSA = '은|는|이|가|을|를|의|과|와|도|만|에게|에서|으로|로|이나|이랑|랑|에는|에도|에만|까지|부터|보다|처럼|이며|이고|이라|이다|입니다|예요|이에요';
  var JOSA_ONE = '은|는|이|가|을|를|의|과|와|도|만';
  var TAIL = new RegExp('^(?:(?:' + JOSA + ')(?:' + JOSA + ')?)?(?![가-힣])');
  var TAIL_ONE = new RegExp('^(?:(?:' + JOSA_ONE + ')(?![가-힣]))?(?![가-힣])');
  var SKIP = { A: 1, CODE: 1, PRE: 1, BUTTON: 1, SCRIPT: 1, STYLE: 1, TEXTAREA: 1, SVG: 1 };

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
      var one = k.t.length === 1, tail = one ? TAIL_ONE : TAIL;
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

  var pop = null, lastBtn = null;
  function closePop() { if (pop) { pop.hidden = true; var im = pop.querySelector('img'); if (im) im.removeAttribute('src'); } if (lastBtn && lastBtn.focus) { try { lastBtn.focus(); } catch (e) { /* 무시 */ } } lastBtn = null; }
  function openPop(btn, src, name, scene, pixel) {
    if (!pop) {
      pop = el('div', 'art-pop'); pop.hidden = true; pop.setAttribute('role', 'dialog'); pop.setAttribute('aria-modal', 'true');
      pop.appendChild(el('img'));
      pop.addEventListener('click', closePop);
      doc().addEventListener('keydown', function (ev) { if (ev.key === 'Escape' && pop && !pop.hidden) closePop(); });
      doc().body.appendChild(pop);
    }
    var im = pop.querySelector('img');
    im.className = (scene ? 'scene' : 'icon') + (pixel ? ' px' : '');
    im.alt = name; im.src = src; pop.setAttribute('aria-label', name); pop.hidden = false; lastBtn = btn;
  }

  function button(h) {
    var src = safeFile(h.e.f); if (!src) return null;
    var scene = !!h.e.s, pixel = /\/(items|structures)\//.test(h.e.f);
    var b = el('button', 'art' + (scene ? ' scene' : '') + (pixel ? ' px' : '')), im = el('img');
    b.type = 'button'; b.setAttribute('aria-label', h.e.n + ' 그림 크게 보기');
    im.src = src; im.alt = ''; im.loading = 'lazy'; im.width = scene ? 64 : 24; im.height = scene ? 36 : 24; im.decoding = 'async';
    im.setAttribute('aria-hidden', 'true');
    b.appendChild(im);
    b.addEventListener('click', function (ev) { ev.preventDefault(); ev.stopPropagation(); openPop(b, src, h.e.n, scene, pixel); });
    return b;
  }

  // 답 말풍선(node 안의 .bubble)에 그림을 붙인다. ev 는 근거(sanitize 를 거친 것). 붙일 게 없으면 아무것도 안 한다.
  function apply(node, ev) {
    if (!node || !doc() || !ev) return Promise.resolve(0);
    var box = node.querySelector ? node.querySelector(':scope > .bubble') : null;
    if (!box || box.getAttribute('data-art')) return Promise.resolve(0);
    if (!gamesOf(ev).length) return Promise.resolve(0);
    return load().then(function (index) {
      if (!index || !box.isConnected || box.getAttribute('data-art')) return 0;
      var games = gamesOf(ev, index.g);
      if (!games.length) return 0;
      var nodes = textNodes(box), hits = plan(nodes.map(function (n) { return n.nodeValue; }), termsFor(index, games), MAX);
      box.setAttribute('data-art', '1');
      // 같은 글 노드 안에서는 뒤쪽부터 쪼개야 앞쪽 자리가 안 밀린다
      hits.slice().sort(function (a, b) { return a.i - b.i || b.at - a.at; }).forEach(function (h) {
        var tn = nodes[h.i], b = button(h); if (!b || !tn.parentNode) return;
        var tail = tn.splitText(h.at);   // tn 은 앞쪽, tail 은 이름부터 끝까지
        tn.parentNode.insertBefore(b, tail);
      });
      return hits.length;
    });
  }

  var api = { gamesOf: gamesOf, termsFor: termsFor, plan: plan, apply: apply, load: load, MAX: MAX, TAIL: TAIL };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.TaloricArt = api;
})(typeof window !== 'undefined' ? window : globalThis);
