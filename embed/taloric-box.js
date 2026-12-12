/* 도구 속 Taloric 질문창 (의존 없음, 약 7KB)
   붙이는 법: 페이지의 </body> 앞에 한 줄.
     <script src="https://taloric.frenchfries777.com/embed/taloric-box.js" defer data-tool="스틱시움"></script>
   - 오른쪽 아래 「Taloric」 단추를 누르면 작은 질문창이 열린다. 사용자가 보내기를 눌러야 AI 가 불린다(자동 호출 없음).
   - 같은 브라우저에서 frenchfries777.com 에 로그인해 있으면 그 허브 계정의 오늘 몫으로 답하고(Taloric 채팅과 같은 몫), 로그인하지 않았으면 무료 답이 나온다.
   - 도구가 아는 정보를 질문에 같이 보내려면 페이지에서 정해 준다(질문을 보낼 때마다 새로 읽는다):
       TaloricBox.setContext(function () { return { 판: 3, 체력: 12, 상태: '전투 중' }; });   // 또는 객체/글 그대로
     페이지 제목과 주소(쿼리 없이)는 자동으로 같이 간다(data-no-page 로 끈다). 서버는 context 를 3,000자로 자르고 "읽을 자료"로만 AI 에게 보인다.
   - 로그인 토큰: 같은 Supabase 로그인(localStorage 의 sb-…-auth-token)을 읽는다. 사이트가 토큰을 따로 갖고 있으면 TaloricBox.setToken(function () { return 토큰 또는 Promise; }).
     토큰은 이 창이 질문을 보낼 때 Taloric 서버로만 간다. 저장하거나 다른 곳에 보내지 않는다. 질문과 답도 저장하지 않는다(창을 닫으면 사라진다).
   - 끄기: localStorage 'taloric.box' = '0', 또는 TaloricBox.setEnabled(false).
   - 선택 사항(script 태그의 data- 속성): data-api="https://…" Taloric 서버 주소, data-tool="도구 이름", data-label="단추 글자", data-no-page, data-allow-frame(iframe 안에서도 띄움) */
(function (root) {
  'use strict';
  var API_DEFAULT = 'https://taloric-knowledge.frenchfries777mc.workers.dev', SW = 'taloric.box', Q_MAX = 4000;
  var ERR = {
    daily_limit: '오늘 쓸 수 있는 양을 다 썼어요. 내일 다시 해 주세요.',
    rate_limited: '요청이 너무 많아요. 조금 뒤에 다시 해 주세요.',
    big: '질문이 너무 길어요. 줄여서 다시 해 주세요.',
    net: '인터넷 연결이 끊겼어요.'
  };
  function errText(code) { return ERR[code] || '지금은 답할 수 없어요. 조금 뒤에 다시 해 주세요.'; }

  // 저장소에서 쓸 수 있는 로그인 토큰 찾기(Supabase 세션: sb-…-auth-token). 만료된 것은 건너뛴다.
  function findToken(storage, nowSec) {
    try {
      for (var i = 0; i < storage.length; i++) {
        var k = storage.key(i);
        if (!/^sb-[\w-]+-auth-token$/.test(k)) continue;
        var j = JSON.parse(storage.getItem(k) || 'null'), s = j && (j.access_token ? j : (j.currentSession || null));
        if (s && typeof s.access_token === 'string' && /^[\w.\-]{20,16000}$/.test(s.access_token) && (!s.expires_at || s.expires_at > nowSec + 20)) return s.access_token;
      }
    } catch (e) { /* 없는 것으로 */ }
    return '';
  }
  function pageInfo(loc, title) { return { 페이지: String(title || '').replace(/\s+/g, ' ').trim().slice(0, 80), 주소: String(loc.origin + loc.pathname).slice(0, 200) }; }
  // 보낼 몸. context 는 페이지가 준 것 위에 자동 정보를 아래에 둔다(페이지가 준 값이 이긴다).
  function buildBody(q, tool, custom, page) {
    var ctx = {}, k;
    if (page) for (k in page) ctx[k] = page[k];
    if (custom && typeof custom === 'object' && !Array.isArray(custom)) for (k in custom) ctx[k] = custom[k];
    else if (typeof custom === 'string' && custom) ctx['정보'] = custom;
    var b = { q: String(q).slice(0, Q_MAX), context: ctx };
    if (tool) b.tool = String(tool).slice(0, 60);
    return b;
  }
  var api = { findToken: findToken, pageInfo: pageInfo, buildBody: buildBody, errText: errText };
  var doc = root.document;
  if (typeof module !== 'undefined' && module.exports) { module.exports = api; return; }
  if (!doc || root.__taloricBoxLoaded) return;
  root.__taloricBoxLoaded = true;

  var me = doc.currentScript, opt = function (k) { return me && me.getAttribute('data-' + k) || ''; };
  var base = String(opt('api') || API_DEFAULT).replace(/\/+$/, '');
  var tool = opt('tool'), label = opt('label') || 'Taloric', withPage = !(me && me.hasAttribute('data-no-page'));
  if (!/^https:\/\/|^http:\/\/localhost[:/]/.test(base)) return;
  if (root.top !== root.self && !(me && me.hasAttribute('data-allow-frame'))) return;
  var ctxSrc = null, tokSrc = null, enabled = true;
  function isOn() { try { return root.localStorage.getItem(SW) !== '0'; } catch (e) { return true; } }
  var host = null, shadow = null, panel = null, busy = false, out, input, sendBtn, useEl;
  root.TaloricBox = {
    setContext: function (v) { ctxSrc = v; }, setToken: function (v) { tokSrc = v; },
    setEnabled: function (v) { enabled = !!v; try { root.localStorage.setItem(SW, v ? '1' : '0'); } catch (e) { /* 무시 */ } if (host) host.style.display = v ? '' : 'none'; },
    enabled: function () { return enabled && isOn(); }
  };
  if (!isOn()) return;

  function getToken() {
    var t = '';
    try { t = typeof tokSrc === 'function' ? tokSrc() : (typeof root.TaloricBoxToken === 'function' ? root.TaloricBoxToken() : ''); } catch (e) { t = ''; }
    return Promise.resolve(t).then(function (v) { return typeof v === 'string' && v ? v : findToken(root.localStorage, Date.now() / 1000); }, function () { return ''; });
  }
  function readCtx() { try { return typeof ctxSrc === 'function' ? ctxSrc() : ctxSrc; } catch (e) { return null; } }
  function call(path, method, token, body) {
    var h = { 'content-type': 'application/json' }; if (token) h.authorization = 'Bearer ' + token;
    var ctl = typeof AbortController !== 'undefined' ? new AbortController() : null, timer = ctl ? setTimeout(function () { ctl.abort(); }, 60000) : null;
    return fetch(base + path, { method: method, headers: h, body: body ? JSON.stringify(body) : undefined, signal: ctl ? ctl.signal : undefined }).then(function (r) {
      if (timer) clearTimeout(timer);
      return r.json().catch(function () { return {}; }).then(function (j) { return { status: r.status, j: j || {} }; });
    }, function () { if (timer) clearTimeout(timer); return { status: 0, j: { error: 'net' } }; });
  }
  function showUsage(u) {
    if (!useEl) return;
    useEl.textContent = u && u.unlimited ? '오늘 제한 없음' : (u && u.signedIn && typeof u.pct === 'number' ? '오늘 ' + u.pct + '% 남음' : '');
  }

  var CSS = ':host{all:initial}*{box-sizing:border-box}' +
    '.fab{position:fixed;right:16px;bottom:16px;z-index:2147482000;min-width:88px;height:40px;padding:0 16px;border:1px solid #1d8f3d;border-radius:8px;background:#b5e61d;color:#000;font:600 14px/1 system-ui,-apple-system,"Segoe UI","Malgun Gothic",sans-serif;cursor:pointer;box-shadow:0 2px 8px rgba(0,0,0,.35)}' +
    '.box{position:fixed;right:16px;bottom:64px;z-index:2147482001;width:min(360px,calc(100vw - 32px));max-height:min(520px,calc(100vh - 88px));display:flex;flex-direction:column;border:1px solid #3a3d44;border-radius:10px;background:#16181d;color:#e8e9ec;font:14px/1.5 system-ui,-apple-system,"Segoe UI","Malgun Gothic",sans-serif;box-shadow:0 8px 28px rgba(0,0,0,.5)}' +
    '.box[hidden]{display:none}.hd{display:flex;align-items:center;gap:8px;padding:10px 12px;border-bottom:1px solid #2b2e35}.hd b{flex:1;font-size:14px}.hd span{font-size:12px;color:#9aa0aa}' +
    '.x{width:32px;height:32px;border:0;border-radius:6px;background:transparent;color:#e8e9ec;font-size:18px;cursor:pointer}' +
    '.out{flex:1;overflow:auto;padding:12px;white-space:pre-wrap;word-break:break-word;min-height:56px}.out:empty{display:none}.out .q{color:#9aa0aa;margin-bottom:8px}.out .err{color:#ff8a80}' +
    '.out a{color:#b5e61d;display:block;font-size:13px;margin-top:4px}' +
    '.row{display:flex;gap:8px;padding:10px 12px;border-top:1px solid #2b2e35}.row textarea{flex:1;height:40px;min-height:40px;max-height:96px;resize:none;border:1px solid #3a3d44;border-radius:8px;background:#0f1013;color:#e8e9ec;padding:9px 10px;font:inherit}' +
    '.row button{width:64px;height:40px;border:1px solid #1d8f3d;border-radius:8px;background:#b5e61d;color:#000;font:600 14px/1 inherit;cursor:pointer}.row button:disabled{opacity:.5;cursor:default}';

  function mount() {
    if (host || !doc.body) return;
    host = doc.createElement('div'); host.setAttribute('data-no-taloric', '');
    shadow = host.attachShadow ? host.attachShadow({ mode: 'open' }) : host;
    var st = doc.createElement('style'); st.textContent = CSS; shadow.appendChild(st);
    var fab = doc.createElement('button'); fab.type = 'button'; fab.className = 'fab'; fab.textContent = label; fab.setAttribute('aria-label', 'Taloric 질문창 열기');
    panel = doc.createElement('div'); panel.className = 'box'; panel.hidden = true; panel.setAttribute('role', 'dialog'); panel.setAttribute('aria-label', 'Taloric');
    var hd = doc.createElement('div'); hd.className = 'hd';
    var title = doc.createElement('b'); title.textContent = 'Taloric'; useEl = doc.createElement('span');
    var x = doc.createElement('button'); x.type = 'button'; x.className = 'x'; x.textContent = '×'; x.setAttribute('aria-label', '닫기');
    hd.appendChild(title); hd.appendChild(useEl); hd.appendChild(x);
    out = doc.createElement('div'); out.className = 'out'; out.setAttribute('aria-live', 'polite');
    var row = doc.createElement('div'); row.className = 'row';
    input = doc.createElement('textarea'); input.maxLength = Q_MAX; input.rows = 1; input.setAttribute('aria-label', '질문');
    sendBtn = doc.createElement('button'); sendBtn.type = 'button'; sendBtn.textContent = '묻기';
    row.appendChild(input); row.appendChild(sendBtn);
    panel.appendChild(hd); panel.appendChild(out); panel.appendChild(row);
    shadow.appendChild(fab); shadow.appendChild(panel);
    doc.body.appendChild(host);
    var opened = false;
    function toggle(on) {
      panel.hidden = !on; if (on) { input.focus(); if (!opened) { opened = true; refreshUsage(); } }
    }
    fab.addEventListener('click', function () { toggle(panel.hidden); });
    x.addEventListener('click', function () { toggle(false); fab.focus(); });
    sendBtn.addEventListener('click', send);
    input.addEventListener('keydown', function (e) { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(); } else if (e.key === 'Escape') toggle(false); });
    if (!enabled) host.style.display = 'none';
  }
  function refreshUsage() {
    getToken().then(function (t) { if (!t) return showUsage(null); return call('/site/usage', 'GET', t).then(function (r) { showUsage(r.status === 200 ? r.j.usage : null); }); });
  }
  function line(cls, text) { var d = doc.createElement('div'); d.className = cls; d.textContent = text; out.appendChild(d); out.scrollTop = out.scrollHeight; return d; }
  function send() {
    var q = input.value.replace(/[ \t]+\n/g, '\n').trim();   // 코드는 줄바꿈을 지킨다
    if (!q || busy) return;
    busy = true; sendBtn.disabled = true; out.textContent = ''; line('q', q); var wait = line('', '…'); input.value = '';
    var body = buildBody(q, tool, readCtx(), withPage ? pageInfo(root.location, doc.title) : null);
    getToken().then(function (t) {
      return call('/site/ask', 'POST', t, body).then(function (r) {
        if (r.status === 401 && t) return call('/site/ask', 'POST', '', body);   // 로그인이 풀렸으면 로그인 없이 한 번 더
        return r;
      });
    }).then(function (r) {
      wait.remove();
      if (r.status === 200 && r.j.answer) {
        line('', r.j.answer);
        (r.j.sources || []).slice(0, 3).forEach(function (s) {
          if (!/^https:\/\/(([a-z0-9-]+\.)*frenchfries777\.com|ko\.wikipedia\.org)\//i.test(String(s.url))) return;
          var a = doc.createElement('a'); a.href = s.url; a.target = '_blank'; a.rel = 'noopener'; a.textContent = String(s.title).slice(0, 60); out.appendChild(a);
        });
        showUsage(r.j.usage);
      } else { line('err', errText(r.j.error)); if (r.j.usage) showUsage(r.j.usage); }
    }).then(function () { busy = false; sendBtn.disabled = false; input.focus(); });
  }
  if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', mount); else mount();
})(typeof window !== 'undefined' ? window : globalThis);
