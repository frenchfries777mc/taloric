/* 서고 MCP 허용 화면(mcp-connect.html): Claude·ChatGPT 같은 앱이 Taloric 서고를 읽게 허용한다.
   주소의 값(앱이 보낸 요청)을 그대로 Worker 의 /mcp/oauth/approve 에 보내 확인하고, 허용하면 받은 주소로 앱에 돌려보낸다.
   앱 이름은 글자로만 넣는다. 돌아갈 주소는 Worker 가 등록된 것인지 확인해 준 것만 쓴다. */
(function () {
  'use strict';
  var A = window.TaloricAuth, C = window.TALORIC_CONFIG || {};
  var $ = function (id) { return document.getElementById(id); };
  var base = String(C.knowledgeUrl || '').replace(/\/+$/, '');
  var FIELDS = ['client_id', 'redirect_uri', 'response_type', 'state', 'code_challenge', 'code_challenge_method', 'scope', 'resource'];
  var req = {}, shown = false, busy = false;
  var sp = new URLSearchParams(location.search);
  FIELDS.forEach(function (k) { if (sp.has(k)) req[k] = sp.get(k); });
  try { history.replaceState(null, '', location.pathname); } catch (e) { /* 주소 정리는 못 해도 된다 */ }

  function fail() { $('err').hidden = false; $('yes').hidden = true; }
  function call(confirm) {
    return A.token().then(function (t) {
      if (!t || !base) throw new Error('auth');
      var body = {}; FIELDS.forEach(function (k) { if (req[k]) body[k] = req[k]; }); body.confirm = !!confirm;
      return fetch(base + '/mcp/oauth/approve', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + t }, body: JSON.stringify(body) });
    }).then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { return { status: r.status, json: j }; }); });
  }
  function paint(s) {
    var inn = !!(s && s.signedIn);
    $('loginBtn').hidden = inn; $('yes').hidden = !inn || !shown;
    if (!inn || shown || busy) return;
    busy = true;
    call(false).then(function (r) {
      busy = false;
      if (r.status === 200 && r.json && r.json.client) { $('who').textContent = r.json.client; $('host').textContent = r.json.host || ''; shown = true; $('yes').hidden = false; }
      else fail();
    }, function () { busy = false; fail(); });
  }
  $('loginBtn').addEventListener('click', function () { if (window.TaloricLogin) window.TaloricLogin.open({ reason: '서고를 연결하려면 로그인해 주세요.' }); });
  $('no').addEventListener('click', function () {
    var u; try { u = new URL(req.redirect_uri); u.searchParams.set('error', 'access_denied'); if (req.state) u.searchParams.set('state', req.state); } catch (e) { u = null; }
    // 돌아갈 주소는 허용 때만 서버가 확인해 준다. 취소는 확인 없이 갈 수 없으니 먼저 서버에 물어 등록된 주소인지 본 뒤에만 보낸다.
    call(false).then(function (r) { if (r.status === 200 && u) location.replace(u.toString()); else location.replace('./'); }, function () { location.replace('./'); });
  });
  $('yes').addEventListener('click', function () {
    if (busy) return; busy = true; $('yes').disabled = true;
    call(true).then(function (r) {
      if (r.status === 200 && r.json && typeof r.json.redirect === 'string') location.replace(r.json.redirect);
      else { busy = false; $('yes').disabled = false; fail(); }
    }, function () { busy = false; $('yes').disabled = false; fail(); });
  });
  if (!req.client_id || !req.redirect_uri) fail(); else { paint(A ? A.state() : null); if (A) { A.onChange(paint); A.init(); } }
})();
