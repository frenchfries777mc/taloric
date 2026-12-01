/* Kaggle 말로 시키기 (TaloricKaggle): "캐글 노트북 목록 보여 줘", "캐글 lora-train 노트북 상태 알려 줘".
   js/ops.js 에 서비스로 등록해서 같은 틀을 쓴다. 이 파일은 읽기만 한다(내 노트북 목록, 실행 상태). 노트북 올리기·실행·결과 받기는 학습 쪽(worker/knowledge/loratrain.js)이 한다.
   키(사용자이름:키)는 서버에만 있다. 서버: worker/knowledge/kaggleconn.js. */
(function (root) {
  'use strict';
  var Ops = root.TaloricOps;
  if (!Ops) return;
  var KG = /캐글|kaggle/i;
  var INFO = /왜\s|어떻게|가능해|돼\?|되나요|할\s*수\s*있/, INFO_STRONG = /방법|는\s*법|뭐야|무엇|설명|차이|이란|뭔가요|가격|요금/;
  var IMP = /(?:줘|주세요|줄래|해\s*봐|해봐|해라|부탁|해요)\s*[.!]?$/;
  var STATUS_KO = { queued: '대기 중', running: '실행 중', complete: '끝났어요', error: '실패', cancelacknowledged: '취소됨', cancelrequested: '취소 중' };

  function classify(q) {
    q = String(q || '');
    if (!q.trim() || q.length > 400 || !KG.test(q)) return null;
    if (INFO_STRONG.test(q) || (INFO.test(q) && !IMP.test(q.replace(INFO, '')))) return null;
    if (!/노트북|커널|kernel|notebook|학습|실행|돌아가|끝났|상태|진행/i.test(q)) return null;
    var m = /([a-z0-9][a-z0-9-]{2,99})\s*(?:노트북|커널|notebook|kernel)?\s*(?:의\s*)?(?:상태|진행|실행|돌아|끝났)/i.exec(q.replace(KG, ' '));
    if (/상태|진행|돌아가|끝났|어디까지/.test(q)) return { kind: 'status', slug: m ? m[1].toLowerCase() : '' };
    if (/목록|리스트|뭐\s*있|보여|알려/.test(q)) return { kind: 'list' };
    return null;
  }

  function flow(q, c, item, signal) {
    var P = Ops.post;
    return P('kagglelist', {}, signal).then(function (r) {
      if (r.s === 429) return { lead: Ops.LINE.limit };
      if (r.s !== 200 || r.j.error) return { lead: Ops.lineFor(r.j.error === 'unlinked' ? 'fail' : r.j.error) };
      var items = r.j.items || [];
      if (c.kind === 'list') {
        if (!items.length) return { lead: r.j.user + ' 계정에 노트북이 없어요.' };
        return { lead: 'Kaggle ' + r.j.user + ' 계정의 노트북이에요.', card: { svc: 'kaggle', type: 'kglist', user: r.j.user, items: items } };
      }
      var pick = null;
      if (c.slug) items.forEach(function (x) { if (x.slug === c.slug) pick = x; });
      if (!pick && !c.slug) pick = items[0] || null;
      if (!pick) return { lead: c.slug ? '「' + c.slug + '」 노트북을 찾지 못했어요.' : '노트북이 없어요.' };
      return P('kagglestatus', { ref: pick.ref }, signal).then(function (s) {
        if (s.s !== 200 || s.j.error) return { lead: Ops.lineFor(s.j && s.j.error) };
        return { lead: pick.title + ' 노트북은 ' + (STATUS_KO[s.j.status] || s.j.status) + '.', card: { svc: 'kaggle', type: 'kgstatus', ref: s.j.ref, title: pick.title, status: s.j.status, message: s.j.message } };
      });
    });
  }

  function build(spec, O) {
    var card = O.el('div', 'calc-card gh-card'), body = O.el('div', 'cc-sec');
    if (spec.type === 'kglist') {
      O.head(card, 'Kaggle', spec.user + ' · 내 노트북');
      var ul = O.el('ul', 'hf-list');
      spec.items.forEach(function (x) {
        var li = O.el('li', null), a = O.el('a', null, x.title || x.slug); a.href = 'https://www.kaggle.com/code/' + x.ref; a.target = '_blank'; a.rel = 'noopener noreferrer'; li.appendChild(a);
        var meta = [x.private ? '비공개' : '', x.gpu ? 'GPU' : '', x.updated ? String(x.updated).slice(0, 10) : ''].filter(Boolean).join(' · ');
        if (meta) li.appendChild(O.el('span', 'hf-meta', ' ' + meta));
        ul.appendChild(li);
      });
      body.appendChild(ul); card.appendChild(body); return { el: card, focus: null };
    }
    if (spec.type !== 'kgstatus') return null;
    O.head(card, 'Kaggle', spec.title || spec.ref);
    body.appendChild(O.dl([['실행 상태', STATUS_KO[spec.status] || spec.status], ['메시지', spec.message]]));
    card.appendChild(body); return { el: card, focus: null };
  }

  Ops.register({ id: 'kaggle', name: 'Kaggle', classify: classify, flow: flow, build: build });
  var api = { classify: classify };
  root.TaloricKaggle = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
