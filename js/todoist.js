/* Todoist 말로 시키기 (TaloricTodoist): "투두이스트 오늘 할 일 보여 줘", "투두이스트에 내일 오후 3시 치과 예약 추가해 줘".
   말의 뜻(보기·추가·아님)과 필터·내용·기한은 하이쿠(Ops.ai)가 뽑는다. 보기는 바로, 추가는 확인 카드의 「추가」를 눌러야만 한다. 완료·지우기·고치기는 없다. 서버: worker/knowledge/todoistconn.js. */
(function (root) {
  'use strict';
  var Ops = root.TaloricOps;
  if (!Ops) return;
  var TD = /투두\s*이스트|todoist/i, PRI = ['', '가장 높음', '높음', '보통 높음', '보통'];
  function classify(q) { q = String(q || ''); return !q.trim() || q.length > 600 || !TD.test(q) ? null : { kind: 'ask' }; }
  function prompt(q) {
    return '사용자가 Todoist 에 시키려는 일을 읽고 JSON 한 줄로만 답하세요(설명·코드 울타리 금지): {"intent":"list 또는 analyze 또는 add 또는 none","filter":"","content":"","due":"","priority":4}\n'
      + '- list: 할 일을 보여 달라는 말. filter 는 Todoist 필터 영문(오늘 today, 오늘과 밀린 것 today | overdue, 내일 tomorrow, 밀린 것 overdue, 이번 주 7 days, 가장 중요한 것 p1, 말이 없으면 today | overdue).\n'
      + /*i18n-skip*/'- analyze: 내 할 일을 분석·정리하거나 우선순위를 매기거나 무엇부터 할지 묻는 말(filter 는 list 와 같은 규칙, 기간 말이 없으면 today | overdue).\n'
      + '- add: 새 할 일을 넣어 달라는 말. content 는 할 일 내용(사용자가 쓴 글자 그대로, 날짜·시간 말은 뺌), due 는 기한을 Todoist 가 읽는 영어 한 줄(예: tomorrow 3pm, next monday, 없으면 빈 글), priority 는 1(가장 중요) ~ 4(보통, 말이 없으면 4).\n'
      + '- none: 그 밖의 말(질문, 설명, 사용법, 완료·삭제·수정 부탁).\n말은 한국어나 영어, 어떤 어순이어도 돼요.\n말: ' + String(q).slice(0, 600);
  }
  function flow(q, c, item, signal) {
    return Ops.ai(prompt(q), signal).then(function (t) {
      var o = Ops.jsonOf(t); if (!o || (o.intent !== 'list' && o.intent !== 'add' && o.intent !== 'analyze')) return null;
      if (!item) return { lead: 'Todoist를 연결해 주세요.', action: 'connect:todoist' };
      var P = Ops.post;
      var bad = function (r, j) { return r.s === 429 ? { lead: Ops.LINE.limit } : { lead: j.error === 'unlinked' ? 'Todoist 연결이 풀려 있어요. 연결 페이지에서 다시 연결해 주세요.' : Ops.lineFor(j.error) }; };
      if (o.intent === 'list' || o.intent === 'analyze') return P('todoistread', { filter: String(o.filter || (o.intent === 'analyze' ? 'today | overdue' : '')).slice(0, 100) }, signal).then(function (r) {
        var j = r.j || {}; if (r.s === 400) return { lead: '찾는 조건을 알아보지 못했어요. 다시 말해 주세요.' };
        if (r.s !== 200 || j.error) return bad(r, j);
        if (!j.items.length) return { lead: '해당하는 할 일이 없어요.' };
        var card = { svc: 'todoist', type: 'tdlist', items: j.items };
        if (o.intent === 'analyze') return Ops.askAbout(/*i18n-skip*/'Todoist 할 일', j.items.map(function (x, i) { return (i + 1) + '. ' + x.content + [x.due ? /*i18n-skip*/' [기한 ' + x.due + ']' : '', x.project ? ' [' + x.project + ']' : '', x.priority < 4 ? ' [p' + x.priority + ']' : ''].join(''); }).join('\n'), q, signal, card);
        return { lead: '할 일 ' + j.items.length + '개예요.', card: card };
      });
      var content = String(o.content == null ? '' : o.content).trim();
      if (!content) return { lead: '추가할 할 일 내용을 말해 주세요.' };
      return P('todoistplan', { content: content, due: String(o.due || ''), priority: Number(o.priority) || 4 }, signal).then(function (r) {
        var j = r.j || {};
        if (r.s === 429) return { lead: Ops.LINE.limit };
        if (j.status === 'blocked') return { lead: '할 수 없어요. ' + j.why };
        if (j.status === 'plan') return { lead: '추가할 할 일이에요.', card: { svc: 'todoist', type: 'tdplan', plan_id: j.plan_id, hash: j.hash, content: j.content, due: j.due, priority: j.priority } };
        return bad(r, j);
      });
    }, function (e) { if (e && (e.name === 'AbortError' || e.message === 'stop')) throw e; return null; });
  }
  function build(spec, O) {
    var card = O.el('div', 'calc-card gh-card'), body = O.el('div', 'cc-sec');
    function out(text, bad) { body.appendChild(O.el('p', 'gh-out' + (bad ? ' bad' : ''), text)); }
    if (spec.type === 'tdlist') {
      O.head(card, 'Todoist', '할 일');
      var ul = O.el('ul', 'hf-list');
      spec.items.forEach(function (x) { var li = O.el('li', null, x.content), m = [x.due, x.project, x.priority < 4 ? 'p' + x.priority : ''].filter(Boolean).join(' · '); if (m) li.appendChild(O.el('span', 'hf-meta', ' ' + m)); ul.appendChild(li); });
      body.appendChild(ul); card.appendChild(body); return { el: card, focus: null };
    }
    if (spec.type !== 'tdplan') return null;
    O.head(card, 'Todoist', '할 일 추가');
    body.appendChild(O.dl([['할 일', spec.content], ['기한', spec.due], ['중요도', spec.priority < 4 ? PRI[spec.priority] : '']]));
    var btns = O.el('div', 'gh-btns'), go = O.mkBtn('추가', 'pri'), no = O.mkBtn('취소'); btns.appendChild(go); btns.appendChild(no); body.appendChild(btns);
    no.addEventListener('click', function () { btns.remove(); out('취소했어요.'); });
    go.addEventListener('click', function () {
      go.disabled = no.disabled = true; go.textContent = '추가하는 중…';
      O.post('todoistrun', { plan_id: spec.plan_id, hash: spec.hash }).then(function (r) {
        btns.remove();
        if (r.s !== 200 || !r.j.ok) return out(O.errText(r.j && r.j.error, r.j), true);
        out('Todoist에 추가했어요.' + (r.j.due ? ' (' + r.j.due + ')' : ''));
        O.record('todoist.add', '할 일을 추가했어요: ' + spec.content.slice(0, 60), { due: spec.due || '' });
      }, function (e) { btns.remove(); out(O.errText(e && e.code), true); });
    });
    card.appendChild(body); return { el: card, focus: no };
  }
  Ops.register({ id: 'todoist', name: 'Todoist', classify: classify, noConn: function () { return true; }, flow: flow, build: build });
  var api = { classify: classify, flow: flow, prompt: prompt };
  root.TaloricTodoist = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
