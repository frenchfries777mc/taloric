/* Discord 말로 시키기 (TaloricDiscord): "디스코드로 방금 답 보내 줘", "디스코드에 「오늘 8시에 모여요」 보내 줘", "이 링크 디스코드로 보내 줘 https://…/#/s/…".
   js/ops.js 에 서비스로 등록해서 같은 틀을 쓴다. 연결한 웹훅(채널 하나)으로 글 한 개를 보낸다. 보내기 전에 어디로 무엇이 가는지 보여 주는 확인 카드를 누르기 전에는 보내지 않는다.
   보낼 수 있는 것은 대화에 적은 글(「」나 코드 블록), 대화 공유 링크, 방금 AI 답이다. 읽기·지우기는 없다. 웹훅 주소는 서버에만 있다. 서버: worker/knowledge/discordconn.js. */
(function (root) {
  'use strict';
  var Ops = root.TaloricOps;
  if (!Ops) return;
  var DC = /디스코드|discord/i;
  var INFO = /왜\s|어떻게|가능해|돼\?|되나요|할\s*수\s*있/, INFO_STRONG = /방법|는\s*법|뭐야|무엇|설명|차이|이란|뭔가요|가격|요금|웹훅\s*(?:만들|주소)/;
  var IMP = /(?:줘|주세요|줄래|해\s*봐|해봐|해라|부탁|해요|보내|전달|공유|올려)\s*[.!]?$/;
  var QUOTE = /[「"“]([^」"”]{1,2000})[」"”]/, FENCE = /```[^\n]*\n([\s\S]*?)```/, SHARE = /https:\/\/[^\s「」"“”]*#\/s\/[A-Za-z0-9_-]{22}/g;

  function classify(q) {
    q = String(q || '');
    if (!q.trim() || q.length > 4000 || !DC.test(q)) return null;
    var head = q.replace(FENCE, ' ').replace(new RegExp(QUOTE.source, 'g'), ' ');
    if (INFO_STRONG.test(head) || (INFO.test(head) && !IMP.test(head.replace(INFO, '').trim()))) return null;
    if (!/보내|전달|공유|올려|쏴|알려\s*줘|남겨/.test(head)) return null;
    var f = FENCE.exec(q), m = QUOTE.exec(q), links = q.match(SHARE) || [];
    if (f) return { kind: 'text', text: f[1].replace(/\n$/, '') };
    if (m) return { kind: 'text', text: m[1] };
    if (links.length) return { kind: 'text', text: links.slice(0, 3).join('\n') };
    if (/방금|바로\s*위|위의?|이\s*(?:답|답변|내용|글)|그\s*(?:답|답변|내용|글)|마지막|지금\s*(?:답|내용)/.test(head)) return { kind: 'last' };
    return { kind: 'text', text: '' };
  }
  function lastBot(messages) {
    var arr = Array.isArray(messages) ? messages : [];
    for (var i = arr.length - 2; i >= 0 && i >= arr.length - 12; i--) { var m = arr[i]; if (m && m.role === 'bot' && m.text && !m.co) return String(m.text).trim(); }
    return '';
  }

  function flow(q, c, item, signal, messages) {
    var text = c.kind === 'last' ? lastBot(messages) : c.text;
    if (!text) return Promise.resolve({ lead: c.kind === 'last' ? '보낼 AI 답이 아직 없어요.' : '보낼 글을 「」 안에 적어 주세요. 대화 공유 링크를 붙여도 돼요.' });
    return Ops.post('discordplan', { text: text }, signal).then(function (r) {
      var j = r.j || {};
      if (r.s === 429) return { lead: Ops.LINE.limit };
      if (j.status === 'blocked') return { lead: '할 수 없어요. ' + j.why };
      if (j.status === 'plan') return { lead: '보낼 글이에요.', card: { svc: 'discord', type: 'dcplan', plan_id: j.plan_id, hash: j.hash, to: j.to, text: j.text } };
      return { lead: Ops.lineFor(j.error === 'unlinked' ? 'fail' : j.error) };
    });
  }

  function build(spec, O) {
    if (spec.type !== 'dcplan') return null;
    var card = O.el('div', 'calc-card gh-card'), body = O.el('div', 'cc-sec');
    function out(text, bad) { var p = O.el('p', 'gh-out' + (bad ? ' bad' : ''), text); body.appendChild(p); return p; }
    O.head(card, 'Discord', '글 보내기');
    body.appendChild(O.dl([['보낼 곳', spec.to], ['글자 수', spec.text.length + '자']]));
    body.appendChild(O.el('pre', 'gh-prompt', spec.text.length > 600 ? spec.text.slice(0, 600) + '\n…' : spec.text));
    var btns = O.el('div', 'gh-btns'), go = O.mkBtn('보내기', 'pri'), no = O.mkBtn('취소'); btns.appendChild(go); btns.appendChild(no); body.appendChild(btns);
    no.addEventListener('click', function () { btns.remove(); out('취소했어요.'); });
    go.addEventListener('click', function () {
      go.disabled = no.disabled = true; go.textContent = '보내는 중…';
      O.post('discordrun', { plan_id: spec.plan_id, hash: spec.hash }).then(function (r) {
        btns.remove();
        if (r.s !== 200 || !r.j.ok) return out(O.errText(r.j && r.j.error, r.j), true);
        out(spec.to + '에 보냈어요.');
        O.record('discord.send', spec.to + ' 에 글을 보냈어요', { to: spec.to, size: spec.text.length });
      }, function (e) { btns.remove(); out(O.errText(e && e.code), true); });
    });
    card.appendChild(body); return { el: card, focus: no };
  }

  Ops.register({ id: 'discord', name: 'Discord', classify: classify, flow: flow, build: build });
  var api = { classify: classify };
  root.TaloricDiscord = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
