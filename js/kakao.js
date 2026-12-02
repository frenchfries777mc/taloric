/* 카카오톡 말로 시키기 (TaloricKakao): "카카오톡으로 방금 답 보내 줘", "카톡 나에게 「오늘 8시 모임」 보내 줘".
   내 카카오톡 「나와의 채팅」으로만 보낸다(친구에게는 못 보낸다). 말의 뜻과 보낼 글은 하이쿠(Ops.ai)가 뽑고(「」·코드 블록 안의 글은 그대로), 어디로 무엇이 가는지 보여 주는 확인 카드의 「보내기」를 눌러야만 보낸다. 200자까지, 하루 20번까지. 서버: worker/knowledge/kakaoconn.js. */
(function (root) {
  'use strict';
  var Ops = root.TaloricOps;
  if (!Ops) return;
  var KK = /카카오\s*톡|카톡|kakao\s*talk/i, QUOTE = /[「“]([^」”]{1,400})[」”]/, FENCE = /```[^\n]*\n([\s\S]*?)```/;
  function classify(q) { q = String(q || ''); return !q.trim() || q.length > 2000 || !KK.test(q) ? null : { kind: 'ask' }; }
  function quoted(q) { var f = FENCE.exec(q); if (f) return f[1].replace(/\n$/, ''); var m = QUOTE.exec(q); return m ? m[1] : ''; }
  function prompt(q, hasText, messages) {
    var arr = Array.isArray(messages) ? messages.slice(0, -1).filter(function (m) { return m && m.text && !m.co; }).slice(-2) : [], ctx = arr.map(function (m) { return (m.role === 'bot' ? 'Taloric: ' : '사용자: ') + String(m.text).replace(/\s+/g, ' ').slice(0, 600); }).join('\n');
    var body = hasText ? q.replace(FENCE, ' [내용] ').replace(QUOTE, ' [내용] ') : q;
    return '사용자가 카카오톡 「나와의 채팅」에 시키려는 일을 읽고 JSON 한 줄로만 답하세요(설명·코드 울타리 금지): {"intent":"send 또는 none","text":""}\n'
      + '- send: 글을 내 카카오톡으로 보내 달라는 말. none: 그 밖의 말(질문, 설명, 사용법, 친구에게 보내기, 메시지 읽기).\n'
      + '- text: 보낼 글(200자 이하). 사용자가 글을 직접 줬으면 그대로. ' + (hasText ? '이번 말의 내용은 [내용] 이라고 가려져 있으니 text 는 빈 글로 두세요. ' : '') + '「방금 답」처럼 앞 대화를 가리키면 그 글을 200자 안으로 줄여서 쓰세요. 보낼 글이 정해지지 않았으면 빈 글.\n'
      + (ctx ? '- 마지막 말만 시키는 일이에요. 앞 대화는 「방금 답」 같은 말이 가리키는 글을 찾을 때만 참고하세요.\n\n앞 대화:\n' + ctx + '\n' : '\n') + '말: ' + body.slice(0, 1500);
  }
  function flow(q, c, item, signal, messages) {
    var fixed = quoted(q);
    return Ops.ai(prompt(q, !!fixed, messages), signal).then(function (t) {
      var o = Ops.jsonOf(t); if (!o || o.intent !== 'send') return null;
      if (!item) return { lead: '카카오톡을 연결해 주세요.', action: 'connect:kakao' };
      var text = (fixed || String(o.text == null ? '' : o.text)).trim();
      if (!text) return { lead: '보낼 글을 말해 주세요.' };
      return Ops.post('kakaoplan', { text: text }, signal).then(function (r) {
        var j = r.j || {};
        if (r.s === 429) return { lead: Ops.LINE.limit };
        if (j.status === 'blocked') return { lead: '할 수 없어요. ' + j.why };
        if (j.status === 'plan') return { lead: '내 카카오톡으로 보낼 글이에요.', card: { svc: 'kakao', type: 'kkplan', plan_id: j.plan_id, hash: j.hash, text: j.text } };
        return { lead: j.error === 'unlinked' ? '카카오톡 연결이 풀려 있어요. 연결 페이지에서 다시 연결해 주세요.' : Ops.lineFor(j.error) };
      });
    }, function (e) { if (e && (e.name === 'AbortError' || e.message === 'stop')) throw e; return null; });
  }
  function build(spec, O) {
    if (spec.type !== 'kkplan') return null;
    var card = O.el('div', 'calc-card gh-card'), body = O.el('div', 'cc-sec');
    function out(text, bad) { body.appendChild(O.el('p', 'gh-out' + (bad ? ' bad' : ''), text)); }
    O.head(card, '카카오톡', '나에게 보내기');
    body.appendChild(O.dl([['받는 곳', '내 카카오톡 나와의 채팅']]));
    body.appendChild(O.el('pre', 'gh-prompt', spec.text));
    var btns = O.el('div', 'gh-btns'), go = O.mkBtn('보내기', 'pri'), no = O.mkBtn('취소'); btns.appendChild(go); btns.appendChild(no); body.appendChild(btns);
    no.addEventListener('click', function () { btns.remove(); out('취소했어요.'); });
    go.addEventListener('click', function () {
      go.disabled = no.disabled = true; go.textContent = '보내는 중…';
      O.post('kakaorun', { plan_id: spec.plan_id, hash: spec.hash }).then(function (r) {
        btns.remove();
        if (r.s !== 200 || !r.j.ok) return out(r.j && r.j.error === 'denied' ? '카카오톡 권한이 모자라요. 연결 페이지에서 다시 연결해 주세요.' : O.errText(r.j && r.j.error, r.j), true);
        out('카카오톡으로 보냈어요.');
        O.record('kakao.send', '내 카카오톡으로 글을 보냈어요', { chars: spec.text.length });
      }, function (e) { btns.remove(); out(O.errText(e && e.code), true); });
    });
    card.appendChild(body); return { el: card, focus: no };
  }
  Ops.register({ id: 'kakao', name: '카카오톡', classify: classify, noConn: function () { return true; }, flow: flow, build: build });
  var api = { classify: classify, flow: flow, prompt: prompt };
  root.TaloricKakao = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
