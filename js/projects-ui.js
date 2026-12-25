/* 프로젝트 화면 (TaloricProjectsUI): 왼쪽 메뉴의 "프로젝트" 항목, 사이드바의 프로젝트 묶음, 프로젝트 목록과 프로젝트 페이지(지침, 자료, 설정, 대화),
   프로젝트 안 대화의 머리띠와 입력창 칩, 설정의 "프로젝트" 탭(켜고 끄기, 전부 지우기).
   데이터와 서버는 js/projects.js 가 맡는다. 화면에 넣는 글은 전부 textContent 로만 넣는다(자료와 지침도 믿지 않는다).
   서버 표가 없거나(SQL 적용 전) 로그인하지 않았거나 꺼져 있으면 항목도 묶음도 나오지 않는다. 기본은 꺼짐이다. */
(function () {
  'use strict';
  var P = window.TaloricProjects, A = window.TaloricAuth, S = window.TaloricSettings;
  if (!P || !A) return;
  var $ = function (id) { return document.getElementById(id); };
  var nav = $('projNav'), sideBox = $('sideProjects'), view = $('projView'), main = document.querySelector('.main'), banner = $('projBanner'), chipBar = $('projChipBar');
  if (!nav || !sideBox || !view || !main) return;

  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function btn(label, cls, fn, aria) { var b = el('button', cls || 'btn', label); b.type = 'button'; if (aria) b.setAttribute('aria-label', aria); b.addEventListener('click', fn); return b; }
  function App() { return window.TaloricApp; }
  function won(n) { return String(n).replace(/\.0$/, ''); }
  function num(n) { return Number(n).toLocaleString('ko-KR'); }
  function ago(t) {
    var s = (Date.now() - Number(t)) / 1000;
    if (!(s >= 0)) return '';
    return s < 60 ? '방금' : s < 3600 ? Math.floor(s / 60) + '분 전' : s < 86400 ? Math.floor(s / 3600) + '시간 전' : s < 86400 * 7 ? Math.floor(s / 86400) + '일 전' : '지난주 이전';
  }
  function letter(p) { return (Array.from(p.name)[0] || '?').toUpperCase(); }
  function square(p, big) { var s = el('span', 'pj-sq' + (big ? ' big' : ''), letter(p)); s.style.background = p.color; s.setAttribute('aria-hidden', 'true'); return s; }
  function convsOf(id) { var a = App(); return a && a.convs ? a.convs().filter(function (c) { return c.projectId === id && c.n > 0; }).sort(function (x, y) { return y.updated - x.updated; }) : []; }
  function ctxId() { var a = App(), c = a && a.activeConv && a.activeConv(); return mode === 'page' ? pageId : (c && c.projectId) || ''; }

  var mode = '', pageId = '', SIDE_N = 8;   // 사이드바에는 최근 프로젝트 8개까지(프로젝트 개수 제한은 없다. 나머지는 목록에서)
  var ui = { confirm: '', tm: null, note: false, edit: '', drafts: {}, open: {}, msg: '', bad: false, wipe: false };

  function on() { return P.on(); }
  function say(t, bad) { ui.msg = t || ''; ui.bad = !!bad; var m = view.querySelector('.pj-msg'); if (m) { m.textContent = ui.msg; m.classList.toggle('bad', ui.bad); } }
  function fail(e) { say(P.errText(e), true); }

  // =========================== 왼쪽 메뉴와 사이드바 묶음 ===========================
  function renderNav() {
    nav.hidden = !on();
    nav.classList.toggle('active', !!mode);
    sideBox.hidden = !on();
    renderSide();
  }

  function renderSide() {
    sideBox.textContent = '';
    if (!on()) return;
    var h = el('h2'); h.appendChild(document.createTextNode('프로젝트'));
    var plus = btn('＋', 'pj-plus', function () { openEditor(null); }, '새 프로젝트'); h.appendChild(plus);
    sideBox.appendChild(h);
    var cur = ctxId();
    var all = P.state().projects, shown = all.slice(0, SIDE_N);
    if (cur && !shown.some(function (p) { return p.id === cur; })) shown = shown.concat(all.filter(function (p) { return p.id === cur; }));   // 지금 보고 있는 프로젝트는 늘 보인다
    shown.forEach(function (p) {
      var cs = convsOf(p.id), b = el('button', 'pj' + (cur === p.id ? ' active' : '')); b.type = 'button';
      if (cur === p.id) b.setAttribute('aria-current', 'true');
      b.appendChild(square(p));
      b.appendChild(el('span', 'pj-nm', p.name));
      b.appendChild(el('span', 'cnt', String(cs.length)));
      b.title = p.name;
      b.addEventListener('click', function () { showPage(p.id); closeDrawer(); });
      sideBox.appendChild(b);
      if (cur === p.id) cs.slice(0, 8).forEach(function (c) {
        var cb = el('button', 'conv sub' + (App().activeId() === c.id && !mode ? ' active' : ''), c.title); cb.type = 'button'; cb.title = c.title;
        cb.addEventListener('click', function () { App().openConv(c.id); closeDrawer(); });
        sideBox.appendChild(cb);
      });
    });
    if (all.length > shown.length) { var more = btn('프로젝트 모두 보기 (' + all.length + '개)', 'conv pj-more', function () { showList(); closeDrawer(); }); sideBox.appendChild(more); }
    if (!P.state().projects.length && P.state().loaded) sideBox.appendChild(el('p', 'none', '아직 프로젝트가 없어요.'));
  }
  function closeDrawer() { var a = $('app'); if (a) a.classList.remove('drawer'); var s = $('scrim'); if (s) s.hidden = true; }

  nav.addEventListener('click', function () { if (mode === 'list') return; showList(); closeDrawer(); });

  // =========================== 화면 열고 닫기 ===========================
  function frame() {
    var p = mode ? true : false;
    view.hidden = !p;
    main.classList.toggle('pview', p);
    main.classList.toggle('plist', mode === 'list');
    main.classList.toggle('ppage', mode === 'page');
    var wp = $('watchPanel'); if (p && wp && !wp.hidden) { var wb = $('watchBtn'); if (wb) wb.click(); }
  }
  function showList() {
    if (!on()) return;
    mode = 'list'; pageId = ''; ui.edit = ''; ui.note = false;   // startIn() 이 사이드바 갱신 신호를 보내므로 상태를 먼저 바꿔 둔다(안 그러면 지워진 프로젝트 페이지를 다시 그리다 끝없이 돈다)
    if (window.TaloricMeeting) TaloricMeeting.leave();
    if (window.TaloricSkillsUI) TaloricSkillsUI.leave();
    if (App()) App().startIn();
    frame(); renderView(); renderNav(); sync();
    var h = view.querySelector('h1'); if (h) { h.tabIndex = -1; h.focus({ preventScroll: true }); }
  }
  function showPage(id) {
    var p = P.find(id); if (!p || !on()) return;
    mode = 'page'; pageId = id; ui.edit = ''; ui.note = false; ui.open = {}; say('');
    if (window.TaloricMeeting) TaloricMeeting.leave();
    if (window.TaloricSkillsUI) TaloricSkillsUI.leave();
    if (App()) App().startIn();
    frame(); renderView(); renderNav(); sync();
    view.scrollTop = 0;
    var h = view.querySelector('h1'); if (h) { h.tabIndex = -1; h.focus({ preventScroll: true }); }
  }
  // 대화를 열거나 새 대화를 시작하면 프로젝트 화면은 닫는다(프로젝트 맥락은 대화가 들고 있다)
  function leave() {
    if (!mode) return;
    mode = ''; pageId = '';
    frame(); renderNav(); sync();
  }

  // =========================== 대화 안: 머리띠와 입력창 칩 ===========================
  function usedText(p) {
    var parts = [];
    if (p.instructions) parts.push('지침');
    if (p.items.length) parts.push('자료 ' + p.items.length + '개');
    return parts.length ? parts.join(' + ') + ' 사용 중' : '지침과 자료가 아직 없어요';
  }
  function sync() {
    if (!banner || !chipBar) return;
    var a = App(), c = a && a.activeConv && a.activeConv(), pid = mode === 'page' ? pageId : c && c.projectId, p = on() && pid ? P.find(pid) : null;
    chipBar.textContent = ''; banner.textContent = '';
    chipBar.hidden = !p; banner.hidden = !(p && c && !mode);
    if (!p) { renderSide(); return; }
    var chip = el('span', 'proj-chip', p.name + ' · ' + (p.items.length ? '자료 ' + p.items.length + '개' : '프로젝트'));
    chip.title = usedText(p); chipBar.appendChild(chip);
    if (!banner.hidden) {
      banner.appendChild(square(p));
      var t = el('span', 'pb-t'); t.appendChild(el('b', null, p.name)); t.appendChild(document.createTextNode(' ' + usedText(p))); banner.appendChild(t);
      var r = el('span', 'pb-r'); r.appendChild(btn('자료 보기', 'btn small', function () { showPage(p.id); })); banner.appendChild(r);
    }
    renderSide();
  }
  // 이 대화가 (지워지지 않은) 프로젝트에 속하는지: 왼쪽 "대화" 목록에서 뺀다
  function owns(c) { return !!(c && c.projectId && on() && P.find(c.projectId)); }

  // =========================== 목록 ===========================
  function renderView() {
    view.textContent = '';
    if (!mode) return;
    var wrap = el('div', 'pj-wrap');
    if (mode === 'list') list(wrap); else if (!page(wrap)) return;
    view.appendChild(wrap);
  }

  function list(wrap) {
    var st = P.state(), head = el('div', 'pj-head'), t = el('div', 'pj-title');
    t.appendChild(el('h1', null, '프로젝트'));
    t.appendChild(el('p', 'pj-lead', '자주 하는 일마다 지침과 자료를 한 번 적어 두면, 그 안의 질문은 항상 그 내용을 알고 답해요.'));
    head.appendChild(t);
    var nb = btn('＋ 새 프로젝트', 'btn pri', function () { openEditor(null); }); head.appendChild(nb);
    wrap.appendChild(head);
    var g = el('div', 'pj-grid');
    st.projects.forEach(function (p) {
      var c = el('button', 'pj-card'); c.type = 'button';
      var tt = el('span', 'pj-ct'); tt.appendChild(square(p)); tt.appendChild(document.createTextNode(p.name)); c.appendChild(tt);
      c.appendChild(el('span', 'pj-cd', p.instructions || '지침이 아직 없어요'));
      var m = el('span', 'pj-cm'); m.appendChild(el('span', null, '자료 ' + p.items.length + '개')); m.appendChild(el('span', null, '대화 ' + convsOf(p.id).length + '개'));
      if (p.updated_at) m.appendChild(el('span', null, ago(Date.parse(p.updated_at)))); c.appendChild(m);
      c.addEventListener('click', function () { showPage(p.id); });
      g.appendChild(c);
    });
    {
      var n = el('button', 'pj-card new'); n.type = 'button'; n.appendChild(el('b', 'pj-plus-big', '＋')); n.appendChild(document.createTextNode('새 프로젝트'));
      n.addEventListener('click', function () { openEditor(null); }); g.appendChild(n);
    }
    if (!st.loaded) g.appendChild(el('p', 'pj-lead', '불러오는 중이에요…'));
    wrap.appendChild(g);
    wrap.appendChild(el('p', 'pj-lead pj-foot', st.projects.length + '개 · 내용은 나만 볼 수 있어요'));
  }

  // =========================== 프로젝트 페이지 ===========================
  function card(title, right) {
    var c = el('section', 'pj-box'), h = el('h3'); h.appendChild(document.createTextNode(title));
    if (right) { var r = el('span', 'r'); if (typeof right === 'string') r.textContent = right; else right.forEach(function (x) { r.appendChild(x); r.appendChild(document.createTextNode(' ')); }); h.appendChild(r); }
    c.appendChild(h); return c;
  }
  function toggle(label, hint, checked, disabled, fn) {
    var row = el('div', 'pj-tog'), sw = el('button', 'sw'); sw.type = 'button'; sw.setAttribute('role', 'switch'); sw.setAttribute('aria-label', label); sw.setAttribute('aria-checked', String(!!checked)); sw.disabled = !!disabled;
    sw.addEventListener('click', fn);
    var t = el('span'); t.appendChild(document.createTextNode(label)); t.appendChild(el('small', null, hint));
    row.appendChild(sw); row.appendChild(t); return row;
  }

  function page(wrap) {
    var p = P.find(pageId);
    if (!p) { showList(); return false; }
    var cs = convsOf(p.id), chars = P.charsOf(p.items), pdfChars = P.pdfCharsOf(p.items);   // chars: 질문마다 전부 붙는 자료(메모·글자 파일·사진 글), pdfChars: PDF(질문마다 가까운 부분만)
    var head = el('div', 'pj-head');
    head.appendChild(square(p, true));
    var t = el('div', 'pj-title'); t.appendChild(el('h1', null, p.name));
    t.appendChild(el('p', 'pj-lead', '자료 ' + p.items.length + '개 · 대화 ' + cs.length + '개 · 질문당 약 ' + won(P.perQuestionWon(P.sendChars(p.items))) + '원'));
    head.appendChild(t);
    head.appendChild(btn('편집', 'btn', function () { openEditor(p); }));
    wrap.appendChild(head);
    var m = el('p', 'pj-msg'); m.setAttribute('role', 'status'); m.textContent = ui.msg; m.classList.toggle('bad', ui.bad); wrap.appendChild(m);
    var cols = el('div', 'pj-cols'), left = el('div', 'pj-stack'), right = el('div', 'pj-stack');

    // 지침
    var ib = card('지침', [btn('고치기', 'btn small', function () { openEditor(p, 'ins'); })]);
    ib.appendChild(el('div', 'pj-ins' + (p.instructions ? '' : ' none'), p.instructions || '아직 지침이 없어요. "고치기"에서 답하는 방식을 적어 보세요.'));
    ib.appendChild(el('p', 'pj-sub', num(p.instructions.length) + ' / ' + num(P.LIMITS.instructions) + '자 · 사이트 안전 규칙을 바꿀 수는 없어요'));
    left.appendChild(ib);

    // 상태판(js/projstate.js): 비어 있으면 보이지 않는다. 읽기만 한다(채우는 건 대화에서 「여기까지 정리해 줘」)
    var PS = window.TaloricProjState, stateLines = PS && PS.available() ? PS.lines(PS.get(p.id)) : [];
    if (stateLines.length) {
      var sc = card('상태');
      stateLines.forEach(function (g) {
        sc.appendChild(el('p', 'pj-sub', g.h));
        var gl = el('ul', 'pj-items');
        g.items.slice(0, 12).forEach(function (t) { gl.appendChild(el('li', 'pj-sub', t)); });
        sc.appendChild(gl);
      });
      left.appendChild(sc);
    }

    // 설정
    var sb = card('설정'), M = window.TaloricMemory, memOk = !!(M && M.want && M.want());
    sb.appendChild(toggle('사이트 위키·위키백과도 같이 찾기', '켜면 자료에 없는 질문도 찾아서 답해요', p.use_wiki, false, function () {
      P.update(p.id, { use_wiki: !p.use_wiki }).catch(fail);
    }));
    sb.appendChild(toggle('내 기억도 사용', !p.use_wiki ? '위키 찾기를 켜야 쓸 수 있어요(기억은 같은 검색으로 가져와요)' : !memOk ? '꺼짐: 설정의 "내 기억"을 먼저 켜야 해요' : p.use_memory ? '켜짐: 다른 대화에서 쌓인 내 기억도 같이 써요' : '꺼짐(기본): 이 프로젝트 안에서는 다른 대화의 기억을 안 써요',
      p.use_memory && p.use_wiki, !p.use_wiki || !memOk, function () { P.update(p.id, { use_memory: !p.use_memory }).catch(fail); }));
    left.appendChild(sb);

    // 자료
    var full = p.items.length >= P.LIMITS.items;
    var addN = btn('＋ 메모', 'btn small', function () { ui.note = !ui.note; renderView(); var n = view.querySelector('.pj-note-name'); if (n) n.focus(); }); addN.disabled = full || chars >= P.LIMITS.chars;
    var fileIn = el('input'); fileIn.type = 'file'; fileIn.hidden = true; fileIn.tabIndex = -1; fileIn.setAttribute('aria-hidden', 'true');
    fileIn.accept = window.TaloricAttach && window.TaloricAttach.ACCEPT ? window.TaloricAttach.ACCEPT.split(',').filter(function (x) { return !/^\.(xlsx|docx|pptx)$/.test(x); }).join(',') : 'image/*,application/pdf,.pdf,.txt,.md,.csv,.json';   // 글자 파일, PDF, 사진
    fileIn.addEventListener('change', function () { var f = fileIn.files && fileIn.files[0]; fileIn.value = ''; if (f) addFile(p, f); });
    var addF = btn(ui.busy ? '읽는 중…' : '＋ 파일·PDF·사진', 'btn small', function () { fileIn.click(); }); addF.disabled = full || !!ui.busy;
    var xb = card('자료', [addN, addF]); xb.appendChild(fileIn);
    var ul = el('ul', 'pj-items pj-mats');
    p.items.forEach(function (it) { ul.appendChild(itemRow(p, it)); });
    if (!p.items.length && !ui.note) ul.appendChild(el('li', 'pj-sub', '아직 자료가 없어요. 메모를 쓰거나 글자 파일(txt, md, csv …), PDF, 사진을 넣어 보세요.'));
    xb.appendChild(ul);
    if (ui.note) xb.appendChild(noteForm(p));
    var bar = el('div', 'pj-bar'), fill = el('i'); fill.style.width = Math.min(100, Math.round(chars / P.LIMITS.chars * 100)) + '%'; bar.appendChild(fill);
    bar.setAttribute('role', 'img'); bar.setAttribute('aria-label', '자료 글자 ' + num(chars) + ' / ' + num(P.LIMITS.chars) + '자');
    xb.appendChild(bar);
    xb.appendChild(el('p', 'pj-sub', num(chars) + ' / ' + num(P.LIMITS.chars) + '자 · ' + p.items.length + ' / ' + P.LIMITS.items + '개'));
    if (pdfChars) xb.appendChild(el('p', 'pj-sub', 'PDF ' + num(pdfChars) + '자는 따로 저장되고, 질문마다 가까운 부분만 붙어요.'));
    var pii = {}; p.items.forEach(function (it) { P.piiKinds(it.text).forEach(function (k) { pii[k] = 1; }); }); P.piiKinds(p.instructions).forEach(function (k) { pii[k] = 1; });
    if (Object.keys(pii).length) xb.appendChild(el('p', 'pj-sub bad', '개인정보로 보이는 글이 있어요(' + Object.keys(pii).join(', ') + ').'));
    right.appendChild(xb);

    // 대화
    var cb = card('이 프로젝트의 대화', cs.length + '개'), cl = el('ul', 'pj-items');
    cs.slice(0, 8).forEach(function (c) {
      var li = el('li', 'pj-item'), b = el('button', 'pj-open', c.title); b.type = 'button'; b.title = c.title; b.addEventListener('click', function () { App().openConv(c.id); });
      li.appendChild(el('span', 'ic', '›')); li.appendChild(b); li.appendChild(el('span', 'sz', ago(c.updated))); cl.appendChild(li);
    });
    if (!cs.length) cl.appendChild(el('li', 'pj-sub', '아직 대화가 없어요. 아래 입력창에서 이 프로젝트의 첫 대화를 시작해요.'));
    cb.appendChild(cl);
    right.appendChild(cb);

    // 일반 대화: 프로젝트 밖의 최근 대화와 그 진행(js/jobs.js 의 맡긴 일). 「가져오기」는 그 대화째 이 프로젝트로 옮기고, 아래 입력은 일반 대화로 질문을 대신 보낸다.
    // 이 프로젝트의 질문에 답할 때도 같은 현황을 AI 가 읽는다(제목·마지막 질문·진행 중인 일만).
    var gen = (App().convs ? App().convs() : []).filter(function (c) { return !c.projectId && !c.meeting && c.n > 0; }).sort(function (x, y) { return y.updated - x.updated; }).slice(0, 6), JB = window.TaloricJobs;
    var gb = card('일반 대화', gen.length ? gen.length + '개' : ''), gl = el('ul', 'pj-items');
    gen.forEach(function (c) {
      var li = el('li', 'pj-item'), top = el('div', 'pj-item-top'), b = el('button', 'pj-open', c.title); b.type = 'button'; b.title = c.title; b.addEventListener('click', function () { App().openConv(c.id); });
      top.appendChild(el('span', 'ic', '›')); top.appendChild(b);
      top.appendChild(el('span', 'sz', (JB && JB.statusOf(c.id)) || ago(c.updated)));
      top.appendChild(btn('가져오기', 'btn small', function () { if (!App().moveConv(c.id, p.id)) say('옮기지 못했어요.', true); }, '이 프로젝트로 옮기기: ' + c.title));
      li.appendChild(top); gl.appendChild(li);
    });
    if (!gen.length) gl.appendChild(el('li', 'pj-sub', '프로젝트 밖의 대화가 아직 없어요.'));
    gb.appendChild(gl);
    var sendRow = el('div', 'pj-send'), sendIn = el('input', 'pj-ta-send'); sendIn.type = 'text'; sendIn.maxLength = 1000; sendIn.setAttribute('aria-label', '일반 대화로 보낼 질문'); sendIn.placeholder = '일반 대화로 질문 보내기';
    var sendGo = function () { var t = sendIn.value.trim(); if (!t) return; leave(); var A2 = App(); A2.startIn(); if (!A2.resend(t)) say('지금은 보낼 수 없어요. 조금 뒤에 다시 해 주세요.', true); };
    sendIn.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); sendGo(); } });
    sendRow.appendChild(sendIn); sendRow.appendChild(btn('보내기', 'btn small', sendGo));
    gb.appendChild(sendRow);
    right.appendChild(gb);

    cols.appendChild(left); cols.appendChild(right); wrap.appendChild(cols);

    var foot = el('p', 'pj-foot');
    foot.appendChild(btn('내려받기', 'btn small', function () { download(p); }));
    foot.appendChild(document.createTextNode(' '));
    var del = btn(ui.confirm === p.id ? '정말 지울까요? 한 번 더 누르세요' : '프로젝트 지우기', 'btn small danger' + (ui.confirm === p.id ? ' confirm' : ''), function () {
      if (ui.confirm !== p.id) { ui.confirm = p.id; clearTimeout(ui.tm); ui.tm = setTimeout(function () { ui.confirm = ''; renderView(); }, 3000); renderView(); return; }
      ui.confirm = ''; P.remove(p.id).then(function () { showList(); }, fail);
    });
    foot.appendChild(del);
    foot.appendChild(el('span', 'pj-sub', ' 지우면 지침과 자료가 서버에서도 지워져요. 이 기기의 대화는 일반 대화로 남아요.'));
    wrap.appendChild(foot);
    return true;
  }

  function itemRow(p, it) {
    var li = el('li', 'pj-item' + (ui.open[it.id] ? ' open' : '')), top = el('div', 'pj-item-top');
    top.appendChild(el('span', 'ic', it.kind === 'pdf' ? '▣' : it.kind === 'photo' ? '▨' : it.kind === 'file' ? '▤' : '✎'));
    var nm = el('button', 'pj-open', it.name + (it.kind === 'note' ? ' (메모)' : it.kind === 'pdf' ? ' (PDF)' : it.kind === 'photo' ? ' (사진)' : '')); nm.type = 'button'; nm.title = '내용 보기'; nm.setAttribute('aria-expanded', String(!!ui.open[it.id]));
    nm.addEventListener('click', function () { ui.open[it.id] = !ui.open[it.id]; renderView(); });
    top.appendChild(nm); top.appendChild(el('span', 'sz', num(it.text.length) + '자'));
    var del = btn('삭제', 'btn small', function () { P.removeItem(it.id).catch(fail); }, '자료 삭제: ' + it.name); top.appendChild(del);
    li.appendChild(top);
    if (ui.open[it.id]) { var pre = el('pre', 'pj-pre', it.text.length > 3000 ? it.text.slice(0, 3000) + '\n… (미리보기는 3,000자까지)' : it.text); li.appendChild(pre); }
    return li;
  }

  function noteForm(p) {
    var f = el('div', 'pj-form'), name = el('input', 'mem-input pj-note-name'), ta = el('textarea', 'mem-input pj-ta'), info = el('p', 'pj-sub'), warn = el('p', 'pj-sub bad');
    name.type = 'text'; name.maxLength = P.LIMITS.itemName; name.placeholder = '이름 (예: 자주 틀리는 문법)'; name.setAttribute('aria-label', '메모 이름'); name.value = ui.drafts.name || '';
    ta.rows = 5; ta.placeholder = '내용'; ta.setAttribute('aria-label', '메모 내용'); ta.value = ui.drafts.text || '';
    function upd() {
      ui.drafts.name = name.value; ui.drafts.text = ta.value;
      var fi = P.fits(p.items, ta.value);
      info.textContent = '남은 글자 ' + num(Math.max(0, fi.room - ta.value.length)) + '자 · 이 메모 ' + num(ta.value.length) + '자';
      info.classList.toggle('bad', !fi.ok);
      var k = P.piiKinds(ta.value); warn.textContent = k.length ? '개인정보로 보이는 글이 있어요(' + k.join(', ') + ').' : ''; warn.hidden = !k.length;
    }
    name.addEventListener('input', upd); ta.addEventListener('input', upd);
    var acts = el('div', 'pj-acts');
    acts.appendChild(btn('추가', 'btn pri small', function () {
      P.addItem(p.id, { kind: 'note', name: name.value, text: ta.value }).then(function () { ui.note = false; ui.drafts = {}; say('메모를 넣었어요.'); renderView(); }, function (e) { say(e && e.code && /^p_/.test(e.code) ? e.message : P.errText(e), true); });
    }));
    acts.appendChild(btn('취소', 'btn small', function () { ui.note = false; ui.drafts = {}; renderView(); }));
    f.appendChild(name); f.appendChild(ta); f.appendChild(info); f.appendChild(warn); f.appendChild(acts); upd();
    return f;
  }

  function addFile(p, file) {
    var Att = window.TaloricAttach, kind = Att && Att.classify(file.name, file.type);
    if (kind === 'pdf') return addPdf(p, file);
    if (kind === 'image') return addPhoto(p, file);
    if (kind !== 'text') { say('글자 파일(txt, md, csv …), PDF, 사진만 넣을 수 있어요.', true); return; }
    if (file.size > 1048576) { say('1MB가 넘는 파일은 못 읽어요.', true); return; }
    file.arrayBuffer().then(function (buf) {
      var r = Att.decodeText(new Uint8Array(buf));
      if (r.err) { say(r.err, true); return; }
      return P.addItem(p.id, { kind: 'file', name: Att.cleanName ? Att.cleanName(file.name) : file.name, text: r.text }).then(function () {
        var k = P.piiKinds(r.text); say('"' + file.name + '"을 넣었어요.' + (k.length ? ' 개인정보로 보이는 글이 있어요(' + k.join(', ') + ').' : ''), false);
      });
    }).catch(function (e) { say(e && e.code && /^p_/.test(e.code) ? e.message : P.errText(e), true); });
  }

  // 읽는 동안 단추를 막고 「읽는 중」을 보인다. job: () => Promise
  function reading(name, job) {
    ui.busy = true; say('"' + name + '"을 읽는 중이에요…'); renderView();
    return Promise.resolve().then(job).then(function (m) { ui.busy = false; renderView(); if (m) say(m, false); }, function (e) {
      ui.busy = false; renderView(); say(e && e.code && /^p_/.test(e.code) ? e.message : e && e.userMsg ? e.userMsg : P.errText(e), true);
    });
  }
  function userErr(m) { return Object.assign(new Error(m), { userMsg: m }); }

  // PDF: 이 브라우저에서 쪽별 글을 뽑아(js/pdfread.js) 쪽 표시를 붙인 글만 저장한다. PDF 파일은 서버로 가지 않는다.
  function addPdf(p, file) {
    var PDF = window.TaloricPdf, Att = window.TaloricAttach, name = Att.cleanName ? Att.cleanName(file.name) : file.name;
    if (!PDF || !PDF.load) { say('PDF 읽기 도구가 아직 없어요.', true); return; }
    return reading(file.name, function () {
      return PDF.load(file, name).catch(function (e) { throw userErr(e && e.message ? String(e.message) : '이 PDF는 열 수 없어요'); }).then(function (doc) {
        try { if (doc.pdf && doc.pdf.destroy) doc.pdf.destroy(); } catch (e) { /* 정리 실패는 무시 */ }
        var r = P.pdfText(doc.raw, doc.total);
        if (!r.text.trim()) throw userErr('PDF에서 읽은 글이 없어요.');
        return P.addItem(p.id, { kind: 'pdf', name: name, text: r.text }).then(function () {
          var k = P.piiKinds(r.text);
          return (r.cut ? '"' + file.name + '"은 앞 ' + r.pages + '쪽만 넣었어요(전체 ' + r.total + '쪽).' : '"' + file.name + '"을 넣었어요.') + (k.length ? ' 개인정보로 보이는 글이 있어요(' + k.join(', ') + ').' : '');
        });
      });
    });
  }

  // 사진: 입력창 사진과 같이 줄여서(js/attach.js) 사진 읽기(js/photoread.js)로 글로 옮기고, 그 글만 저장한다. 사진 자체는 저장하지 않는다.
  var PHOTO_PROMPT = /*i18n-skip*/'이 사진을 나중에 질문의 자료로 쓰려고 해요. 사진 속 글은 빠짐없이 그대로 옮기고, 표는 줄과 칸을 살려 옮기고, 글이 아닌 부분(그림, 도표, 사람, 물건, 장면)은 무엇이 보이는지 자세히 적어 주세요.';
  function addPhoto(p, file) {
    var Att = window.TaloricAttach, AG = window.TaloricAgent, name = Att.cleanName ? Att.cleanName(file.name) : file.name;
    if (!Att.readImage || !AG || !AG.readPhotos) { say('사진 읽기 도구가 아직 없어요.', true); return; }
    if (p.items.length >= P.LIMITS.items) { say('한 프로젝트의 자료는 ' + P.LIMITS.items + '개까지예요.', true); return; }
    if (!P.fits(p.items, 'x'.repeat(200)).ok) { say('남은 글자가 거의 없어서 사진 글을 넣을 수 없어요.', true); return; }
    return reading(file.name, function () {
      return Att.readImage(file, name).catch(function (e) { throw userErr(e && e.message ? String(e.message) : '이 사진은 열 수 없어요'); }).then(function (it) {
        return AG.readPhotos([it], PHOTO_PROMPT).then(function () {
          if (it.readErr || !String(it.read || '').trim()) throw userErr(it.readErr || '사진에서 읽은 내용이 없어요');
          var f = P.fits(p.items, ''), text = String(it.read).slice(0, Math.min(P.LIMITS.photoChars, f.room));
          return P.addItem(p.id, { kind: 'photo', name: name, text: text }).then(function () {
            var k = P.piiKinds(text);
            return '"' + file.name + '"을 읽어서 글로 넣었어요. 사진 자체는 저장하지 않아요.' + (k.length ? ' 개인정보로 보이는 글이 있어요(' + k.join(', ') + ').' : '');
          });
        });
      });
    });
  }

  function download(p) {
    try {
      var blob = new Blob([P.exportText(p)], { type: 'text/markdown;charset=utf-8' }), a = document.createElement('a');
      a.href = URL.createObjectURL(blob); a.download = (P.clean(p.name, 40).replace(/[\\/:*?"<>|]+/g, '_') || 'project') + '.md';
      document.body.appendChild(a); a.click(); a.remove(); setTimeout(function () { URL.revokeObjectURL(a.href); }, 2000);
    } catch (e) { say('내려받지 못했어요.', true); }
  }

  // =========================== 새 프로젝트 / 편집 창 ===========================
  var modal = null, lastFocus = null;
  function closeEditor() { if (!modal) return; modal.remove(); modal = null; document.removeEventListener('keydown', trap, true); if (lastFocus && document.contains(lastFocus)) lastFocus.focus({ preventScroll: true }); }
  function trap(e) {
    if (!modal) return;
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeEditor(); return; }
    if (e.key !== 'Tab') return;
    var f = Array.prototype.filter.call(modal.querySelectorAll('button, input, textarea'), function (x) { return !x.disabled && x.getClientRects().length; });
    if (!f.length) return;
    var first = f[0], last = f[f.length - 1], cur = document.activeElement;
    if (e.shiftKey && cur === first) { e.preventDefault(); last.focus(); } else if (!e.shiftKey && cur === last) { e.preventDefault(); first.focus(); }
  }
  function openEditor(p, focus) {
    if (!on() || modal) return;
    lastFocus = document.activeElement;
    var color = p ? p.color : P.COLORS[0];
    modal = el('div', 'pj-modal');
    var dlg = el('div', 'pj-dlg'); dlg.setAttribute('role', 'dialog'); dlg.setAttribute('aria-modal', 'true'); dlg.setAttribute('aria-label', p ? '프로젝트 편집' : '새 프로젝트');
    dlg.appendChild(el('h2', null, p ? '프로젝트 편집' : '새 프로젝트'));
    var l1 = el('label', null, '이름'); l1.setAttribute('for', 'pjName'); dlg.appendChild(l1);
    var name = el('input', 'mem-input'); name.id = 'pjName'; name.type = 'text'; name.maxLength = P.LIMITS.name; name.value = p ? p.name : ''; name.placeholder = '예: 영어 공부'; dlg.appendChild(name);
    dlg.appendChild(el('label', null, '색'));
    var sw = el('div', 'pj-sw'); sw.setAttribute('role', 'radiogroup'); sw.setAttribute('aria-label', '프로젝트 색');
    var swb = P.COLORS.map(function (c) {
      var b = el('button', 'pj-swb'); b.type = 'button'; b.style.background = c; b.setAttribute('role', 'radio'); b.setAttribute('aria-label', c); b.setAttribute('aria-checked', String(c === color));
      b.addEventListener('click', function () { color = c; swb.forEach(function (x) { x.setAttribute('aria-checked', String(x === b)); }); }); sw.appendChild(b); return b;
    });
    dlg.appendChild(sw);
    var l2 = el('label', null, '지침 (선택, ' + num(P.LIMITS.instructions) + '자까지)'); l2.setAttribute('for', 'pjIns'); dlg.appendChild(l2);
    var ins = el('textarea', 'mem-input'); ins.id = 'pjIns'; ins.rows = 6; ins.maxLength = P.LIMITS.instructions; ins.value = p ? p.instructions : ''; ins.placeholder = '예: 토익 시험 대비 선생님처럼 답해요. 설명은 쉬운 한국어로.'; dlg.appendChild(ins);
    var cnt = el('p', 'pj-sub'); dlg.appendChild(cnt);
    var warn = el('p', 'pj-sub bad'); dlg.appendChild(warn);
    function upd() { cnt.textContent = num(ins.value.length) + ' / ' + num(P.LIMITS.instructions) + '자'; var k = P.piiKinds(ins.value); warn.textContent = k.length ? '개인정보로 보이는 글이 있어요(' + k.join(', ') + ').' : ''; warn.hidden = !k.length; }
    ins.addEventListener('input', upd); upd();
    if (!p) dlg.appendChild(el('p', 'pj-sub', '자료는 만든 뒤에 올려요'));
    var err = el('p', 'pj-sub bad'); err.setAttribute('role', 'alert'); err.hidden = true; dlg.appendChild(err);
    var acts = el('div', 'pj-acts end'), go = btn(p ? '저장' : '만들기', 'btn pri', function () {
      go.disabled = true; err.hidden = true;
      var done = p ? P.update(p.id, { name: name.value, instructions: ins.value, color: color }).then(function () { return p.id; }) : P.create({ name: name.value, instructions: ins.value, color: color });
      done.then(function (id) { closeEditor(); if (!p) showPage(id); else { renderView(); sync(); } }, function (e) { err.textContent = e && e.code && /^p_/.test(e.code) ? e.message : P.errText(e); err.hidden = false; go.disabled = false; });
    });
    acts.appendChild(btn('취소', 'btn', closeEditor)); acts.appendChild(go); dlg.appendChild(acts);
    modal.appendChild(dlg);
    modal.addEventListener('mousedown', function (e) { if (e.target === modal) closeEditor(); });
    document.body.appendChild(modal); document.addEventListener('keydown', trap, true);
    (focus === 'ins' ? ins : name).focus();
  }

  // =========================== 설정의 "프로젝트" 탭 ===========================
  var box = null, sw, note, wipeBtn, smsg;
  function drawSettings() {
    if (!box) return;
    var e = P.enabled();
    sw.setAttribute('aria-checked', String(e));
    note.textContent = e ? '켜져 있어요. 왼쪽 메뉴에 「프로젝트」가 보여요. 지침과 자료는 내 계정에만 저장돼요.' : '꺼져 있어요.';
    wipeBtn.hidden = !e;
    wipeBtn.textContent = ui.wipe ? '정말 모두 지울까요? 한 번 더 누르세요' : '내 프로젝트 모두 지우기';
    wipeBtn.classList.toggle('confirm', ui.wipe);
  }
  function build() {
    box = S.addSection('프로젝트');
    box.appendChild(el('p', null, '지침과 자료(메모, 글자 파일, PDF, 사진)를 한 곳에 모아 두면, 그 프로젝트 안의 질문은 항상 그 내용을 알고 답해요. 프로젝트는 개수 제한 없이 만들 수 있어요. 한 프로젝트에 자료 ' + P.LIMITS.items + '개, 메모·글자 파일·사진 글은 합쳐서 ' + num(P.LIMITS.chars) + '자, PDF는 하나에 ' + num(P.LIMITS.pdfChars) + '자까지예요. 기본은 꺼짐이에요.'));
    var row = el('div', 'row'), t = el('div', 't');
    t.appendChild(el('b', null, '프로젝트 쓰기')); note = el('span'); t.appendChild(note);
    sw = el('button', 'sw'); sw.type = 'button'; sw.setAttribute('role', 'switch'); sw.setAttribute('aria-label', '프로젝트 쓰기');
    sw.addEventListener('click', function () {
      var want = !P.enabled(); sw.disabled = true; smsg.textContent = '';
      P.setEnabled(want).then(function () { return want ? P.load() : null; }).catch(function (e) { smsg.textContent = P.errText(e); smsg.classList.add('bad'); }).then(function () { sw.disabled = false; if (!want) leave(); drawSettings(); renderNav(); });
    });
    row.appendChild(t); row.appendChild(sw); box.appendChild(row);
    box.appendChild(el('p', 'pj-sub', '질문 하나 값이 평소 약 0.7원에서 자료가 가득 차면 약 ' + won(P.perQuestionWon(P.LIMITS.chars + P.LIMITS.pdfMin)) + '원이 돼요.'));
    smsg = el('p', 'wp-msg'); smsg.setAttribute('role', 'status'); box.appendChild(smsg);
    wipeBtn = btn('내 프로젝트 모두 지우기', 'btn danger small', function () {
      if (!ui.wipe) { ui.wipe = true; clearTimeout(ui.tm); ui.tm = setTimeout(function () { ui.wipe = false; drawSettings(); }, 3000); drawSettings(); return; }
      ui.wipe = false; P.removeAll().then(function () { smsg.textContent = '모두 지웠어요.'; smsg.classList.remove('bad'); leave(); }, function (e) { smsg.textContent = P.errText(e); smsg.classList.add('bad'); }).then(function () { drawSettings(); renderNav(); });
    });
    var w = el('div', 'g-wipe'); w.appendChild(wipeBtn); box.appendChild(w);
    drawSettings();
  }
  function teardown() { if (box && S) S.removeSection(box); box = null; }

  // =========================== 로그인 상태 따라가기 ===========================
  var starting = false;
  function start() {
    if (starting || box) return;
    starting = true;
    P.probe().then(function (ok) {
      starting = false;
      if (!ok || box) return;
      if (S) build();
      if (P.enabled()) P.load().catch(function () {});
      renderNav();
    });
  }
  P.onChange(function () {
    drawSettings(); renderNav(); sync();
    if (mode === 'page' && !P.find(pageId)) { showList(); return; }
    if (mode && !on()) { leave(); return; }
    if (mode) { var y = view.scrollTop, a = document.activeElement, k = a && view.contains(a) && a.className ? a.className : ''; if (!modal && !(a && /pj-note-name|pj-ta/.test(k))) { renderView(); view.scrollTop = y; } }
  });
  A.onChange(function (s) { if (s.signedIn) start(); else { leave(); teardown(); P.reset(); renderNav(); } });
  document.addEventListener('taloric:history', function () { renderSide(); if (mode === 'page') { /* 대화 수가 바뀌었을 수 있다 */ var y = view.scrollTop; if (!modal && !ui.note) { renderView(); view.scrollTop = y; } } });
  if (P.signedIn()) start();
  renderNav();

  window.TaloricProjectsUI = { refresh: function () { if (mode === 'page' && !modal) { var y = view.scrollTop; renderView(); view.scrollTop = y; } }, leave: leave, sync: sync, owns: owns, showList: showList, showPage: showPage, mode: function () { return mode; }, pageId: function () { return pageId; } };
})();
