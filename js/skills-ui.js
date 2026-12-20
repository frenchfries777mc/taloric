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

  // 폴더 안의 글 파일을 읽어 [{name, text}] 로 만든다. 글 파일(txt, md, csv, json, 코드 ...)만 받고 숨김 폴더·1MB 넘는 파일·그림·압축 파일은 건너뛴다.
  var TEXT_EXT = /\.(txt|md|markdown|csv|tsv|json|jsonl|log|ini|yaml|yml|toml|xml|html?|css|scss|js|mjs|cjs|ts|tsx|jsx|py|java|kt|c|cc|cpp|h|hpp|cs|go|rs|rb|php|sql|sh|bat|ps1|lua|bs|tex|rst|srt|vtt)$/i;
  var SKIP_DIR = /(^|\/)(\.[^/]+|node_modules|__pycache__|dist|build|vendor)(\/|$)/;
  function readFolder(fileList) {
    var files = Array.prototype.slice.call(fileList || []), root = '', picked = [], skipped = 0;
    files.forEach(function (f) {
      var rel = f.webkitRelativePath || f.name, parts = rel.split('/');
      if (parts.length > 1) { root = root || parts[0]; rel = parts.slice(1).join('/'); }
      if (SKIP_DIR.test(rel) || !TEXT_EXT.test(rel) || f.size > 1048576 || f.size === 0) { skipped++; return; }
      picked.push({ file: f, name: rel });
    });
    picked.sort(function (x, y) { return x.name < y.name ? -1 : x.name > y.name ? 1 : 0; });
    picked = picked.slice(0, 300);
    var out = [];
    return picked.reduce(function (chain, p) {
      return chain.then(function () {
        if (out.length >= S.MAT.files * 3) return null;
        return p.file.text().then(function (t) { if (t.indexOf('\u0000') >= 0) { skipped++; return; } out.push({ name: p.name, text: t }); }, function () { skipped++; });
      });
    }, Promise.resolve()).then(function () { var r = S.cleanItems(out); return { folder: root || '폴더', items: r.items, total: r.total, cut: r.cut || out.length > r.items.length, skipped: skipped, seen: files.length }; });
  }

  // 만들기/고치기 창: 제목, 설명, 자료 폴더 — 이 세 가지뿐이다.
  function openEditor(s) {
    if (modal) return;
    if (!s && S.mine().length >= S.LIMITS.custom) { say(S.errText(new Error('taloric_skill_limit')), true); return; }
    lastFocus = document.activeElement;
    var L = S.LIMITS, items = s && s.items ? s.items.slice() : [], itemsTouched = false;
    modal = el('div', 'pj-modal');
    var dlg = el('div', 'pj-dlg sk-dlg'); dlg.setAttribute('role', 'dialog'); dlg.setAttribute('aria-modal', 'true'); dlg.setAttribute('aria-label', s ? '스킬 고치기' : '새 스킬');
    dlg.appendChild(el('h2', null, s ? '스킬 고치기' : '새 스킬'));
    var l1 = el('label', null, '제목'); l1.setAttribute('for', 'skName'); dlg.appendChild(l1);
    var name = el('input', 'mem-input'); name.id = 'skName'; name.type = 'text'; name.maxLength = L.name; name.value = s ? s.name : ''; dlg.appendChild(name);
    var l2 = el('label', null, '설명'); l2.setAttribute('for', 'skDesc'); dlg.appendChild(l2);
    var desc = el('textarea', 'mem-input'); desc.id = 'skDesc'; desc.rows = 5; desc.maxLength = L.body; desc.value = s ? s.body : ''; dlg.appendChild(desc);
    var firstDesc = desc.value;
    // 자료 폴더: 버튼 하나. 다시 올리면 바뀌고, 올린 자료는 「자료 지우기」로 비운다.
    var l3 = el('label', null, '자료'); dlg.appendChild(l3);
    var row = el('div', 'sk-prow'), info = el('span', 'sk-by'), pmsg = el('p', 'pj-sub'), fileIn = el('input');
    fileIn.type = 'file'; fileIn.multiple = true; fileIn.setAttribute('webkitdirectory', ''); fileIn.setAttribute('directory', ''); fileIn.hidden = true; fileIn.tabIndex = -1; fileIn.setAttribute('aria-hidden', 'true'); fileIn.id = 'skFolder';
    var up = btn('폴더 올리기', 'btn small', function () { fileIn.click(); });
    var clear = btn('자료 지우기', 'btn small', function () { items = []; itemsTouched = true; pmsg.textContent = ''; paintItems(); upd(); });
    function total() { return items.reduce(function (n, x) { return n + x.text.length; }, 0); }
    function paintItems() { info.textContent = items.length ? `글 파일 ${num(items.length)}개 · ${num(total())}자` : ''; clear.hidden = !items.length; }
    fileIn.addEventListener('change', function () {
      var list = fileIn.files; if (!list || !list.length) return;
      pmsg.classList.remove('bad'); pmsg.textContent = '폴더를 읽는 중…';
      readFolder(list).then(function (r) {
        fileIn.value = '';
        if (!r.items.length) { pmsg.textContent = `「${r.folder}」 폴더에서 읽을 수 있는 글 파일이 없어요 (txt, md, csv, json 같은 글 파일).`; pmsg.classList.add('bad'); return; }
        items = r.items; itemsTouched = true; paintItems(); upd();
        pmsg.textContent = r.cut ? `한도(${S.MAT.files}개·${num(S.MAT.perSkill)}자)를 넘는 뒤쪽은 뺐어요.` : r.skipped ? `글 파일이 아니라서 건너뛴 파일 ${num(r.skipped)}개` : '';
        pmsg.classList.toggle('bad', false);
      }, function () { fileIn.value = ''; pmsg.textContent = '폴더를 읽지 못했어요. 다시 해 주세요.'; pmsg.classList.add('bad'); });
    });
    row.appendChild(up); row.appendChild(clear); row.appendChild(info); row.appendChild(fileIn); dlg.appendChild(row); dlg.appendChild(pmsg);
    var warn = el('p', 'pj-sub bad'); dlg.appendChild(warn);
    function upd() {
      var k = S.piiKinds([name.value, desc.value, items.slice(0, 20).map(function (x) { return x.text.slice(0, 4000); }).join('\n')].join('\n'));
      warn.textContent = k.length ? '개인정보로 보이는 글이 있어요(' + k.join(', ') + ').' : '';
    }
    [name, desc].forEach(function (x) { x.addEventListener('input', upd); }); paintItems(); upd();
    var err = el('p', 'pj-sub bad'); err.setAttribute('role', 'alert'); err.hidden = true; dlg.appendChild(err);
    var acts = el('div', 'pj-acts end'), go = btn(s ? '저장' : '만들기', 'btn pri', function () {
      go.disabled = true; err.hidden = true;
      var o = { name: name.value };
      if (!s || desc.value !== firstDesc) { o.body = desc.value; o.when = ''; }   // 설명을 고쳤을 때만 설명과 「언제」를 새로 만든다(안 고치면 옛 스킬의 칸을 그대로 둔다)
      if (itemsTouched || !s) o.items = items;
      (s ? S.update(s.id, o) : S.create(o)).then(function () { closeEditor(); draw(); }, function (e) { err.textContent = errMsg(e); err.hidden = false; go.disabled = false; });
    });
    acts.appendChild(btn('취소', 'btn', closeEditor)); acts.appendChild(go); dlg.appendChild(acts);
    modal.appendChild(dlg);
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

  window.TaloricSkillsUI = { attach: attach, avatarEl: avatarEl, avatarPicker: avatarPicker, readFolder: readFolder, open: open, leave: leave, isOpen: function () { return isOpen; }, openEditor: openEditor };
})();
