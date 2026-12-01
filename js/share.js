/* 대화 공유 링크 (TaloricShare). 보기만(1단계)과 같이 쓰기 방(2단계, js/room.js) 두 가지.
   - 로그인한 사람이 지금 보는 대화를 링크로 내보낸다. 링크를 아는 사람은 로그인 없이도 읽을 수 있고, 버튼 하나로 자기 브라우저 안에 복사해서 이어 쓴다(서버에는 아무것도 안 쌓인다).
   - 공유되는 글은 브라우저가 보낸 것이 아니라 서버(taloric_chats 의 내 행)에서 읽어 서버가 다시 비밀 값을 가려 사본으로 저장한다(supabase/migrations/20261129600000_taloric_shares.sql).
     여기 미리보기의 가리기(redact)는 서버와 같은 규칙으로 "무엇이 가려질지" 보여 줄 뿐이고, 보내는 글은 아니다. 사진·파일·기억은 원래 저장되지 않아서 공유에도 없다.
   - 링크는 주소의 # 뒤에 둔다(#/s/토큰): 서버 접속 기록과 Referer 로 새지 않는다.
   - 설정 스위치 없음. 로그인 전에는 공유 버튼이 잠긴 모양이고 누르면 로그인 창이 뜬다. 공유 창에서 「같이 쓰기」를 고르면 같은 링크가 방이 된다.
   순수 함수(redact, rowsOf, parseHash, cleanOpen, errText)는 Node 에서도 돈다(test/share.test.js). */
(function (root) {
  'use strict';

  var TOKEN = /^[A-Za-z0-9_-]{22}$/;
  var MAX_TEXT = 4000, MAX_MSGS = 200;

  // 서버 함수 taloric_share_redact 와 같은 규칙(바꾸려면 둘을 같이 고친다). 한글에 붙어 있어도 가려지게 단어 경계를 쓰지 않는다.
  var MASK = '[비밀 값]';
  var RULES = [
    [/-----BEGIN [A-Z ]*PRIVATE KEY-----[^-]*(-----END [A-Z ]*PRIVATE KEY-----)?/g, MASK],
    [/(sk|pk|ghp|gho|ghs|ghu|github_pat|xox[a-z]|AKIA|AIza)[-_A-Za-z0-9]{16,}/g, MASK],
    [/eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g, MASK],
    [/bearer\s+[A-Za-z0-9._~+/=-]{16,}/gi, 'Bearer ' + MASK],
    [/(password|passwd|pwd|secret|token|api[_ -]?key|비밀번호|패스워드|암호)(\s*[:=]\s*)\S+/gi, '$1$2' + MASK],
    [/(^|[^A-Za-z0-9+/_-])(?=[A-Za-z_-]*[0-9])(?=[0-9_-]*[A-Za-z])[A-Za-z0-9+/_-]{32,}/g, '$1' + MASK],
    [/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[이메일]'],
    [/(^|[^0-9])\d{6}[- ]?[1-4]\d{6}(?![0-9])/g, '$1[번호]'],
    [/(^|[^0-9])\d{4}[ -]\d{4}[ -]\d{4}[ -]\d{3,4}(?![0-9])/g, '$1[번호]'],
    [/\+\d{1,3}[- ]?\d{1,4}[- ]?\d{3,4}[- ]?\d{4}(?![0-9])/g, '[번호]'],
    [/(^|[^0-9])0\d{1,2}[- .]?\d{3,4}[- .]?\d{4}(?![0-9])/g, '$1[번호]']
  ];
  function redact(s) {
    var t = String(s == null ? '' : s);
    RULES.forEach(function (r) { t = t.replace(r[0], r[1]); });
    return t;
  }

  function parseHash(h) { var m = /^#\/s\/([A-Za-z0-9_-]{22})$/.exec(String(h || '')); return m ? m[1] : null; }
  function keyOf(m) { return (m.role === 'bot' ? 'bot' : 'user') + '|' + (Math.floor(Number(m.ts)) || 0); }   // 서버의 "빼기" 목록과 같은 모양

  // 공유 창에 보여 줄 줄들. 글이 없는 메시지(사진·파일만)는 올라가지 않으므로 빼 둔다(fixed).
  function rowsOf(conv) {
    var out = [];
    ((conv && conv.messages) || []).slice(-MAX_MSGS).forEach(function (m) {
      if (!m || typeof m.text !== 'string') return;
      var raw = m.text.slice(0, MAX_TEXT), shown = redact(raw);
      if (m.co === 1) { out.push({ key: keyOf(m), role: 'bot', text: '', masked: false, fixed: true, co: true }); return; }   // 내 기록 코치 답은 공유하지 않는다(서버 동기화에서도 빠져 있다)
      out.push({ key: keyOf(m), role: m.role === 'bot' ? 'bot' : 'user', text: shown, masked: shown !== raw, fixed: !raw.trim() });
    });
    return out;
  }

  // 서버가 준 공유 내용을 화면에 그리기 전에 다시 거른다
  function cleanOpen(res) {
    if (!res || typeof res !== 'object' || !Array.isArray(res.messages)) return null;
    var msgs = res.messages.slice(0, MAX_MSGS).filter(function (m) { return m && typeof m.text === 'string' && m.text; }).map(function (m) {
      var o = { role: m.role === 'bot' ? 'bot' : 'user', text: m.text.slice(0, MAX_TEXT), ts: Number(m.ts) || 0 };
      if (m.role === 'bot' && Array.isArray(m.sources)) {
        var src = m.sources.slice(0, 5).filter(function (x) { return x && typeof x.title === 'string' && typeof x.url === 'string'; }).map(function (x) {
          var y = { title: x.title.slice(0, 120), url: x.url.slice(0, 300) };
          if (typeof x.license === 'string') y.license = x.license.slice(0, 40);
          if (typeof x.kind === 'string') y.kind = x.kind.slice(0, 8);
          return y;
        });
        if (src.length) o.sources = src;
      }
      return o;
    });
    if (!msgs.length) return null;
    var exp = res.expires_at ? Date.parse(res.expires_at) : 0;
    return { title: typeof res.title === 'string' && res.title ? res.title.slice(0, 120) : '공유된 대화', messages: msgs, expires: exp > 0 ? exp : 0, mode: res.mode === 'room' ? 'room' : 'view' };
  }
  function daysLeft(expires, now) { return expires ? Math.max(0, Math.ceil((expires - (now || Date.now())) / 86400000)) : null; }

  var ERR = [
    [/taloric_share_max/, '공유는 20개까지예요. 안 쓰는 링크는 중지해 주세요.'],
    [/taloric_share_rate/, '링크를 너무 많이 만들었어요. 한 시간 뒤에 다시 해 주세요.'],
    [/taloric_share_empty/, '공유할 글이 없어요.'],
    [/taloric_share_size/, '대화가 너무 길어요. 몇 개를 빼 주세요.'],
    [/taloric_share_space/, '지금은 새 링크를 만들 수 없어요. 나중에 다시 해 주세요.'],
    [/taloric_share_unsynced|taloric_share_nochat/, '대화를 저장하는 중이에요. 잠시 뒤에 다시 해 주세요.'],
    [/taloric_share_roomlive/, '같이 쓰는 방은 보기만으로 바꿀 수 없어요. 공유를 중지하고 다시 만들어 주세요.'],
    [/taloric_login/, '로그인이 풀렸어요. 다시 로그인해 주세요.']
  ];
  function errText(e) {
    var s = String((e && (e.message || e.code)) || '');
    for (var i = 0; i < ERR.length; i++) if (ERR[i][0].test(s)) return ERR[i][1];
    return '지금은 공유할 수 없어요. 잠시 뒤에 다시 해 주세요.';
  }
  var GONE = /^(42P01|42883|PGRST205|PGRST202)$/;   // 표나 함수가 없다(SQL 적용 전)

  var api = { redact: redact, parseHash: parseHash, keyOf: keyOf, rowsOf: rowsOf, cleanOpen: cleanOpen, daysLeft: daysLeft, errText: errText, TOKEN: TOKEN };
  if (typeof module !== 'undefined' && module.exports) { module.exports = api; return; }
  root.TaloricShare = api;
  var doc = root.document;
  if (!doc) return;

  // ================= 화면 =================
  var A = root.TaloricAuth;
  var $ = function (id) { return doc.getElementById(id); };
  function el(tag, cls, text) { var n = doc.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; }
  function signedIn() { return !!(A && (A.state() || {}).signedIn); }
  function App() { return root.TaloricApp; }
  function client() { return A.client(); }
  function origin() { return root.location.origin + root.location.pathname; }
  function linkOf(token) { return origin() + '#/s/' + token; }

  // 내가 공유 중인 대화들(번호 → { token, expires, mode }). 로그인한 사람만. SQL 이 아직 없으면 비어 있고 공유 버튼도 숨긴다.
  var mine = {}, avail = null, loaded = false;
  function changed() { doc.dispatchEvent(new root.Event('taloric:shares')); paintBtn(); }
  function loadMine() {
    if (!signedIn() || loaded) return Promise.resolve();
    loaded = true;
    return client().then(function (c) { return c.from('taloric_shares').select('token,chat_id,mode,expires_at'); }).then(function (r) {
      if (r && r.error) { if (GONE.test(String(r.error.code || ''))) avail = false; loaded = false; return; }
      avail = true; mine = {};
      (r.data || []).forEach(function (x) { mine[x.chat_id] = { token: x.token, mode: x.mode, expires: x.expires_at ? Date.parse(x.expires_at) : 0 }; });
      changed();
    }).catch(function () { loaded = false; });
  }
  function isShared(id) { var s = mine[id]; return !!s && (!s.expires || s.expires > Date.now()); }

  // ---- 공유 버튼 (대화 오른쪽 위) ----
  var btn = null;
  function activeShareable() {
    var a = App(), c = a && a.activeConv && a.activeConv();
    return c && !c.meeting && c.messages && c.messages.some(function (m) { return m && typeof m.text === 'string' && m.text; }) ? c : null;
  }
  function paintBtn() {
    if (!btn) return;
    var c = activeShareable(), on = signedIn();
    btn.hidden = !c || (on && avail === false);   // 서버 준비가 안 됐으면 숨긴다
    btn.classList.toggle('lock', !on);
    btn.classList.toggle('on', !!(c && on && isShared(c.id)));
    btn.textContent = on && c && isShared(c.id) ? '공유 중' : '공유';
    btn.setAttribute('aria-haspopup', 'dialog');
  }

  // ---- 창 ----
  var back = null, lastFocus = null;
  function closeDlg() {
    if (!back) return;
    back.remove(); back = null;
    doc.removeEventListener('keydown', onKey, true);
    if (lastFocus && lastFocus.focus) { try { lastFocus.focus(); } catch (e) { /* 무시 */ } }
  }
  function onKey(e) {
    if (!back) return;
    if (e.key === 'Escape') { e.stopPropagation(); closeDlg(); return; }
    if (e.key !== 'Tab') return;
    var f = Array.prototype.filter.call(back.querySelectorAll('button, [tabindex="0"]'), function (x) { return !x.disabled && x.getClientRects().length > 0; });
    if (!f.length) return;
    var first = f[0], last = f[f.length - 1];
    if (e.shiftKey && doc.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && doc.activeElement === last) { e.preventDefault(); first.focus(); }
  }
  function copyText(t) {
    if (root.navigator && navigator.clipboard && navigator.clipboard.writeText) return navigator.clipboard.writeText(t);
    return new Promise(function (res, rej) {
      var ta = el('textarea'); ta.value = t; ta.className = 'sh-hide'; doc.body.appendChild(ta); ta.select();
      try { doc.execCommand('copy') ? res() : rej(new Error('copy')); } catch (e) { rej(e); } finally { ta.remove(); }
    });
  }

  function cur0(conv) { return mine[conv.id] && isShared(conv.id) ? mine[conv.id] : null; }
  function openDlg(conv) {
    closeDlg();
    lastFocus = doc.activeElement;
    var ttl = 30, skip = {}, busy = false;
    var shareMode = cur0(conv) ? cur0(conv).mode : 'view';
    var cur = mine[conv.id] && isShared(conv.id) ? mine[conv.id] : null;
    var rows = rowsOf(conv), nMask = rows.filter(function (r) { return r.masked; }).length;
    rows.forEach(function (r) { if (r.co) skip[r.key] = 1; });   // 코치 답은 처음부터 빼 둔다
    back = el('div', 'sh-back');
    var sheet = el('div', 'sh-sheet'); sheet.setAttribute('role', 'dialog'); sheet.setAttribute('aria-modal', 'true'); sheet.setAttribute('aria-labelledby', 'shT'); sheet.tabIndex = -1;
    var head = el('h3', 'sh-h'); var t = el('span', null, '대화 공유'); t.id = 'shT';
    var x = el('button', 'sh-x', '✕'); x.type = 'button'; x.setAttribute('aria-label', '닫기'); x.addEventListener('click', closeDlg);
    head.appendChild(t); head.appendChild(x); sheet.appendChild(head);

    var seg = el('div', 'sh-seg'); seg.setAttribute('role', 'group'); seg.setAttribute('aria-label', '공유 기간');
    [[7, '7일'], [30, '30일'], [0, '계속']].forEach(function (o) {
      var b = el('button', null, o[1]); b.type = 'button'; b.setAttribute('aria-pressed', String(o[0] === ttl));
      b.addEventListener('click', function () { ttl = o[0]; Array.prototype.forEach.call(seg.children, function (k) { k.setAttribute('aria-pressed', String(k === b)); }); });
      seg.appendChild(b);
    });
    sheet.appendChild(seg);
    var mseg = el('div', 'sh-seg'); mseg.setAttribute('role', 'group'); mseg.setAttribute('aria-label', '공유 방식');
    [['view', '보기만'], ['room', '같이 쓰기']].forEach(function (o) {
      var b = el('button', null, o[1]); b.type = 'button'; b.setAttribute('aria-pressed', String(o[0] === shareMode));
      b.addEventListener('click', function () {
        if (cur0(conv) && cur0(conv).mode === 'room' && o[0] !== 'room') { msg.textContent = errText({ message: 'taloric_share_roomlive' }); return; }
        shareMode = o[0]; Array.prototype.forEach.call(mseg.children, function (k) { k.setAttribute('aria-pressed', String(k === b)); }); paintState();
      });
      mseg.appendChild(b);
    });
    sheet.appendChild(mseg);

    var lab = el('div', 'sh-lab'); lab.appendChild(el('span', null, '공유되는 내용'));
    var cnt = el('span', 'sh-r'); lab.appendChild(cnt); sheet.appendChild(lab);
    function paintCnt() { var n = rows.filter(function (r) { return r.masked && !skip[r.key] && !r.fixed; }).length; cnt.textContent = n ? n + '곳 가려짐' : ''; }
    var prev = el('div', 'sh-prev'); prev.setAttribute('role', 'list');
    rows.forEach(function (r) {
      var row = el('div', 'sh-row' + (r.fixed ? ' off fixed' : '')); row.setAttribute('role', 'listitem');
      var ck = el('button', 'sh-ck', r.fixed ? '' : '✓'); ck.type = 'button'; ck.disabled = r.fixed;
      ck.setAttribute('role', 'checkbox'); ck.setAttribute('aria-checked', String(!r.fixed)); ck.setAttribute('aria-label', (r.role === 'bot' ? 'AI' : '나') + ' 메시지 포함');
      var who = el('span', 'sh-w', r.role === 'bot' ? 'AI' : '나');
      var tx = el('span', 'sh-t'); tx.textContent = r.co ? '(비공개)' : r.fixed ? '(사진·파일만)' : r.text.slice(0, 160) + (r.text.length > 160 ? '…' : '');
      if (r.masked && !r.fixed) tx.appendChild(el('span', 'sh-mask', '가려짐'));
      ck.addEventListener('click', function () {
        if (r.fixed) return;
        var off = !skip[r.key]; if (off) skip[r.key] = 1; else delete skip[r.key];
        row.classList.toggle('off', off); ck.setAttribute('aria-checked', String(!off)); ck.textContent = off ? '' : '✓'; paintCnt();
      });
      row.appendChild(ck); row.appendChild(who); row.appendChild(tx); prev.appendChild(row);
    });
    sheet.appendChild(prev); paintCnt();

    var msg = el('p', 'sh-msg'); msg.setAttribute('role', 'alert');
    var linkRow = el('div', 'sh-link'), url = el('div', 'sh-url mono'), copy = el('button', 'btn pri', '복사'); copy.type = 'button';
    linkRow.appendChild(url); linkRow.appendChild(copy);
    var foot = el('div', 'sh-foot');
    var stop = el('button', 'btn danger', '공유 중지'); stop.type = 'button';
    var sp = el('span', 'sp');
    var go = el('button', 'btn pri'); go.type = 'button';
    var close2 = el('button', 'btn', '닫기'); close2.type = 'button'; close2.addEventListener('click', closeDlg);
    var enter = el('button', 'btn', '방 열기'); enter.type = 'button';
    enter.addEventListener('click', function () { var s = mine[conv.id]; if (!s) return; closeDlg(); root.location.hash = '#/s/' + s.token; });
    foot.appendChild(stop); foot.appendChild(sp); foot.appendChild(enter); foot.appendChild(go); foot.appendChild(close2);
    sheet.appendChild(linkRow); sheet.appendChild(msg); sheet.appendChild(foot);

    function paintState() {
      var s = mine[conv.id] && isShared(conv.id) ? mine[conv.id] : null, live = !!(s && s.mode === 'room');
      linkRow.hidden = !s; stop.hidden = !s; close2.hidden = !s; enter.hidden = !live;
      lab.hidden = prev.hidden = live;   // 방은 만들 때의 사본이 고정이라 다시 고를 글이 없다
      Array.prototype.forEach.call(mseg.children, function (k, i) { k.setAttribute('aria-pressed', String((i === 1 ? 'room' : 'view') === shareMode)); });
      go.textContent = live ? '기간 바꾸기' : s ? '최신으로 갱신' : '링크 만들기';
      go.classList.toggle('pri', !s);
      if (s) url.textContent = linkOf(s.token);
    }
    paintState();
    copy.addEventListener('click', function () {
      var s = mine[conv.id]; if (!s) return;
      copyText(linkOf(s.token)).then(function () { copy.textContent = '복사됨'; msg.textContent = ''; setTimeout(function () { copy.textContent = '복사'; }, 1800); },
        function () { msg.textContent = '복사하지 못했어요. 링크를 길게 눌러 복사해 주세요.'; });
    });
    function setBusy(b) { busy = b; go.disabled = b; stop.disabled = b; }
    go.addEventListener('click', function () {
      if (busy) return;
      setBusy(true); msg.textContent = '';
      var updated = Math.max(1, Math.floor(Number(conv.updated) || 0)), skipKeys = Object.keys(skip);
      var flush = root.TaloricChatSync ? TaloricChatSync.pushNow(conv.id) : Promise.resolve(false);
      flush.then(function () { return client(); }).then(function (c) {
        var args = { p_chat: conv.id, p_updated: updated, p_ttl_days: ttl || null, p_skip: skipKeys };
        if (shareMode === 'room') args.p_mode = 'room';   // 보기만은 예전 모양 그대로 부른다(방 SQL 이 아직 없어도 동작)
        return c.rpc('taloric_share_create', args);
      }).then(function (r) {
        if (r && r.error) {
          if (GONE.test(String(r.error.code || ''))) { if (shareMode === 'room') throw { message: 'taloric_room_notready' }; avail = false; }
          throw r.error;
        }
        mine[conv.id] = { token: r.data, mode: shareMode, expires: ttl ? Date.now() + ttl * 86400000 : 0 };
        changed(); paintState();
        copy.focus();
      }).catch(function (e) { msg.textContent = /taloric_room_notready/.test(String(e && e.message)) ? '같이 쓰기는 아직 준비 중이에요.' : errText(e); }).then(function () { setBusy(false); });
    });
    stop.addEventListener('click', function () {
      if (busy) return;
      setBusy(true); msg.textContent = '';
      client().then(function (c) { return c.from('taloric_shares').delete().eq('chat_id', conv.id); }).then(function (r) {
        if (r && r.error) throw r.error;
        delete mine[conv.id]; changed(); closeDlg();
      }).catch(function (e) { msg.textContent = errText(e); setBusy(false); });
    });

    back.appendChild(sheet);
    back.addEventListener('mousedown', function (e) { if (e.target === back) closeDlg(); });
    doc.body.appendChild(back);
    doc.addEventListener('keydown', onKey, true);
    (cur ? copy : go).focus();
  }

  function onShareClick() {
    if (!signedIn()) { if (root.TaloricLogin) TaloricLogin.open({ reason: '대화 공유는 로그인하면 쓸 수 있어요.' }); return; }
    var c = activeShareable(); if (!c) return;
    loadMine().then(function () { openDlg(c); });
  }

  // ================= 링크를 연 사람 화면(읽기 전용) =================
  var view = null, curTok = '', roomH = null;
  function dropRoom() { if (roomH) { roomH.destroy(); roomH = null; } }
  function hideView() {
    dropRoom();
    if (view) { view.remove(); view = null; }
    curTok = '';
    var m = $('app') && doc.querySelector('.main'); if (m) m.classList.remove('shared');
    try { if (parseHash(root.location.hash)) root.history.replaceState(null, '', root.location.pathname + root.location.search); } catch (e) { /* 무시 */ }
    if (App() && App().scrollDown) App().scrollDown();
  }
  function showView(token) {
    if (token === curTok && view) return;
    curTok = token;
    dropRoom();
    if (view) view.remove();
    var main = doc.querySelector('.main'); if (!main) return;
    main.classList.add('shared');
    view = el('section', 'sh-view'); view.setAttribute('aria-label', '공유된 대화');
    main.appendChild(view);
    paintLoading();
    function paintLoading() { view.textContent = ''; view.appendChild(el('div', 'sh-center', '불러오는 중…')); }
    function ended(netErr) {
      view.textContent = '';
      var box = el('div', 'sh-center'), h = el('h2', null, netErr ? '불러오지 못했어요' : '공유가 끝났어요');
      box.appendChild(h);
      var b = el('button', 'btn pri', netErr ? '다시 시도' : '새 대화 시작'); b.type = 'button';
      b.addEventListener('click', function () { if (netErr) { curTok = ''; showView(token); } else hideView(); });
      box.appendChild(b); view.appendChild(box); b.focus();
    }
    client().then(function (c) { return c.rpc('taloric_share_open', { p_token: token }); }).then(function (r) {
      if (curTok !== token || !view) return;
      if (r && r.error) { ended(!GONE.test(String(r.error.code || ''))); return; }
      var d = cleanOpen(r.data);
      if (!d) { ended(false); return; }
      if (d.mode === 'room' && root.TaloricRoom && TaloricRoom.mount) { roomH = TaloricRoom.mount(view, token, d, { close: hideView, daysLeft: daysLeft }); return; }
      renderView(d);
    }).catch(function () { if (curTok === token && view) ended(true); });
  }
  function renderView(d) {
    view.textContent = '';
    var band = el('div', 'sh-band');
    band.appendChild(el('span', 'sh-ro', '읽기 전용'));
    band.appendChild(el('span', 'sh-bt', d.title));
    var left = daysLeft(d.expires);
    if (left != null) band.appendChild(el('span', 'sh-exp', left <= 1 ? '오늘 끝남' : left + '일 남음'));
    var cont = el('button', 'btn pri', '내 대화로 이어 쓰기'); cont.type = 'button';
    var cls = el('button', 'btn', '닫기'); cls.type = 'button';
    band.appendChild(cont); band.appendChild(cls);
    view.appendChild(band);
    var list = el('div', 'sh-msgs');
    d.messages.forEach(function (m) {
      var row = el('div', 'msg ' + m.role), b = el('div', 'bubble');
      if (m.role === 'bot' && root.TaloricMarkdown) TaloricMarkdown.render(b, m.text); else b.textContent = m.text;
      row.appendChild(b); list.appendChild(row);
      if (m.sources && m.sources.length && App() && App().addSources) { App().addSources(row, m.sources); }
    });
    view.appendChild(list);
    var lockBar = el('div', 'sh-lockbar'); lockBar.appendChild(el('div', 'sh-lockbox', '이어 쓰려면 위 버튼을 눌러 주세요'));
    view.appendChild(lockBar);
    cls.addEventListener('click', hideView);
    cont.addEventListener('click', function () {
      var a = App(); if (!a || !a.importConv) return;
      a.importConv({ title: d.title, messages: d.messages });
      hideView();
    });
    cont.focus();
  }
  function consume() {
    var t = parseHash(root.location.hash);
    if (t) showView(t); else if (view) { dropRoom(); view.remove(); view = null; curTok = ''; var m = doc.querySelector('.main'); if (m) m.classList.remove('shared'); }
  }

  function mount() {
    var main = doc.querySelector('.main'); if (!main) return;
    btn = el('button', 'btn share-btn'); btn.type = 'button'; btn.id = 'shareBtn'; btn.hidden = true; btn.textContent = '공유';
    var tl = $('topLogin'); if (tl && tl.parentNode === main) tl.insertAdjacentElement('afterend', btn); else main.appendChild(btn);
    btn.addEventListener('click', onShareClick);
    if (A) A.onChange(function () { if (!signedIn()) { mine = {}; loaded = false; avail = null; changed(); } else loadMine().then(paintBtn); paintBtn(); });
    doc.addEventListener('taloric:history', paintBtn);
    if (signedIn()) loadMine();
    paintBtn();
    consume();
    root.addEventListener('hashchange', consume);
  }
  api.forget = function (id) { if (mine[id]) { delete mine[id]; changed(); } };
  api.isShared = isShared; api.refresh = paintBtn; api.mount = mount;
  if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', mount); else mount();
})(typeof window !== 'undefined' ? window : globalThis);
