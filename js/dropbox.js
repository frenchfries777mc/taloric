/* Dropbox 말로 시키기 (TaloricDropbox): "드롭박스 /메모 폴더 보여 줘", "드롭박스에 README.txt 하나 만들어 줘, 내용은 …", "upload a note named test.txt to Dropbox with the text hello".
   말의 뜻(올리기·보기·아님)과 파일 이름·내용은 글자 규칙이 아니라 하이쿠(Ops.ai)가 뽑는다. 이름이 없으면 하이쿠가 정한다. 「」·코드 블록 안의 글은 그대로 쓴다.
   js/ops.js 에 서비스로 등록해서 같은 틀을 쓴다. 폴더 보기는 바로, 올리기는 확인 카드를 눌러야만 한다. 같은 이름이 있어도 덮어쓰지 않고 새 이름이 붙는다. 지우기·옮기기는 없다.
   올릴 수 있는 것은 대화에 적은 글뿐이다(사진·파일 첨부는 아직 아니다). 토큰은 서버에만 있다. 서버: worker/knowledge/dropboxconn.js. */
(function (root) {
  'use strict';
  var Ops = root.TaloricOps;
  if (!Ops) return;
  var DB = /드롭\s*박스|dropbox/i;
  var QUOTE = /[「“]([^」”]{1,40000})[」”]/, FENCE = /```[^\n]*\n([\s\S]*?)```/;

  // 말에 Dropbox 가 나오면 후보로만 삼는다. 올리기인지 보기인지 아닌지, 파일 이름과 내용은 하이쿠가 정한다(아래 flow).
  function classify(q) {
    q = String(q || '');
    if (!q.trim() || q.length > 42000 || !DB.test(q)) return null;
    return { kind: 'ask' };
  }
  // 코드 블록이나 「」 안의 글은 하이쿠를 거치지 않고 글자 그대로 쓴다(길어도 잘리거나 바뀌지 않게). 하이쿠에게는 [내용] 자리표시만 보인다.
  function quoted(q) { var f = FENCE.exec(q); if (f) return f[1].replace(/\n$/, ''); var m = QUOTE.exec(q); return m ? m[1] : ''; }
  function prompt(q, hasText, messages) {
    var arr = Array.isArray(messages) ? messages.slice(0, -1).filter(function (m) { return m && m.text && !m.co; }).slice(-4) : [], ctx = arr.map(function (m) { return (m.role === 'bot' ? 'Taloric: ' : '사용자: ') + String(m.text).replace(/\s+/g, ' ').slice(0, 300); }).join('\n');
    var body = hasText ? q.replace(FENCE, ' [내용] ').replace(QUOTE, ' [내용] ') : q;
    return '사용자가 Dropbox 에 시키려는 일을 읽고 JSON 한 줄로만 답하세요(설명·코드 울타리 금지): {"intent":"upload 또는 list 또는 read 또는 analyze 또는 none","path":"","text":"","name":"","empty":false}\n'
      + /*i18n-skip*/'- upload: 글(텍스트) 파일을 Dropbox 에 올리거나 새로 만들어 달라는 말. list: 폴더 안 파일 이름을 보여 달라는 말. read: 글 파일 하나의 내용을 보여 달라는 말. analyze: 글 파일 하나를 읽어서 요약·분석·정리·검토하거나 그 내용에 대해 묻는 말. none: 그 밖의 말(질문, 설명, 사용법, 가격, 다른 일).\n'
      + '- 말은 한국어나 영어, 어떤 어순이어도 돼요(예: "upload a note named test.txt to Dropbox with the text hello" 는 path /test.txt, text hello).\n'
      + '- upload 의 path: /폴더/이름.확장자 모양. 사용자가 말한 이름과 확장자는 글자 그대로 쓰세요(README.text 면 /README.text). 이름을 안 줬으면 내용에 어울리는 짧은 이름을 직접 정하고 확장자는 .txt (예: /note.txt). 폴더를 안 말했으면 맨 위 폴더에 두세요.\n'
      + '- upload 의 text: 올릴 글. 따옴표 같은 겉 표시는 벗기고 사용자가 준 글자 그대로 쓰세요. ' + (hasText ? '이번 말의 내용은 [내용] 이라고 가려져 있으니 text 는 빈 글로 두세요. ' : '') + '내용을 아무거나 정하라고 맡겼으면 한두 줄짜리 무난한 글을 직접 쓰세요. 내용을 말하지도 맡기지도 않았으면 빈 글.\n'
      + '- upload 의 empty: 사용자가 내용 없는 빈 파일을 만들어 달라고 했으면 true, 아니면 false. 글자가 틀려도(예: "빈 판일") 앞 대화와 이어서 뜻으로 판단하세요. 빈 파일이면 text 는 빈 글이고 이름을 안 줬으면 /new.txt 처럼 정하세요. 앞 대화에서 Taloric 이 올릴 내용이나 이름을 물었고 이번 말이 그 대답이나 정정이면 이번 말도 upload 예요.\n'
      + /*i18n-skip*/'- list 의 path: 볼 폴더(없으면 /). read·analyze 의 path: 파일 경로를 말했으면 /폴더/이름.확장자, name: 경로 없이 파일 이름이나 낱말만 말했으면 그 이름(확장자까지 말했으면 같이).\n'
      + (ctx ? '- 마지막 말만 시키는 일이에요. 앞 대화는 빠진 이름이나 내용을 채울 때만 참고하세요.\n\n앞 대화:\n' + ctx + '\n' : '\n')
      + '말: ' + body.slice(0, 3000);
  }

  function size(n) { return n >= 1048576 ? (n / 1048576).toFixed(1) + 'MB' : n >= 1024 ? Math.round(n / 1024) + 'KB' : n + 'B'; }
  function flow(q, c, item, signal, messages) {
    var fixed = quoted(q);
    return Ops.ai(prompt(q, !!fixed, messages), signal).then(function (t) {
      var o = Ops.jsonOf(t); if (!o) return null;   // 하이쿠가 거절했거나 깨진 글을 줬다: 막지 않고 평소 채팅으로 넘어간다
      if (o.intent !== 'upload' && o.intent !== 'list' && o.intent !== 'read' && o.intent !== 'analyze') return null;   // 사용법·가격 같은 질문은 평소 채팅이 답한다
      if (!item) return { lead: 'Dropbox를 연결해 주세요.', action: 'connect:dropbox' };
      var path = String(o.path == null ? '' : o.path).trim();
      if (o.intent === 'read' || o.intent === 'analyze') return readFlow(q, o.intent, path, String(o.name == null ? '' : o.name).trim().slice(0, 100), signal);
      return run(o.intent === 'list' ? { kind: 'list', path: path ? path.replace(/\/+$/, '') || '/' : '/' } : { kind: 'upload', path: path, text: fixed || String(o.text == null ? '' : o.text), empty: o.empty === true }, signal);
    }, function (e) { if (e && (e.name === 'AbortError' || e.message === 'stop')) throw e; return null; });
  }
  // 글 파일 하나를 읽는다. path 가 있으면 그 파일, 없으면 이름으로 찾은 첫 글 파일. analyze 면 읽은 글을 AI 가 요청에 맞게 답한다.
  function readFlow(q, intent, path, name, signal) {
    if (!path && !name) return Promise.resolve({ lead: '어느 파일인지 이름이나 경로를 말해 주세요. (예: /메모/notes.txt)' });
    return Ops.post('dropboxread', path ? { path: path, max: 16000 } : { q: name, max: 16000 }, signal).then(function (r) {
      var j = r.j || {};
      if (r.s === 429) return { lead: Ops.LINE.limit };
      if (r.s === 400) return { lead: '파일 경로를 알아보지 못했어요. 다시 말해 주세요.' };
      if (j.error === 'denied') return { lead: 'Dropbox 파일을 읽을 권한이 없어요. Dropbox 앱 설정에서 「files.content.read」 권한을 켜고 연결 페이지에서 다시 연결해 주세요.' };
      if (j.error) return { lead: j.error === 'nofound' ? '파일을 찾지 못했어요.' : Ops.lineFor(j.error === 'unlinked' ? 'fail' : j.error) };
      if (j.status === 'nofound') return { lead: '「' + (path || name) + '」 글 파일을 찾지 못했어요. 이름을 확인해 주세요.' };
      if (j.status === 'type') return { lead: '글로 읽을 수 없는 형식이에요. (txt, md, csv, json 같은 글 파일만 읽어요)' };
      if (j.status === 'big') return { lead: '파일이 너무 커서(1MB 넘음) 읽지 못해요.' };
      if (!String(j.text || '').trim()) return { lead: '「' + j.name + '」 파일에 읽을 글이 없어요.' };
      var card = { svc: 'dropbox', type: 'dbxfile', name: j.name, path: j.path, text: j.text, cut: !!j.cut };
      if (intent === 'read') return { lead: '「' + j.name + '」 내용이에요.', card: card };
      return Ops.askAbout(/*i18n-skip*/'Dropbox 파일 「' + j.name + '」', j.text, q, signal, card).then(function (x) { if (j.cut && x.lead && x.lead !== Ops.LINE.fail) x.lead = '(길어서 앞부분만 읽었어요)\n' + x.lead; return x; });
    });
  }
  function run(c, signal) {
    var P = Ops.post;
    if (c.kind === 'list') {
      return P('dropboxlist', { path: c.path }, signal).then(function (r) {
        if (r.s === 429) return { lead: Ops.LINE.limit };
        if (r.s !== 200 || r.j.error) return { lead: r.j && r.j.error === 'nofound' ? '「' + c.path + '」 폴더를 찾지 못했어요.' : Ops.lineFor(r.j && r.j.error === 'unlinked' ? 'fail' : r.j && r.j.error) };
        if (!r.j.items.length) return { lead: r.j.path + ' 폴더가 비어 있어요.' };
        return { lead: 'Dropbox ' + r.j.path + ' 폴더예요.', card: { svc: 'dropbox', type: 'dbxlist', path: r.j.path, items: r.j.items, more: !!r.j.more } };
      });
    }
    if (!c.path) return Promise.resolve({ lead: '올릴 파일 이름을 말해 주세요.' });
    if (!c.text && !c.empty) return Promise.resolve({ lead: '올릴 내용을 말해 주세요.' });
    return P('dropboxplan', { path: c.path, text: c.text }, signal).then(function (r) {
      var j = r.j || {};
      if (r.s === 429) return { lead: Ops.LINE.limit };
      if (j.status === 'blocked') return { lead: '할 수 없어요. ' + j.why };
      if (j.status === 'plan') return { lead: '올릴 파일이에요.', card: { svc: 'dropbox', type: 'dbxplan', plan_id: j.plan_id, hash: j.hash, path: j.path, size: j.size, preview: j.preview, more: !!j.more, empty: !!j.empty } };
      return { lead: Ops.lineFor(j.error) };
    });
  }

  function build(spec, O) {
    var card = O.el('div', 'calc-card gh-card'), body = O.el('div', 'cc-sec');
    function out(text, bad) { var p = O.el('p', 'gh-out' + (bad ? ' bad' : ''), text); body.appendChild(p); return p; }
    if (spec.type === 'dbxfile') {
      O.head(card, 'Dropbox', spec.name);
      body.appendChild(O.el('pre', 'gh-prompt', spec.text.length > 3000 ? spec.text.slice(0, 3000) + '\n…' : spec.text));
      if (spec.cut) out('길어서 앞부분만 읽었어요.');
      card.appendChild(body); return { el: card, focus: null };
    }
    if (spec.type === 'dbxlist') {
      O.head(card, 'Dropbox', spec.path);
      var ul = O.el('ul', 'hf-list');
      spec.items.forEach(function (x) { var li = O.el('li', null, (x.folder ? '📁 ' : '') + x.name); if (!x.folder && x.size) li.appendChild(O.el('span', 'hf-meta', ' ' + size(x.size))); ul.appendChild(li); });
      body.appendChild(ul); if (spec.more) out('더 있어요. 폴더를 좁혀 말해 주세요.'); card.appendChild(body); return { el: card, focus: null };
    }
    if (spec.type !== 'dbxplan') return null;
    O.head(card, 'Dropbox', '파일 올리기');
    body.appendChild(O.dl([['위치', spec.path], ['크기', size(spec.size)]]));
    body.appendChild(O.el('pre', 'gh-prompt', spec.empty ? '(내용 없음)' : spec.preview + (spec.more ? '\n…' : '')));
    var btns = O.el('div', 'gh-btns'), go = O.mkBtn('올리기', 'pri'), no = O.mkBtn('취소'); btns.appendChild(go); btns.appendChild(no); body.appendChild(btns);
    no.addEventListener('click', function () { btns.remove(); out('취소했어요.'); });
    go.addEventListener('click', function () {
      go.disabled = no.disabled = true; go.textContent = '올리는 중…';
      O.post('dropboxrun', { plan_id: spec.plan_id, hash: spec.hash }).then(function (r) {
        btns.remove();
        if (r.s !== 200 || !r.j.ok) return out(O.errText(r.j && r.j.error, r.j), true);
        out(r.j.renamed ? '같은 이름이 있어서 ' + r.j.path + ' 로 올렸어요.' : r.j.path + ' 로 올렸어요.');
        O.record('dropbox.upload', r.j.path + ' 을 올렸어요', { path: r.j.path, size: spec.size });
      }, function (e) { btns.remove(); out(O.errText(e && e.code), true); });
    });
    card.appendChild(body); return { el: card, focus: no };
  }

  // 이어 말하기: 직전 답이 Taloric 이 Dropbox 올리기에서 되물은 말(올릴 내용·이름)이나 올리기 카드 안내였으면, Dropbox 라는 낱말이 없는 짧은 대답(「빈 파일」, 「아니 이름은 a.txt」)도 이 기능으로 보낸다. 뜻은 flow 의 하이쿠가 앞 대화를 보고 판단한다.
  var ASKED = ['올릴 내용을 말해 주세요.', '올릴 파일 이름을 말해 주세요.', '올릴 파일이에요.'];
  function follow(q, messages) {
    q = String(q || '').trim(); if (!q || q.length > 200 || !Array.isArray(messages)) return null;
    var n = messages.length - 1, bot = messages[n - 1];
    if (n < 1 || !bot || bot.role !== 'bot' || messages[n].role === 'bot') return null;
    var t = String(bot.text || '').trim();
    return ASKED.indexOf(t) >= 0 ? { kind: 'ask' } : null;
  }
  Ops.register({ id: 'dropbox', name: 'Dropbox', classify: classify, follow: follow, noConn: function () { return true; }, flow: flow, build: build });
  var api = { classify: classify, flow: flow, prompt: prompt };
  root.TaloricDropbox = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
