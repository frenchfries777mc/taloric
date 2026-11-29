/* 답변 평가 (TaloricFeedback): 답 아래 작은 👍/👎. 👎 를 누르면 이유 칩(틀림, 출처 이상, 너무 김 ...)을 고를 수 있다(안 골라도 된다).
   로그인한 사용자에게만 보이고, 설정 > 답변 평가의 스위치(기본 켜짐)로 끈다. 켜 두면 평가와 함께
   그 질문 한 줄(300자, 연락처·번호·비밀 값이 보이면 질문은 서버가 뺀다), 읽은 자료 번호와 점수가 내 계정으로 저장된다.
   대화 전체와 답 내용은 보내지 않는다. 저장은 taloric-knowledge Worker 의 /feedback 이 한다(로그인 토큰으로 사용자를 확인).
   평가 상태(vote, reason)는 이 브라우저의 대화 기록(msg.fb)에도 남겨서, 다시 열어도 누른 표시가 보인다.
   화면에 넣는 글은 전부 textContent 로만 넣는다. 순수 함수(meta, sanitize, payload)는 Node 에서도 돌아간다(test/feedback.test.js). */
(function (root) {
  'use strict';
  var HINT = 'taloric.v1.feedback', TIMEOUT = 10000;
  var REASONS = [['wrong', '틀림'], ['source', '출처 이상'], ['long', '너무 김'], ['declined', '모른다고만 함'], ['other', '기타']];
  var STATES = ['ok', 'none', 'declined', 'failed'];
  var ID_OK = /^[A-Za-z0-9_-]{4,40}$/;

  function cfgUrl() { var c = root.TALORIC_CONFIG || {}; return String(c.knowledgeUrl || '').replace(/\/+$/, ''); }
  function signedIn() { return !!(root.TaloricAuth && root.TaloricAuth.state && root.TaloricAuth.state().signedIn); }
  function store(k, v) { try { if (v == null) return localStorage.getItem(k); localStorage.setItem(k, v); } catch (e) { /* 저장소가 막혀도 동작한다 */ } return null; }
  function available() { return !!cfgUrl() && signedIn(); }
  // 보이는가: 서버가 있고 로그인했고 스위치가 꺼져 있지 않을 때(이 스위치의 진짜 값은 서버에도 있고, 서버가 한 번 더 확인한다)
  function enabled() { return available() && store(HINT) !== '0'; }
  function setHint(on) { store(HINT, on ? '1' : '0'); }

  function num01(v) { return typeof v === 'number' && isFinite(v) && v >= 0 && v <= 1 ? Math.round(v * 1000) / 1000 : null; }
  function cleanId(s) { return String(s == null ? '' : s).replace(/[\u0000-\u001f\u007f<>"'\\]+/g, '').trim().slice(0, 120); }

  // ---- 순수 함수 ----
  // 검색 결과(lookup 의 돌려준 값)와 "모른다고 답했는지"에서 평가에 붙일 정보를 만든다. 검색을 안 한 답은 자료 없이 id 도 없다.
  function meta(found, declined) {
    var out = { vote: 0, cite: [], state: null, top: null, min: null };
    if (!found || typeof found !== 'object' || !Array.isArray(found.results)) return out;
    var list = found.results.filter(function (r) { return r && typeof r === 'object'; });
    var sent = typeof found.sent === 'number' ? Math.max(0, found.sent) : list.length;   // AI 에게 실제로 넘긴 자료만
    out.cite = list.slice(0, Math.min(sent, 5)).map(function (r) { return { id: cleanId(r.id || r.doc_id), score: num01(r.score) }; }).filter(function (c) { return c.id; });
    out.top = num01(found.top); out.min = num01(found.min);
    out.state = found.failed ? 'failed' : !list.length ? 'none' : declined ? 'declined' : 'ok';
    return out;
  }
  // 저장돼 있던 평가 정보를 다시 걸러서 돌려준다(이상한 모양이면 null)
  function sanitize(fb) {
    if (!fb || typeof fb !== 'object') return null;
    var out = { vote: fb.vote === 1 || fb.vote === -1 ? fb.vote : 0, reason: null, cite: [], state: STATES.indexOf(fb.state) >= 0 ? fb.state : null, top: num01(fb.top), min: num01(fb.min) };
    if (out.vote === -1 && REASONS.some(function (r) { return r[0] === fb.reason; })) out.reason = fb.reason;
    out.cite = (Array.isArray(fb.cite) ? fb.cite : []).slice(0, 5).map(function (c) { return c && typeof c === 'object' ? { id: cleanId(c.id), score: num01(c.score) } : null; }).filter(function (c) { return c && c.id; });
    return out;
  }
  // 서버로 보낼 본문. 서버가 모두 다시 거른다.
  function payload(msg, question, vote, reason) {
    var fb = msg.fb || {};
    return { answer: msg.id, vote: vote, reason: vote === -1 && reason ? reason : undefined, question: String(question || '').slice(0, 300), state: fb.state || undefined, top: fb.top == null ? undefined : fb.top, min: fb.min == null ? undefined : fb.min, cited: fb.cite || [] };
  }

  // ---- 서버 ----
  function api(method, path, body) {
    var A = root.TaloricAuth, base = cfgUrl();
    if (!base || !A || !A.token) return Promise.reject(Object.assign(new Error('평가 서버가 꺼져 있어요.'), { code: 'off' }));
    return A.token().then(function (t) {
      if (!t) throw Object.assign(new Error('로그인하면 쓸 수 있어요.'), { code: 'auth' });
      var ctl = new AbortController(), timer = setTimeout(function () { ctl.abort(); }, TIMEOUT);
      return fetch(base + path, { method: method, signal: ctl.signal, headers: { 'content-type': 'application/json', authorization: 'Bearer ' + t }, body: body === undefined ? undefined : JSON.stringify(body) })
        .then(function (res) {
          return res.json().catch(function () { return {}; }).then(function (j) {
            if (!res.ok) throw Object.assign(new Error(res.status === 403 ? '평가 보내기가 꺼져 있어요. 설정 > 답변 평가에서 켤 수 있어요.' : res.status === 429 ? (j.message || '오늘 남길 수 있는 평가를 다 썼어요.') : '평가를 저장하지 못했어요.'), { code: j.error || 'http', status: res.status });
            return j;
          });
        }, function () { throw Object.assign(new Error('서버에 연결하지 못했어요.'), { code: 'net' }); })
        .then(function (j) { clearTimeout(timer); return j; }, function (e) { clearTimeout(timer); throw e; });
    });
  }
  // 서버가 준비됐는지(0009 SQL 과 Worker 가 올라갔는지): 이 탭에서 한 번 물어 보고, 준비되기 전에는 단추를 아예 그리지 않는다. 실패하면 2분 뒤에 다시 물어 본다.
  var serverOk = false, probing = null, failedAt = 0;
  function ready() {
    if (serverOk) return Promise.resolve(true);
    if (probing) return probing;
    if (failedAt && Date.now() - failedAt < 120000) return Promise.resolve(false);
    probing = status().then(function (j) { serverOk = true; probing = null; if (j && typeof j.share === 'boolean') setHint(j.share); return true; },
      function () { failedAt = Date.now(); probing = null; return false; });
    return probing;
  }
  var send = function (p) { return api('POST', '/feedback', p); };
  var retract = function (id) { return api('DELETE', '/feedback/' + encodeURIComponent(id)); };
  var status = function () { return api('GET', '/feedback'); };
  var setShare = function (on) { return api('PUT', '/feedback/settings', { share: !!on }); };
  var clearAll = function () { return api('DELETE', '/feedback'); };

  // ---- 화면 ----
  function doc() { return root.document; }
  function el(tag, cls, text) { var e = doc().createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }

  // 엄지 그림: 이모지 대신 초록 테두리 비트맵(PNG 32x32, 16px 로 보여 준다). 눌린 상태는 안쪽이 반투명 초록으로 찬 그림.
  var ICON = 'assets/';
  function icon(name) { var i = el('img', 'fb-ico'); i.src = ICON + 'fb-' + name + '.png'; i.alt = ''; i.width = 16; i.height = 16; i.draggable = false; return i; }

  // 로그인 전: 같은 자리에 자물쇠가 붙은 👍/👎 를 보여 준다. 누르면 로그인 창이 뜨고, 로그인하면 진짜 평가 줄로 바뀐다.
  // (서버가 꺼져 있거나 평가 보내기를 꺼 둔 사람에게는 보이지 않는다)
  var lockedBoxes = [];
  function renderLocked(node, msg, ctx) {
    var L = root.TaloricLogin;
    if (!cfgUrl() || signedIn() || store(HINT) === '0' || !L) return null;
    var box = el('div', 'fb locked'), up = el('button', 'fb-btn'), dn = el('button', 'fb-btn');
    box.setAttribute('role', 'group'); box.setAttribute('aria-label', '답변 평가(로그인하면 쓸 수 있어요)');
    [[up, 'up', '도움이 됐어요'], [dn, 'down', '도움이 안 됐어요']].forEach(function (c) {
      c[0].type = 'button'; c[0].title = c[2] + ' (로그인하면 쓸 수 있어요)'; c[0].setAttribute('aria-label', c[2] + ' (로그인하면 쓸 수 있어요)');
      c[0].appendChild(icon(c[1]));
      var lk = el('span', 'fb-lk'); lk.innerHTML = '<svg viewBox="0 0 24 24" width="11" height="11" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>';   // 고정 그림 문자열만 넣는다
      c[0].appendChild(lk);
      c[0].onclick = function () { L.open({ reason: '평가는 로그인하면 남길 수 있어요.' }); };
    });
    box.appendChild(el('span', 'fb-q', '도움이 됐나요?')); box.appendChild(up); box.appendChild(dn);
    node.appendChild(box);
    lockedBoxes.push({ box: box, node: node, msg: msg, ctx: ctx });
    return box;
  }
  function relock() {
    if (!signedIn()) return;
    var list = lockedBoxes; lockedBoxes = [];
    list.forEach(function (b) { if (b.box.parentNode) { b.box.remove(); } if (b.node.isConnected) render(b.node, b.msg, b.ctx); });
  }

  // node(.msg) 맨 아래에 👍/👎 줄을 붙인다. msg 는 저장된 메시지(id, fb 가 있어야 한다). ctx.question(msg) 는 이 답을 부른 질문 글, ctx.save() 는 대화 기록 저장.
  function render(node, msg, ctx) {
    if (!node || !msg || !ID_OK.test(String(msg.id || '')) || !msg.fb || node.querySelector(':scope > .fb')) return null;
    ctx = ctx || {};
    if (!enabled()) return renderLocked(node, msg, ctx);
    if (!serverOk) { ready().then(function (ok) { if (ok) render(node, msg, ctx); }); return null; }   // 서버가 준비된 뒤에 그린다
    var box = el('div', 'fb'), up = el('button', 'fb-btn'), dn = el('button', 'fb-btn'), upImg = icon('up'), dnImg = icon('down'), note = el('span', 'fb-note'), why = el('div', 'fb-why');
    box.setAttribute('role', 'group'); box.setAttribute('aria-label', '답변 평가');
    up.appendChild(upImg); dn.appendChild(dnImg);
    up.type = 'button'; dn.type = 'button'; up.setAttribute('aria-label', '도움이 됐어요'); dn.setAttribute('aria-label', '도움이 안 됐어요');
    up.title = '도움이 됐어요'; dn.title = '도움이 안 됐어요';
    note.setAttribute('role', 'status');
    var busy = false;

    function paint(text) {
      var v = msg.fb.vote;
      up.setAttribute('aria-pressed', String(v === 1)); dn.setAttribute('aria-pressed', String(v === -1));
      up.classList.toggle('on', v === 1); dn.classList.toggle('on', v === -1);
      upImg.src = ICON + 'fb-up' + (v === 1 ? '-on' : '') + '.png'; dnImg.src = ICON + 'fb-down' + (v === -1 ? '-on' : '') + '.png';
      up.disabled = dn.disabled = busy;
      why.textContent = ''; why.hidden = v !== -1;
      if (v === -1) {
        why.appendChild(el('span', 'fb-l', '이유(선택)'));
        REASONS.forEach(function (r) {
          var c = el('button', 'fb-chip' + (msg.fb.reason === r[0] ? ' on' : ''), r[1]); c.type = 'button'; c.setAttribute('aria-pressed', String(msg.fb.reason === r[0])); c.disabled = busy;
          c.onclick = function () { vote(-1, msg.fb.reason === r[0] ? null : r[0]); };
          why.appendChild(c);
        });
      }
      note.textContent = text || (v ? '기록했어요' : '');
    }
    function done() { busy = false; if (ctx.save) ctx.save(); }
    // 같은 표를 다시 누르면 취소한다. 서버에 저장한 뒤에만 화면과 기록을 바꾼다.
    function vote(v, reason) {
      if (busy) return;
      busy = true; paint('보내는 중…');
      var q = ctx.question ? ctx.question(msg) : '';
      send(payload(msg, q, v, reason)).then(function () { msg.fb.vote = v; msg.fb.reason = v === -1 ? reason || null : null; done(); paint(); },
        function (e) { busy = false; paint((e && e.message) || '저장하지 못했어요.'); });
    }
    function toggle(v) {
      if (busy) return;
      if (msg.fb.vote !== v) { vote(v, null); return; }
      busy = true; paint('취소하는 중…');
      retract(msg.id).then(function () { msg.fb.vote = 0; msg.fb.reason = null; done(); paint('취소했어요'); },
        function (e) { busy = false; paint((e && e.message) || '취소하지 못했어요.'); });
    }
    up.onclick = function () { toggle(1); }; dn.onclick = function () { toggle(-1); };
    box.appendChild(el('span', 'fb-q', '도움이 됐나요?')); box.appendChild(up); box.appendChild(dn); box.appendChild(note); box.appendChild(why);
    paint();
    node.appendChild(box);
    return box;
  }

  // ---- 설정 창 (index.html 의 #fbSw, #fbNote, #fbCount, #fbClear) ----
  function mount() {
    var d = doc(), sw = d.getElementById('fbSw'), note = d.getElementById('fbNote'), cnt = d.getElementById('fbCount'), clr = d.getElementById('fbClear');
    if (!sw) return;
    var confirmT = null, count = null;
    function paint(msg) {
      var on = store(HINT) !== '0';
      sw.setAttribute('aria-checked', String(on));
      if (note) note.textContent = msg || (!signedIn() ? '로그인하면 평가 단추를 쓸 수 있어요.' : on ? '켜져 있어요. 답 아래에 👍/👎가 보여요.' : '꺼져 있어요. 답 아래에 평가 단추가 나오지 않고, 아무것도 보내지 않아요.');
      if (cnt) cnt.textContent = !signedIn() ? '' : count == null ? '' : '내가 남긴 평가 ' + count + '개';
      if (clr) { clr.disabled = !signedIn() || !count; clr.textContent = clr.classList.contains('confirm') ? '정말 지울까요?' : '지우기'; }
    }
    function emit() { try { d.dispatchEvent(new root.CustomEvent('feedback:toggle')); } catch (e) { /* 옛 브라우저 */ } }
    function reset() { clearTimeout(confirmT); if (clr) clr.classList.remove('confirm'); paint(); }
    function refresh() {
      if (!available()) { count = null; paint(); return; }
      status().then(function (j) { if (typeof j.share === 'boolean') { setHint(j.share); emit(); } count = j.count || 0; paint(); }, function () { paint(); });
    }
    sw.addEventListener('click', function () {
      var on = store(HINT) === '0';   // 지금 꺼져 있으면 켠다
      setHint(on); emit(); paint();
      if (available()) setShare(on).catch(function () { paint('서버에 저장하지 못했어요. 이 브라우저에서만 바뀌었어요.'); });
    });
    if (clr) clr.addEventListener('click', function () {
      if (!clr.classList.contains('confirm')) { clr.classList.add('confirm'); paint(); confirmT = setTimeout(reset, 3000); return; }
      reset(); clr.disabled = true;
      clearAll().then(function () { count = 0; if (root.TaloricApp && root.TaloricApp.clearVotes) root.TaloricApp.clearVotes(); paint('모두 지웠어요.'); }, function (e) { paint((e && e.message) || '지우지 못했어요.'); });
    });
    d.addEventListener('settings:open', function () { reset(); refresh(); });
    d.addEventListener('settings:close', reset);
    if (root.TaloricAuth && root.TaloricAuth.onChange) root.TaloricAuth.onChange(function () { paint(); relock(); });
    paint();
  }

  var api2 = { ready: ready, available: available, enabled: enabled, meta: meta, sanitize: sanitize, payload: payload, render: render, send: send, retract: retract, status: status, setShare: setShare, clearAll: clearAll, REASONS: REASONS, HINT: HINT };
  if (typeof module !== 'undefined' && module.exports) module.exports = api2;
  else {
    root.TaloricFeedback = api2;
    if (root.document) {
      root.document.addEventListener('DOMContentLoaded', mount);
      // 설정에서 껐다 켜면 이미 그려진 평가 줄도 바로 숨기거나 보인다
      root.document.addEventListener('feedback:toggle', function () { var on = enabled(); Array.prototype.forEach.call(root.document.querySelectorAll('.fb'), function (b) { b.hidden = !on; }); });
    }
  }
})(typeof window !== 'undefined' ? window : globalThis);
