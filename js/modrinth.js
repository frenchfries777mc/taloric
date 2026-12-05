/* Modrinth 말로 시키기 (TaloricModrinth): "모드린스 내 프로젝트 다운로드 수 보여 줘", "Modrinth 내 컬렉션", "모드린스에 새 프로젝트 만들어 줘", "내 모드 설명 이렇게 고쳐 줘".
   말의 뜻(보기·만들기·고치기·아님)은 글자 규칙이 아니라 하이쿠(Ops.ai)가 정한다. 만들기·고치기는 확인 카드의 단추를 눌러야만 한다(지우기·파일 올리기 없음). 토큰은 서버에만 있다. 서버: worker/knowledge/modrinthconn.js. */
(function (root) {
  'use strict';
  var Ops = root.TaloricOps;
  if (!Ops) return;
  var MR = /모드\s*린스|modrinth/i;
  function classify(q) { q = String(q || ''); return !q.trim() || q.length > 1600 || !MR.test(q) ? null : { kind: 'ask' }; }
  function prompt(q) {
    return '사용자가 Modrinth 에 시키려는 일을 읽고 JSON 한 줄로만 답하세요(설명·코드 울타리 금지): {"intent":"projects 또는 collections 또는 create 또는 edit 또는 version 또는 none","project":"","title":"","summary":"","body":"","type":"mod","version":"","vname":"","changelog":""}\n'
      + '- projects: 내가 올린 프로젝트의 다운로드 수·팔로워·최근 업데이트를 보여 달라는 말. collections: 내 컬렉션 목록을 보여 달라는 말.\n'
      + '- create: 새 프로젝트를 만들어 달라는 말. title(이름), summary(한 줄 설명, 256자 이내), body(긴 설명, 없으면 빈 글), type(mod, modpack, resourcepack, shader, plugin, datapack 중 하나, 말이 없으면 mod). 사용자가 쓴 글자를 그대로 쓰고 지어내지 마세요.\n'
      + '- edit: 내 프로젝트의 이름·한 줄 설명·긴 설명을 고쳐 달라는 말. project 는 고칠 프로젝트의 현재 이름, 바꿀 것만 title(새 이름)·summary·body 에 사용자가 말한 그대로 넣고 나머지는 빈 글.\n'
      + '- version: 내 프로젝트 버전의 이름이나 변경 내용(changelog)을 고쳐 달라는 말. project, version(버전 번호, 말이 없으면 빈 글=가장 최근), vname(새 버전 이름), changelog(새 변경 내용).\n'
      + '- none: 그 밖의 말(질문, 설명, 사용법, 삭제 부탁, 파일·새 버전 올리기, 모드 검색).\n말은 한국어나 영어, 어떤 어순이어도 돼요.\n말: ' + String(q).slice(0, 1500);
  }
  function flow(q, c, item, signal) {
    return Ops.ai(prompt(q), signal).then(function (t) {
      var o = Ops.jsonOf(t); if (!o || ['projects', 'collections', 'create', 'edit', 'version'].indexOf(o.intent) < 0) return null;
      if (!item) return { lead: 'Modrinth를 연결해 주세요.', action: 'connect:modrinth' };
      var bad = function (r, j) {
        if (r.s === 429) return { lead: Ops.LINE.limit };
        if (j.error === 'expired') return { lead: 'Modrinth 허용 기간(14일)이 지났어요. 연결 페이지에서 다시 연결해 주세요.', action: 'connect:modrinth' };
        return { lead: j.error === 'unlinked' ? 'Modrinth 연결이 풀려 있어요. 연결 페이지에서 다시 연결해 주세요.' : Ops.lineFor(j.error) };
      };
      if (o.intent === 'create' || o.intent === 'edit' || o.intent === 'version') {
        var f = function (k, n) { return String(o[k] == null ? '' : o[k]).slice(0, n); };
        return Ops.post('modrinthplan', { op: o.intent, project: f('project', 100), title: f('title', 80), summary: f('summary', 300), body: f('body', 20001), type: f('type', 20), version: f('version', 40), vname: f('vname', 100), changelog: f('changelog', 20001) }, signal).then(function (r) {
          var j = r.j || {};
          if (j.status === 'blocked') return { lead: '할 수 없어요. ' + j.why };
          if (j.status === 'plan') return { lead: '이대로 할까요?', card: { svc: 'modrinth', type: 'mrplan', plan_id: j.plan_id, hash: j.hash, op: j.op, heading: j.heading, rows: j.rows } };
          return bad(r, j);
        });
      }
      return Ops.post('modrinthread', { kind: o.intent }, signal).then(function (r) {
        var j = r.j || {};
        if (r.s === 429) return { lead: Ops.LINE.limit };
        if (j.error === 'expired') return { lead: 'Modrinth 허용 기간(14일)이 지났어요. 연결 페이지에서 다시 연결해 주세요.', action: 'connect:modrinth' };
        if (j.error) return { lead: j.error === 'unlinked' ? 'Modrinth 연결이 풀려 있어요. 연결 페이지에서 다시 연결해 주세요.' : Ops.lineFor(j.error) };
        if (j.status === 'collections') return j.items.length ? { lead: '컬렉션 ' + j.items.length + '개예요.', card: { svc: 'modrinth', type: 'mrcol', items: j.items } } : { lead: '컬렉션이 없어요.' };
        return j.items.length ? { lead: '프로젝트 ' + j.items.length + '개, 다운로드는 모두 ' + num(j.totalDownloads) + '회예요.', card: { svc: 'modrinth', type: 'mrproj', items: j.items } } : { lead: '올린 프로젝트가 없어요.' };
      });
    }, function (e) { if (e && (e.name === 'AbortError' || e.message === 'stop')) throw e; return null; });
  }
  function num(n) { return String(Number(n) || 0).replace(/\B(?=(\d{3})+(?!\d))/g, ','); }
  function build(spec, O) {
    var card = O.el('div', 'calc-card gh-card'), body = O.el('div', 'cc-sec'), ul = O.el('ul', 'hf-list');
    if (spec.type === 'mrplan') {
      O.head(card, 'Modrinth', spec.heading);
      body.appendChild(O.dl(spec.rows));
      var btns = O.el('div', 'gh-btns'), go = O.mkBtn(spec.op === 'create' ? '만들기' : '고치기', 'pri'), no = O.mkBtn('취소'); btns.appendChild(go); btns.appendChild(no); body.appendChild(btns);
      var out = function (text, bad) { body.appendChild(O.el('p', 'gh-out' + (bad ? ' bad' : ''), text)); };
      no.addEventListener('click', function () { btns.remove(); out('취소했어요.'); });
      go.addEventListener('click', function () {
        go.disabled = no.disabled = true; go.textContent = '하는 중…';
        O.post('modrinthrun', { plan_id: spec.plan_id, hash: spec.hash }).then(function (r) {
          btns.remove();
          if (r.s !== 200 || !r.j.ok) return out(r.j && r.j.error === 'expired' ? 'Modrinth 허용 기간(14일)이 지났어요. 연결 페이지에서 다시 연결해 주세요.' : O.errText(r.j && r.j.error, r.j), true);
          out(spec.op === 'create' ? 'Modrinth에 임시 저장 초안으로 만들었어요.' : 'Modrinth에 반영했어요.');
          O.record(spec.op === 'create' ? 'modrinth.create' : 'modrinth.edit', spec.heading.slice(0, 80), {});
        }, function (e) { btns.remove(); out(O.errText(e && e.code), true); });
      });
      card.appendChild(body); return { el: card, focus: no };
    }
    if (spec.type === 'mrproj') {
      O.head(card, 'Modrinth', '내 프로젝트');
      spec.items.forEach(function (x) { var li = O.el('li', null, x.title); li.appendChild(O.el('span', 'hf-meta', ' 다운로드 ' + num(x.downloads) + ' · 팔로워 ' + num(x.followers) + (x.updated ? ' · ' + x.updated : ''))); ul.appendChild(li); });
    } else if (spec.type === 'mrcol') {
      O.head(card, 'Modrinth', '내 컬렉션');
      spec.items.forEach(function (x) { var li = O.el('li', null, x.name); li.appendChild(O.el('span', 'hf-meta', ' ' + x.count + '개')); ul.appendChild(li); });
    } else return null;
    body.appendChild(ul); card.appendChild(body); return { el: card, focus: null };
  }
  Ops.register({ id: 'modrinth', name: 'Modrinth', classify: classify, noConn: function () { return true; }, flow: flow, build: build });
  var api = { classify: classify, flow: flow, prompt: prompt, num: num };
  root.TaloricModrinth = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
