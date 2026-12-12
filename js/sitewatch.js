(function () {
  'use strict';

  // 설정 > 사이트 소식: 게임·도구 같은 주제를 골라 두면, 그 주제에 새 글이 올라오거나 글이 바뀔 때 알림함으로 짧게 알려 준다.
  // 서버에 표가 준비돼 있을 때만, 로그인한 사람에게만 탭이 생긴다. 글자는 전부 textContent 로만 넣는다.
  var A = window.TaloricAuth, S = window.TaloricSettings, Act = window.TaloricActions;
  if (!A || !S || !Act) return;   // 승인 창과 활동 기록(js/actions.js)이 없으면 소식 받기를 막아 둔다

  var LIMIT = 8;                 // 서버가 지키는 값과 같게 (taloric_site_sub_limit)
  var box = null, list = null, countEl = null, msgEl = null, topics = [], mine = {}, loading = false;

  function db() { return A.client(); }
  function signedIn() { return !!A.state().signedIn; }
  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  function say(text, bad) { if (!msgEl) return; msgEl.textContent = text || ''; msgEl.classList.toggle('bad', !!bad); }

  function errText(e) {
    var m = String((e && (e.message || e.details)) || '');
    if (m.indexOf('taloric_limit') >= 0) return '소식은 ' + LIMIT + '곳까지 받을 수 있어요. 안 보는 곳을 끄고 다시 해 주세요.';
    if (m.indexOf('taloric_bad_topic') >= 0) return '없는 주제예요. 목록을 새로 불러올게요.';
    if (m.indexOf('taloric_login') >= 0) return '로그인이 필요해요.';
    return '지금은 처리하지 못했어요. 잠시 뒤에 다시 해 주세요.';
  }

  function count() { return Object.keys(mine).length; }

  function paint() {
    if (!box) return;
    list.textContent = '';
    countEl.textContent = count() + ' / ' + LIMIT + '곳 받는 중';
    if (!topics.length) { list.appendChild(el('p', 'sw-empty', '주제 목록을 준비하는 중이에요. 몇 분 뒤에 설정을 다시 열어 주세요.')); return; }
    topics.forEach(function (t) {
      var on = !!mine[t.topic];
      var row = el('div', 'row');
      var box2 = el('div', 't');
      box2.appendChild(el('b', null, t.label));
      box2.appendChild(el('span', null, t.topic === 'new-games' ? '새 게임이 공개되면 알려 줘요.' : t.doc_count + '개 글이 있는 주제예요.'));
      var sw = el('button', 'sw');
      sw.type = 'button';
      sw.setAttribute('role', 'switch');
      sw.setAttribute('aria-checked', String(on));
      sw.setAttribute('aria-label', t.label + ' 소식 받기');
      sw.addEventListener('click', function () { toggle(t, sw); });
      row.appendChild(box2); row.appendChild(sw);
      list.appendChild(row);
    });
  }

  function subRpc(topic, on) {
    return db().then(function (c) { return c.rpc('taloric_site_subscribe', { p_topic: topic, p_on: on }); }).then(function (r) { if (r && r.error) throw r.error; return r; });
  }

  // 켜기는 비용(AI 요약)이 드는 일이라 먼저 보여 주고 승인받고, 끄기는 바로 하고 "되돌리기"를 띄운다 (js/actions.js)
  function toggle(t, sw) {
    var want = !mine[t.topic];
    sw.disabled = true;
    say('');
    Act.run({ kind: want ? 'site.subscribe' : 'site.unsubscribe', label: t.label + (want ? ' 소식을 받아요' : ' 소식을 껐어요'), before: { topic: t.topic, on: !want }, after: { topic: t.topic, on: want },
      preview: { title: t.label + ' 소식을 받을까요?', rows: [['주제', t.label], ['받는 곳', (count() + 1) + ' / ' + LIMIT + '곳']],
        note: '이 주제에 새 글이 올라오거나 글이 바뀌면 AI가 짧게 요약해서 알림함에 넣어요. 같은 주제는 6시간에 한 번까지, 바뀐 게 있을 때만이에요. 요약에 AI 비용이 조금 들어요.', okLabel: '받기' },
      act: function () { return subRpc(t.topic, want); } }).then(function (r) {
      if (r.cancelled) return;
      if (want) mine[t.topic] = true; else delete mine[t.topic];
      say(want ? t.label + ' 소식을 받아요. 바뀐 게 있을 때만 알림함에 한 번 알려 드려요.' : t.label + ' 소식을 껐어요.');
    }).catch(function (e) { say(errText(e), true); if (String((e && e.message) || '').indexOf('bad_topic') >= 0) load(); }).then(function () { paint(); });
  }

  // 활동 기록에서 되돌리기
  function undoSub(e) {
    var b = e.before || {};
    if (!b.topic) return Promise.reject(new Error('되돌릴 내용이 없어요.'));
    return subRpc(b.topic, !!b.on).then(function () { if (b.on) mine[b.topic] = true; else delete mine[b.topic]; paint(); }, function (er) { throw new Error(errText(er)); });
  }
  Act.register('site.subscribe', { undo: undoSub });
  Act.register('site.unsubscribe', { undo: undoSub });

  function load() {
    if (loading) return;
    loading = true;
    db().then(function (c) {
      return Promise.all([
        c.from('taloric_site_topics').select('topic,label,doc_count').order('label'),
        c.from('taloric_site_subs').select('topic')
      ]);
    }).then(function (rs) {
      loading = false;
      if (rs[0].error || rs[1].error) { if (box) say('목록을 불러오지 못했어요.', true); return; }
      topics = (rs[0].data || []).slice().sort(function (a, b) { return (a.topic === 'new-games' ? -1 : 0) - (b.topic === 'new-games' ? -1 : 0); });
      mine = {};
      (rs[1].data || []).forEach(function (r) { mine[r.topic] = true; });
      if (!box) build();
      paint();
    }).catch(function () { loading = false; });
  }

  function build() {
    box = S.addSection('사이트 소식');
    box.appendChild(el('p', null, '구독한 주제에 새 글이 올라오거나 글이 바뀌면 AI가 짧게 요약해서 알림함에 알려 줘요. 바뀐 게 있을 때만, 같은 주제는 6시간에 한 번까지예요.'));
    countEl = el('p', 'sw-count');
    list = el('div', 'sw-list');
    msgEl = el('p', 'wp-msg');
    msgEl.setAttribute('role', 'status');
    box.appendChild(countEl); box.appendChild(list); box.appendChild(msgEl);
    box.appendChild(el('p', 'sw-help', '"감시와 예약" 화면에서 먼저 말 걸기를 켜 둔 분께는, 사이트를 열 때 Taloric이 하루 한 번 먼저 말해 줘요. 기본은 꺼져 있고, 꺼져 있으면 알림함에만 쌓여요.'));
    var row = el('div', 'row');
    var t = el('div', 't');
    t.appendChild(el('b', null, '알림함'));
    t.appendChild(el('span', null, '받은 소식과 감시 알림을 봐요.'));
    var b = el('button', 'btn', '열기');
    b.type = 'button';
    b.addEventListener('click', function () {
      S.close();
      var w = document.getElementById('watchBtn');
      var p = document.getElementById('watchPanel');
      if (w && p && p.hidden) w.click();
    });
    row.appendChild(t); row.appendChild(b);
    box.appendChild(row);
  }

  function reset() {
    if (box) S.removeSection(box);
    box = list = countEl = msgEl = null;
    topics = []; mine = {};
  }

  A.onChange(function (s) { if (s.signedIn) load(); else reset(); });
  if (signedIn()) load();
})();
