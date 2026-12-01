/* Notion 말로 시키기 (TaloricNotion): "노션에서 회의록 찾아 줘", "노션 회의록 페이지 읽어 줘", "노션 회의록 페이지에 「오늘 결정」 추가해 줘", "노션 회의록 아래에 「12월 계획」 페이지 만들어 줘 「할 일 목록」".
   js/ops.js 에 서비스로 등록해서 같은 틀을 쓴다: 쓰는 일(덧붙이기, 새 페이지)은 확인 카드를 눌러야만 한다. 토큰은 서버에만 있고, 읽은 내용은 AI 에게 보내지 않고 카드로만 보여 준다.
   통합에 공유한 페이지만 보인다. 고치기·지우기·옮기기는 없다. 서버: worker/knowledge/notionconn.js. */
(function (root) {
  'use strict';
  var Ops = root.TaloricOps;
  if (!Ops) return;
  var NT = /노션|notion/i;
  var INFO = /왜\s|어떻게|가능해|돼\?|되나요|할\s*수\s*있/, INFO_STRONG = /방법|는\s*법|뭐야|무엇|설명|차이|이란|뭔가요|가격|요금/;
  var IMP = /(?:줘|주세요|줄래|해\s*봐|해봐|해라|부탁|해요|써|적어|추가해|만들어)\s*[.!]?$/;
  var QUOTE = /[「"“]([^」"”]{1,6000})[」"”]/g;

  function quotes(q) { var out = [], m; QUOTE.lastIndex = 0; while ((m = QUOTE.exec(q))) out.push(m[1].trim()); return out; }
  function clean(s) {
    return String(s).replace(/(?:노션|notion)(?:에서|에|의|을|를|은|는|이|가)?/gi, ' ').replace(/(?:^|\s)(?:맨\s*)?(?:끝|뒤|아래|밑|안)(?:에|에다)?(?=\s|$)/g, ' ').replace(/(?:^|\s)(?:페이지|문서|노트|글)(?:에|를|을|의|는)?(?=\s|$)/g, ' ').replace(/(?:을|를|좀)?\s*(?:찾아|검색|읽어|열어|보여|알려|있어|있나|줘|주세요|줄래|해\s*줘)[^\s]*/g, ' ').replace(/[「」"“”\[\]()<>?!]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 100);
  }
  function classify(q) {
    q = String(q || '');
    if (!q.trim() || q.length > 8000 || !NT.test(q)) return null;
    var head = q.replace(QUOTE, ' ');
    if (INFO_STRONG.test(head) || (INFO.test(head) && !IMP.test(head.replace(INFO, '').trim()))) return null;
    var qs = quotes(q), before = q.split(/[「"“]/)[0];
    if (/(?:아래|밑|안)에?\s*.{0,40}(?:만들|생성|추가)/.test(head) && /(?:새\s*)?(?:페이지|문서)\s*(?:를|을)?\s*(?:만들|생성)/.test(head)) {
      return { kind: 'create', parent: clean(before), title: qs[0] || '', text: qs[1] || '' };
    }
    if (/(?:추가|덧붙|적어|써)/.test(head) && /(?:페이지|문서|노트|끝|뒤)/.test(head)) return { kind: 'append', page: clean(before), text: qs[0] || '' };
    if (/읽어|내용|열어|보여|뭐라고\s*써/.test(head) && !/찾|검색/.test(head)) return { kind: 'read', q: clean(head) };
    if (/찾|검색|있어|알려|보여|목록/.test(head)) return { kind: 'search', q: clean(head) };
    return null;
  }

  function flow(q, c, item, signal) {
    var P = Ops.post;
    if (c.kind === 'search') {
      if (!c.q) return Promise.resolve({ lead: '어떤 페이지를 찾을지 제목이나 낱말을 말해 주세요.' });
      return P('notionsearch', { q: c.q }, signal).then(function (r) {
        if (r.s === 429) return { lead: Ops.LINE.limit };
        if (r.s !== 200 || r.j.error) return { lead: Ops.lineFor(r.j.error === 'unlinked' ? 'fail' : r.j.error) };
        if (!r.j.items.length) return { lead: '「' + c.q + '」로 찾은 페이지가 없어요. 통합에 공유한 페이지만 보여요.' };
        return { lead: 'Notion에서 「' + c.q + '」를 찾았어요.', card: { svc: 'notion', type: 'ntsearch', q: c.q, items: r.j.items } };
      });
    }
    if (c.kind === 'read') {
      if (!c.q) return Promise.resolve({ lead: '어떤 페이지를 읽을지 제목을 말해 주세요.' });
      return P('notionread', { q: c.q }, signal).then(function (r) {
        if (r.s === 429) return { lead: Ops.LINE.limit };
        if (r.s !== 200 || r.j.error) return { lead: Ops.lineFor(r.j.error === 'unlinked' ? 'fail' : r.j.error) };
        if (r.j.status === 'nofound') return { lead: '「' + c.q + '」 페이지를 찾지 못했어요. 통합에 공유한 페이지만 보여요.' };
        return { lead: r.j.page.title + ' 페이지예요.', card: { svc: 'notion', type: 'ntread', page: r.j.page, text: r.j.text, cut: !!r.j.cut } };
      });
    }
    if (c.kind === 'append' && !c.page) return Promise.resolve({ lead: '어느 페이지인지 제목을 말해 주세요. (예: 노션 회의록 페이지에 「오늘 결정」 추가해 줘)' });
    if (c.kind === 'create' && !c.parent) return Promise.resolve({ lead: '어느 페이지 아래에 만들지 말해 주세요. (예: 노션 회의록 아래에 「12월 계획」 페이지 만들어 줘 「할 일」)' });
    if (c.kind === 'create' && !c.title) return Promise.resolve({ lead: '새 페이지 제목을 「」 안에 적어 주세요.' });
    if (!c.text) return Promise.resolve({ lead: '쓸 내용을 「」 안에 적어 주세요.' });
    var body = c.kind === 'append' ? { kind: 'append', page: c.page, text: c.text } : { kind: 'create', parent: c.parent, title: c.title, text: c.text };
    return P('notionplan', body, signal).then(function (r) {
      var j = r.j || {};
      if (r.s === 429) return { lead: Ops.LINE.limit };
      if (j.status === 'blocked') return { lead: '할 수 없어요. ' + j.why };
      if (j.status === 'nofound') return { lead: '「' + j.q + '」 페이지를 찾지 못했어요. 통합에 공유한 페이지만 보여요.' };
      if (j.status === 'plan') return { lead: j.kind === 'append' ? '덧붙일 글이에요.' : '만들 페이지예요.', card: { svc: 'notion', type: 'ntplan', kind: j.kind, plan_id: j.plan_id, hash: j.hash, page: j.page, url: j.url, title: j.title, text: j.text } };
      return { lead: Ops.lineFor(j.error) };
    });
  }

  function link(O, text, url) {
    if (!/^https:\/\/(?:www\.)?notion\.(?:so|site)\//.test(url || '')) return O.el('span', 'hf-id', text);
    var a = O.el('a', null, text); a.href = url; a.target = '_blank'; a.rel = 'noopener noreferrer'; return a;
  }
  function build(spec, O) {
    var card = O.el('div', 'calc-card gh-card'), body = O.el('div', 'cc-sec');
    function out(text, bad) { var p = O.el('p', 'gh-out' + (bad ? ' bad' : ''), text); body.appendChild(p); return p; }
    if (spec.type === 'ntsearch') {
      O.head(card, 'Notion', '페이지 검색 · ' + spec.q);
      var ul = O.el('ul', 'hf-list');
      spec.items.forEach(function (x) { var li = O.el('li'); li.appendChild(link(O, x.title, x.url)); if (x.edited) li.appendChild(O.el('span', 'hf-meta', ' ' + String(x.edited).slice(0, 10))); ul.appendChild(li); });
      body.appendChild(ul); card.appendChild(body); return { el: card, focus: null };
    }
    if (spec.type === 'ntread') {
      O.head(card, 'Notion', spec.page.title);
      body.appendChild(O.el('div', 'gh-reply', spec.text || '(글이 없어요)'));
      if (spec.cut) out('길어서 앞부분만 보여요.');
      var row = O.el('div', 'gh-btns'), cp = O.mkBtn('복사'); row.appendChild(cp); body.appendChild(row);
      cp.addEventListener('click', function () { O.copy(spec.text || '', cp); });
      card.appendChild(body); return { el: card, focus: null };
    }
    if (spec.type !== 'ntplan') return null;
    var create = spec.kind === 'create';
    O.head(card, 'Notion', create ? '새 페이지 만들기' : '페이지에 덧붙이기');
    body.appendChild(O.dl(create ? [['위치', spec.page + ' 아래'], ['제목', spec.title]] : [['페이지', spec.page]]));
    body.appendChild(O.el('pre', 'gh-prompt', spec.text));
    var btns = O.el('div', 'gh-btns'), go = O.mkBtn(create ? '만들기' : '덧붙이기', 'pri'), no = O.mkBtn('취소'); btns.appendChild(go); btns.appendChild(no); body.appendChild(btns);
    no.addEventListener('click', function () { btns.remove(); out('취소했어요.'); });
    go.addEventListener('click', function () {
      go.disabled = no.disabled = true; go.textContent = create ? '만드는 중…' : '쓰는 중…';
      O.post('notionrun', { kind: spec.kind, plan_id: spec.plan_id, hash: spec.hash }).then(function (r) {
        btns.remove();
        if (r.s !== 200 || !r.j.ok) return out(O.errText(r.j && r.j.error, r.j), true);
        var p = out(create ? '페이지를 만들었어요. ' : '덧붙였어요. ');
        if (/^https:\/\/(?:www\.)?notion\.(?:so|site)\//.test(r.j.url || '')) p.appendChild(link(O, '열어 보기', r.j.url));
        O.record(create ? 'notion.create' : 'notion.append', (create ? spec.title + ' 페이지를 만들었어요' : spec.page + ' 에 덧붙였어요'), { page: spec.page });
      }, function (e) { btns.remove(); out(O.errText(e && e.code), true); });
    });
    card.appendChild(body); return { el: card, focus: no };
  }

  Ops.register({ id: 'notion', name: 'Notion', classify: classify, flow: flow, build: build });
  var api = { classify: classify };
  root.TaloricNotion = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
