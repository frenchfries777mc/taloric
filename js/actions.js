/* 활동 기록과 위험한 일 규칙 (TaloricActions)
   1) 규칙: 지우기, 덮어쓰기, 돈이 드는 일, 파일을 건드리는 일은 먼저 "무엇이 바뀌는지" 보여 주고 승인을 받는다. RULES 표가 종류(kind)별로 정한다.
      표에 없는 종류는 가장 조심스럽게(승인 필요, 되돌릴 수 없음) 다룬다. 기능은 이 파일의 run() 으로만 위험한 일을 한다.
   2) 기록: 사람별로 짧은 "활동 기록"을 남긴다(무엇을, 언제, 하기 전/한 뒤 내용, 되돌렸는지). 로그인했고 서버에 표(20261129020000_taloric_actions.sql)가
      있으면 서버에, 아니면(파일 카드, 폴더 저장, 서버 준비 전) 이 브라우저에만 남긴다.
   3) 화면: 한 일 아래에 "되돌리기" 토스트, 설정의 "활동 기록" 탭(최근 일을 날짜가 지나기 전까지 되돌리기).
   되돌리는 방법은 종류마다 그 기능 파일이 register(kind, {undo}) 로 등록한다. 되돌리기는 저장된 before/after 만으로 할 수 있어야 한다(새로고침 뒤에도 되도록).
   화면에 넣는 글은 전부 textContent 로만 넣는다. 순수 함수는 Node 에서도 돈다(test/actions.test.js). */
(function (root) {
  'use strict';

  var LKEY = 'taloric.v1.actions';
  var DAY = 86400000, LOCAL_MAX = 50, SHOW_MAX = 60, SNAP_MAX = 12000, TOAST_MS = 10000;

  // 종류별 규칙. approve: 먼저 보여 주고 승인받는다('own' 은 그 기능의 자체 승인 카드를 쓴다: 폴더 저장).
  // risk: delete 지우기 · overwrite 덮어쓰기 · cost 돈이 듦 · files 파일 · low 가벼움.   undo: 되돌릴 수 있는가.   days: 보관 일수(서버 함수와 같게).   local: 이 브라우저에만 남김.
  var RULES = {
    'watch.create':     { risk: 'cost',      approve: true,  undo: true,  days: 30, title: '감시 만들기' },
    'watch.delete':     { risk: 'delete',    approve: true,  undo: true,  days: 30, title: '감시 지우기' },
    'watch.state':      { risk: 'low',       approve: false, undo: true,  days: 30, title: '감시 멈춤·다시 시작' },
    'sched.create':     { risk: 'cost',      approve: true,  undo: true,  days: 30, title: '예약 만들기', local: true },   // 활동 기록 서버 표는 건드리지 않고 이 브라우저에만 남긴다
    'sched.update':     { risk: 'low',       approve: false, undo: true,  days: 30, title: '예약 고치기', local: true },
    'sched.delete':     { risk: 'delete',    approve: true,  undo: true,  days: 30, title: '예약 지우기', local: true },
    'sched.state':      { risk: 'low',       approve: false, undo: true,  days: 30, title: '예약 쉬기·다시 켜기', local: true },
    'site.subscribe':   { risk: 'cost',      approve: true,  undo: true,  days: 30, title: '사이트 소식 받기' },
    'site.unsubscribe': { risk: 'low',       approve: false, undo: true,  days: 30, title: '사이트 소식 끄기' },
    'memory.add':       { risk: 'low',       approve: false, undo: true,  days: 7,  title: '기억 추가' },
    'memory.auto':      { risk: 'low',       approve: false, undo: true,  days: 7,  title: '자동으로 기억함' },
    'memory.update':    { risk: 'overwrite', approve: true,  undo: true,  days: 7,  title: '기억 고치기' },
    'memory.delete':    { risk: 'delete',    approve: true,  undo: true,  days: 7,  title: '기억 지우기' },
    'memory.clear':     { risk: 'delete',    approve: true,  undo: true,  days: 7,  title: '기억 모두 지우기' },
    'memory.compact':   { risk: 'overwrite', approve: true,  undo: true,  days: 7,  title: '기억 정리하기' },   // 기억 정리(압축) 기능이 쓸 자리
    'ui.theme':         { risk: 'low',       approve: false, undo: true,  days: 30, title: '화면 테마 바꾸기', local: true },   // 카드의 [실행]이 승인이라 따로 묻지 않는다(js/browser-actions.js)
    'ui.fontsize':      { risk: 'low',       approve: false, undo: true,  days: 30, title: '글자 크기 바꾸기', local: true },
    'file.create':      { risk: 'low',       approve: false, undo: true,  days: 30, title: '파일 카드 만들기', local: true },
    'folder.write':     { risk: 'files',     approve: 'own', undo: true,  days: 30, title: '폴더에 파일 저장', local: true },
    'github.pr_open':   { risk: 'low',       approve: 'own', undo: true,  days: 30, title: 'GitHub PR 열기' },   // 확인 카드의 「가지 만들고 PR 열기」가 승인이다. 되돌리기 = PR 닫기
    'github.pr_merge':  { risk: 'files',     approve: 'own', undo: true,  days: 30, title: 'GitHub PR 합치기' },   // 확인 카드가 승인이다. 되돌리기 = 되돌리는 PR 을 새로 열기(main 을 직접 되돌리지 않는다)
    'github.repo_create': { risk: 'low',      approve: 'own', undo: false, days: 0,  title: 'GitHub 저장소 만들기' },
    'supabase.sql':     { risk: 'files',     approve: 'own', undo: false, days: 0,  title: 'Supabase 에 SQL 실행' },   // 확인 카드의 「실행」이 승인이다. SQL 내용은 기록하지 않고 프로젝트·종류·표 이름만 남긴다
    'cloudflare.deploy': { risk: 'files',    approve: 'own', undo: false, days: 0,  title: 'Cloudflare Worker 코드 올리기' },   // 확인 카드의 「올리기」가 승인이다. 이전 코드는 서버가 보관해 카드의 「되돌리기」로 다시 올린다
    'cloudflare.dns':   { risk: 'files',     approve: 'own', undo: false, days: 0,  title: 'Cloudflare 하위 도메인 만들기' },
    'ffsite.chat_send':  { risk: 'low',       approve: 'own', undo: true,  days: 30, title: 'FF777 챗 보내기' },   // 확인 카드가 승인이다. 되돌리기 = 보낸 글을 삭제된 메시지로(ffc_unsend)
    'ffsite.friend_request': { risk: 'low',   approve: 'own', undo: true,  days: 30, title: 'FF777 친구 신청' },   // 되돌리기 = 신청 취소(받기 전까지)
    'ffsite.friend_accept': { risk: 'low',    approve: 'own', undo: false, days: 0,  title: 'FF777 친구 신청 받기' },
    'ffsite.post_create': { risk: 'low',      approve: 'own', undo: true,  days: 30, title: 'FF777 게시물 올리기' },   // 되돌리기 = 게시물 지우기(내 글만)
    'ffsite.nick':       { risk: 'low',       approve: 'own', undo: true,  days: 30, title: 'FF777 닉네임 바꾸기' },
    'ffsite.mute':       { risk: 'low',       approve: 'own', undo: true,  days: 30, title: 'FF777 알림 끄기·켜기' },
    'ffsite.coin_gift':  { risk: 'low',       approve: 'own', undo: false, days: 0,  title: 'FF777 코인 선물' },
    'ffsite.admin':      { risk: 'low',       approve: 'own', undo: false, days: 0,  title: 'FF777 관리자 일' },   // 빨강 카드가 승인이다
    'huggingface.create': { risk: 'files',  approve: 'own', undo: false, days: 0,  title: 'Hugging Face 저장소 만들기' },   // 확인 카드의 「만들기」가 승인이다
    'todoist.add': { risk: 'files', approve: 'own', undo: false, days: 0, title: 'Todoist 에 할 일 추가' },   // 확인 카드의 「추가」가 승인이다
    'discord.send': { risk: 'files', approve: 'own', undo: false, days: 0, title: 'Discord 에 글 보내기' },   // 확인 카드의 「보내기」가 승인이다(멘션 알림은 막는다)
    'google.docappend': { risk: 'files', approve: 'own', undo: false, days: 0, title: 'Google 문서에 글 덧붙이기' },   // 확인 카드의 「덧붙이기」가 승인이다(앞 글은 그대로)
    'google.sheetappend': { risk: 'files', approve: 'own', undo: false, days: 0, title: 'Google 시트에 행 덧붙이기' },   // 확인 카드의 「덧붙이기」가 승인이다(덮어쓰지 않는다)
    'google.drivefile': { risk: 'files', approve: 'own', undo: false, days: 0, title: 'Google Drive 에 새 글 파일 만들기' },   // 확인 카드의 「파일 만들기」가 승인이다(덮어쓰지 않고 새로 만든다)
    'google.calevent': { risk: 'files', approve: 'own', undo: false, days: 0, title: 'Google 캘린더에 일정 추가' },
    'dropbox.upload': { risk: 'files', approve: 'own', undo: false, days: 0, title: 'Dropbox 에 파일 올리기' },   // 확인 카드의 「올리기」가 승인이다(덮어쓰지 않는다)
    'notion.append': { risk: 'files', approve: 'own', undo: false, days: 0, title: 'Notion 페이지에 글 덧붙이기' },   // 확인 카드의 「덧붙이기」가 승인이다
    'notepia.append': { risk: 'files', approve: 'own', undo: false, days: 0, title: 'Notepia 메모에 글 덧붙이기' },   // 확인 카드의 「덧붙이기」가 승인이다
    'notepia.edit': { risk: 'files', approve: 'own', undo: false, days: 0, title: 'Notepia 메모 글 고치기' },   // 확인 카드의 「고치기」가 승인이다(Notepia 의 이전 버전에 앞 글이 남는다)
    'notepia.rename': { risk: 'files', approve: 'own', undo: false, days: 0, title: 'Notepia 메모 제목 바꾸기' },   // 확인 카드의 「제목 바꾸기」가 승인이다
    'notepia.trash': { risk: 'files', approve: 'own', undo: false, days: 0, title: 'Notepia 메모를 휴지통에 넣기' },   // 확인 카드의 「휴지통에 넣기」가 승인이다(완전히 지우지 않고 되살릴 수 있다)
    'notion.create': { risk: 'files', approve: 'own', undo: false, days: 0, title: 'Notion 새 페이지 만들기' },   // 확인 카드의 「만들기」가 승인이다
    'huggingface.visibility': { risk: 'files', approve: 'own', undo: false, days: 0, title: 'Hugging Face 공개 범위 바꾸기' },   // 공개로 바꾸는 일은 빨강 카드(이름 입력)가 승인이다
    'ai.delegate':      { risk: 'low',       approve: 'own', undo: false, days: 0,  title: '다른 AI 에게 프롬프트 보내기' },   // 사용자가 시켜 달라고 말한 것이 승인이다(단추 없이 바로 보낸다). 보낸 글과 답은 기록하지 않고 모델과 토큰 수만 남긴다
    'actions.clear':    { risk: 'delete',    approve: true,  undo: false, days: 0,  title: '활동 기록 지우기', log: false }   // 기록을 지우는 일은 기록에 남기지 않는다
  };
  var UNKNOWN = { risk: 'unknown', approve: true, undo: false, days: 0, title: '알 수 없는 일' };
  var RISK_TEXT = { delete: '지우기', overwrite: '덮어쓰기', cost: '비용이 드는 일', files: '내 파일', low: '가벼운 일', unknown: '확인이 필요한 일' };

  function rule(kind) { return Object.prototype.hasOwnProperty.call(RULES, kind) ? RULES[kind] : UNKNOWN; }
  function needsApproval(kind) { return rule(kind).approve === true; }
  function canUndo(kind) { return !!rule(kind).undo; }

  // ---- 순수 함수 ----
  function clip(v) {
    if (v === undefined || v === null) return null;
    var s; try { s = JSON.stringify(v); } catch (e) { return null; }
    if (s === undefined || s.length > SNAP_MAX) return null;   // 너무 크면 남기지 않는다(되돌리기 단추는 "내용이 없어서 안 돼요"가 된다)
    return JSON.parse(s);
  }
  function labelOf(s) { return String(s == null ? '' : s).replace(/\s+/g, ' ').trim().slice(0, 200); }
  function ago(t, now) {
    var s = Math.max(0, ((now || Date.now()) - t) / 1000);
    return s < 60 ? '방금' : s < 3600 ? Math.floor(s / 60) + '분 전' : s < 86400 ? Math.floor(s / 3600) + '시간 전' : Math.floor(s / 86400) + '일 전';
  }
  function daysLeft(e, now) { return Math.max(0, Math.ceil((e.exp - (now || Date.now())) / DAY)); }
  function live(e, now) { return !!e && typeof e.exp === 'number' && e.exp > (now || Date.now()); }
  function fromRow(r) {
    return { id: String(r.id), src: 'srv', kind: String(r.kind), label: String(r.label), before: r.before == null ? null : r.before, after: r.after == null ? null : r.after,
      t: Date.parse(r.created_at) || 0, exp: Date.parse(r.expires_at) || 0, undone: !!r.undone_at };
  }
  // 보여 줄 목록: 만료된 것은 빼고, 최근 것이 앞에
  function merge(a, b, now) {
    return (a || []).concat(b || []).filter(function (e) { return live(e, now); }).sort(function (x, y) { return y.t - x.t; }).slice(0, SHOW_MAX);
  }
  function localLoad(store) {
    var raw; try { raw = JSON.parse(store.getItem(LKEY)); } catch (e) { return []; }
    return (Array.isArray(raw) ? raw : []).filter(function (e) { return e && typeof e.id === 'string' && typeof e.kind === 'string' && typeof e.label === 'string' && typeof e.t === 'number' && typeof e.exp === 'number'; })
      .map(function (e) { return { id: e.id, src: 'loc', kind: e.kind, label: labelOf(e.label), before: e.before == null ? null : e.before, after: e.after == null ? null : e.after, t: e.t, exp: e.exp, undone: !!e.undone }; });
  }
  function localSave(store, list, now) {
    var keep = list.filter(function (e) { return live(e, now); }).sort(function (x, y) { return y.t - x.t; }).slice(0, LOCAL_MAX);
    try { store.setItem(LKEY, JSON.stringify(keep)); } catch (e) { /* 저장이 막혀 있으면 이 탭에서만 */ }
    return keep;
  }
  function newEntry(kind, label, before, after, now) {
    var r = rule(kind), t = now || Date.now();
    return { id: 'l' + t.toString(36) + Math.random().toString(36).slice(2, 7), src: 'loc', kind: kind, label: labelOf(label) || r.title, before: clip(before), after: clip(after), t: t, exp: t + Math.max(1, r.days || 1) * DAY, undone: false };
  }

  var pure = { RULES: RULES, rule: rule, needsApproval: needsApproval, canUndo: canUndo, clip: clip, labelOf: labelOf, ago: ago, daysLeft: daysLeft, live: live, fromRow: fromRow, merge: merge,
    localLoad: localLoad, localSave: localSave, newEntry: newEntry, SNAP_MAX: SNAP_MAX, LOCAL_MAX: LOCAL_MAX };

  if (!root.document) { if (typeof module !== 'undefined' && module.exports) module.exports = pure; return; }

  // ======================= 브라우저 쪽 =======================
  var doc = root.document, A = root.TaloricAuth, S = root.TaloricSettings;
  var handlers = {}, srvOk = null, localCache = null, shown = [], pane = null, listEl = null, noteEl = null, msgEl = null, busyIds = {};
  var store = (function () { try { return root.localStorage; } catch (e) { return { getItem: function () { return null; }, setItem: function () {} }; } })();

  function el(tag, cls, text) { var e = doc.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function signedIn() { return !!(A && A.state && A.state().signedIn); }
  function db() { return A.client(); }
  function locals() { if (!localCache) localCache = localLoad(store); return localCache; }
  function saveLocals() { localCache = localSave(store, locals(), Date.now()); }
  function errText(e) { return e && e.message && !/^taloric_|^Failed|^TypeError|^\{/.test(e.message) ? e.message : '되돌리지 못했어요. 잠시 뒤에 다시 해 주세요.'; }

  function register(kind, h) { handlers[kind] = h; }

  // ---- 기록 ----
  // 기록이 실패해도 일 자체는 이미 끝났으니 오류로 만들지 않는다(그때는 이 브라우저에만 남긴다).
  function record(o) {
    var r = rule(o.kind), label = labelOf(o.label) || r.title, before = clip(o.before), after = clip(o.after);
    function localEntry() { var e = newEntry(o.kind, label, before, after); locals().unshift(e); saveLocals(); refresh(); return e; }
    if (r.local || !signedIn() || !A || srvOk === false) return Promise.resolve(localEntry());
    return db().then(function (c) { return c.rpc('taloric_action_log', { p_kind: o.kind, p_label: label, p_before: before, p_after: after }); }).then(function (res) {
      if (res.error || !res.data) { if (res.error && /function|does not exist|schema cache/i.test(String(res.error.message || ''))) srvOk = false; return localEntry(); }
      srvOk = true;
      var t = Date.now(), e = { id: String(res.data), src: 'srv', kind: o.kind, label: label, before: before, after: after, t: t, exp: t + Math.max(1, r.days || 1) * DAY, undone: false };
      refresh();
      return e;
    }, function () { return localEntry(); });
  }

  function markUndone(e) {
    if (!e) return Promise.resolve();
    e.undone = true;
    if (e.src === 'loc') { locals().forEach(function (x) { if (x.id === e.id) x.undone = true; }); saveLocals(); refresh(); return Promise.resolve(); }
    return db().then(function (c) { return c.rpc('taloric_action_undone', { p_id: e.id }); }).then(function () { refresh(); }, function () { refresh(); });
  }
  // 다른 곳에서 이미 되돌린 일(예: 폴더 패널의 되돌리기)을 기록에도 "되돌림"으로 맞춘다
  function markUndoneWhere(kind, test) {
    var hit = false;
    locals().forEach(function (x) { if (x.kind === kind && !x.undone && test(x)) { x.undone = true; hit = true; } });
    if (hit) { saveLocals(); refresh(); }
  }

  // ---- 되돌리기 ----
  function undo(e) {
    if (!e || e.undone) return Promise.reject(new Error('이미 되돌렸어요.'));
    if (!live(e)) return Promise.reject(new Error('보관 기간이 지나서 되돌릴 수 없어요.'));
    var h = handlers[e.kind];
    if (!rule(e.kind).undo || !h || typeof h.undo !== 'function') return Promise.reject(new Error('이 일은 되돌릴 수 없어요.'));
    if (busyIds[e.id]) return Promise.reject(new Error('되돌리는 중이에요.'));
    busyIds[e.id] = true;
    return Promise.resolve().then(function () { return h.undo(e); }).then(function (r) {
      delete busyIds[e.id];
      return markUndone(e).then(function () { return r; });
    }, function (err) { delete busyIds[e.id]; throw err; });
  }

  // ---- 승인 창 (모든 위험한 일이 같은 모양) ----
  var gateState = null;
  function closeGate(yes) {
    var g = gateState; if (!g) return;
    gateState = null;
    g.back.remove();
    doc.removeEventListener('keydown', g.key, true);
    if (g.prev && doc.contains(g.prev)) { try { g.prev.focus({ preventScroll: true }); } catch (e) { /* 무시 */ } }
    g.resolve(!!yes);
  }
  // p: {title, rows:[[이름, 값]], lines:[{t:'+'|'-'|' ', s}], note, okLabel}   k: kind
  function gate(k, p) {
    if (gateState) closeGate(false);
    var r = rule(k);
    return new Promise(function (resolve) {
      var back = el('div', 'act-back'), card = el('div', 'act-card'), id = 'actG' + Math.random().toString(36).slice(2, 7);
      card.setAttribute('role', 'alertdialog'); card.setAttribute('aria-modal', 'true'); card.setAttribute('aria-labelledby', id + 't'); card.setAttribute('aria-describedby', id + 'd'); card.tabIndex = -1;
      var head = el('div', 'act-head');
      var t = el('b', 'act-title', p.title || r.title); t.id = id + 't';
      head.appendChild(t); head.appendChild(el('span', 'act-tag ' + r.risk, RISK_TEXT[r.risk] || RISK_TEXT.unknown));
      card.appendChild(head);
      var d = el('div', 'act-body'); d.id = id + 'd';
      (p.rows || []).forEach(function (row) { var li = el('div', 'act-row'); li.appendChild(el('span', 'act-k', row[0])); li.appendChild(el('span', 'act-v', row[1])); d.appendChild(li); });
      if (p.lines && p.lines.length) {
        var diff = el('div', 'diff');
        p.lines.slice(0, 40).forEach(function (o) {
          var line = el('div', 'dl ' + (o.t === '+' ? 'add' : o.t === '-' ? 'del' : 'ctx'));
          line.appendChild(el('span', 'dm', o.t === ' ' ? ' ' : o.t)); line.appendChild(el('span', 'dt', o.s === '' ? ' ' : o.s));
          diff.appendChild(line);
        });
        if (p.lines.length > 40) diff.appendChild(el('div', 'dl gap', '… ' + (p.lines.length - 40) + '줄 더 있어요 …'));
        d.appendChild(diff);
      }
      if (p.note) d.appendChild(el('div', 'act-memo', p.note));
      d.appendChild(el('div', 'act-memo', r.undo ? '↩️ 한 뒤에 "되돌리기"를 누를 수 있어요 (활동 기록에 ' + r.days + '일 보관).' : '⚠️ 한 뒤에는 되돌릴 수 없어요.'));
      card.appendChild(d);
      var btns = el('div', 'ap-btns'), ok = el('button', 'fp-btn pri', p.okLabel || '승인'), no = el('button', 'fp-btn', '취소');
      ok.type = no.type = 'button';
      btns.appendChild(ok); btns.appendChild(no); card.appendChild(btns);
      back.appendChild(card);
      var danger = r.risk === 'delete' || r.risk === 'overwrite' || r.risk === 'unknown';
      var key = function (e) {
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeGate(false); return; }
        if (e.key !== 'Tab') return;
        var f = [ok, no]; e.preventDefault(); e.stopPropagation();
        var i = f.indexOf(doc.activeElement); f[(i + (e.shiftKey ? -1 : 1) + f.length) % f.length].focus();
      };
      ok.addEventListener('click', function () { closeGate(true); });
      no.addEventListener('click', function () { closeGate(false); });
      back.addEventListener('mousedown', function (e) { if (e.target === back) closeGate(false); });
      gateState = { back: back, key: key, resolve: resolve, prev: doc.activeElement };
      doc.addEventListener('keydown', key, true);
      doc.body.appendChild(back);
      (danger ? no : ok).focus({ preventScroll: true });   // 지우기·덮어쓰기는 실수로 엔터를 쳐도 취소가 된다
    });
  }

  // ---- 토스트 ----
  var toastEl = null, toastTimer = null;
  function toast(e) {
    var dock = doc.getElementById('composer');
    if (dock && !dock.offsetParent) dock = null;   // 입력창이 안 보이는 화면(프로젝트 목록 등)은 화면 아래에 띄운다
    if (!toastEl) { toastEl = el('div', 'act-toast'); toastEl.setAttribute('role', 'status'); toastEl.hidden = true; toastEl.addEventListener('click', function (ev) { ev.stopPropagation(); }); }   // 입력창 안에 앉아도, 입력창을 누른 것으로 치지 않는다(감시 화면 닫기 등)
    toastEl.classList.toggle('in-dock', !!dock);
    (dock || doc.body).appendChild(toastEl);
    toastEl.textContent = '';
    var text = el('span', 'act-toast-text', '✅ ' + e.label);
    var b = el('button', 'fp-btn small', '되돌리기'); b.type = 'button';
    var x = el('button', 'fp-x', '×'); x.type = 'button'; x.setAttribute('aria-label', '닫기');
    function hide() { toastEl.hidden = true; clearTimeout(toastTimer); }
    x.addEventListener('click', hide);
    b.addEventListener('click', function () {
      b.disabled = true; clearTimeout(toastTimer);
      undo(e).then(function () { text.textContent = '↩️ 되돌렸어요: ' + e.label; b.hidden = true; toastTimer = setTimeout(hide, 4000); },
        function (err) { text.textContent = errText(err); b.hidden = true; toastTimer = setTimeout(hide, 6000); });
    });
    toastEl.appendChild(text); toastEl.appendChild(b); toastEl.appendChild(x);
    toastEl.hidden = false;
    clearTimeout(toastTimer); toastTimer = setTimeout(hide, TOAST_MS);
  }

  // ---- 한 가지 길: 위험한 일은 모두 이걸로 ----
  // o: {kind, label, preview:{title, rows, lines, note, okLabel}, before, act: () => Promise<{after}|any>, after, quiet}
  // 돌려주는 값: {cancelled:true} 또는 {ok:true, result, entry}. act 가 실패하면 그 오류가 그대로 간다(기록도 토스트도 없다).
  function run(o) {
    var r = rule(o.kind);
    var ask = r.approve === true ? gate(o.kind, o.preview || { title: r.title }) : Promise.resolve(true);
    return ask.then(function (yes) {
      if (!yes) return { cancelled: true };
      return Promise.resolve(o.act()).then(function (res) {
        if (r.log === false) return { ok: true, result: res };
        var after = o.after !== undefined ? o.after : (res && typeof res === 'object' && 'after' in res ? res.after : undefined);
        return record({ kind: o.kind, label: o.label, before: o.before, after: after }).then(function (entry) {
          if (r.undo && !o.quiet) toast(entry);
          return { ok: true, result: res, entry: entry };
        });
      });
    });
  }

  // ---- 설정 > 활동 기록 ----
  function loadServer() {
    if (!signedIn() || !A || srvOk === false) return Promise.resolve([]);
    return db().then(function (c) { return c.from('taloric_actions').select('id,kind,label,before,after,created_at,expires_at,undone_at').gt('expires_at', new Date().toISOString()).order('created_at', { ascending: false }).limit(SHOW_MAX); })
      .then(function (r) { if (r.error) { srvOk = false; return []; } srvOk = true; return (r.data || []).map(fromRow); }, function () { return []; });
  }
  function say(t, bad) { if (msgEl) { msgEl.textContent = t || ''; msgEl.classList.toggle('bad', !!bad); } }
  function refresh() { if (pane && !pane.hidden) draw(); }

  function draw() {
    loadServer().then(function (srv) {
      shown = merge(srv, locals(), Date.now());
      if (!listEl) return;
      listEl.textContent = '';
      if (!shown.length) listEl.appendChild(el('p', 'sw-empty', '아직 기록이 없어요. 감시, 기억, 파일을 바꾸면 여기에 남아요.'));
      shown.forEach(function (e) {
        var row = el('div', 'row act-item'), t = el('div', 't');
        t.appendChild(el('b', null, e.label));
        t.appendChild(el('span', null, ago(e.t) + ' · ' + (rule(e.kind).title) + (e.undone ? ' · 되돌렸어요' : ' · ' + daysLeft(e) + '일 더 보관')));
        row.appendChild(t);
        var can = rule(e.kind).undo && !e.undone && handlers[e.kind];
        if (can) {
          var b = el('button', 'btn', '되돌리기'); b.type = 'button';
          b.addEventListener('click', function () {
            b.disabled = true; say('');
            undo(e).then(function () { say('되돌렸어요: ' + e.label); draw(); }, function (err) { b.disabled = false; say(errText(err), true); });
          });
          row.appendChild(b);
        }
        listEl.appendChild(row);
      });
    });
  }

  function clearAll() {
    run({ kind: 'actions.clear', label: '활동 기록 지움',
      preview: { title: '활동 기록을 모두 지울까요?', rows: [['지워지는 것', '지금 보이는 ' + shown.length + '개 기록과 그 안에 보관된 되돌리기 내용']], note: '지운 뒤에는 지난 일을 되돌릴 수 없어요. 감시나 기억 자체는 그대로예요.', okLabel: '모두 지우기' },
      quiet: true,
      act: function () {
        locals().length = 0; saveLocals();
        if (!signedIn() || srvOk === false) return null;
        return db().then(function (c) { return c.rpc('taloric_action_clear'); }).then(function (r) { if (r.error) throw new Error('서버 기록을 지우지 못했어요. 잠시 뒤에 다시 해 주세요.'); });
      } }).then(function (r) { if (r && r.ok) { say('활동 기록을 지웠어요.'); } draw(); }, function (e) { say(errText(e), true); draw(); });
  }

  function build() {
    if (!S || pane) return;
    pane = S.addSection('활동 기록');
    pane.appendChild(el('p', null, '최근에 한 일을 볼 수 있고, 기간 안에는 "되돌리기"로 되돌릴 수 있어요. 지우기나 덮어쓰기, 비용이 드는 일은 하기 전에 항상 먼저 보여 드리고 허락을 받아요.'));
    listEl = el('div', 'sw-list'); msgEl = el('p', 'wp-msg'); msgEl.setAttribute('role', 'status');
    noteEl = el('p', 'sw-help', '보관 기간은 30일이고, 기억을 지우거나 고친 기록은 개인 정보라서 7일만 보관해요. 파일 카드와 폴더 저장 기록은 이 브라우저에만 있어요.');
    var row = el('div', 'row'), t = el('div', 't');
    t.appendChild(el('b', null, '기록 모두 지우기')); t.appendChild(el('span', null, '보관된 되돌리기 내용도 함께 사라져요.'));
    var b = el('button', 'btn danger', '지우기'); b.type = 'button'; b.addEventListener('click', clearAll);
    row.appendChild(t); row.appendChild(b);
    pane.appendChild(listEl); pane.appendChild(msgEl); pane.appendChild(noteEl); pane.appendChild(row);
    // 탭이 눌려 보이게 될 때마다 새로 읽는다
    var obs = new MutationObserver(function () { if (!pane.hidden) draw(); });
    obs.observe(pane, { attributes: true, attributeFilter: ['hidden'] });
  }

  doc.addEventListener('settings:open', function () { if (pane && !pane.hidden) draw(); });
  if (A && A.onChange) A.onChange(function () { srvOk = null; refresh(); });
  build();

  root.TaloricActions = {
    RULES: RULES, rule: rule, needsApproval: needsApproval, canUndo: canUndo, ago: ago,
    register: register, record: record, run: run, gate: gate, undo: undo, toast: toast, markUndone: markUndone, markUndoneWhere: markUndoneWhere, refresh: refresh
  };
})(typeof window !== 'undefined' ? window : globalThis);
