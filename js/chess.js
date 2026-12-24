/* 체스 전적 말로 시키기 (TaloricChess): "체스닷컴 내 레이팅 알려 줘", "리체스 최근 판 어땠어", "show my recent games on Lichess".
   Chess.com 과 Lichess 를 같은 코드로 다룬다. 연결은 계정 이름만 넣는다(개발자 앱 등록·키·로그인 없음). 말의 뜻(전적·최근 대국·아님)은 하이쿠(Ops.ai)가 정한다. 읽기만 한다.
   서버: worker/knowledge/nameconn.js. */
(function (root) {
  'use strict';
  var Ops = root.TaloricOps;
  if (!Ops) return;
  var SITES = {
    chesscom: { name: 'Chess.com', re: /체스\s*닷\s*컴|chess\.?com/i, route: 'chesscomread' },
    lichess: { name: 'Lichess', re: /리\s*체스|lichess/i, route: 'lichessread' }
  };
  var RESULT = { win: '승', loss: '패', draw: '무' };
  function prompt(q, name) {
    return '사용자가 ' + name + ' 에 시키려는 일을 읽고 JSON 한 줄로만 답하세요(설명·코드 울타리 금지): {"intent":"stats 또는 games 또는 analyze 또는 none"}\n'
      + /*i18n-skip*/'- stats: 내 레이팅·전적·실력 같은 숫자를 알려 달라는 말. games: 최근에 둔 판(대국) 결과를 보여 달라는 말. analyze: 내 전적·최근 판을 분석·평가하거나 어디가 약한지, 어떻게 늘릴지 묻는 말. none: 그 밖의 말(질문, 설명, 사용법, 수 추천, 대국 신청 부탁).\n말은 한국어나 영어, 어떤 어순이어도 돼요.\n말: ' + String(q).slice(0, 400);
  }
  function make(id) {
    var site = SITES[id];
    function classify(q) { q = String(q || ''); return !q.trim() || q.length > 400 || !site.re.test(q) ? null : { kind: 'ask' }; }
    function bad(j) { return j.error === 'unlinked' ? site.name + ' 연결이 풀려 있어요. 연결 페이지에서 다시 연결해 주세요.' : j.error === 'nofound' ? '계정을 찾지 못했어요. 연결 페이지에서 이름을 확인해 주세요.' : Ops.lineFor(j.error); }
    // 전적과 최근 판을 같이 읽어 AI 가 요청에 맞게 분석한다(자료 밖은 지어내지 않게 한다)
    function analyze(q, signal) {
      return Promise.all([Ops.post(site.route, { kind: 'stats' }, signal), Ops.post(site.route, { kind: 'games' }, signal)]).then(function (rs) {
        var a = rs[0], g = rs[1];
        if (a.s === 429 || g.s === 429) return { lead: Ops.LINE.limit };
        if (a.j && a.j.error) return { lead: bad(a.j) };
        var sj = a.j || {}, gj = (g.j && !g.j.error && g.j.items) ? g.j : { items: [] }, lines = [];
        (sj.perfs || []).forEach(function (p) { lines.push(p.name + ' 레이팅 ' + p.rating + (p.record ? ' (' + p.record.win + '승 ' + p.record.loss + '패 ' + p.record.draw + /*i18n-skip*/'무)' : p.games ? ' (' + p.games + '판)' : '')); });
        if (sj.puzzle) lines.push('퍼즐 최고 ' + sj.puzzle);
        if (sj.record) lines.push('전체 ' + sj.record.win + '승 ' + sj.record.loss + '패 ' + sj.record.draw + '무');
        gj.items.forEach(function (x) { lines.push(/*i18n-skip*/'최근 판: ' + (RESULT[x.result] || x.result) + ' vs ' + x.opp + /*i18n-skip*/' (상대 ' + x.oppRating + ', ' + x.speed + ', 내 ' + x.rating + ')'); });
        if (!lines.length) return { lead: '분석할 기록이 아직 없어요.' };
        var card = (sj.perfs && sj.perfs.length) ? { svc: id, type: 'chstats', site: site.name, name: sj.name, perfs: sj.perfs, record: sj.record || null, puzzle: sj.puzzle || 0 } : undefined;
        return Ops.askAbout(site.name + /*i18n-skip*/' 전적', lines.join('\n'), q, signal, card);
      });
    }
    function flow(q, c, item, signal) {
      return Ops.ai(prompt(q, site.name), signal).then(function (t) {
        var o = Ops.jsonOf(t); if (!o || (o.intent !== 'stats' && o.intent !== 'games' && o.intent !== 'analyze')) return null;
        if (!item) return { lead: Ops.eul(site.name) + ' 연결해 주세요.', action: 'connect:' + id };
        if (o.intent === 'analyze') return analyze(q, signal);
        return Ops.post(site.route, { kind: o.intent }, signal).then(function (r) {
          var j = r.j || {};
          if (r.s === 429) return { lead: Ops.LINE.limit };
          if (j.error) return { lead: j.error === 'unlinked' ? site.name + ' 연결이 풀려 있어요. 연결 페이지에서 다시 연결해 주세요.' : j.error === 'nofound' ? '계정을 찾지 못했어요. 연결 페이지에서 이름을 확인해 주세요.' : Ops.lineFor(j.error) };
          if (o.intent === 'games') return j.items.length ? { lead: '최근 판이에요.', card: { svc: id, type: 'chgames', site: site.name, name: j.name, items: j.items } } : { lead: '최근에 둔 판이 없어요.' };
          return j.perfs.length ? { lead: site.name + ' 전적이에요.', card: { svc: id, type: 'chstats', site: site.name, name: j.name, perfs: j.perfs, record: j.record || null, puzzle: j.puzzle || 0 } } : { lead: '아직 기록된 판이 없어요.' };
        });
      }, function (e) { if (e && (e.name === 'AbortError' || e.message === 'stop')) throw e; return null; });
    }
    function build(spec, O) {
      var card = O.el('div', 'calc-card gh-card'), body = O.el('div', 'cc-sec');
      if (spec.type === 'chstats') {
        O.head(card, spec.site, spec.name);
        var rows = spec.perfs.map(function (p) { var rec = p.record || (p.games ? { games: p.games } : null); return [p.name, p.rating + (p.record ? ' · ' + p.record.win + '승 ' + p.record.loss + '패 ' + p.record.draw + '무' : p.games ? ' · ' + p.games + '판' : '')]; });
        if (spec.puzzle) rows.push(['퍼즐 최고', spec.puzzle]);
        if (spec.record) rows.push(['전체', spec.record.win + '승 ' + spec.record.loss + '패 ' + spec.record.draw + '무']);
        body.appendChild(O.dl(rows));
      } else if (spec.type === 'chgames') {
        O.head(card, spec.site, '최근 판');
        var ul = O.el('ul', 'hf-list');
        spec.items.forEach(function (x) { var li = O.el('li', null, RESULT[x.result] + ' · vs ' + x.opp); li.appendChild(O.el('span', 'hf-meta', ' ' + x.oppRating + ' · ' + x.speed + ' · 내 ' + x.rating)); ul.appendChild(li); });
        body.appendChild(ul);
      } else return null;
      card.appendChild(body); return { el: card, focus: null };
    }
    return { classify: classify, flow: flow, build: build };
  }
  var api = { prompt: prompt, make: make };
  Object.keys(SITES).forEach(function (id) {
    var m = make(id); api[id] = m;
    Ops.register({ id: id, name: SITES[id].name, classify: m.classify, noConn: function () { return true; }, flow: m.flow, build: m.build });
  });
  root.TaloricChess = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
