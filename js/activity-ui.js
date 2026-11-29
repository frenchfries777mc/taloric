/* "내 활동" 설정 탭 (TaloricActivityUI): 로그인한 사용자에게만 보인다. 켜고 끄기와 "AI가 보는 내용 미리보기".
   화면에 넣는 글은 전부 textContent 로만 넣는다. 기본값은 꺼짐. */
(function () {
  'use strict';
  var A = window.TaloricActivity, Au = window.TaloricAuth, S = window.TaloricSettings;
  if (!A || !Au || !S || !S.removeSection) return;
  var pane = null, busy = false, msg = '', preview = null;
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }

  function draw() {
    if (!pane) return;
    while (pane.childNodes.length > 1) pane.removeChild(pane.lastChild);   // 첫 칸은 제목(h4)
    var on = A.state().enabled;
    var row = el('div', 'row'), t = el('div', 't'), title = el('b', null, '내 기록으로 답하기 ');
    title.appendChild(el('span', 'badge-exp', '실험'));
    t.appendChild(title);
    t.appendChild(el('span', null, on
      ? '켜져 있어요. "내 기록 보고 다음에 뭐 하면 좋아?", "이번 판 복기해줘"처럼 나에 대한 질문에만, 내 게임·교육 기록 요약과 최근 Stickseum 경기 숫자를 AI가 읽어요.'
      : '꺼져 있어요. 켜면 "내 기록 보고 다음에 뭐 하면 좋아?" 같은 질문에 내 게임·교육 기록 요약을 AI가 읽고 답해요.'));
    var btn = el('button', 'sw'); btn.type = 'button'; btn.setAttribute('role', 'switch'); btn.setAttribute('aria-label', '내 기록으로 답하기'); btn.setAttribute('aria-checked', String(!!on)); btn.disabled = busy;
    btn.addEventListener('click', function () {
      if (busy) return;
      busy = true; msg = ''; preview = null; draw();
      A.setEnabled(!on).then(function () { busy = false; draw(); }, function (e) { busy = false; msg = e && e.message ? e.message : '바꾸지 못했어요. 조금 뒤에 다시 해 주세요.'; draw(); });
    });
    row.appendChild(t); row.appendChild(btn); pane.appendChild(row);

    var info = el('div', 'row'), it = el('div', 't');
    it.appendChild(el('b', null, '이렇게 써요'));
    it.appendChild(el('span', null, 'AI는 게임별 플레이 횟수·시간, 랭크, 도전과제, 코인, 교육 앱 최고 기록 같은 숫자만 봐요. 대화, 친구, 닉네임, 클랜은 보지 않고, 다른 사람 기록도 볼 수 없어요. 요약은 서버에 저장하지 않아요. 끄면 교육 앱에서 올라간 내 진도도 바로 지워져요.'));
    info.appendChild(it); pane.appendChild(info);

    if (on) {
      var pr = el('div', 'row'), pt = el('div', 't');
      pt.appendChild(el('b', null, 'AI가 보는 내용 미리보기'));
      var pb = el('button', 'btn', preview == null ? '미리보기' : '다시 불러오기'); pb.type = 'button'; pb.disabled = busy;
      pb.addEventListener('click', function () {
        if (busy) return;
        busy = true; msg = ''; draw();
        Promise.all([A.fetchSummary(true), A.fetchReview(true)]).then(function (both) { busy = false; var ls = A.lines(both[0]), rl = A.reviewLines(both[1]); if (rl.length) ls = ls.concat(['', '판 복기용 최근 Stickseum 경기:'], rl); preview = ls.length ? ls.join('\n') : '아직 보여 줄 기록이 없어요. 게임이나 교육 앱을 로그인한 채로 하면 쌓여요.'; draw(); }, function () { busy = false; draw(); });
      });
      pr.appendChild(pt); pr.appendChild(pb); pane.appendChild(pr);
      if (preview != null) { var pre = el('pre', null, preview); pre.style.cssText = 'white-space:pre-wrap;overflow:auto;max-height:240px;font-size:12px;margin:0 0 8px;'; pane.appendChild(pre); }
    }
    if (msg) { var m = el('p', null, msg); m.setAttribute('role', 'status'); pane.appendChild(m); }
  }

  var seq = 0;
  function check() {
    var st = Au.state();
    if (!st.signedIn) { seq++; if (pane) { S.removeSection(pane); pane = null; } preview = null; A.forget(); return; }
    if (pane) return;
    pane = S.addSection('내 활동'); draw();
    var my = ++seq;
    A.load().then(function () { if (my === seq) draw(); }, function () { if (my === seq) { msg = '서버에 아직 준비되지 않았을 수 있어요.'; draw(); } });
  }
  Au.onChange(check); check();
  window.TaloricActivityUI = { draw: draw };
})();
