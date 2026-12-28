/* 공개 정보 앱 말로 시키기 (TaloricPubApps): solved.ac, Codeforces, AniList, OpenDota, Speedrun.com, Dev.to, Lemmy, Lobsters, PokeAPI(포켓몬).
   앞의 일곱은 계정 이름만 넣어 연결하고(로그인·키·개발자 앱 등록 없음) Lobsters 와 포켓몬은 연결 없이 된다. 모두 읽기만 한다.
   말의 뜻은 글자 규칙이 아니라 하이쿠(Ops.ai)가 앱마다 정해 둔 종류(kinds) 중에서 고른다. 서버는 화면이 그대로 그리는 { title, rows, items } 를 돌려준다. 서버: worker/knowledge/pubconn.js. */
(function (root) {
  'use strict';
  var Ops = root.TaloricOps;
  if (!Ops) return;
  var APPS = {
    solvedac: { name: 'solved.ac', re: /solved\.?ac|솔브드/i, account: true, kinds: { stats: '내 티어·레이팅·푼 문제 수를 알려 달라는 말' } },
    codeforces: { name: 'Codeforces', re: /코드\s*포시스|codeforces/i, account: true, kinds: { stats: '내 레이팅과 최근 대회 기록을 알려 달라는 말', recent: '최근 제출 결과를 보여 달라는 말' } },
    anilist: { name: 'AniList', re: /애니\s*리스트|anilist/i, account: true, kinds: { completed: '내가 본 애니를 점수 높은 순으로 보여 달라는 말', watching: '지금 보고 있는 애니를 보여 달라는 말' } },
    opendota: { name: 'OpenDota', re: /오픈\s*도타|opendota/i, account: true, kinds: { recent: 'Dota 2 최근 경기 결과를 보여 달라는 말' } },
    speedrun: { name: 'Speedrun.com', re: /스피드\s*런\s*(?:닷\s*컴|\.com)|speedrun\.?com/i, account: true, kinds: { mine: '내 스피드런 기록과 순위를 보여 달라는 말' } },
    devto: { name: 'Dev.to', re: /dev\.to|데브\s*투/i, account: true, kinds: { posts: '내 글과 반응(좋아요 등)을 보여 달라는 말' } },
    lemmy: { name: 'Lemmy', re: /lemmy|레미\s*(?:서버|계정|글)/i, account: true, kinds: { posts: '내 최근 글과 점수를 보여 달라는 말' } },
    lobsters: { name: 'Lobsters', re: /랍스터스|lobsters|lobste\.rs/i, account: false, kinds: { front: '지금 인기 있는 글을 보여 달라는 말' } },
    pokemon: { name: '포켓몬', re: /포켓몬|pok[eé]mon/i, account: false, kinds: { weak: '포켓몬 하나의 타입·약점·상성을 알려 달라는 말(q 에 그 포켓몬의 영어 이름 소문자, 예 pikachu, charizard)' } }
  };
  function prompt(def, q) {
    var ks = Object.keys(def.kinds);
    return '사용자가 ' + def.name + ' 에 시키려는 일을 읽고 JSON 한 줄로만 답하세요(설명·코드 울타리 금지): {"intent":"' + ks.join(' 또는 ') + /*i18n-skip*/' 또는 analyze 또는 none","q":""}\n'
      + ks.map(function (k) { return '- ' + k + ': ' + def.kinds[k]; }).join('\n') + /*i18n-skip*/'\n- analyze: 위 기록을 분석·평가·정리해 달라거나 어디가 강하고 약한지, 어떻게 늘릴지 묻는 말(q 는 위와 같은 규칙).\n- none: 그 밖의 말(질문, 설명, 사용법, 가입·글쓰기 같은 조작 부탁).\n말은 한국어나 영어, 어떤 어순이어도 돼요.\n말: ' + String(q).slice(0, 400);
  }
  function make(id) {
    var def = APPS[id];
    function classify(q) { q = String(q || ''); return !q.trim() || q.length > 400 || !def.re.test(q) ? null : { kind: 'ask' }; }
    function bad(r) {
      var j = r.j || {};
      if (r.s === 429) return { lead: Ops.LINE.limit };
      if (r.s === 400) return { lead: '이름을 알아보지 못했어요. 다시 말해 주세요.' };
      if (j.error) return { lead: j.error === 'unlinked' ? def.name + ' 연결이 풀려 있어요. 연결 페이지에서 다시 연결해 주세요.' : j.error === 'nofound' ? '찾지 못했어요. 이름을 확인해 주세요.' : Ops.lineFor(j.error) };
      return null;
    }
    function textOf(j) { return (j.title ? j.title + '\n' : '') + (j.rows || []).map(function (r) { return r[0] + ': ' + r[1]; }).concat((j.items || []).map(function (x) { return '- ' + x.t + (x.m ? ' (' + x.m + ')' : ''); })).join('\n'); }
    // 분석: 이 앱이 읽을 수 있는 기록을 모두(두 가지까지) 읽어 AI 가 요청에 맞게 답한다
    function analyze(q, q2, signal) {
      var ks = Object.keys(def.kinds).slice(0, 2);
      return Promise.all(ks.map(function (k) { return Ops.post(id + 'read', { kind: k, q: q2 }, signal); })).then(function (rs) {
        for (var i = 0; i < rs.length; i++) { var b = bad(rs[i]); if (b) return b; }
        var good = rs.map(function (r) { return r.j; }).filter(function (j) { return (j.rows && j.rows.length) || (j.items && j.items.length); });
        if (!good.length) return { lead: '분석할 기록이 없어요.' };
        var first = good[0];
        return Ops.askAbout(def.name + ' 기록', good.map(textOf).join('\n\n'), q, signal, { svc: id, type: 'pub', title: first.title, rows: first.rows, items: first.items });
      });
    }
    function flow(q, c, item, signal) {
      return Ops.ai(prompt(def, q), signal).then(function (t) {
        var o = Ops.jsonOf(t); if (!o || (o.intent !== 'analyze' && !Object.prototype.hasOwnProperty.call(def.kinds, o.intent))) return null;
        if (def.account && !item) return { lead: Ops.eul(def.name) + ' 연결해 주세요.', action: 'connect:' + id };
        var q2 = String(o.q == null ? '' : o.q).slice(0, 60);
        if (id === 'pokemon' && !q2.trim()) return { lead: '어떤 포켓몬인지 말해 주세요.' };
        if (o.intent === 'analyze') return analyze(q, q2, signal);
        return Ops.post(id + 'read', { kind: o.intent, q: q2 }, signal).then(function (r) {
          var j = r.j || {}, b = bad(r); if (b) return b;
          if (!j.rows.length && !j.items.length) return { lead: '보여 줄 기록이 없어요.' };
          return { lead: def.name + ' 결과예요.', card: { svc: id, type: 'pub', title: j.title, rows: j.rows, items: j.items } };
        });
      }, function (e) { if (e && (e.name === 'AbortError' || e.message === 'stop')) throw e; return null; });
    }
    function build(spec, O) {
      if (spec.type !== 'pub') return null;
      var card = O.el('div', 'calc-card gh-card'), body = O.el('div', 'cc-sec');
      O.head(card, def.name, spec.title);
      if (spec.rows.length) body.appendChild(O.dl(spec.rows));
      if (spec.items.length) { var ul = O.el('ul', 'hf-list'); spec.items.forEach(function (x) { var li = O.el('li', null, x.t); if (x.m) li.appendChild(O.el('span', 'hf-meta', ' ' + x.m)); ul.appendChild(li); }); body.appendChild(ul); }
      card.appendChild(body); return { el: card, focus: null };
    }
    return { classify: classify, flow: flow, build: build };
  }
  var api = { APPS: APPS, prompt: prompt, make: make };
  Object.keys(APPS).forEach(function (id) {
    var m = make(id); api[id] = m;
    Ops.register({ id: id, name: APPS[id].name, classify: m.classify, noConn: function () { return true; }, flow: m.flow, build: m.build });
  });
  root.TaloricPubApps = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
