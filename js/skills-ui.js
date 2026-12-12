/* 스킬 화면 (TaloricSkillsUI): 왼쪽 메뉴 「스킬」 화면(목록, 스킬별 켜고 끄기, 만들기/고치기, 프로필 사진 고르기, 기기→계정 옮기기),
   입력창의 / 목록과 고른 스킬 칩, 답 밑의 "스킬 · 이름" 표시.
   데이터와 서버는 js/skills.js, 사진은 js/skills-avatar.js 가 맡는다. 화면에 넣는 글은 전부 textContent 로만 넣는다(스킬 글도 믿지 않는다).
   설정 스위치는 없다(기본 켜짐). 스킬별로 끄는 것은 이 화면의 목록에서 한다. */
(function () {
  'use strict';
  var S = window.TaloricSkills, AV = window.TaloricSkillsAvatar, A = window.TaloricAuth;
  if (!S) return;
  var $ = function (id) { return document.getElementById(id); };
  var input = $('input'), chipBar = $('skillChipBar'), composer = $('composer');

  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function btn(label, cls, fn, aria) { var b = el('button', cls || 'btn', label); b.type = 'button'; if (aria) b.setAttribute('aria-label', aria); b.addEventListener('click', fn); return b; }
  function won(n) { return String(n).replace(/\.0+$/, ''); }
  function num(n) { return Number(n).toLocaleString('ko-KR'); }
  function App() { return window.TaloricApp; }
  function activeConv() { var a = App(); return a && a.activeConv ? a.activeConv() : null; }
  function letter(s) { return (Array.from(s.name || '?')[0] || '?').toUpperCase(); }
  // 프로필 사진(있으면) 또는 글자 + 색. 사진은 검사된 data 주소만 쓴다.
  function avatarEl(s, big) {
    var a = el('span', 'sk-av' + (big ? ' big' : '')); a.setAttribute('aria-hidden', 'true');
    var u = AV && s.avatar && AV.dataUrlOk(s.avatar) ? s.avatar : null;
    if (u) { var i = el('img'); i.alt = ''; i.src = u; a.appendChild(i); } else { a.textContent = letter(s); a.style.background = S.COLORS.indexOf(s.color) >= 0 || /^#[0-9a-fA-F]{6}$/.test(String(s.color)) ? s.color : S.COLORS[0]; }
    return a;
  }
  function errMsg(e) { return e && e.code && (/^s_/.test(e.code) || /^avatar_/.test(e.code)) ? e.message : S.errText(e); }

  // =========================== 왼쪽 메뉴 「스킬」 화면 ===========================
  var nav = $('skillNav'), view = $('skillView'), main = document.querySelector('.main');
  var isOpen = false, ui = { wipe: false, tm: null, confirm: '', msg: '', bad: false };
  function say(t, bad) { ui.msg = t || ''; ui.bad = !!bad; var m = view && view.querySelector('.sk-msg'); if (m) { m.textContent = ui.msg; m.classList.toggle('bad', ui.bad); } }
  function sw(label, checked, fn) {
    var b = el('button', 'sw'); b.type = 'button'; b.setAttribute('role', 'switch'); b.setAttribute('aria-label', label); b.setAttribute('aria-checked', String(!!checked));
    b.addEventListener('click', function () { b.disabled = true; Promise.resolve(fn(!(b.getAttribute('aria-checked') === 'true'))).catch(function (e) { say(errMsg(e), true); }).then(function () { b.disabled = false; draw(); }); });
    return b;
  }
  function closeDrawer() { var a = $('app'); if (a) a.classList.remove('drawer'); var s = $('scrim'); if (s) s.hidden = true; }
  function frame() {
    if (view) view.hidden = !isOpen;
    if (main) main.classList.toggle('sview', isOpen);
    if (nav) { nav.classList.toggle('active', isOpen); if (isOpen) nav.setAttribute('aria-current', 'true'); else nav.removeAttribute('aria-current'); }
  }
  function open() {
    if (isOpen || !view) return;
    var U = window.TaloricProjectsUI; if (U && U.leave) U.leave();
    if (window.TaloricMeeting && TaloricMeeting.leave) TaloricMeeting.leave();
    var wp = $('watchPanel'); if (wp && !wp.hidden) { var wb = $('watchBtn'); if (wb) wb.click(); }
    isOpen = true;
    if (App() && App().startIn) App().startIn();
    frame(); draw(); view.scrollTop = 0;
    var h = view.querySelector('h1'); if (h) { h.tabIndex = -1; h.focus({ preventScroll: true }); }
  }
  function leave() { if (!isOpen) return; isOpen = false; frame(); }
  function draw() {
    if (!view || !isOpen) return;
    var keep = ui.msg, y = view.scrollTop;
    view.textContent = '';
    var wrap = el('div', 'pj-wrap'), head = el('div', 'pj-head'), t = el('div', 'pj-title'), mine = S.mine().length;
    t.appendChild(el('h1', null, '스킬')); head.appendChild(t);
    var add = btn('＋ 새 스킬', 'btn pri', function () { openEditor(null); }); if (mine >= S.LIMITS.custom) add.disabled = true;
    head.appendChild(add); wrap.appendChild(head);
    var msg = el('p', 'sk-msg pj-msg'); msg.setAttribute('role', 'status'); msg.textContent = keep; if (ui.bad) msg.classList.add('bad'); wrap.appendChild(msg);
    if (S.account() && S.localCount() > 0) {
      var mg = el('div', 'sk-mig'); mg.appendChild(el('span', null, '이 기기의 스킬 ' + S.localCount() + '개'));
      mg.appendChild(btn('내 계정으로 옮기기', 'btn small', function () {
        say('옮기는 중…'); S.migrateLocal().then(function (r) { say(r.moved + '개를 옮겼어요.' + (r.left ? ' ' + r.left + '개는 자리가 없어서 이 기기에 남았어요.' : '')); draw(); }, function (e) { say(errMsg(e), true); });
      })); wrap.appendChild(mg);
    }
    var list = el('div', 'sk-list');
    S.all().forEach(function (s) { list.appendChild(card(s)); });
    wrap.appendChild(list);
    var foot = el('div', 'sk-acts'); foot.appendChild(el('span', 'sk-sub', '내 스킬 ' + mine + ' / ' + S.LIMITS.custom + '개'));
    if (mine) {
      foot.appendChild(btn(ui.wipe ? '정말 모두 지울까요? 한 번 더 누르세요' : '내 스킬 모두 지우기', 'btn danger small' + (ui.wipe ? ' confirm' : ''), function () {
        if (!ui.wipe) { ui.wipe = true; clearTimeout(ui.tm); ui.tm = setTimeout(function () { ui.wipe = false; draw(); }, 3000); draw(); return; }
        ui.wipe = false; S.removeAll().then(function () { say('모두 지웠어요.'); draw(); }, function (e) { say(errMsg(e), true); });
      }));
    }
    wrap.appendChild(foot); view.appendChild(wrap); view.scrollTop = y;
  }
  function card(s) {
    var c = el('div', 'sk-card' + (s.enabled ? '' : ' off')), head = el('div', 'sk-head');
    head.appendChild(avatarEl(s, true));
    var t = el('div', 'sk-t'); t.appendChild(el('b', null, s.name));
    t.appendChild(el('span', 'sk-tag' + (s.b ? '' : ' mine'), s.b ? '기본' : '내 스킬'));
    t.appendChild(el('span', 'sk-when', s.when));
    t.appendChild(el('span', 'sk-by', '만든 이 ' + s.author + (s.origin && s.origin !== s.author ? ' · 원작 ' + s.origin : ''))); head.appendChild(t);
    head.appendChild(sw('「' + s.name + '」 사용', s.enabled, function (v) { return S.toggle(s.id, v); }));
    c.appendChild(head);
    var a = el('div', 'sk-ca');
    if (s.b) a.appendChild(btn('복사해서 고치기', 'btn small', function () {
      if (S.mine().length >= S.LIMITS.custom) { say(S.errText(new Error('taloric_skill_limit')), true); return; }
      S.duplicate(s.id).then(function (id) { say('「' + S.find(id).name + '」를 만들었어요.'); draw(); openEditor(S.find(id)); }, function (e) { say(errMsg(e), true); });
    }));
    else {
      a.appendChild(btn('고치기', 'btn small', function () { openEditor(s); }));
      a.appendChild(btn(ui.confirm === s.id ? '정말 지울까요?' : '지우기', 'btn danger small' + (ui.confirm === s.id ? ' confirm' : ''), function () {
        if (ui.confirm !== s.id) { ui.confirm = s.id; clearTimeout(ui.tm); ui.tm = setTimeout(function () { ui.confirm = ''; draw(); }, 3000); draw(); return; }
        ui.confirm = ''; S.remove(s.id).then(function () { draw(); }, function (e) { say(errMsg(e), true); });
      }));
    }
    c.appendChild(a);
    return c;
  }
  if (nav) nav.addEventListener('click', function () { if (!isOpen) open(); closeDrawer(); });

  // =========================== 만들기/고치기 창 ===========================
  var modal = null, lastFocus = null;
  function closeEditor() { if (!modal) return; modal.remove(); modal = null; document.removeEventListener('keydown', trap, true); if (lastFocus && document.contains(lastFocus)) lastFocus.focus({ preventScroll: true }); }
  function trap(e) {
    if (!modal) return;
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeEditor(); return; }
    if (e.key !== 'Tab') return;
    var f = Array.prototype.filter.call(modal.querySelectorAll('button, input, textarea'), function (x) { return !x.disabled && x.getClientRects().length; });
    if (!f.length) return;
    var first = f[0], last = f[f.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  }
  // 프로필 사진 고르기 한 줄: 내 폴더에서 고르기, 파일 올리기, 글자+색으로. 고른 사진은 96x96 작은 사본(data 주소)이다.
  // o: {avatar: 처음 사진, getName(), getColor(), by: 오른쪽에 붙는 글(선택), onChange(사진)}   돌려주는 값: {nodes: 붙일 요소들, value(), paint()}
  function avatarPicker(o) {
    var avatar = o.avatar || null;
    var prow = el('div', 'sk-prow'), prev = el('span'), pmsg = el('p', 'pj-sub'), pick = el('div', 'sk-pick'); pick.hidden = true;
    var fileIn = el('input'); fileIn.type = 'file'; fileIn.accept = 'image/png,image/jpeg,image/webp'; fileIn.hidden = true; fileIn.tabIndex = -1; fileIn.setAttribute('aria-hidden', 'true');
    var none;
    function paint() { var n = avatarEl({ name: o.getName(), avatar: avatar, color: o.getColor() }, true); prev.replaceWith(n); prev = n; none.hidden = !avatar; }
    function setAvatar(u) { avatar = u; if (o.onChange) o.onChange(u); pmsg.textContent = ''; pmsg.classList.remove('bad'); pick.hidden = true; paint(); }
    function pfail(e) { pmsg.textContent = errMsg(e); pmsg.classList.add('bad'); }
    var F = window.TaloricFolder;
    var fromFolder = btn('내 폴더에서 고르기', 'btn small', function () {
      if (!F || !F.supported()) { fileIn.click(); return; }   // 폴더를 직접 못 여는 브라우저는 파일 올리기
      pmsg.textContent = '그림을 찾는 중…'; pmsg.classList.remove('bad');
      (F.connected() ? Promise.resolve() : F.pick().then(function () { if (window.TaloricFolderUI) TaloricFolderUI.paint(); })).then(function () { return F.listImages(); }).then(function (files) {
        pick.textContent = '';
        if (!files.length) { pmsg.textContent = '「' + F.name() + '」 폴더에 png·jpg·webp 그림이 없어요.'; pick.hidden = true; return; }
        pmsg.textContent = '「' + F.name() + '」 폴더의 그림';
        files.forEach(function (f) {
          var b = btn(f, 'sk-file', function () {
            pmsg.textContent = '그림을 줄이는 중…';
            F.readImage(f).then(function (bytes) { return AV.reduce(bytes); }).then(setAvatar, pfail);
          }); b.title = f; pick.appendChild(b);
        });
        pick.hidden = false;
      }).catch(function (e) { if (e && e.name === 'AbortError') { pmsg.textContent = ''; return; } pfail(e); });
    });
    var upload = btn('파일 올리기', 'btn small', function () { fileIn.click(); });
    fileIn.addEventListener('change', function () { var f = fileIn.files && fileIn.files[0]; fileIn.value = ''; if (f) AV.fromFile(f).then(setAvatar, pfail); });
    none = btn('글자+색으로', 'btn small', function () { setAvatar(null); }); none.hidden = !avatar;
    prow.appendChild(prev); prow.appendChild(fromFolder); prow.appendChild(upload); prow.appendChild(none); prow.appendChild(fileIn);
    if (o.by) prow.appendChild(el('span', 'sk-by', o.by));
    paint();
    return { nodes: [prow, pmsg, pick], value: function () { return avatar; }, paint: paint };
  }

  function openEditor(s) {
    if (modal) return;
    if (!s && S.mine().length >= S.LIMITS.custom) { say(S.errText(new Error('taloric_skill_limit')), true); return; }
    lastFocus = document.activeElement;
    var color = s ? s.color : S.COLORS[0], avatar = s ? s.avatar : null, L = S.LIMITS;
    modal = el('div', 'pj-modal');
    var dlg = el('div', 'pj-dlg sk-dlg'); dlg.setAttribute('role', 'dialog'); dlg.setAttribute('aria-modal', 'true'); dlg.setAttribute('aria-label', s ? '스킬 고치기' : '새 스킬');
    dlg.appendChild(el('h2', null, s ? '스킬 고치기' : '새 스킬'));
    // 프로필 사진 (스킬과 예약이 같은 고르기 줄을 쓴다)
    dlg.appendChild(el('label', null, '프로필 사진 (선택)'));
    var picker = avatarPicker({ avatar: avatar, getName: function () { return (name && name.value) || (s && s.name) || '?'; }, getColor: function () { return color; },
      by: '만든 이 ' + (s ? s.author : S.authorName()) + (s && s.origin && s.origin !== s.author ? ' · 원작 ' + s.origin : ''), onChange: function (u) { avatar = u; } });
    picker.nodes.forEach(function (n) { dlg.appendChild(n); });
    function paintPrev() { picker.paint(); }
    dlg.appendChild(el('label', null, '색(사진이 없을 때)'));
    var swc = el('div', 'pj-sw'); swc.setAttribute('role', 'radiogroup'); swc.setAttribute('aria-label', '스킬 색');
    var swb = S.COLORS.map(function (c) {
      var b = el('button', 'pj-swb'); b.type = 'button'; b.style.background = c; b.setAttribute('role', 'radio'); b.setAttribute('aria-label', c); b.setAttribute('aria-checked', String(c === color));
      b.addEventListener('click', function () { color = c; swb.forEach(function (x) { x.setAttribute('aria-checked', String(x === b)); }); paintPrev(); }); swc.appendChild(b); return b;
    });
    dlg.appendChild(swc);
    var l1 = el('label', null, '이름 (' + L.name + '자까지, /로 고를 때 써요)'); l1.setAttribute('for', 'skName'); dlg.appendChild(l1);
    var name = el('input', 'mem-input'); name.id = 'skName'; name.type = 'text'; name.maxLength = L.name; name.value = s ? s.name : ''; name.placeholder = '예: 단어 암기 코치'; name.addEventListener('input', paintPrev); dlg.appendChild(name);
    var l2 = el('label', null, '언제 쓰나요? 한 줄 (' + L.when + '자까지, 자동으로 고르는 데 써요)'); l2.setAttribute('for', 'skWhen'); dlg.appendChild(l2);
    var when = el('input', 'mem-input'); when.id = 'skWhen'; when.type = 'text'; when.maxLength = L.when; when.value = s ? s.when : ''; when.placeholder = '예: 영어 단어나 용어를 외우게 도와 달라고 할 때'; dlg.appendChild(when);
    var l3 = el('label', null, '이런 말이 나오면 (선택, 쉼표로 ' + L.keywords + '개까지 · 적을수록 자동 고르기가 정확해져요)'); l3.setAttribute('for', 'skKw'); dlg.appendChild(l3);
    var kw = el('input', 'mem-input'); kw.id = 'skKw'; kw.type = 'text'; kw.value = s ? s.keywords.join(', ') : ''; kw.placeholder = '예: 외워, 단어, 암기, 시험'; dlg.appendChild(kw);
    var l4 = el('label', null, '답하는 방식 (' + num(L.body) + '자까지)'); l4.setAttribute('for', 'skBody'); dlg.appendChild(l4);
    var body = el('textarea', 'mem-input'); body.id = 'skBody'; body.rows = 6; body.maxLength = L.body; body.value = s ? s.body : ''; body.placeholder = '예: 한 번에 5개씩만 내요. 뜻을 먼저 묻고, 틀린 건 예문과 함께 다시 묶어요.'; dlg.appendChild(body);
    var l5 = el('label', null, '예시 (선택, ' + num(L.example) + '자까지)'); l5.setAttribute('for', 'skEx'); dlg.appendChild(l5);
    var ex = el('textarea', 'mem-input'); ex.id = 'skEx'; ex.rows = 3; ex.maxLength = L.example; ex.value = s ? s.example : ''; dlg.appendChild(ex);
    var cnt = el('p', 'pj-sub'), warn = el('p', 'pj-sub bad'); dlg.appendChild(cnt); dlg.appendChild(warn);
    function upd() {
        cnt.textContent = '지침 ' + num(body.value.length) + ' / ' + num(L.body) + '자';
      var k = S.piiKinds([name.value, when.value, kw.value, body.value, ex.value].join('\n'));
      warn.textContent = k.length ? '개인정보로 보이는 글이 있어요(' + k.join(', ') + '). 스킬은 AI에게 전달되니 빼 주세요.' : '';
    }
    [body, ex, name, when, kw].forEach(function (x) { x.addEventListener('input', upd); }); upd();
    var err = el('p', 'pj-sub bad'); err.setAttribute('role', 'alert'); err.hidden = true; dlg.appendChild(err);
    var acts = el('div', 'pj-acts end'), go = btn(s ? '저장' : '만들기', 'btn pri', function () {
      go.disabled = true; err.hidden = true;
      var o = { name: name.value, when: when.value, keywords: kw.value, body: body.value, example: ex.value, avatar: avatar, color: color };
      (s ? S.update(s.id, o) : S.create(o)).then(function () { closeEditor(); draw(); }, function (e) { err.textContent = errMsg(e); err.hidden = false; go.disabled = false; });
    });
    acts.appendChild(btn('취소', 'btn', closeEditor)); acts.appendChild(go); dlg.appendChild(acts);
    modal.appendChild(dlg); paintPrev();
    modal.addEventListener('mousedown', function (e) { if (e.target === modal) closeEditor(); });
    document.body.appendChild(modal); document.addEventListener('keydown', trap, true);
    name.focus();
  }

  // =========================== 입력창: / 목록과 고른 스킬 칩 ===========================
  var menu = null, items = [], sel = 0;
  function usableNow() { return S.all().filter(function (x) { return x.enabled && x.body; }); }   // 고르는 목록에는 내가 만든 스킬만(기본 5개는 내장 기능)
  function closeMenu() { if (menu) { menu.remove(); menu = null; } items = []; if (input) input.removeAttribute('aria-expanded'); }
  function slashQuery() {
    if (!input) return null;
    var m = /^\/(\S*)$/.exec(input.value);   // 맨 앞의 / 와 이어진 글자만(앞에 다른 글이 있으면 안 연다)
    return m ? m[1] : null;
  }
  function refreshMenu() {
    var q = slashQuery();
    if (q == null || !composer) { closeMenu(); return; }
    var k = S.clean(q, 30).toLowerCase().replace(/\s+/g, '');
    items = usableNow().filter(function (s) { return !k || s.name.toLowerCase().replace(/\s+/g, '').indexOf(k) >= 0; }).slice(0, 8);
    if (!items.length) { if (menu) closeMenu(); if (k || usableNow().length === 0) { /* 맞는 스킬이 없으면 목록을 닫는다 */ } return; }
    if (sel >= items.length) sel = 0;
    if (!menu) { menu = el('div', 'sk-slash'); menu.setAttribute('role', 'listbox'); menu.setAttribute('aria-label', '스킬 고르기'); composer.appendChild(menu); }
    menu.textContent = '';
    menu.appendChild(el('div', 'sk-sh', '스킬 · 이번 질문에만 써요'));
    items.forEach(function (s, i) {
      var r = el('div', 'sk-si' + (i === sel ? ' sel' : '')); r.setAttribute('role', 'option'); r.setAttribute('aria-selected', String(i === sel));
      r.appendChild(avatarEl(s)); r.appendChild(el('span', 'sk-sn', '/' + s.name)); r.appendChild(el('span', 'sk-sw', s.when));
      r.addEventListener('mousedown', function (e) { e.preventDefault(); choose(s); });
      menu.appendChild(r);
    });
    menu.appendChild(el('div', 'sk-sf', '↑↓ 고르기 · Enter 쓰기 · Esc 닫기'));
    input.setAttribute('aria-expanded', 'true');
  }
  function choose(s) {
    S.pick(s.id, false);
    input.value = ''; input.dispatchEvent(new Event('input', { bubbles: true }));   // 글자 수에 맞춰 입력창 높이와 보내기 버튼을 다시 맞춘다
    closeMenu(); input.focus(); renderChips();
  }
  if (input) {
    input.addEventListener('input', function () { sel = 0; refreshMenu(); });
    input.addEventListener('keydown', function (e) {
      if (!menu) return;
      if (e.key === 'ArrowDown') { e.preventDefault(); e.stopImmediatePropagation(); sel = (sel + 1) % items.length; refreshMenu(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); e.stopImmediatePropagation(); sel = (sel - 1 + items.length) % items.length; refreshMenu(); }
      else if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); e.stopImmediatePropagation(); choose(items[sel]); }
      else if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); closeMenu(); }
    }, true);
    input.addEventListener('blur', function () { setTimeout(closeMenu, 120); });
  }

  function renderChips() {
    if (!chipBar) return;
    chipBar.textContent = '';
    var c = activeConv(), once = S.picks(), fixed = c && c.skillIds ? c.skillIds : [], n = 0;
    function chip(id, kind) {
      var s = S.find(id); if (!s) return; n++;
      var b = el('span', 'sk-chip'); b.appendChild(avatarEl(s));
      b.appendChild(el('span', 'sk-cn', '스킬 · ' + s.name));
      b.appendChild(el('span', 'sk-ck', kind === 'once' ? (S.sticky() ? '이 대화 내내' : '이번 질문만') : '이 대화 내내'));
      if (kind === 'once') b.appendChild(btn(S.sticky() ? '이번 질문만으로' : '대화 내내 쓰기', 'sk-x txt', function () { S.setSticky(!S.sticky()); }));
      b.appendChild(btn('✕', 'sk-x', function () {
        if (kind === 'once') S.unpick(); else { c.skillIds = (c.skillIds || []).filter(function (x) { return x !== id; }); renderChips(); }
      }, '「' + s.name + '」 스킬 빼기'));
      chipBar.appendChild(b);
    }
    once.forEach(function (id) { chip(id, 'once'); });
    fixed.forEach(function (id) { if (once.indexOf(id) < 0) chip(id, 'fixed'); });
    chipBar.hidden = !n;
  }
  S.onChange(function () { renderChips(); draw(); });
  document.addEventListener('taloric:history', renderChips);

  // =========================== 답 밑 표시 ===========================
  // used: TaloricSkills.summary() 가 돌려준 것(답과 함께 저장된다). 어떤 스킬을 왜 썼는지 한 줄로 보여 주고, 자동으로 골랐으면 끄는 길을 준다.
  function attach(node, used) {
    if (!node || !Array.isArray(used) || !used.length) return;
    var row = el('div', 'sk-used');
    used.forEach(function (u) {
      var s = S.find(u.i) || { name: u.n, color: S.COLORS[0], avatar: null }, b = el('span', 'sk-ub'); b.appendChild(avatarEl(s));
      b.appendChild(el('span', null, '스킬 · ' + u.n + (u.a ? ' (자동)' : '')));
      b.title = u.w + ' · 지침 ' + num(u.c) + '자';
      row.appendChild(b);
      if (u.a && S.find(u.i)) {
        var off = btn(S.find(u.i).enabled ? '이 스킬 끄기' : '꺼 둔 스킬', 'sk-off', function () { S.toggle(u.i, false).then(function () { off.disabled = true; off.textContent = '껐어요'; }, function () {}); });
        off.title = u.w; if (!S.find(u.i).enabled) off.disabled = true; row.appendChild(off);
      }
    });
    node.appendChild(row);
  }

  // =========================== 로그인 상태 따라가기 ===========================
  function start() { return S.probe().then(function (ok) { return ok ? S.load().catch(function () {}) : null; }).then(function () { draw(); renderChips(); }); }
  if (A && A.onChange) A.onChange(function (st) { if (st.signedIn) start(); else { S.reset(); draw(); renderChips(); } });
  if (A && S.signedIn()) start();
  renderChips(); frame();

  window.TaloricSkillsUI = { attach: attach, avatarEl: avatarEl, avatarPicker: avatarPicker, open: open, leave: leave, isOpen: function () { return isOpen; }, openEditor: openEditor };
})();
