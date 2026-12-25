/* "자주 찾는 자료" 설정 항목 (TaloricCustomUI): 로그인한 사용자에게만 보인다. 켜고 끄기 스위치 하나뿐이다(기본 켜짐).
   저장된 자료 목록은 보여 주지 않고, 고치거나 지우는 단추도 없다(js/custommat.js). 화면 글은 전부 textContent 로만 넣는다. */
(function () {
  'use strict';
  var C = window.TaloricCustom, Au = window.TaloricAuth, S = window.TaloricSettings;
  if (!C || !Au || !S || !S.removeSection || !C.available()) return;
  var pane = null, busy = false, msg = '';
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }

  function draw() {
    if (!pane) return;
    while (pane.childNodes.length > 1) pane.removeChild(pane.lastChild);   // 첫 칸은 제목(h4)
    var on = C.state().enabled;
    var row = el('div', 'row'), t = el('div', 't');
    t.appendChild(el('b', null, '자주 찾는 자료 쓰기'));
    t.appendChild(el('span', null, on
      ? '켜져 있어요. 자주 찾아보는 정보를 Taloric이 알아서 모아 두고, 질문하면 그것부터 먼저 찾아봐요.'
      : '꺼져 있어요. 켜면 자주 찾아보는 정보를 Taloric이 알아서 모아 두고, 질문하면 그것부터 먼저 찾아봐요.'));
    var btn = el('button', 'sw'); btn.type = 'button'; btn.setAttribute('role', 'switch'); btn.setAttribute('aria-label', '자주 찾는 자료 쓰기'); btn.setAttribute('aria-checked', String(!!on)); btn.disabled = busy;
    btn.addEventListener('click', function () {
      if (busy) return;
      busy = true; msg = ''; draw();
      C.setEnabled(!on).then(function () { busy = false; draw(); }, function (e) { busy = false; msg = e && e.message ? e.message : '바꾸지 못했어요. 조금 뒤에 다시 해 주세요.'; draw(); });
    });
    row.appendChild(t); row.appendChild(btn); pane.appendChild(row);
    if (msg) { var m = el('p', null, msg); m.setAttribute('role', 'status'); pane.appendChild(m); }
  }

  var seq = 0;
  function check() {
    var st = Au.state();
    if (!st.signedIn) { seq++; if (pane) { S.removeSection(pane); pane = null; } return; }
    if (pane) return;
    pane = S.addSection('자주 찾는 자료', 'memory'); draw();
    var my = ++seq;
    C.load().then(function () { if (my === seq) draw(); }, function () { /* 서버 값을 못 읽으면 이 브라우저의 힌트(기본 켜짐)로 보여 준다 */ });
  }
  Au.onChange(check); check();
  window.TaloricCustomUI = { draw: draw };
})();
