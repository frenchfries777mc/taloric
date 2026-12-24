/* API 키 페이지(api.html): 내 키 목록과 오늘 사용량, 새 키 만들기(키는 만든 직후 한 번만 보인다), 폐기, 요청 예시 코드.
   서버는 지식 Worker 의 /apikeys(로그인 토큰으로 부른다). 키에는 한도가 없고 내 오늘 몫의 남은 비율만 보여 준다.
   사용자가 쓴 글(키 이름)은 항상 textContent 로만 넣는다. */
(function () {
  'use strict';
  var A = window.TaloricAuth, C = window.TALORIC_CONFIG || {};
  var $ = function (id) { return document.getElementById(id); };
  var base = String(C.knowledgeUrl || '').replace(/\/+$/, '');
  var keys = [], max = 3, lang = 'curl', lastFocus = null, loaded = false;

  $('baseUrl').textContent = base + '/v1';

  // ---- 요청 예시 ----
  function snippet(l) {
    var u = base + '/v1/ask';
    if (l === 'js') return 'const r = await fetch("' + u + '", {\n  method: "POST",\n  headers: {\n    Authorization: "Bearer tlrc_…",\n    "Content-Type": "application/json",\n  },\n  body: JSON.stringify({ q: "서고에서 게임 규칙 찾아줘" }),\n});\nconsole.log((await r.json()).answer);';
    if (l === 'py') return 'import requests\n\nr = requests.post(\n    "' + u + '",\n    headers={"Authorization": "Bearer tlrc_…"},\n    json={"q": "서고에서 게임 규칙 찾아줘"},\n)\nprint(r.json()["answer"])';
    return 'curl ' + u + ' \\\n  -H "Authorization: Bearer tlrc_…" \\\n  -H "Content-Type: application/json" \\\n  -d \'{"q":"서고에서 게임 규칙 찾아줘"}\'';
  }
  function paintCode() {
    $('snip').textContent = snippet(lang);
    $('snipCalc').textContent = 'curl ' + base + '/v1/calc -H "Authorization: Bearer tlrc_…" -H "Content-Type: application/json" -d \'{"q":"황금 물고기 10번 안에 나올 확률"}\'';
    Array.prototype.forEach.call($('lang').querySelectorAll('[role=tab]'), function (b) { b.setAttribute('aria-selected', String(b.getAttribute('data-l') === lang)); });
  }
  $('lang').addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('[role=tab]');
    if (b) { lang = b.getAttribute('data-l'); paintCode(); }
  });

  // ---- 복사 ----
  function copy(text, btn) {
    var done = function () { var t = btn.textContent; btn.textContent = '복사됨'; setTimeout(function () { btn.textContent = t; }, 1200); };
    var fallback = function () {
      var ta = document.createElement('textarea'); ta.value = text; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select();
      try { if (document.execCommand('copy')) done(); } catch (e) { /* 복사가 막힌 브라우저 */ }
      document.body.removeChild(ta);
    };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(done, fallback); else fallback();
  }
  $('copyCode').addEventListener('click', function () { copy($('snip').textContent, $('copyCode')); });
  $('copyKey').addEventListener('click', function () { copy($('shownKey').textContent, $('copyKey')); });

  // ---- 서버 ----
  function call(method, path, body) {
    return A.token().then(function (t) {
      if (!t || !base) throw new Error('auth');
      return fetch(base + path, { method: method, headers: { 'content-type': 'application/json', authorization: 'Bearer ' + t }, body: body === undefined ? undefined : JSON.stringify(body) });
    }).then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { return { status: r.status, json: j }; }); });
  }

  // ---- 목록 ----
  function ago(iso) {
    if (!iso) return '없음';
    var s = Math.max(0, (Date.now() - Date.parse(iso)) / 1000);
    if (s < 60) return '방금';
    if (s < 3600) return Math.floor(s / 60) + '분 전';
    if (s < 86400) return Math.floor(s / 3600) + '시간 전';
    return Math.floor(s / 86400) + '일 전';
  }
  function dateText(iso) {
    if (!iso) return '없음';
    var t = Date.parse(iso);
    if (t <= Date.now()) return '만료됨';
    var d = new Date(t + 9 * 3600000);
    return d.getUTCFullYear() + '-' + String(d.getUTCMonth() + 1).padStart(2, '0') + '-' + String(d.getUTCDate()).padStart(2, '0');
  }
  function cell(text, cls) { var td = document.createElement('td'); td.textContent = text; if (cls) td.className = cls; return td; }
  function draw(data) {
    keys = data.keys || []; max = data.max || 3;
    var live = keys.filter(function (k) { return !k.expires_at || Date.parse(k.expires_at) > Date.now(); }).length;
    var u = data.usage, left = u && !u.admin && typeof u.left === 'number' ? Math.max(0, Math.min(100, Math.round(u.left * 100))) : null;   // 키에는 한도가 없고 내 오늘 몫(채팅과 같은 몫)에서 깎인다
    $('sumLine').textContent = '키 ' + live + '/' + max + (u && u.admin ? ' · 오늘 제한 없음' : left == null ? '' : ' · 오늘 ' + (left > 0 ? Math.max(1, left) : 0) + '% 남음');
    $('sumLine').hidden = false;
    $('newKey').hidden = false; $('newKey').disabled = live >= max;
    var body = $('keysBody'); body.textContent = '';
    keys.forEach(function (k) {
      var tr = document.createElement('tr'), td = document.createElement('td'), b = document.createElement('button');
      tr.appendChild(cell(k.name)); tr.appendChild(cell(k.prefix + '…', 'mono'));
      tr.appendChild(cell(dateText(k.expires_at), 'wide')); tr.appendChild(cell(ago(k.last_used_at), 'wide'));
      b.type = 'button'; b.className = 'btn danger'; b.textContent = '폐기';
      var timer = 0;
      b.addEventListener('click', function () {
        if (b.getAttribute('data-c')) {   // 두 번 눌러야 폐기된다
          clearTimeout(timer); b.disabled = true;
          call('DELETE', '/apikeys/' + encodeURIComponent(k.id)).then(function (r) { if (r.status === 200) load(); else { b.disabled = false; b.removeAttribute('data-c'); b.textContent = '폐기'; } }, function () { b.disabled = false; });
          return;
        }
        b.setAttribute('data-c', '1'); b.textContent = '확인';
        timer = setTimeout(function () { b.removeAttribute('data-c'); b.textContent = '폐기'; }, 3000);
      });
      td.appendChild(b); tr.appendChild(td); body.appendChild(tr);
    });
    $('keysEmpty').hidden = keys.length > 0;
    $('keysBox').hidden = false; $('keysErr').hidden = true;
  }
  function load() {
    return call('GET', '/apikeys').then(function (r) {
      if (r.status === 200) { loaded = true; draw(r.json); } else fail();
    }, fail);
  }
  function fail() { $('keysErr').hidden = loaded; }

  // ---- 로그인 상태 ----
  function paintAuth(s) {
    var inn = !!(s && s.signedIn);
    $('loginBtn').hidden = inn;
    if (!inn) { $('newKey').hidden = true; $('sumLine').hidden = true; $('keysBox').hidden = true; $('keysErr').hidden = true; loaded = false; return; }
    load();
  }
  $('loginBtn').addEventListener('click', function () { if (window.TaloricLogin) window.TaloricLogin.open({ reason: 'API 키는 로그인하면 만들 수 있어요.' }); });

  // ---- 새 키 창 ----
  function openDlg() {
    lastFocus = document.activeElement;
    $('dlgMake').hidden = false; $('dlgShow').hidden = true; $('dlgErr').hidden = true;
    $('kName').value = ''; $('kDays').value = '30'; $('dlgCreate').disabled = false;
    $('dlgBack').hidden = false; $('kName').focus();
  }
  function closeDlg() {
    $('dlgBack').hidden = true; $('shownKey').textContent = '';   // 키 원문을 화면에 남기지 않는다
    if (lastFocus && lastFocus.focus && document.contains(lastFocus) && !lastFocus.hidden) lastFocus.focus();
  }
  function create() {
    var name = $('kName').value.trim();
    if (!name) { $('dlgErr').textContent = '이름을 적어 주세요.'; $('dlgErr').hidden = false; $('kName').focus(); return; }
    $('dlgCreate').disabled = true; $('dlgErr').hidden = true;
    call('POST', '/apikeys', { name: name, days: parseInt($('kDays').value, 10) }).then(function (r) {
      if (r.status === 201 && r.json && r.json.key) {
        $('shownName').textContent = r.json.name; $('shownKey').textContent = r.json.key;
        $('dlgMake').hidden = true; $('dlgShow').hidden = false; $('copyKey').focus();
        load();
      } else {
        $('dlgErr').textContent = r.status === 409 ? '키는 ' + max + '개까지 만들 수 있어요.' : '만들지 못했어요. 잠시 뒤에 다시 해 주세요.';
        $('dlgErr').hidden = false; $('dlgCreate').disabled = false;
      }
    }, function () { $('dlgErr').textContent = '만들지 못했어요. 잠시 뒤에 다시 해 주세요.'; $('dlgErr').hidden = false; $('dlgCreate').disabled = false; });
  }
  $('newKey').addEventListener('click', openDlg);
  $('dlgCancel').addEventListener('click', closeDlg);
  $('dlgDone').addEventListener('click', closeDlg);
  $('dlgCreate').addEventListener('click', create);
  $('kName').addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); create(); } });
  $('dlgBack').addEventListener('mousedown', function (e) { if (e.target === $('dlgBack') && !$('dlgMake').hidden) closeDlg(); });   // 키를 보여 주는 중에는 바깥을 눌러도 닫히지 않는다(실수로 놓치지 않게)
  document.addEventListener('keydown', function (e) {
    if ($('dlgBack').hidden) return;
    if (e.key === 'Escape') { if (!$('dlgMake').hidden) { e.preventDefault(); closeDlg(); } return; }
    if (e.key !== 'Tab') return;
    var f = Array.prototype.filter.call($('dlg').querySelectorAll('button, input, select'), function (n) { return !n.disabled && n.getClientRects().length > 0; });
    if (!f.length) return;
    var first = f[0], last = f[f.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  });

  paintCode();
  paintAuth(A ? A.state() : null);
  if (A) { A.onChange(paintAuth); A.init(); }
})();
