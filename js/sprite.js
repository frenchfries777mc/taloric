'use strict';
// 캐릭터 표정: assets/character-16.png 의 16x16 도트 그림에서 눈과 가운데 화면만 바꿔 그린다.
//   idle(기본: 가끔 깜빡), wait(대기: 가운데 커서가 깜빡), unknown(모르겠어요: 눈이 짝짝이, 머리 위 ?)
//   일하는 상태 4가지는 js/sprite-frames.js 의 4프레임 그림: search(검색 중: 입이 오물오물), think(생각 중: 갸웃, 화면에 - \ | / 가 돌고 생각 점이 늘어남), code(코드 실행 중: 코드 줄과 타자), sound(소리 재생 중: 박자에 까딱, 음표), morning·night(첫 화면 시간대 인사: 2프레임), ding(새 알림이 오면 손 흔들기: 2프레임), guide·quiz·sum(스킬 의상: 2프레임), celebrate(판 복기에서 이겼을 때: 웅크렸다 뛰며 만세와 색종이, 3프레임), m-haiku·m-gemini·m-gemma·m-taloric(AI 회의 자리: 몸 색과 모자가 다름, 끝에 -t 를 붙이면 말하는 모습)
//   답 신뢰도 표정(근거 보기의 신뢰도와 같은 값): happy(근거 충분: 웃는 눈과 웃는 화면), tilt(일부 추측: 눈 높이가 달라 갸웃, 비스듬한 화면), shy(모름: 눈을 내리깔고 볼이 붉음)
//   답을 기다리는 동안(말풍선이 .typing)에는 말풍선의 - \ | / 와 같은 글자가 같은 박자로 캐릭터 화면(생각 중·스킬 의상)이나 돋보기 렌즈(검색 중) 안에서 돈다(js/spinner.js 가 글리프를 넘겨 준다).
// 말풍선 옆 작은 아바타로 쓰고, 상태는 mount 에 넘긴 함수가 돌려준다(말풍선 상태가 바뀌면 다음 틱에 표정이 바뀐다).
(function (root) {
  var FR = (typeof module === 'object' && module.exports) ? require('./sprite-frames.js') : (root.TaloricSpriteFrames || { COL: {}, TICKS: {}, STILL: {}, FRAMES: {} });
  var BASE = ['...GGG....GGG...', '...GGG....GGG...', '..LLKG....GKLL..', 'GGLLKGGGGGGKLLGG', 'GGKKKKKKKKKKKKKG', 'GGGGKLLLLLLKGGGG', '...GKL....LKG...', '...GKL....LKG...', '...GKL....LKG...', '...GKL....LKG...', 'GGGGKLLLLLLKGGGG', 'GGKKKKKKKKKKKKKG', 'GGGGKGGGGGGKGGGG', '...GKG....GKG...', '...GKG....GKG...', '...GGG....GGG...'];
  var COL = { G: '#22b14c', K: '#b5e61d', L: '#000000', B: '#0f7a2f', R: '#ff8fa3' };
  var STATES = ['idle', 'wait', 'think', 'unknown', 'happy', 'tilt', 'shy', 'search', 'code', 'bg', 'web', 'sound', 'morning', 'night', 'ding', 'guide', 'quiz', 'sum', 'celebrate'];
  // 기본 스킬 의상(스킬로 답하는 동안 말풍선 옆 캐릭터가 입는다): 공략 정리=공략가(모자와 깃발), 복습 퀴즈=복습 선생님(사각모와 막대), 글 요약=요약가(연필과 글줄)
  var COSTUME = { 'b:guide': 'guide', 'b:quiz': 'quiz', 'b:sum': 'sum' };
  function costumeOf(id) { return COSTUME[id] || null; }
  // 첫 화면 큰 캐릭터의 시간대 모습: 5~10시 아침(해, 하품과 기지개), 21~4시 밤(수면 모자, 졸린 눈), 그 밖은 기본
  function greeting(d) { var h = (d || new Date()).getHours(); return h >= 5 && h <= 10 ? 'morning' : (h >= 21 || h <= 4) ? 'night' : 'idle'; }
  Object.keys(FR.COL).forEach(function (k) { COL[k] = FR.COL[k]; });
  // 신뢰도 표정은 화면 읽기 프로그램에도 알린다(그림 자체는 aria-hidden)
  var FACE_LABEL = { happy: '근거 충분', tilt: '일부 추측', shy: '모름' };
  // 신뢰도 수준(evidence.js 의 high/part/none)을 표정으로
  var FACE_OF = { high: 'happy', part: 'tilt', none: 'shy' };
  var MS = 140;
  var TILT = [[6, 9], [7, 8], [8, 8], [9, 7]];
  var WAVE = [[6, 8], [7, 9], [8, 8], [9, 9]];

  // 기다리는 글자 - \ | / 를 캐릭터 안에 그린다. screen: 가운데 화면 4x4 칸(6~9열, 6~9행)의 스마일·생각 글자를 비우고 그 자리에, 검색 중도 같은 입 자리.
  // 32x32 그림은 입(화면) 자리가 그림마다 다르다: gx, gy 는 글자 4x4 칸의 왼쪽 위 칸, k 는 한 점의 크기(칸 수), mask 가 있으면 그 글자 칸 위에서만 글자가 보인다(폴더 앞면에 가려지는 부분은 안 그린다). 웹 검색은 화면을 지구가 차지해서 글자가 없다.
  var SPIN = { think: 'screen', guide: 'screen', quiz: 'screen', sum: 'screen', search: 'screen', code: { gx: 15, gy: 12, k: 2 }, bg: { gx: 6, gy: 18, k: 1, mask: '12' } };
  var G4 = { '-': [[6, 7], [7, 7], [8, 7], [9, 7], [6, 8], [7, 8], [8, 8], [9, 8]], '\\': [[6, 6], [6, 7], [7, 7], [7, 8], [8, 8], [8, 9], [9, 9]], '|': [[7, 6], [8, 6], [7, 7], [8, 7], [7, 8], [8, 8], [7, 9], [8, 9]], '/': [[9, 6], [8, 7], [9, 7], [7, 8], [8, 8], [6, 9], [7, 9]] };

  // 걸린 시간(밀리초)을 「12초」「1분 05초」 로
  function fmtSec(ms) {
    var s = Math.max(0, Math.floor((Number(ms) || 0) / 1000));
    return s < 60 ? s + '초' : Math.floor(s / 60) + '분 ' + ('0' + (s % 60)).slice(-2) + '초';
  }

  function okState(s) { return STATES.indexOf(s) >= 0 || FR.FRAMES[s] ? s : 'idle'; }   // 회의 자리(m-haiku 등)처럼 그림 파일에만 있는 상태도 받는다

  // 같은 모양이면 같은 키: 그림을 다시 그릴지 가리는 데 쓴다
  function variant(state, f, reduce) {
    state = okState(state);
    if (reduce) f = 0;   // 모션 줄이기: 깜빡임과 도는 표시 없이 한 모양으로 둔다
    var blink = !reduce && (f % 24) === 23;
    if (state === 'idle') return blink ? 'b' : 'o';
    if (state === 'wait') return (blink ? 'b' : 'o') + ((reduce || (f % 8) < 5) ? 'c' : '-');
    var fr = FR.FRAMES[state];
    if (fr) return reduce ? String(FR.STILL[state] || 0) : String(Math.floor(f / (FR.TICKS[state] || 2)) % fr.length);   // 일하는 상태: 프레임 번호(모션 줄이기면 정해 둔 한 장)
    return state === 'unknown' ? 'u' : 'f';   // happy, tilt, shy 는 움직이지 않는 한 모양
  }

  // 글자 열 16줄(G 초록, K 라임, L 검정, B 진한 초록, . 비어 있음)
  function grid(state, v) {
    state = okState(state);
    var fr = FR.FRAMES[state];
    if (fr) return (fr[Number(v) || 0] || fr[0]).slice();
    var g = BASE.map(function (r) { return r.split(''); });
    var set = function (x, y, c) { g[y][x] = c; };
    var lidL = function () { set(2, 2, '.'); set(3, 2, '.'); };
    var lidR = function () { set(12, 2, '.'); set(13, 2, '.'); };
    if (state === 'idle' || state === 'wait') {
      if (v.charAt(0) === 'b') { lidL(); lidR(); }
    }
    if (state === 'wait' && v.charAt(1) === 'c') [[7, 7], [8, 7], [7, 8], [8, 8]].forEach(function (p) { set(p[0], p[1], 'B'); });
    if (state === 'unknown') { lidR(); WAVE.forEach(function (p) { set(p[0], p[1], 'B'); }); }
    if (state === 'happy') {   // 웃는 눈 ^ ^ 과 웃는 화면 ◡
      [[2, 2], [13, 2]].forEach(function (p) { set(p[0], p[1], '.'); });
      [[3, 3], [12, 3]].forEach(function (p) { set(p[0], p[1], 'G'); });   // ^ 아래는 몸 색으로 채운다(비워 두면 배경이 비친다)
      [[3, 2], [2, 3], [4, 3], [12, 2], [11, 3], [13, 3]].forEach(function (p) { set(p[0], p[1], 'L'); });
      [[6, 7], [9, 7], [7, 8], [8, 8]].forEach(function (p) { set(p[0], p[1], 'B'); });
    }
    if (state === 'tilt') {   // 왼쪽 눈만 내려 뜨고 갸웃, 화면은 비스듬한 줄
      lidL();
      TILT.forEach(function (p) { set(p[0], p[1], 'B'); });
    }
    if (state === 'shy') {   // 눈을 내리깔고 볼이 붉고 화면은 작은 점
      lidL(); lidR();
      [[1, 5], [2, 5], [13, 5], [14, 5]].forEach(function (p) { set(p[0], p[1], 'R'); });
      [[7, 8], [8, 8]].forEach(function (p) { set(p[0], p[1], 'B'); });
    }
    return g.map(function (r) { return r.join(''); });
  }

  // 도는 글자 칸을 비운 그림(스마일과 baked 글자는 지운다). 32x32 그림 중 mask 가 있는 것(폴더)은 칸 아래 그림이 그대로 보여야 해서 비우지 않는다.
  function clearHole(g, c) {
    if (c === 'screen') return g.map(function (r, y) { return y >= 6 && y <= 9 ? r.slice(0, 6) + '....' + r.slice(10) : r; });
    if (c && !c.mask) return g.map(function (r, y) { return y >= c.gy && y < c.gy + 4 * c.k ? r.slice(0, c.gx) + new Array(4 * c.k + 1).join('.') + r.slice(c.gx + 4 * c.k) : r; });
    return g;
  }

  // 그림 줄 수가 16 이 아니면(32x32) 16칸 화면에 맞게 줄여서 그린다
  function svgInner(state, v, hole) {
    var g = grid(state, v), s = '', n = g.length, u = 16 / n;
    if (hole && SPIN[okState(state)]) g = clearHole(g, SPIN[okState(state)]);
    for (var y = 0; y < n; y++) for (var x = 0; x < n; x++) {
      var c = g[y].charAt(x);
      if (c !== '.') s += '<rect x="' + (x * u) + '" y="' + (y * u) + '" width="' + (u * 1.02) + '" height="' + (u * 1.02) + '" fill="' + COL[c] + '"/>';
    }
    return s;
  }

  // 도는 글자 한 장(점 목록 → rect). f 는 - \ | / 중 하나. 이 상태에 글자 자리가 없으면 빈 글자열.
  function glyphSvg(state, v, f) {
    state = okState(state);
    var kind = SPIN[state], pts, col = COL.B, o = [0, 0], w = 1.02;
    if (!kind || !G4[f]) return '';
    if (kind === 'screen') pts = G4[f];
    else {
      var g = grid(state, v), n = g.length, u = 16 / n;
      pts = G4[f].map(function (p) { return [kind.gx + (p[0] - 6) * kind.k, kind.gy + (p[1] - 6) * kind.k]; });
      if (kind.mask) pts = pts.filter(function (p) { return kind.mask.indexOf((g[p[1]] || '').charAt(p[0])) >= 0; });
      return pts.map(function (p) { return '<rect x="' + (p[0] * u) + '" y="' + (p[1] * u) + '" width="' + (kind.k * u + .02) + '" height="' + (kind.k * u + .02) + '" fill="' + col + '"/>'; }).join('');
    }
    return pts.map(function (p) { return '<rect x="' + (p[0] + o[0]) + '" y="' + (p[1] + o[1]) + '" width="' + w + '" height="' + w + '" fill="' + col + '"/>'; }).join('');
  }

  var cache = {};
  function inner(state, v, hole) { var k = state + ':' + v + (hole ? 'g' : ''); return cache[k] || (cache[k] = svgInner(state, v, hole)); }

  // ---- 화면에 붙이기(브라우저에서만) ----
  var list = [], frameNo = 0, timer = null, reduce = false;

  function typingNow(el) { var p = el.parentNode; return !!(p && p.classList && p.classList.contains('typing')); }

  function paint(s) {
    var st = okState(s.get()), v = variant(st, frameNo, reduce);
    if (s.gl && !typingNow(s.el)) s.gl = '';   // 기다림이 끝나면 글자도 거둔다
    var on = !!(s.gl && SPIN[st]), key = st + ':' + v + (on ? 'g' : '');
    var gl = on ? glyphSvg(st, v, s.gl) : '';
    if (gl !== s.gk) { s.gk = gl; s.top.innerHTML = gl; }
    if (s.key === key) return;
    s.key = key;
    s.body.innerHTML = inner(st, v, on);
    var lb = FACE_LABEL[st];
    if (lb) { s.el.setAttribute('role', 'img'); s.el.setAttribute('aria-label', '표정: ' + lb); s.el.title = lb; }
    else if (s.el.hasAttribute('role')) { s.el.removeAttribute('role'); s.el.removeAttribute('aria-label'); s.el.removeAttribute('title'); }
    var q = s.el.querySelector('.q');
    if (st === 'unknown' && !q) {
      q = document.createElement('span');
      q.className = 'q';
      q.textContent = '?';
      var d = Math.max(14, Math.round(16 * s.px * 0.34));
      q.style.cssText = 'width:' + d + 'px;height:' + d + 'px;font-size:' + Math.round(d * 0.72) + 'px';
      s.el.appendChild(q);
    } else if (st !== 'unknown' && q) q.remove();
  }

  // 말풍선의 기다림 글자(- \ | /)와 같은 글자를 el 의 캐릭터 안에 그린다(js/spinner.js 가 박자마다 부른다)
  function glyph(el, f) {
    for (var i = 0; i < list.length; i++) if (list[i].el === el) { list[i].gl = f; paint(list[i]); }
  }

  function tick() {
    if (typeof document !== 'undefined' && document.hidden) return;
    frameNo++;
    list = list.filter(function (s) { return s.el.isConnected; });
    list.forEach(paint);
    if (!list.length) { clearInterval(timer); timer = null; }
  }

  // el 안에 그림을 만든다. get() 은 STATES 중 하나를 돌려주는 함수. px 는 도트 한 칸의 화면 크기.
  function mount(el, get, px) {
    px = px || 1.75;
    // data-fluid: 크기와 안쪽 여백을 CSS 가 정한다(빈 화면의 큰 캐릭터)
    var fluid = el.hasAttribute('data-fluid');
    if (!fluid) el.style.padding = Math.max(2, Math.round(px * 1.1)) + 'px';
    el.innerHTML = '<svg viewBox="0 0 16 16"' + (fluid ? '' : ' width="' + (16 * px) + '" height="' + (16 * px) + '"') + ' shape-rendering="crispEdges" aria-hidden="true" focusable="false"><g></g><g></g></svg>';
    var s = { el: el, svg: el.firstChild, body: el.firstChild.firstChild, top: el.firstChild.lastChild, get: get, px: px, key: '', gl: '', gk: '' };
    list.push(s);
    paint(s);
    if (!timer) timer = setInterval(tick, MS);
    return s;
  }

  function setReduce(r) { reduce = !!r; }

  var api = { fmtSec: fmtSec, STATES: STATES, greeting: greeting, costumeOf: costumeOf, FACE_OF: FACE_OF, FACE_LABEL: FACE_LABEL, COL: COL, MS: MS, BASE: BASE, variant: variant, grid: grid, svgInner: svgInner, glyphSvg: glyphSvg, glyph: glyph, SPIN: SPIN, mount: mount, setReduce: setReduce };
  if (typeof module === 'object' && module.exports) module.exports = api; else root.TaloricSprite = api;
})(typeof window !== 'undefined' ? window : this);
