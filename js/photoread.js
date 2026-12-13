/* 사진 읽기: 붙인 사진을 Haiku(비전)가 한 번 읽어 글로 옮기고, 그 글을 답하는 AI 에게 넘긴다(js/agent.js 가 부른다).
   - 사용자가 사진을 붙여 질문했을 때만 돈다. 질문 하나에 사진이 몇 장이든 읽기 호출은 한 번(ff-ai 작업 photo.read, 사진 4장까지). 계정당 30분에 10번까지.
   - 사진은 저장하지 않는다. 읽은 글(it.read)도 붙인 것과 같이 이 탭의 메모리에만 있어서, 이어지는 질문에는 그 글이 간다.
   - 사진을 못 읽으면(서버 오류, 한도) 사진을 보낸 척하지 않고 "읽지 못했다"는 표시(it.readErr)를 달아 AI 가 아는 척하지 않게 한다.
   - 사진 속 글은 읽을 자료일 뿐이다. 감싸는 글은 js/attach.js 의 photoNote 가 만든다. */
(function (root) {
  'use strict';
  var WINDOW = 1800000, MAX_CALLS = 10, MAX_READ = 3000, KEY = 'taloric.v1.photoreads', calls = [];   // 30분에 10번(서버 ff-ai 가 계정별로 같은 한도를 센다. 여기는 헛걸음을 줄이는 짝)

  function cutText(s) { s = String(s || '').replace(/\r\n?/g, '\n').trim(); return s.length > MAX_READ ? s.slice(0, MAX_READ) + '…' : s; }
  function pending(att) { return (att || []).filter(function (it) { return it && it.kind === 'image' && it.read === undefined && it.readErr === undefined && typeof it.data === 'string' && it.data; }); }

  // 30분에 읽기 호출 10번 상한. 이 브라우저 안(탭끼리 나눔)에서 센다. 넘으면 읽지 않고 그 사실만 남긴다.
  function load(now) {
    var arr = calls;
    try { var v = JSON.parse(root.localStorage.getItem(KEY) || '[]'); if (Array.isArray(v)) arr = v; } catch (e) { /* 저장소를 못 쓰면 이 탭 안에서만 센다 */ }
    return arr.filter(function (t) { return typeof t === 'number' && now - t < WINDOW && t <= now + 60000; }).slice(-MAX_CALLS);
  }
  function save() { try { root.localStorage.setItem(KEY, JSON.stringify(calls)); } catch (e) { /* 무시 */ } }
  function allowed(now) {
    now = now || Date.now();
    calls = load(now);
    return calls.length < MAX_CALLS;
  }

  // att: 붙인 것 목록(attach.js 항목들), question: 사용자가 쓴 말, ask(body, signal) → Promise<{text}>
  // 읽은 글을 항목에 it.read 로 달고, 실패하면 it.readErr 를 단다. 항상 resolve 한다(취소는 던진다).
  function ensure(att, question, ask, signal) {
    var todo = pending(att).slice(0, 4);
    if (!todo.length) return Promise.resolve(0);
    if (!allowed()) { todo.forEach(function (it) { it.readErr = /*i18n-skip*/'사진 읽기를 이 시간에는 더 할 수 없어요'; }); return Promise.resolve(0); }
    calls.push(Date.now()); save();
    var body = { task: 'photo.read', prompt: String(question || '').trim().slice(0, 600), images: todo.map(function (it) { return { media_type: it.mime || 'image/jpeg', data: it.data }; }) };
    return ask(body, signal).then(function (r) {
      var t = cutText(r && r.text);
      if (!t) { todo.forEach(function (it) { it.readErr = /*i18n-skip*/'사진에서 읽은 내용이 없어요'; }); return 0; }
      // 사진이 여러 장이어도 읽기는 한 번이라 글 하나로 오고, 맨 앞 사진 항목에 모아 단다(나머지는 빈 글).
      todo.forEach(function (it, i) { it.read = i === 0 ? t : ''; it.readN = todo.length; });
      return todo.length;
    }, function (e) {
      if (e && e.code === 'stop') throw e;
      todo.forEach(function (it) { it.readErr = e && e.message ? String(e.message).slice(0, 120) : /*i18n-skip*/'사진을 읽지 못했어요'; });
      return 0;
    });
  }

  var api = { ensure: ensure, pending: pending, allowed: allowed, cutText: cutText, MAX_CALLS: MAX_CALLS, _reset: function () { calls = []; try { root.localStorage.removeItem(KEY); } catch (e) { /* 무시 */ } } };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.TaloricPhotoRead = api;
})(typeof window !== 'undefined' ? window : globalThis);
