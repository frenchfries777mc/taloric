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

  function rule(q) {   // AI 가 안 될 때만 쓰는 옛 글자 규칙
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
  // Discord 낱말이 있으면 일단 후보로 하고, 정말 보내 달라는 말인지(방금 답인지, 적어 준 글인지)는 하이쿠가 정한다. 따옴표·코드 블록·공유 링크 속 글은 AI 를 거치지 않고 글자 그대로 쓴다.
  function classify(q) { q = String(q || ''); return !q.trim() || q.length > 4000 || !DC.test(q) ? null : { kind: 'ask' }; }
  function fixedText(q) {
    var f = FENCE.exec(q); if (f) return f[1].replace(/\n$/, '');
    var m = QUOTE.exec(q); if (m) return m[1];
    var links = q.match(SHARE) || []; return links.length ? links.slice(0, 3).join('\n') : '';
  }
  function prompt(q, hasText) {
    var body = String(q).replace(FENCE, /*i18n-skip*/' [내용] ').replace(new RegExp(QUOTE.source, 'g'), /*i18n-skip*/' [내용] ').slice(0, 1500);
    return '사용자가 Discord 에 시키려는 일을 읽고 JSON 한 줄로만 답하세요(설명·코드 울타리 금지): {"intent":"last 또는 text 또는 none","text":""}\n'
      + /*i18n-skip*/'- last: 방금 나온 AI 답(앞의 답, 이 내용, 위의 글, 요약한 것 등)을 Discord 로 보내 달라는 말. text: 말에 적힌 글(또는 [내용])을 보내 달라는 말. none: 그 밖의 말(질문, 설명, 사용법, 웹훅 만드는 법, 가격).\n'
      + /*i18n-skip*/'- text 의 글: ' + (hasText ? /*i18n-skip*/'이번 말의 내용은 [내용] 으로 가려져 있으니 text 는 빈 글로 두세요.' : '보내 달라고 한 글만 사용자가 쓴 글자 그대로 쓰세요(보내 달라는 부탁 말투는 빼고). 보낼 글이 말에 없으면 빈 글.') + /*i18n-skip*/'\n말: ' + body;
  }
  function lastBot(messages) {
    var arr = Array.isArray(messages) ? messages : [];
    for (var i = arr.length - 2; i >= 0 && i >= arr.length - 12; i--) { var m = arr[i]; if (m && m.role === 'bot' && m.text && !m.co) return String(m.text).trim(); }
    return '';
  }

  function flow(q, c, item, signal, messages) {
    var fixed = fixedText(String(q || ''));
    return Ops.ai(prompt(q, !!fixed), signal).then(function (t) {
      var o = Ops.jsonOf(t);
      if (!o) return rule(q);   // AI 가 거절하거나 깨진 글을 줬다: 옛 규칙으로
      if (o.intent === 'last') return { kind: 'last' };
      if (o.intent === 'text') return { kind: 'text', text: fixed || String(o.text == null ? '' : o.text).trim() };
      return null;   // 사용법·가격 같은 질문은 평소 채팅이 답한다
    }, function (e) { if (e && (e.name === 'AbortError' || e.message === 'stop')) throw e; return rule(q); }).then(function (cc) {
      if (!cc) return null;
      if (!item) return { lead: 'Discord를 연결해 주세요.', action: 'connect:discord' };
      return send(cc, signal, messages);
    });
  }
  function send(c, signal, messages) {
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

  Ops.register({ id: 'discord', name: 'Discord', classify: classify, noConn: function () { return true; }, flow: flow, build: build });
  var api = { classify: classify, rule: rule, prompt: prompt, fixedText: fixedText, flow: flow };
  root.TaloricDiscord = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
