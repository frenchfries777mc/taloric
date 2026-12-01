/* 큰 작업 확인 (TaloricIntent): 폴더 고치기, 파일 만들기, 감시 만들기, 여러 단계 일처럼 "크거나 되돌리기 번거로운" 부탁은
   바로 시작하지 않고 먼저 "이렇게 이해했어요" 카드(한두 줄 + [맞아요] / [수정])를 보여 주고 허락을 받는다.
   - 판단은 전부 이 기기에서 하는 간단한 규칙이다(글자 길이, 동사, 폴더 연결 여부, 주소). AI를 더 부르지 않고, 돈이 들지 않는다.
   - 보통 질문이나 짧은 대화에는 나오지 않는다(check 가 null). 애매하면 묻지 않는 쪽으로 기운다.
   - 이해한 내용은 사용자가 쓴 말을 그대로 따온 글이다(AI가 다시 쓴 글이 아님). 그래서 틀리게 풀이할 수 없다.
   - 설정 창의 스위치(#intentSw)로 끌 수 있다. 기본은 켜짐.
   화면에 넣는 글은 전부 textContent 로만 넣는다. 순수 함수(check 등)는 Node 에서도 돌아간다(test/intent.test.js). */
(function (root) {
  'use strict';

  var KEY = 'taloric.v1.intent';
  var MIN_LEN = 14, QUOTE = 70;

  // ---- 설정(기본은 켜짐) ----
  function enabled() { try { return root.localStorage.getItem(KEY) !== '0'; } catch (e) { return true; } }
  function setEnabled(v) { try { root.localStorage.setItem(KEY, v ? '1' : '0'); } catch (e) { /* 저장이 막혀도 이 탭에서는 동작 */ } }

  // ---- 규칙 ----
  var WRITE = /(고쳐|고치|수정|바꿔|바꾸|변경|지워|지우|삭제|없애|옮겨|이동|덮어|합쳐|합치|분류|리팩터|리팩토링|채워|추가해|넣어|정리해)/;
  var MAKE_V = /(만들어|만들|작성|써\s*줘|써줘|써\s*주|생성|내보내|저장해)/;
  var MAKE = /(만들어|만들|작성|써\s*줘|써줘|써\s*주|생성|내보내|저장해|문서로|표로|파일로)/;
  var FILE_NOUN = /(파일|문서|보고서|(?:^|\s)표(?:로|를|가|\s|$)|코드|스크립트|메모|목록|readme|\.(?:md|txt|csv|json|js|py|html)\b)/i;
  var WATCH_VERB = /(감시|지켜봐|지켜보|모니터)/;
  var NOTIFY = /(알려\s*줘|알려\s*주|알림)/;
  var COND = /(오르면|올라가면|내리면|내려가면|떨어지면|뜨면|되면|들어오면|올라오면|바뀌면|변하면|재입고|재고|품절|마감|가격|세일|할인)/;
  var PLAN = /(계획|로드맵|단계|하나씩|차례로|순서대로|전부|모두|일괄|모든|전체)/;
  var URL_RE = /https?:\/\/[^\s)'"<>]+/i;
  var IMPER = /(줘|주세요|주라|해라|하자|해\s*봐|부탁|줄래|줄 수 있|할래|하세요)/;
  var QMARK = /[?？]\s*$/;
  var ACTIONS_G = new RegExp('(' + [WRITE, MAKE_V, WATCH_VERB].map(function (r) { return r.source.slice(1, -1); }).join('|') + ')', 'g');

  function squash(s) { return String(s == null ? '' : s).replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim(); }

  // 한 번에 여러 일을 시켰는지: 번호나 글머리 줄 수, 아니면 일을 뜻하는 동사가 나온 횟수
  function partsOf(raw) {
    var lines = String(raw || '').split(/\n/), listed = lines.filter(function (l) { return /^\s*(?:\d+[.)]|[-*•])\s+\S/.test(l); }).length;
    var verbs = (squash(raw).match(ACTIONS_G) || []).length;
    return Math.max(listed >= 2 ? listed : 0, verbs);
  }

  // 사용자가 쓴 말에서 따올 첫 문장(첫 줄과 첫 문장 부호까지, 70자까지)
  function quoteOf(raw) {
    var first = String(raw || '').split(/\n/).map(squash).filter(Boolean)[0] || '';
    var m = first.match(/^[\s\S]*?(?:[.!?。](?=\s|$)|$)/);   // a.txt 같은 이름 속 점에서는 끊지 않는다
    var s = (m ? m[0] : first).trim();
    return s.length > QUOTE ? s.slice(0, QUOTE - 1).trim() + '…' : s;
  }

  var DESC = {
    edit: '연결된 폴더의 파일을 고치거나 지우는 일로 이해했어요. 파일을 쓰기 전에는 바뀌는 줄을 먼저 보여 드려요.',
    make: '파일(문서, 코드, 표)을 새로 만드는 일로 이해했어요.',
    watch: '이 페이지를 지켜보다가 조건이 맞으면 알려 달라는 일로 이해했어요. 맞으면 감시 화면에 주소와 조건을 적어 둘게요.',
    long: '여러 단계로 나눠서 해야 하는 일로 이해했어요.'
  };

  // "그거 다시 해 줘", "아까 말한 걸로 만들어 줘"처럼 앞 말을 가리키는 짧은 말
  var BACKREF = /(그거|그것|그건|그게|그걸|아까|방금|위에|앞에|다시|이어서|똑같이|그대로)/;

  // 큰 작업인지 가린다. 아니면 null. ctx: { folder: 폴더 연결됨, watch: 감시를 만들 수 있음, prev: 바로 앞 사용자 말 }
  // 짧은 말이 앞 말을 가리키고(BACKREF) 앞 말과 이어 붙이면 큰 작업이면, 앞 말을 같이 보여 준다.
  // 돌려주는 값: { kind: 'edit'|'make'|'watch'|'long', quote, desc, parts, url? }
  function check(text, ctx) {
    ctx = ctx || {};
    var raw = String(text == null ? '' : text), t = squash(raw);
    if (t.length < MIN_LEN) {
      var pv = squash(ctx.prev);
      if (!pv || !BACKREF.test(t) || pv.length < MIN_LEN) return null;
      var base = check(pv, { folder: ctx.folder, watch: ctx.watch });   // 앞 말이 큰 작업이었을 때만 이어서 묻는다
      if (!base || base.kind === 'watch') return null;   // 감시는 주소와 조건을 새로 적어야 해서 앞 말로 이어 가지 않는다
      var more = ' 앞서 하신 말씀 「' + quoteOf(pv).slice(0, 40) + '」을 이어서 하는 일로 봤어요.';
      return { kind: base.kind, quote: quoteOf(raw), desc: base.desc + more, parts: base.parts, url: base.url };
    }
    var question = QMARK.test(t), request = IMPER.test(t);
    if (question && !request) return null;   // "이 파일은 어떻게 고쳐?" 같은 물음은 묻지 않는다
    var parts = partsOf(raw), url = URL_RE.exec(t), kind = null;
    var write = WRITE.test(t), make = MAKE.test(t);
    if (ctx.folder && write) kind = 'edit';
    else if (ctx.folder && make && FILE_NOUN.test(t)) kind = 'make';
    else if (make && FILE_NOUN.test(t) && (request || /(만들어|작성|생성)/.test(t)) && parts < 3) kind = 'make';   // 일이 셋 넘게 섞이면 아래 'long'
    else if (ctx.watch && url && (WATCH_VERB.test(t) || (NOTIFY.test(t) && COND.test(t)))) kind = 'watch';
    else if ((write || make) && (parts >= 3 || (PLAN.test(t) && t.length >= 80) || t.length >= 200)) kind = 'long';
    else if (parts >= 4) kind = 'long';
    if (!kind) return null;
    var out = { kind: kind, quote: quoteOf(raw), desc: DESC[kind], parts: parts };
    if (parts >= 3 && kind !== 'watch') out.desc += ' 일이 ' + parts + '가지쯤 섞여 있어 보여요.';
    if (kind === 'watch') out.url = url[0].replace(/[.,;:!?]+$/, '');
    return out;
  }

  // ---- 확인 카드 ----
  function el(tag, cls, text) { var e = root.document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }

  // host: { thread, scroll }. info: { quote, desc } (목표 만들기도 같은 카드를 쓴다). 돌려주는 값: { promise, cancel, node }
  // promise 는 'ok' (맞아요), 'edit' (수정), 'cancel' (다른 말을 보내서 닫힘) 중 하나로 한 번만 풀린다.
  function ask(host, info) {
    var node = el('div', 'msg bot'), b = el('div', 'bubble intent');
    b.setAttribute('role', 'group'); b.setAttribute('aria-label', '요청 확인');
    b.appendChild(el('div', 'in-head', '이렇게 이해했어요'));
    b.appendChild(el('p', 'in-quote', info.quote));
    b.appendChild(el('p', 'in-desc', info.desc));
    var row = el('div', 'ap-btns'), ok = el('button', 'fp-btn pri', '맞아요'), edit = el('button', 'fp-btn', '수정');
    ok.type = edit.type = 'button';
    row.appendChild(ok); row.appendChild(edit); b.appendChild(row);
    node.appendChild(b);
    var done = false, resolveFn;
    var promise = new Promise(function (r) { resolveFn = r; });
    function settle(res) {
      if (done) return;
      done = true;
      row.remove();
      if (res === 'ok') { b.dataset.state = 'ok'; b.appendChild(el('div', 'ap-status ok', '✓ 맞아요. 시작할게요.')); }
      else node.remove();
      resolveFn(res);
    }
    ok.addEventListener('click', function () { settle('ok'); });
    edit.addEventListener('click', function () { settle('edit'); });
    host.thread.appendChild(node);
    if (host.scroll) host.scroll();
    ok.focus({ preventScroll: true });
    return { promise: promise, cancel: function () { settle('cancel'); }, node: node };
  }

  // ---- 설정 창 스위치(index.html 의 #intentSw) ----
  function mount() {
    var sw = root.document.getElementById('intentSw'), note = root.document.getElementById('intentNote');
    if (!sw) return;
    function paint() {
      var on = enabled();
      sw.setAttribute('aria-checked', String(on));
      if (note) note.textContent = on ? '켜져 있어요. 폴더를 고치거나 파일을 만드는 큰 부탁은 먼저 "이렇게 이해했어요"를 보여 드려요.' : '꺼져 있어요. 큰 부탁도 바로 시작해요(폴더에 쓰기 전 승인은 그대로예요).';
    }
    sw.addEventListener('click', function () { setEnabled(!enabled()); paint(); });
    paint();
  }

  var api = { check: check, ask: ask, enabled: enabled, setEnabled: setEnabled, partsOf: partsOf, quoteOf: quoteOf, KEY: KEY };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else { root.TaloricIntent = api; if (root.document) root.document.addEventListener('DOMContentLoaded', mount); }
})(typeof window !== 'undefined' ? window : globalThis);
