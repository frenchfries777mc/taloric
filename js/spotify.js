/* Spotify 말로 시키기 (TaloricSpotify): "스포티파이 지금 듣는 곡 뭐야", "스포티파이 최근에 들은 곡 보여 줘", "what am I listening to on Spotify".
   말의 뜻(지금 곡·최근 곡·아님)은 글자 규칙이 아니라 하이쿠(Ops.ai)가 정한다. js/ops.js 에 서비스로 등록해서 같은 틀을 쓴다. 읽기만 한다(재생·곡 바꾸기 없음). 토큰은 서버에만 있다. 서버: worker/knowledge/spotifyconn.js. */
(function (root) {
  'use strict';
  var Ops = root.TaloricOps;
  if (!Ops) return;
  var SP = /스포티\s*파이|spotify/i;
  function classify(q) { q = String(q || ''); return !q.trim() || q.length > 400 || !SP.test(q) ? null : { kind: 'ask' }; }
  function prompt(q) {
    return '사용자가 Spotify 에 시키려는 일을 읽고 JSON 한 줄로만 답하세요(설명·코드 울타리 금지): {"intent":"now 또는 recent 또는 analyze 또는 none"}\n'
      + /*i18n-skip*/'- now: 지금 듣고 있는(재생 중인) 곡을 알려 달라는 말. recent: 최근에 들은 곡 목록을 보여 달라는 말. analyze: 내가 들은 음악을 분석·정리·평가해 달라거나 취향·분위기를 묻는 말(어떤 노래를 자주 듣는지, 비슷한 곡 추천 같은 것도). none: 그 밖의 말(질문, 설명, 사용법, 가격, 재생·정지 같은 조작 부탁).\n말은 한국어나 영어, 어떤 어순이어도 돼요.\n말: ' + String(q).slice(0, 400);
  }
  function clock(s) { s = Number(s) || 0; var m = Math.floor(s / 60), x = s % 60; return m + ':' + (x < 10 ? '0' : '') + x; }
  function flow(q, c, item, signal) {
    return Ops.ai(prompt(q), signal).then(function (t) {
      var o = Ops.jsonOf(t); if (!o || (o.intent !== 'now' && o.intent !== 'recent' && o.intent !== 'analyze')) return null;
      if (!item) return { lead: 'Spotify를 연결해 주세요.', action: 'connect:spotify' };
      return Ops.post('spotifyread', { kind: o.intent === 'analyze' ? 'recent' : o.intent }, signal).then(function (r) {
        var j = r.j || {};
        if (r.s === 429) return { lead: Ops.LINE.limit };
        if (j.error) return { lead: j.error === 'unlinked' ? 'Spotify 연결이 풀려 있어요. 연결 페이지에서 다시 연결해 주세요.' : Ops.lineFor(j.error) };
        if (j.status === 'none') return { lead: '지금 듣고 있는 곡이 없어요. Spotify에서 곡을 틀고 다시 말해 주세요.' };
        if (o.intent === 'analyze') {
          if (j.status !== 'recent' || !j.items.length) return { lead: '분석할 만큼 최근에 들은 곡이 없어요.' };
          return Ops.askAbout(/*i18n-skip*/'Spotify 최근 들은 곡', j.items.map(function (x, i) { return (i + 1) + '. ' + x.name + ' — ' + x.artists + (x.album ? ' (' + x.album + ')' : ''); }).join('\n'), q, signal, { svc: 'spotify', type: 'sprecent', items: j.items });
        }
        if (j.status === 'recent') return j.items.length ? { lead: '최근에 들은 곡이에요.', card: { svc: 'spotify', type: 'sprecent', items: j.items } } : { lead: '최근에 들은 곡이 없어요.' };
        return { lead: j.status === 'paused' ? '일시정지한 곡이에요.' : '지금 듣고 있는 곡이에요.', card: { svc: 'spotify', type: 'spnow', track: j.track, progress: j.progress, paused: j.status === 'paused' } };
      });
    }, function (e) { if (e && (e.name === 'AbortError' || e.message === 'stop')) throw e; return null; });
  }
  function build(spec, O) {
    var card = O.el('div', 'calc-card gh-card'), body = O.el('div', 'cc-sec');
    if (spec.type === 'spnow') {
      var t = spec.track; O.head(card, 'Spotify', t.name);
      body.appendChild(O.dl([['아티스트', t.artists], ['앨범', t.album], ['시간', t.seconds ? clock(spec.progress) + ' / ' + clock(t.seconds) : '']]));
    } else if (spec.type === 'sprecent') {
      O.head(card, 'Spotify', '최근에 들은 곡');
      var ul = O.el('ul', 'hf-list');
      spec.items.forEach(function (x) { var li = O.el('li', null, x.name); li.appendChild(O.el('span', 'hf-meta', ' ' + x.artists)); ul.appendChild(li); });
      body.appendChild(ul);
    } else return null;
    card.appendChild(body); return { el: card, focus: null };
  }
  Ops.register({ id: 'spotify', name: 'Spotify', classify: classify, noConn: function () { return true; }, flow: flow, build: build });
  var api = { classify: classify, flow: flow, prompt: prompt, clock: clock };
  root.TaloricSpotify = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
