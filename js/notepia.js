/* Notepia 말로 시키기 (TaloricNotepia): "노트피아 메모 목록 보여 줘", "노트피아에서 제주도 찾아 줘", "노트피아 장보기 메모 읽어 줘", "노트피아 장보기 메모 요약해 줘", "노트피아 내 메모 전체에서 이번 주 할 일 정리해 줘".
   Notepia 는 Taloric 과 같은 로그인이라 연결은 「연결」 한 번이면 된다(토큰·키 없음). 읽기만 한다: 쓰기·지우기는 없다.
   말의 뜻(목록·찾기·읽기·물어보기)은 Ops.ai 가 정하고, AI 가 안 되면 아래 규칙으로 넘어간다. 메모 하나에 대한 질문은 그 메모만, 메모 전체에 대한 질문은 최근 메모를 모아 읽는다.
   서버: worker/knowledge/notepiaconn.js. */
(function (root) {
  'use strict';
  var Ops = root.TaloricOps;
  if (!Ops) return;
  var NP = /노트\s*피아|notepia/i;
  function classify(q) { q = String(q || ''); return !q.trim() || q.length > 600 || !NP.test(q) ? null : { kind: 'ask' }; }
  function prompt(q) {
    return /*i18n-skip*/'사용자가 메모 앱 Notepia 에 시키려는 일을 읽고 JSON 한 줄로만 답하세요(설명·코드 울타리 금지): {"intent":"...","note":"","q":""}\n'
      + /*i18n-skip*/'- intent: list(내 메모 목록·제목을 보여 달라), find(낱말이 들어 있는 메모를 찾아 달라), read(메모 하나의 글을 그대로 보여 달라), ask(메모 내용을 요약·정리·분석하거나 그 내용에 대해 묻는 말), file(메모에 붙은 파일·PDF 를 달라, 보내 달라, 열어 달라), none(Notepia 가 뭐냐, 쓰는 방법 같은 질문이나 그 밖의 말).\n'
      + /*i18n-skip*/'- note: 말한 메모 제목(없으면 빈 글. ask 에서 제목이 없으면 메모 전체를 뜻한다). q: find 에서 찾을 낱말.\n말: ' + String(q).slice(0, 600);
  }
  function rule(q) {   // AI 가 안 될 때: 낱말만 보고 가장 쉬운 것으로
    q = String(q || '');
    if (/pdf|파일|첨부|붙(?:인|어)/i.test(q) && /줘|보내|열어|받|다운|보여/.test(q)) return { intent: 'file' };
    if (/목록|리스트|뭐\s*있|몇\s*개|제목/.test(q) && !/요약|분석|정리/.test(q)) return { intent: 'list' };
    return null;
  }
  function strv(v, n) { return typeof v === 'string' ? v.trim().slice(0, n) : ''; }
  function bad(j) { return j.error === 'unlinked' ? 'Notepia 연결이 풀려 있어요. 연결 페이지에서 다시 연결해 주세요.' : j.error === 'limit' ? Ops.LINE.limit : j.error === 'net' ? Ops.LINE.net : Ops.LINE.fail; }
  function day(s) { return String(s || '').slice(0, 10); }
  function matLine(x) { return '=== ' + x.title + (x.at ? ' (' + day(x.at) + (x.shared ? /*i18n-skip*/', 공유받은 메모' : '') + ')' : '') + ' ===\n' + x.text; }

  function flow(q, c, item, signal) {
    return Ops.ai(prompt(q), signal).then(function (t) {
      var o = Ops.jsonOf(t); if (!o || !/^(list|find|read|ask|file)$/.test(o.intent)) o = rule(q);
      if (!o || !o.intent) return null;
      if (!item) return { lead: 'Notepia 를 연결해 주세요.', action: 'connect:notepia' };
      var note = strv(o.note, 100), word = strv(o.q, 100) || note;
      if (o.intent === 'list') return Ops.post('notepiaread', { kind: 'list' }, signal).then(function (r) {
        var j = r.j || {}; if (r.s === 429) return { lead: Ops.LINE.limit }; if (j.error) return { lead: bad(j) };
        return j.items.length ? { lead: '내 메모예요.', card: { svc: 'notepia', type: 'nplist', total: j.total, items: j.items } } : { lead: '아직 메모가 없어요.' };
      });
      if (o.intent === 'file') return Ops.post('notepiaread', { kind: 'files', q: note }, signal).then(function (r) {
        var j = r.j || {}; if (r.s === 429) return { lead: Ops.LINE.limit };
        if (j.error === 'nofound') return { lead: '「' + note + '」 메모를 찾지 못했어요.' };
        if (j.error) return { lead: bad(j) };
        var ok = (j.items || []).filter(function (x) { return x.url; });
        if (!ok.length) return { lead: (j.items || []).length ? '파일이 너무 커서 여기로 줄 수 없어요.' : '붙은 파일을 찾지 못했어요.' };
        return { lead: ok.length === 1 ? '「' + ok[0].name + '」 파일이에요. 1시간 동안 열려요.' : '붙은 파일이에요. 1시간 동안 열려요.', card: { svc: 'notepia', type: 'npfile', items: ok } };
      });
      if (o.intent === 'find') {
        if (!word) return { lead: '찾을 낱말을 말해 주세요. (예: 노트피아에서 제주도 찾아 줘)' };
        return Ops.post('notepiaread', { kind: 'find', q: word }, signal).then(function (r) {
          var j = r.j || {}; if (r.s === 429) return { lead: Ops.LINE.limit }; if (j.error) return { lead: bad(j) };
          return j.items.length ? { lead: '찾았어요.', card: { svc: 'notepia', type: 'npfind', q: word, items: j.items } } : { lead: '「' + word + '」 이(가) 들어 있는 메모를 찾지 못했어요.' + (j.total > j.scanned ? ' (최근 ' + j.scanned + '개만 살펴봤어요.)' : '') };
        });
      }
      if (o.intent === 'read' || (o.intent === 'ask' && note)) return Ops.post('notepiaread', { kind: 'note', q: note }, signal).then(function (r) {
        var j = r.j || {}; if (r.s === 429) return { lead: Ops.LINE.limit };
        if (j.error === 'nofound') return { lead: '「' + note + '」 메모를 찾지 못했어요.' + ((j.items || []).length ? ' 최근 메모는 ' + j.items.slice(0, 5).map(function (x) { return '「' + x.title + '」'; }).join(', ') + ' 이에요.' : '') };
        if (j.error) return { lead: bad(j) };
        if (o.intent === 'read') return { lead: '메모 내용이에요.', card: { svc: 'notepia', type: 'npread', title: j.title, text: j.text } };
        if (!String(j.text || '').trim()) return { lead: '「' + j.title + '」 메모에 읽을 글이 없어요.' };
        return Ops.askAbout(/*i18n-skip*/'Notepia 메모 「' + j.title + '」', matLine(j), q, signal, { svc: 'notepia', type: 'npana', titles: [j.title] });
      });
      return Ops.post('notepiaread', { kind: 'all' }, signal).then(function (r) {   // 메모 전체에 대한 말: 최근 메모를 모아서 읽는다
        var j = r.j || {}; if (r.s === 429) return { lead: Ops.LINE.limit }; if (j.error) return { lead: bad(j) };
        var items = (j.items || []).filter(function (x) { return String(x.text || '').trim(); });
        if (!items.length) return { lead: '읽을 수 있는 메모가 아직 없어요.' };
        var card = { svc: 'notepia', type: 'npana', titles: items.map(function (x) { return x.title; }), more: j.total > (j.items || []).length ? j.total - j.items.length : 0 };
        return Ops.askAbout(/*i18n-skip*/'Notepia 메모(최근 ' + items.length + '개)', items.map(matLine).join('\n\n'), q, signal, card);
      });
    }, function (e) { if (e && (e.name === 'AbortError' || e.message === 'stop')) throw e; return null; });
  }

  function build(spec, O) {
    var card = O.el('div', 'calc-card gh-card'), body = O.el('div', 'cc-sec');
    if (spec.type === 'nplist' || spec.type === 'npfind') {
      O.head(card, 'Notepia', spec.type === 'nplist' ? '내 메모 ' + spec.total + '개' : '찾기 · ' + spec.q);
      var ul = O.el('ul', 'hf-list');
      spec.items.forEach(function (x) { var li = O.el('li', null, x.title); li.appendChild(O.el('span', 'hf-meta', ' ' + day(x.at) + (x.shared ? ' · 공유받음' : ''))); if (x.snippet) li.appendChild(O.el('div', 'hf-meta', x.snippet)); ul.appendChild(li); });
      body.appendChild(ul);
    } else if (spec.type === 'npread') {
      O.head(card, 'Notepia', spec.title);
      body.appendChild(O.el('div', 'gh-reply', spec.text || '(글이 없어요)'));
      var row = O.el('div', 'gh-btns'), cp = O.mkBtn('복사'); row.appendChild(cp); body.appendChild(row);
      cp.addEventListener('click', function () { O.copy(spec.text || '', cp); });
    } else if (spec.type === 'npfile') {
      O.head(card, 'Notepia', '붙은 파일');
      var fl = O.el('ul', 'hf-list');
      spec.items.forEach(function (x) { var li = O.el('li'), a = O.el('a', null, x.name); a.href = x.url; a.target = '_blank'; a.rel = 'noopener noreferrer'; li.appendChild(a); li.appendChild(O.el('span', 'hf-meta', ' ' + x.memo + (x.size ? ' · ' + Math.round(x.size / 1024) + 'KB' : ''))); fl.appendChild(li); });
      body.appendChild(fl);
    } else if (spec.type === 'npana') {
      O.head(card, 'Notepia', '읽은 메모');
      body.appendChild(O.dl([['메모', spec.titles.join(', ') + (spec.more ? ' 외 ' + spec.more + '개는 읽지 않았어요' : '')]]));
    } else return null;
    card.appendChild(body); return { el: card, focus: null };
  }

  Ops.register({ id: 'notepia', name: 'Notepia', classify: classify, noConn: function () { return true; }, flow: flow, build: build });
  var api = { classify: classify, prompt: prompt, rule: rule, flow: flow, build: build };
  root.TaloricNotepia = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
