/* "내 기억" 화면 (TaloricMemoryUI): 켜고 끄기, 목록 보기, 고치기, 고정, 지우기, 직접 추가, 내려받기, 전체 지우기, 그리고 새로 기억했을 때 알림.
   화면에 넣는 글은 전부 textContent 로만 넣는다. 기억은 로그인한 사용자만 쓸 수 있고, 기본값은 꺼짐이다. */
(function () {
  'use strict';
  var M = window.TaloricMemory, App = window.TaloricApp;
  var $ = function (id) { return document.getElementById(id); };
  var btn = $('memBtn'), panel = $('memPanel'), toast = $('memToast');
  if (!M || !btn || !panel) return;

  var KIND = { preference: '선호', fact: '사실', goal: '목표' };
  var busy = false, msg = '', editing = '', confirmAll = false, confirmTimer = null, toastTimer = null;

  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function button(label, cls, fn, aria) { var b = el('button', cls || 'fp-btn', label); b.type = 'button'; if (aria) b.setAttribute('aria-label', aria); b.onclick = fn; return b; }
  function say(t) { msg = t || ''; draw(); }
  function fail(e) { busy = false; say(e && e.message ? e.message : '실패했어요. 조금 뒤에 다시 해 주세요.'); }
  function run(p) { busy = true; msg = ''; draw(); return p.then(function (x) { busy = false; draw(); return x; }, fail); }

  function row(item) {
    var r = el('div', 'fp-row mem-row');
    if (editing === item.id) {
      var inp = el('input', 'mem-input'); inp.type = 'text'; inp.maxLength = 120; inp.value = item.text; inp.setAttribute('aria-label', '기억 고치기');
      var save = function () { var t = inp.value.trim(); if (!t || t === item.text) { editing = ''; draw(); return; } editing = ''; run(M.update(item.id, { text: t })); };
      inp.addEventListener('keydown', function (e) { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); save(); } if (e.key === 'Escape') { editing = ''; draw(); } });
      r.appendChild(inp);
      r.appendChild(button('저장', 'fp-btn small pri', save));
      r.appendChild(button('취소', 'fp-btn small', function () { editing = ''; draw(); }));
      setTimeout(function () { inp.focus(); }, 0);
      return r;
    }
    r.appendChild(el('span', 'fp-path mem-text', item.text));
    var meta = [KIND[item.kind] || '사실'];
    if (item.edited) meta.push('내가 고침'); else if (item.source === 'auto') meta.push('자동');
    r.appendChild(el('span', 'fp-meta', meta.join(' · ')));
    var pin = button(item.pinned ? '📌' : '📍', 'fp-btn small mem-pin' + (item.pinned ? ' on' : ''), function () { run(M.update(item.id, { pinned: !item.pinned })); }, item.pinned ? '고정 풀기' : '항상 쓰도록 고정');
    pin.title = item.pinned ? '고정됨: 모든 질문에 붙어요' : '고정하면 모든 질문에 붙어요(3개까지)';
    pin.setAttribute('aria-pressed', String(!!item.pinned));
    r.appendChild(pin);
    r.appendChild(button('고치기', 'fp-btn small', function () { editing = item.id; draw(); }));
    r.appendChild(button('지우기', 'fp-btn small', function () { run(M.remove(item.id)); }));
    return r;
  }

  function download() {
    var items = M.state().items.map(function (x) { return { text: x.text, kind: x.kind, pinned: x.pinned }; });
    var url = URL.createObjectURL(new Blob([JSON.stringify({ memories: items }, null, 2)], { type: 'application/json' }));
    var a = document.createElement('a'); a.href = url; a.download = 'taloric-memory.json';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  }

  function draw() {
    panel.textContent = '';
    var st = M.state(), head = el('div', 'fp-head');
    head.appendChild(el('b', null, '🧠 내 기억'));
    var x = el('button', 'fp-x', '×'); x.type = 'button'; x.setAttribute('aria-label', '닫기'); x.onclick = close;
    head.appendChild(x);
    panel.appendChild(head);

    if (!M.available()) { panel.appendChild(el('p', 'fp-note', '기억 서버가 아직 연결되지 않았어요.')); return; }
    if (!M.signedIn()) { panel.appendChild(el('p', 'fp-note', '기억은 로그인한 계정에만 저장돼요. 설정에서 Google로 로그인하면 쓸 수 있어요.')); return; }

    var tg = el('label', 'mem-toggle');
    var cb = el('input'); cb.type = 'checkbox'; cb.checked = !!st.enabled; cb.disabled = busy;
    cb.onchange = function () { run(M.setEnabled(cb.checked).then(function () { return M.load(); })); };
    tg.appendChild(cb); tg.appendChild(el('span', null, ' 대화에서 나에 대해 기억하기'));
    panel.appendChild(tg);
    panel.appendChild(el('p', 'fp-note', st.enabled
      ? '켜져 있어요. 대화가 끝나면 오래 쓸 사실만 한 줄로 저장하고, 저장할 때마다 알려 드려요. 대화 내용 자체는 서버에 남기지 않아요.'
      : '꺼져 있어요. 켜기 전에는 아무것도 저장하거나 쓰지 않아요. 켜도 내 계정에만 저장되고 다른 사람에게 보이지 않아요.'));
    panel.appendChild(el('p', 'fp-note', '건강, 정치, 종교, 연락처, 비밀번호, 정확한 위치, 실명 같은 건 저장하지 않아요. 여기서 직접 고치거나 지울 수 있고, 내가 고친 항목은 AI가 바꾸지 않아요.'));
    if (msg) panel.appendChild(el('p', 'fp-err', msg));

    panel.appendChild(el('div', 'fp-h', '저장된 기억 ' + st.items.length + '/' + st.max));
    if (!st.loaded) panel.appendChild(el('p', 'fp-note', '불러오는 중이에요…'));
    else if (!st.items.length) panel.appendChild(el('p', 'fp-note', '아직 저장된 기억이 없어요.'));
    st.items.forEach(function (it) { panel.appendChild(row(it)); });

    var add = el('div', 'fp-row mem-add');
    var ni = el('input', 'mem-input'); ni.type = 'text'; ni.maxLength = 120; ni.placeholder = '직접 추가: 예) 파이썬을 배우는 중이에요'; ni.setAttribute('aria-label', '기억 직접 추가');
    var go = function () { var t = ni.value.trim(); if (t) run(M.add(t)); };
    ni.addEventListener('keydown', function (e) { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); go(); } });
    add.appendChild(ni);
    var ab = button('추가', 'fp-btn small pri', go); ab.disabled = busy || st.items.length >= st.max;
    add.appendChild(ab);
    panel.appendChild(add);

    var acts = el('div', 'fp-acts');
    var dl = button('내려받기', 'fp-btn small', download); dl.disabled = !st.items.length;
    acts.appendChild(dl);
    var all = button(confirmAll ? '정말 모두 지울까요? 한 번 더 누르세요' : '전체 지우기', 'fp-btn small' + (confirmAll ? ' pri' : ''), function () {
      if (!confirmAll) { confirmAll = true; clearTimeout(confirmTimer); confirmTimer = setTimeout(function () { confirmAll = false; draw(); }, 3000); draw(); return; }
      confirmAll = false; run(M.removeAll());
    });
    all.disabled = !st.items.length;
    acts.appendChild(all);
    panel.appendChild(acts);
  }

  function open() {
    if (App && App.closeMenu) App.closeMenu();
    panel.hidden = false; msg = ''; editing = ''; confirmAll = false;
    draw();
    if (M.available() && M.signedIn()) M.load().then(draw, fail);
  }
  function close() { panel.hidden = true; confirmAll = false; }
  btn.addEventListener('click', function (e) { e.stopPropagation(); if (panel.hidden) open(); else close(); });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !panel.hidden) { close(); (btn.offsetParent ? btn : $('settingsBtn')).focus(); } });
  if (window.TaloricAuth) TaloricAuth.onChange(function () { if (!panel.hidden) { draw(); if (M.signedIn()) M.load().then(draw, fail); } else if (M.signedIn()) M.load().catch(function () {}); });
  // 이미 로그인된 채로 열렸으면 켜짐 여부를 한 번 서버에서 확인한다(힌트가 틀렸을 때를 바로잡는다)
  setTimeout(function () { if (M.available() && M.signedIn()) M.load().catch(function () {}); }, 1500);

  // 새로 기억했을 때 알림: "기억했어요: … (취소)"
  function saved(r) {
    if (!toast || !r) return;
    var items = (r.saved || []).concat(r.updated || []);
    if (!items.length) return;
    toast.textContent = '';
    toast.appendChild(el('span', 'mem-toast-text', '🧠 기억했어요: ' + items.map(function (x) { return x.text; }).join(' / ')));
    var undo = button('취소', 'fp-btn small', function () {
      var created = (r.saved || []);
      Promise.all(created.map(function (x) { return M.remove(x.id); })).then(function () { toast.hidden = true; if (!panel.hidden) draw(); }, function () { toast.hidden = true; });
    });
    if (!(r.saved || []).length) undo.hidden = true;   // 바뀐 항목은 되돌리지 않고 "내 기억"에서 고친다
    toast.appendChild(undo);
    var xb = button('×', 'fp-x', function () { toast.hidden = true; }, '닫기');
    toast.appendChild(xb);
    toast.hidden = false;
    clearTimeout(toastTimer); toastTimer = setTimeout(function () { toast.hidden = true; }, 12000);
    if (!panel.hidden) draw();
  }

  window.TaloricMemoryUI = { saved: saved, open: open, close: close };
})();
