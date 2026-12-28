/* Hugging Face 말로 시키기 (TaloricHF): "허깅페이스에서 한국어 요약 모델 찾아 줘", "내 허깅페이스 모델 보여 줘", "my-model 이라는 모델 저장소 만들어 줘", "me/my-model 비공개로 바꿔 줘".
   js/ops.js 에 서비스로 등록해서 같은 틀을 쓴다: 쓰는 일(저장소 만들기, 공개 범위 바꾸기)은 확인 카드를 눌러야만 하고, 비공개를 공개로 바꾸는 일은 빨강 카드(저장소 이름을 쳐야 실행)다.
   모델 검색은 연결 없이 된다(공개 자료). 토큰은 서버에만 있다. 지우기와 파일 올리기는 없다. 서버: worker/knowledge/hfconn.js. */
(function (root) {
  'use strict';
  var Ops = root.TaloricOps;
  if (!Ops) return;
  var HF = /hugging\s*face|허깅\s*페이스|허깅페이스|허깅|\bHF\b/i;
  var INFO = /왜\s|어떻게|가능해|돼\?|되나요|할\s*수\s*있/, INFO_STRONG = /방법|는\s*법|뭐야|무엇|설명|차이|이란|뭔가요|가격|요금/;
  var IMP = /(?:줘|주세요|줄래|해\s*봐|해봐|해라|부탁|해요|바꿔|만들어)\s*[.!]?$/;
  var REPO = /([A-Za-z0-9][\w.-]{0,95})\/([A-Za-z0-9][\w.-]{0,95})/;
  var URLS = { model: '', dataset: 'datasets/', space: 'spaces/' };

  function typeOf(q) { return /데이터\s*셋|dataset/i.test(q) ? 'dataset' : /스페이스|space/i.test(q) ? 'space' : 'model'; }
  function rule(q) {   // AI 가 안 될 때만 쓰는 옛 글자 규칙
    q = String(q || '');
    if (!q.trim() || q.length > 600 || !HF.test(q)) return null;
    if (INFO_STRONG.test(q) || (INFO.test(q) && !IMP.test(q.replace(INFO, '')))) return null;
    var m;
    if (/내\s*(?:(?:허깅\s*페이스|허깅페이스|hugging\s*face|hf)\s*)?(?:모델|저장소|레포|리포|데이터셋|계정)|내가\s*올린/i.test(q) && /보여|목록|뭐\s*있|있어|알려|확인/.test(q)) return { kind: 'mine' };
    if ((m = REPO.exec(q)) && /(비공개|프라이빗|private|공개|public)\s*(?:로|으로)?\s*(?:바꿔|전환|돌려|해\s*줘|해줘)/i.test(q)) return { kind: 'visibility', repo: m[0], type: typeOf(q), priv: /비공개|프라이빗|private/i.test(q) };
    if (/만들|생성/.test(q) && /저장소|레포|리포|repo|모델|데이터셋/i.test(q)) {
      var nm = /([A-Za-z0-9][\w.-]{1,94})\s*(?:이라는|라는|라고|이라고|이란)/.exec(q) || /이름(?:은|이)?\s*[「"']?([A-Za-z0-9][\w.-]{1,94})/.exec(q);
      return { kind: 'create', type: typeOf(q), name: nm ? nm[1] : '', priv: !(/공개/.test(q) && !/비공개/.test(q)) };
    }
    if (/모델|데이터\s*셋|dataset|model|스페이스/i.test(q) && /찾|검색|추천|있어|알려|보여/.test(q)) return { kind: 'search', type: typeOf(q), q: query(q) };
    return null;
  }
  function query(q) {
    return String(q).replace(HF, ' ').replace(/(?:에서|의|에)\s+/g, ' ').replace(/(?:좋은|인기|쓸\s*만한|괜찮은)/g, ' ').replace(/(?:^|\s)중(?:에서|에|의)?(?=\s|$)/g, ' ').replace(/모델|데이터\s*셋|dataset|model|스페이스|space/gi, ' ').replace(/(?:을|를|좀)?\s*(?:찾아|검색|추천|알려|보여)[^\s]*/g, ' ').replace(/(?:있어|있나|줘|주세요|줄래|해\s*줘|해줘).*$/, ' ').replace(/[「」"'“”\[\]()<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 100);
  }

  // Hugging Face 낱말이 있으면 일단 후보로 하고, 모델 찾기·내 저장소 보기·만들기·공개 범위 바꾸기인지 아닌지는 하이쿠가 정한다.
  function classify(q) { q = String(q || ''); return !q.trim() || q.length > 600 || !HF.test(q) ? null : { kind: 'ask' }; }
  function prompt(q) {
    return '사용자가 Hugging Face 에 시키려는 일을 읽고 JSON 한 줄로만 답하세요(설명·코드 울타리 금지): {"intent":"search 또는 mine 또는 create 또는 visibility 또는 none","type":"model 또는 dataset 또는 space","q":"","name":"","repo":"","private":true}\n'
      + /*i18n-skip*/'- search: 모델·데이터셋·스페이스를 찾아 달라거나 추천해 달라는 말. q 는 찾을 낱말(영어 키워드가 더 잘 찾아져요. 예: 한국어 요약 모델이면 korean summarization). mine: 내 계정의 저장소 목록을 보여 달라는 말.\n'
      + /*i18n-skip*/'- create: 새 저장소를 만들어 달라는 말. name 은 말한 저장소 이름(영문·숫자·-_.), 없으면 빈 글. private 은 공개로 하라고 했을 때만 false.\n'
      + /*i18n-skip*/'- visibility: 저장소의 공개 범위를 바꿔 달라는 말. repo 는 사용자이름/저장소이름, private 은 비공개로 바꾸면 true, 공개로 바꾸면 false.\n'
      + /*i18n-skip*/'- none: 그 밖의 말(질문, 설명, 사용법, 가격, 지우기·파일 올리기 부탁).\n말은 한국어나 영어, 어떤 어순이어도 돼요.\n말: ' + String(q).slice(0, 600);
  }
  function kindType(t, q) { return t === 'dataset' || t === 'space' || t === 'model' ? t : typeOf(q); }
  function fromAi(o, q) {
    if (!o) return undefined;
    var it = o.intent, type = kindType(o.type, q);
    if (it === 'search') return { kind: 'search', type: type, q: typeof o.q === 'string' ? o.q.trim().slice(0, 100) : '' };
    if (it === 'mine') return { kind: 'mine' };
    if (it === 'create') return { kind: 'create', type: type, name: typeof o.name === 'string' && /^[A-Za-z0-9][\w.-]{1,94}$/.test(o.name.trim()) ? o.name.trim() : '', priv: o.private !== false };
    if (it === 'visibility') { var m = typeof o.repo === 'string' ? REPO.exec(o.repo) : null; return m ? { kind: 'visibility', repo: m[0], type: type, priv: o.private !== false } : { kind: 'visibility', repo: '', type: type, priv: o.private !== false }; }
    return null;
  }
  function flow(q, c, item, signal) {
    return Ops.ai(prompt(q), signal).then(function (t) { var x = fromAi(Ops.jsonOf(t), q); return x === undefined ? rule(q) : x; }, function (e) { if (e && (e.name === 'AbortError' || e.message === 'stop')) throw e; return rule(q); }).then(function (cc) {
      if (!cc) return null;
      if (cc.kind !== 'search' && !item) return { lead: Ops.eul('Hugging Face') + ' 연결해 주세요.', action: 'connect:huggingface' };
      return act(q, cc, signal);
    });
  }
  function act(q, c, signal) {
    var P = Ops.post;
    if (c.kind === 'search') {
      if (!c.q) return Promise.resolve({ lead: '어떤 모델을 찾을지 말해 주세요. (예: 한국어 요약 모델)' });
      return P('hfsearch', { q: c.q, type: c.type }, signal).then(function (r) {
        if (r.s === 429) return { lead: Ops.LINE.limit };
        if (r.s !== 200 || r.j.error) return { lead: Ops.lineFor(r.j.error) };
        if (!r.j.items.length) return { lead: '「' + c.q + '」로 찾은 ' + (c.type === 'dataset' ? '데이터셋' : '모델') + '이 없어요.' };
        return { lead: 'Hugging Face에서 「' + c.q + '」를 찾았어요.', card: { svc: 'huggingface', type: 'hfsearch', rtype: r.j.type, q: r.j.q, items: r.j.items } };
      });
    }
    if (c.kind === 'mine') {
      return P('hfmine', {}, signal).then(function (r) {
        if (r.s !== 200 || r.j.error) return { lead: Ops.lineFor(r.j.error === 'unlinked' ? 'fail' : r.j.error) };
        return { lead: r.j.user + ' 계정의 저장소예요.', card: { svc: 'huggingface', type: 'hfmine', user: r.j.user, models: r.j.models, datasets: r.j.datasets, spaces: r.j.spaces } };
      });
    }
    if (c.kind === 'visibility' && !c.repo) return Promise.resolve({ lead: '저장소 이름을 사용자이름/저장소이름 모양으로 말해 주세요.' });
    if (c.kind === 'create' && !c.name) return Promise.resolve({ lead: '저장소 이름을 말해 주세요. (예: my-model 이라는 이름으로 만들어 줘)' });
    var body = c.kind === 'create' ? { kind: 'create', type: c.type, name: c.name, private: c.priv } : { kind: 'visibility', type: c.type, repo: c.repo, private: c.priv };
    return P('hfplan', body, signal).then(function (r) {
      var j = r.j || {};
      if (r.s === 429) return { lead: Ops.LINE.limit };
      if (j.status === 'blocked') return { lead: '할 수 없어요. ' + j.why };
      if (j.status === 'exists') return { lead: j.repo + ' 은 이미 있어요.' };
      if (j.status === 'nofound') return { lead: j.repo + ' 저장소를 찾지 못했어요.' };
      if (j.status === 'same') return { lead: j.repo + ' 은 이미 ' + (j.private ? '비공개' : '공개') + '예요.' };
      if (j.status === 'plan') return { lead: j.kind === 'create' ? '만들 저장소예요.' : '바꿀 공개 범위예요.', card: { svc: 'huggingface', type: 'hfplan', kind: j.kind, plan_id: j.plan_id, hash: j.hash, user: j.user, rtype: j.type, name: j.name, repo: j.repo, priv: j.private, red: !!j.red } };
      return { lead: Ops.lineFor(j.error) };
    });
  }

  function num(n) { return n >= 1e6 ? (n / 1e6).toFixed(1) + 'M' : n >= 1e3 ? (n / 1e3).toFixed(1) + 'K' : String(n); }
  function repoLink(O, type, id) {
    var span = O.el('span', 'hf-id', id);
    if (!/^[\w.-]+(?:\/[\w.-]+)?$/.test(id)) return span;
    var a = O.el('a', null, id); a.href = 'https://huggingface.co/' + (URLS[type] || '') + id; a.target = '_blank'; a.rel = 'noopener noreferrer'; return a;
  }
  function list(O, rows, type) {
    var ul = O.el('ul', 'hf-list');
    rows.forEach(function (x) {
      var li = O.el('li'); li.appendChild(repoLink(O, type, x.id));
      var meta = [x.private ? '비공개' : '', x.tag, x.downloads ? '다운로드 ' + num(x.downloads) : '', x.likes ? '좋아요 ' + num(x.likes) : ''].filter(Boolean).join(' · ');
      if (meta) li.appendChild(O.el('span', 'hf-meta', ' ' + meta));
      ul.appendChild(li);
    });
    return ul;
  }
  function build(spec, O) {
    var card = O.el('div', 'calc-card gh-card'), body = O.el('div', 'cc-sec');
    function out(text, bad) { var p = O.el('p', 'gh-out' + (bad ? ' bad' : ''), text); body.appendChild(p); return p; }
    if (spec.type === 'hfsearch') {
      O.head(card, 'Hugging Face', (spec.rtype === 'dataset' ? '데이터셋' : '모델') + ' 검색 · ' + spec.q);
      body.appendChild(list(O, spec.items, spec.rtype)); card.appendChild(body); return { el: card, focus: null };
    }
    if (spec.type === 'hfmine') {
      O.head(card, 'Hugging Face', spec.user + ' · 내 저장소');
      [['모델', spec.models, 'model'], ['데이터셋', spec.datasets, 'dataset'], ['스페이스', spec.spaces, 'space']].forEach(function (g) {
        if (!g[1] || !g[1].length) return; body.appendChild(O.el('p', 'gh-out', g[0] + ' ' + g[1].length + '개')); body.appendChild(list(O, g[1], g[2]));
      });
      if (!body.childNodes.length) out('저장소가 없어요.');
      card.appendChild(body); return { el: card, focus: null };
    }
    if (spec.type !== 'hfplan') return null;
    var create = spec.kind === 'create', id = create ? spec.user + '/' + spec.name : spec.repo;
    O.head(card, 'Hugging Face', create ? '저장소 만들기' : '공개 범위 바꾸기', spec.red ? '모두가 볼 수 있어요' : '');
    body.appendChild(O.dl(create ? [['저장소', id], ['종류', spec.rtype === 'dataset' ? '데이터셋' : '모델'], ['공개', spec.priv ? '비공개 (나만 볼 수 있어요)' : '공개 (누구나 볼 수 있어요)', spec.priv ? '' : 'bad']] : [['저장소', id], ['바뀌는 값', spec.priv ? '공개 → 비공개' : '비공개 → 공개 (누구나 볼 수 있어요)', spec.priv ? '' : 'bad']]));
    var inp = null;
    if (spec.red) { inp = O.el('input', 'ops-confirm'); inp.type = 'text'; inp.autocomplete = 'off'; inp.spellcheck = false; inp.placeholder = '저장소 이름: ' + id; inp.setAttribute('aria-label', '실행하려면 저장소 이름을 입력'); body.appendChild(inp); }
    var row = O.el('div', 'gh-btns'), go = O.mkBtn(create ? '만들기' : '바꾸기', 'pri'), no = O.mkBtn('취소'); row.appendChild(go); row.appendChild(no); body.appendChild(row);
    if (inp) { go.disabled = true; inp.addEventListener('input', function () { go.disabled = inp.value.trim().toLowerCase() !== id.toLowerCase(); }); }
    no.addEventListener('click', function () { row.remove(); if (inp) inp.remove(); out('취소했어요.'); });
    go.addEventListener('click', function () {
      go.disabled = no.disabled = true; go.textContent = create ? '만드는 중…' : '바꾸는 중…';
      O.post('hfrun', { kind: spec.kind, plan_id: spec.plan_id, hash: spec.hash, confirm: inp ? inp.value : '' }).then(function (r) {
        row.remove(); if (inp) inp.remove();
        if (r.s !== 200 || !r.j.ok) return out(O.errText(r.j && r.j.error, r.j), true);
        var p = out((create ? id + ' 을 만들었어요. ' : id + ' 을 ' + (r.j.private ? '비공개' : '공개') + '로 바꿨어요. '));
        var a = O.el('a', null, '열어 보기'); a.href = 'https://huggingface.co/' + (URLS[spec.rtype] || '') + id; a.target = '_blank'; a.rel = 'noopener noreferrer'; p.appendChild(a);
        O.record(create ? 'huggingface.create' : 'huggingface.visibility', id + (create ? ' 저장소를 만들었어요' : ' 공개 범위를 바꿨어요'), { repo: id, private: !!r.j.private });
      }, function (e) { row.remove(); if (inp) inp.remove(); out(O.errText(e && e.code), true); });
    });
    card.appendChild(body); return { el: card, focus: spec.red ? no : null };
  }

  Ops.register({ id: 'huggingface', name: 'Hugging Face', classify: classify, noConn: function () { return true; }, flow: flow, build: build });
  var api = { classify: classify, rule: rule, query: query, prompt: prompt, fromAi: fromAi, flow: flow };
  root.TaloricHF = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
