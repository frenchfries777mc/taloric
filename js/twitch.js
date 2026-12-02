/* Twitch 말로 시키기 (TaloricTwitch): "트위치 내가 팔로우한 사람 중에 방송 중인 사람", "who am I following is live on Twitch".
   말의 뜻은 하이쿠(Ops.ai)가 정한다. 읽기만 한다(팔로우·채팅 없음). 방송 제목은 남이 쓴 글이라 AI 에게 주지 않고 카드에 글자 그대로만 보여 준다. 서버: worker/knowledge/twitchconn.js. */
(function (root) {
  'use strict';
  var Ops = root.TaloricOps;
  if (!Ops) return;
  var TW = /트위치|twitch/i;
  function classify(q) { q = String(q || ''); return !q.trim() || q.length > 400 || !TW.test(q) ? null : { kind: 'ask' }; }
  function prompt(q) {
    return '사용자가 Twitch 에 시키려는 일을 읽고 JSON 한 줄로만 답하세요(설명·코드 울타리 금지): {"intent":"live 또는 none"}\n'
      + '- live: 내가 팔로우하는 채널 중 지금 방송 중인 사람을 알려 달라는 말. none: 그 밖의 말(질문, 설명, 사용법, 팔로우·채팅 같은 조작 부탁).\n말은 한국어나 영어, 어떤 어순이어도 돼요.\n말: ' + String(q).slice(0, 400);
  }
  function flow(q, c, item, signal) {
    return Ops.ai(prompt(q), signal).then(function (t) {
      var o = Ops.jsonOf(t); if (!o || o.intent !== 'live') return null;
      if (!item) return { lead: 'Twitch를 연결해 주세요.', action: 'connect:twitch' };
      return Ops.post('twitchlive', {}, signal).then(function (r) {
        var j = r.j || {};
        if (r.s === 429) return { lead: Ops.LINE.limit };
        if (j.error) return { lead: j.error === 'unlinked' ? 'Twitch 연결이 풀려 있어요. 연결 페이지에서 다시 연결해 주세요.' : j.error === 'denied' ? 'Twitch 권한이 모자라요. 연결 페이지에서 다시 연결해 주세요.' : Ops.lineFor(j.error) };
        if (!j.items.length) return { lead: '지금 방송 중인 팔로우 채널이 없어요.' };
        return { lead: '지금 방송 중인 채널이 ' + j.items.length + '개예요.', card: { svc: 'twitch', type: 'twlive', items: j.items } };
      });
    }, function (e) { if (e && (e.name === 'AbortError' || e.message === 'stop')) throw e; return null; });
  }
  function build(spec, O) {
    if (spec.type !== 'twlive') return null;
    var card = O.el('div', 'calc-card gh-card'), body = O.el('div', 'cc-sec'), ul = O.el('ul', 'hf-list');
    O.head(card, 'Twitch', '방송 중인 팔로우 채널');
    spec.items.forEach(function (x) { var li = O.el('li', null, x.name); li.appendChild(O.el('span', 'hf-meta', ' ' + (x.game ? x.game + ' · ' : '') + x.viewers + '명 · ' + x.title)); ul.appendChild(li); });
    body.appendChild(ul); card.appendChild(body); return { el: card, focus: null };
  }
  Ops.register({ id: 'twitch', name: 'Twitch', classify: classify, noConn: function () { return true; }, flow: flow, build: build });
  var api = { classify: classify, flow: flow, prompt: prompt };
  root.TaloricTwitch = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
