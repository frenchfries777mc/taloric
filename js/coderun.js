/* 코드 실행 확인 (TaloricCodeRun): 코딩 답에 든 짧은 JS·파이썬 코드를 서버 샌드박스(Worker /run → Oracle 도구 서버)에서 실제로 돌려 결과를 답 아래에 붙인다.
   - 답은 이미 화면에 있다. 확인은 그 뒤에 따로 불러서 붙이니 답이 늦어지지 않는다. 한 번 불러서 6.5초 안에 안 오거나, 서버가 꺼져 있거나 자리가 없으면 아무것도 안 붙인다.
   - 부르는 때: 로그인했고, 방금 받은 답에 ```js 또는 ```python 코드 블록이 있고, 브라우저 화면·서버·입력을 기다리는 코드가 아닐 때만(돌려 봐도 뜻이 없다). 코드는 맨 앞 블록 하나만.
   - 코드와 결과는 믿지 않는다: 결과는 textContent 로만 넣는다. 서버에 저장하지 않는다.
   순수 함수(blocks, pick)는 Node 에서도 돈다(test/coderun.test.js). */
(function (root) {
  'use strict';
  var LANG = { js: 'js', javascript: 'js', node: 'js', mjs: 'js', python: 'python', py: 'python', python3: 'python' };
  var CODE_MAX = 6000, TIMEOUT = 6500;
  // 돌려 봐도 뜻이 없는 코드: 입력을 기다림, 브라우저·화면·서버, 네트워크·시스템 호출
  var SKIP = /\binput\s*\(|\bprompt\s*\(|\balert\s*\(|readline|process\.stdin|sys\.stdin|\bdocument\.|\bwindow\.|localStorage|require\(\s*['"](?:express|http|https|net|child_process|readline)['"]\)|from\s+(?:flask|django|fastapi|tkinter|pygame|requests|aiohttp)\b|import\s+(?:flask|tkinter|pygame|requests|socket|subprocess)\b|\bfetch\s*\(|\bXMLHttpRequest\b|urllib|\bsocket\b|subprocess|os\.system|\bsleep\s*\(\s*(?:[3-9]|\d\d)/;

  function cfgUrl() { var c = root.TALORIC_CONFIG || {}; return String(c.knowledgeUrl || '').replace(/\/+$/, ''); }
  function signedIn() { return !!(root.TaloricAuth && root.TaloricAuth.state && root.TaloricAuth.state().signedIn); }
  function available() { return !!cfgUrl() && signedIn() && typeof root.fetch === 'function'; }
  function el(tag, cls, text) { var e = root.document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }

  // ---- 순수 함수 ----
  // 글의 ``` 코드 블록들: [{ lang, code }]
  function blocks(text) {
    var lines = String(text == null ? '' : text).split('\n'), out = [], i = 0, m;
    while (i < lines.length) {
      m = /^\s{0,3}(```|~~~)\s*([\w+-]*)\s*$/.exec(lines[i]);
      if (!m) { i++; continue; }
      var buf = []; i++;
      while (i < lines.length && !new RegExp('^\\s{0,3}' + m[1]).test(lines[i])) buf.push(lines[i++]);
      i++;
      out.push({ lang: m[2].toLowerCase(), code: buf.join('\n') });
    }
    return out;
  }
  // 돌려 볼 코드 하나: 맨 앞의 JS·파이썬 블록. 없거나 돌려 볼 뜻이 없으면 null.
  function pick(text) {
    var all = blocks(text);
    for (var i = 0; i < all.length; i++) {
      var l = LANG[all[i].lang]; if (!l) continue;
      var c = all[i].code.replace(/\s+$/, '');
      if (!c.trim() || c.length > CODE_MAX || SKIP.test(c)) return null;
      return { lang: l, code: c };
    }
    return null;
  }
  function secs(ms) { var s = Math.max(Number(ms) || 0, 0) / 1000; return s < 0.1 ? '0.1초 안' : s.toFixed(1) + '초'; }
  // 결과 → { head, body, bad }. 모양이 이상하면 null.
  function summarize(r) {
    if (!r || typeof r !== 'object') return null;
    var out = String(r.out == null ? '' : r.out).replace(/\s+$/, ''), err = String(r.err == null ? '' : r.err).replace(/\s+$/, '');
    if (r.timedOut) return { head: '3초 안에 끝나지 않았어요', body: out, bad: true };
    if (r.ok) return { head: out ? '실행 결과 · ' + secs(r.ms) : '오류 없이 끝났어요 · ' + secs(r.ms), body: out, bad: false };
    return { head: '실행하니 오류가 났어요 · ' + secs(r.ms), body: (out ? out + '\n' : '') + err.split('\n').slice(-8).join('\n'), bad: true };
  }

  // ---- 화면 ----
  function call(c) {
    var A = root.TaloricAuth;
    return A.token().then(function (t) {
      if (!t) throw new Error('login');
      var ctl = typeof AbortController === 'function' ? new AbortController() : null, timer = setTimeout(function () { if (ctl) ctl.abort(); }, TIMEOUT);
      return root.fetch(cfgUrl() + '/run', { method: 'POST', signal: ctl ? ctl.signal : undefined, headers: { 'content-type': 'application/json', authorization: 'Bearer ' + t }, body: JSON.stringify(c) })
        .then(function (r) { clearTimeout(timer); return r.json().then(function (j) { return { status: r.status, j: j }; }); }, function (e) { clearTimeout(timer); throw e; });
    });
  }
  // 코드 한 덩어리를 서버 샌드박스에서 돌려 결과(run)만 돌려준다. 꺼져 있거나 자리가 없거나 늦으면 null(부르는 쪽이 그냥 지나간다).
  function exec(c) {
    if (!available()) return Promise.resolve(null);
    return call(c).then(function (x) { return x && x.status === 200 && x.j && x.j.ok === true && x.j.run ? x.j.run : null; }, function () { return null; });
  }
  // 짜고 돌려 보고 고치기(codefix.js)가 이미 돌려 본 결과: 같은 글이면 attach 가 다시 돌리지 않고 이것을 쓴다(분당 한도 아낌).
  var memo = null;
  function remember(text, run, fixed) { memo = run ? { text: String(text), run: run, fixed: !!fixed } : null; }
  // 방금 받은 답(node = 말풍선 묶음, text = 답 글) 아래에 실행 결과를 붙인다. 아무것도 붙일 게 없으면 null.
  function attach(node, text) {
    if (!node || !available()) return Promise.resolve(null);
    var c = pick(text);
    if (!c) return Promise.resolve(null);
    var m = memo && memo.text === String(text) ? memo : null; memo = null;
    return (m ? Promise.resolve({ status: 200, j: { ok: true, run: m.run } }) : call(c)).then(function (x) {
      if (!x || x.status !== 200 || !x.j || x.j.ok !== true) return null;
      var s = summarize(x.j.run);
      if (s && m && m.fixed && !s.bad) s.head = '돌려 보고 고친 코드예요 · ' + s.head.replace(/^실행 결과 · |^오류 없이 끝났어요 · /, '');
      if (!s || !node.isConnected && node.isConnected !== undefined) return null;
      var box = el('div', 'coderun' + (s.bad ? ' bad' : ''));
      box.setAttribute('role', 'status');
      box.appendChild(el('div', 'coderun-h', s.head));
      if (s.body) box.appendChild(el('pre', 'coderun-o', s.body));
      var fb = node.querySelector ? node.querySelector(':scope > .fb') : null;
      if (fb && fb.parentNode === node) node.insertBefore(box, fb); else node.appendChild(box);
      return box;
    }).catch(function () { return null; });
  }

  var api = { blocks: blocks, pick: pick, summarize: summarize, attach: attach, exec: exec, available: available, remember: remember };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.TaloricCodeRun = api;
})(typeof window !== 'undefined' ? window : globalThis);
