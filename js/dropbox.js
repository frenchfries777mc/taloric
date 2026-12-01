/* Dropbox 말로 시키기 (TaloricDropbox): "드롭박스 /메모 폴더 보여 줘", "드롭박스에 /메모/notes.txt 로 올려 줘 「오늘 할 일 …」".
   js/ops.js 에 서비스로 등록해서 같은 틀을 쓴다. 폴더 보기는 바로, 올리기는 확인 카드를 눌러야만 한다. 같은 이름이 있어도 덮어쓰지 않고 새 이름이 붙는다. 지우기·옮기기는 없다.
   올릴 수 있는 것은 대화에 적은 글(「」나 코드 블록)뿐이다(사진·파일 첨부는 아직 아니다). 토큰은 서버에만 있다. 서버: worker/knowledge/dropboxconn.js. */
(function (root) {
  'use strict';
  var Ops = root.TaloricOps;
  if (!Ops) return;
  var DB = /드롭\s*박스|dropbox/i;
  var INFO = /왜\s|어떻게|가능해|돼\?|되나요|할\s*수\s*있/, INFO_STRONG = /방법|는\s*법|뭐야|무엇|설명|차이|이란|뭔가요|가격|요금/;
  var IMP = /(?:줘|주세요|줄래|해\s*봐|해봐|해라|부탁|해요|올려|저장해)\s*[.!]?$/;
  var QUOTE = /[「"“]([^」"”]{1,40000})[」"”]/, FENCE = /```[^\n]*\n([\s\S]*?)```/;
  var FILE = /(\/?[^\s「」"“”`]*[^\s「」"“”`/.]\.[A-Za-z0-9]{1,8})(?=\s|$|[로으에]|파일)/;   // "README.txt파일"처럼 이름 바로 뒤에 파일이 붙어도 이름으로 본다
  var CONTENT = /내용(?:은|을|이)?\s*[:：]?\s*['‘]([^'’]{1,40000})['’]/;   // 내용은 '…' (작은따옴표는 "내용은" 뒤에서만 글로 본다)

  function textOf(q) { var f = FENCE.exec(q); if (f) return f[1].replace(/\n$/, ''); var m = QUOTE.exec(q) || CONTENT.exec(q); return m ? m[1] : ''; }
  function classify(q) {
    q = String(q || '');
    if (!q.trim() || q.length > 42000 || !DB.test(q)) return null;
    var head = q.replace(FENCE, ' ').replace(new RegExp(QUOTE.source, 'g'), ' ').replace(new RegExp(CONTENT.source, 'g'), ' ');
    if (INFO_STRONG.test(head) || (INFO.test(head) && !IMP.test(head.replace(INFO, '').trim()))) return null;
    if (/올려|업로드|저장해|넣어/.test(head)) { var f = FILE.exec(head.replace(DB, ' ')); return { kind: 'upload', path: f ? f[1] : '', text: textOf(q) }; }
    if (/보여|목록|뭐\s*있|있어|알려|폴더|파일/.test(head)) { var p = /(\/[^\s「」"“”]*)/.exec(head); return { kind: 'list', path: p ? p[1].replace(/\/+$/, '') || '/' : '/' }; }
    return null;
  }

  function size(n) { return n >= 1048576 ? (n / 1048576).toFixed(1) + 'MB' : n >= 1024 ? Math.round(n / 1024) + 'KB' : n + 'B'; }
  function flow(q, c, item, signal) {
    var P = Ops.post;
    if (c.kind === 'list') {
      return P('dropboxlist', { path: c.path }, signal).then(function (r) {
        if (r.s === 429) return { lead: Ops.LINE.limit };
        if (r.s !== 200 || r.j.error) return { lead: r.j && r.j.error === 'nofound' ? '「' + c.path + '」 폴더를 찾지 못했어요.' : Ops.lineFor(r.j && r.j.error === 'unlinked' ? 'fail' : r.j && r.j.error) };
        if (!r.j.items.length) return { lead: r.j.path + ' 폴더가 비어 있어요.' };
        return { lead: 'Dropbox ' + r.j.path + ' 폴더예요.', card: { svc: 'dropbox', type: 'dbxlist', path: r.j.path, items: r.j.items, more: !!r.j.more } };
      });
    }
    if (!c.path) return Promise.resolve({ lead: '올릴 파일 이름을 말해 주세요. (예: 드롭박스에 /메모/notes.txt 로 올려 줘 「내용」)' });
    if (!c.text) return Promise.resolve({ lead: '올릴 내용을 「」 안이나 코드 블록에 적어 주세요.' });
    return P('dropboxplan', { path: c.path, text: c.text }, signal).then(function (r) {
      var j = r.j || {};
      if (r.s === 429) return { lead: Ops.LINE.limit };
      if (j.status === 'blocked') return { lead: '할 수 없어요. ' + j.why };
      if (j.status === 'plan') return { lead: '올릴 파일이에요.', card: { svc: 'dropbox', type: 'dbxplan', plan_id: j.plan_id, hash: j.hash, path: j.path, size: j.size, preview: j.preview, more: !!j.more } };
      return { lead: Ops.lineFor(j.error) };
    });
  }

  function build(spec, O) {
    var card = O.el('div', 'calc-card gh-card'), body = O.el('div', 'cc-sec');
    function out(text, bad) { var p = O.el('p', 'gh-out' + (bad ? ' bad' : ''), text); body.appendChild(p); return p; }
    if (spec.type === 'dbxlist') {
      O.head(card, 'Dropbox', spec.path);
      var ul = O.el('ul', 'hf-list');
      spec.items.forEach(function (x) { var li = O.el('li', null, (x.folder ? '📁 ' : '') + x.name); if (!x.folder && x.size) li.appendChild(O.el('span', 'hf-meta', ' ' + size(x.size))); ul.appendChild(li); });
      body.appendChild(ul); if (spec.more) out('더 있어요. 폴더를 좁혀 말해 주세요.'); card.appendChild(body); return { el: card, focus: null };
    }
    if (spec.type !== 'dbxplan') return null;
    O.head(card, 'Dropbox', '파일 올리기');
    body.appendChild(O.dl([['위치', spec.path], ['크기', size(spec.size)]]));
    body.appendChild(O.el('pre', 'gh-prompt', spec.preview + (spec.more ? '\n…' : '')));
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

  Ops.register({ id: 'dropbox', name: 'Dropbox', classify: classify, flow: flow, build: build });
  var api = { classify: classify };
  root.TaloricDropbox = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
