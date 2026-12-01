/* Taloric × GitHub (화면 쪽). 대화 안에 내장돼 있어서 칩도 메뉴도 새 설정 스위치도 없다(「계정」 탭에 줄 하나만).
   "로그인 비밀번호 비교 고쳐서 PR 열어 줘", "14번 합쳐 줘", "notes-2027 저장소 만들어 줘"를 알아보고 knowledge Worker 의 /github/* 로 한다.
   이 파일이 하는 일:
   1) 말이 GitHub 일인지 글자 규칙으로 알아본다(애매하면 부르지 않는다. 방법을 묻는 질문은 평소 답으로).
   2) 연결 전이면 한 줄 + 단추 하나. 연결(새 탭 → GitHub 승인 → 돌아와서 이 브라우저임을 확인)과 해제.
   3) PR 만들기: Worker 가 준 글(파일 목록 → 고칠 글)을 AI(Haiku)에게 도구 없이 한 번씩 보내고, 받은 글을 Worker 에 돌려준다. Worker 가 검사해서 만든 계획만 확인 카드로 보여 준다.
   4) 확인 카드(가지 만들고 PR 열기, 합치기, 저장소 만들기): 누를 때만 Worker 가 저장해 둔 계획 그대로 실행한다. 이 파일은 GitHub 토큰을 받지도 만지지도 않는다.
   GitHub 답과 카드는 AI 회의·기억·공유·서버 대화 동기화에서 뺀다(비공개 코드가 섞일 수 있어서. 대화에 co 표시). 카드는 저장하지 않는다. */
(function (root) {
  'use strict';
  var ST_KEY = 'taloric.v1.ghSt', DONE_KEY = 'taloric.v1.ghDone', ST_TTL = 10 * 60 * 1000, TIMEOUT = 20000, LONG = 90000;
  var doc = root.document;

  function cfg() { return root.TALORIC_CONFIG || {}; }
  function base() { return String(cfg().knowledgeUrl || '').replace(/\/+$/, ''); }
  function A() { return root.TaloricAuth; }
  function signedIn() { var a = A(); return !!(a && a.state && a.state().signedIn); }
  function store(k, v) { try { if (v === undefined) return root.localStorage.getItem(k); if (v === null) root.localStorage.removeItem(k); else root.localStorage.setItem(k, v); } catch (e) { /* 저장소가 막혀도 동작한다 */ } return null; }

  // ---------- 말 알아보기 ----------
  var GH_WORD = /github|깃허브|깃헙|저장소|레포|리포지토리|\brepo\b|repository|풀\s*리퀘|pull\s*request|\bPR\b|머지|\bmerge\b/i;
  var PRNUM = /(?:\bPR\b|풀\s*리퀘(?:스트)?|#)\s*(\d{1,6})|(\d{1,6})\s*번\s*(?:PR|풀\s*리퀘(?:스트)?|피알)?/i;
  var PRWORD = /\bPR\b|풀\s*리퀘|pull\s*request|피알/i;
  var INFO = /방법|하는\s*법|만드는\s*법|뭐야|무엇|왜\s|어떻게\s*(?:해|하|만들|쓰|열)|알려\s*줘|설명|차이|이란|란\?|뭔가요/;
  var ACTION = /고쳐|수정|바꿔|바꾸|추가|넣어|삭제|지워|리팩|개선|만들어|열어|열기|열고|올려|적용|해결|합쳐|합치|머지|merge|닫아|되돌려|되돌리|리버트|revert/i;
  var ASK = /줘|주세요|줄래|주라|해\s*봐|해봐|해라|부탁|해요|하자|please/i;
  var STATUS = /상태|검사\s*결과|검사는|어떻게\s*됐|어떻게\s*돼|됐어|진행/;
  function prNumber(q) { var m = PRNUM.exec(q); return m ? parseInt(m[1] || m[2], 10) : 0; }
  function repoName(q) {
    var m = /(?:이름(?:은|이|을)?|name)\s*[:=]?\s*["'`]?([A-Za-z0-9._-]{1,100})/i.exec(q) || /`([A-Za-z0-9._-]{1,100})`/.exec(q) || /([A-Za-z0-9._-]{2,100})\s*(?:라는|이라는|이라고|라고)?\s*(?:이름의\s*)?(?:저장소|레포|리포지토리|repo)/i.exec(q);
    return m && !/^\.+$/.test(m[1]) ? m[1].replace(/\.git$/i, '') : '';
  }
  // 돌려주는 값: {kind: 'fix'|'merge'|'close'|'revert'|'check'|'repo', number, name, pub} 또는 null
  function classify(q) {
    q = String(q || '').trim();
    if (!q || q.length > 600) return null;
    var num = prNumber(q), hasPr = PRWORD.test(q) || (num > 0 && /\bPR\b|풀\s*리퀘|피알|번\s*(?:PR|풀)/i.test(q)), has = GH_WORD.test(q) || /github\.com\//i.test(q) || hasPr;
    var impl = /합쳐|합치|머지|merge|닫아|되돌려|되돌리|리버트|revert/i.test(q);
    if (!has && !(num > 0 && impl)) return null;
    if (num > 0 && STATUS.test(q) && (hasPr || /번/.test(q))) return { kind: 'check', number: num };
    if (INFO.test(q) && !ASK.test(q)) return null;
    var ok = ASK.test(q) || q.length <= 40;
    if (!ok || !ACTION.test(q)) return null;
    var onPr = hasPr || num > 0 || /머지|합쳐|합치|merge/i.test(q);
    if (/되돌려|되돌리|리버트|revert/i.test(q) && onPr) return { kind: 'revert', number: num };
    if (/닫아|닫기|\bclose\b/i.test(q) && onPr) return { kind: 'close', number: num };
    if (/합쳐|합치|머지|merge/i.test(q)) return { kind: 'merge', number: num };
    if (/(저장소|레포|리포지토리|\brepo\b)/i.test(q) && /만들|생성|새로/.test(q) && !/고쳐|수정|바꿔|\bPR\b|풀\s*리퀘/i.test(q)) return { kind: 'repo', name: repoName(q), pub: /공개/.test(q) && !/비공개/.test(q) };
    if (/고쳐|수정|바꿔|바꾸|추가|넣어|삭제|지워|리팩|개선|해결|만들어|열어|열기|열고|올려|적용/.test(q) && (hasPr || /저장소|레포|리포지토리|\brepo\b|github|깃허브|깃헙/i.test(q))) return { kind: 'fix' };
    return null;
  }

  // 저장소나 PR 번호, 저장소 이름을 되물은 뒤 짧은 대답을 이어 붙이기 위한 기억(10분)
  var pending = null;
  function continuation(q) {
    if (!pending || Date.now() - pending.t > 10 * 60 * 1000) { pending = null; return null; }
    q = String(q || '').trim();
    if (!q || q.length > 100) return null;
    if (pending.what === 'repo' && pending.repos.some(function (r) { return q.toLowerCase().indexOf(r.toLowerCase()) >= 0 || q.toLowerCase().indexOf(r.split('/')[1].toLowerCase()) >= 0; })) return pending;
    if (pending.what === 'number' && /^\D{0,6}\d{1,6}\D{0,6}$/.test(q)) return pending;
    if (pending.what === 'name' && /^[A-Za-z0-9._-]{1,100}$/.test(q)) return pending;
    return null;
  }
  // 폴더를 연결한 대화에서는 "저장소"·"레포"가 내 폴더 얘기일 수 있어서 GitHub 라는 걸 분명히 말한 때만 알아본다(PR, GitHub, 깃허브, 머지 …).
  var EXPLICIT = /github|깃허브|깃헙|\bPR\b|풀\s*리퀘|pull\s*request|피알|머지|\bmerge\b/i;
  function wants(q, folder) { var c = classify(q); if (c && folder && !EXPLICIT.test(String(q))) c = null; return !!(c || continuation(q)); }

  // ---------- 서버 ----------
  function post(path, body, signal, ms) {
    var a = A();
    return (a && a.token ? a.token() : Promise.resolve('')).then(function (t) {
      if (!t) { var e0 = new Error('login'); e0.code = 'login'; throw e0; }
      var ctl = typeof AbortController === 'function' ? new AbortController() : null, timer = ctl ? setTimeout(function () { ctl.abort(); }, ms || TIMEOUT) : 0;
      if (signal && ctl) signal.addEventListener('abort', function () { ctl.abort(); });
      return root.fetch(base() + '/github/' + path, { method: 'POST', signal: ctl ? ctl.signal : undefined, headers: { 'content-type': 'application/json', authorization: 'Bearer ' + t }, body: JSON.stringify(body || {}) })
        .then(function (res) { clearTimeout(timer); return res.json().catch(function () { return {}; }).then(function (j) { return { s: res.status, j: j || {} }; }); },
          function () { clearTimeout(timer); var e = new Error('net'); e.code = 'net'; throw e; });
    });
  }
  var stCache = null, stAt = 0;
  function status(force) {
    if (!signedIn()) return Promise.resolve({ anon: true });
    if (!force && stCache && Date.now() - stAt < 20000) return Promise.resolve(stCache);
    return post('status', {}).then(function (r) { if (r.s !== 200) return null; stCache = r.j; stAt = Date.now(); return stCache; }, function () { return null; });
  }
  function forget() { stCache = null; stAt = 0; }
  // AI(Haiku)에게 도구 없이 글 하나만 묻는다(TaloricAgent.completeLong)
  function ai(prompt, signal) {
    var Ag = root.TaloricAgent;
    if (!Ag || !Ag.completeLong) return Promise.reject(new Error('noai'));
    return Ag.completeLong(prompt, signal);
  }

  // ---------- 글 ----------
  var L = {
    login: '먼저 로그인해 주세요.', link: 'GitHub를 연결해 주세요.', off: 'GitHub 연결은 아직 준비되지 않았어요.', setup: 'GitHub 앱을 먼저 만들어야 해요.',
    lost: 'GitHub 연결이 끊어졌어요. 다시 연결해 주세요.', fail: 'GitHub 작업을 하지 못했어요. 잠시 뒤에 다시 해 주세요.', busy: 'GitHub가 지금 응답하지 않아요. 잠시 뒤에 다시 해 주세요.', net: '인터넷 연결이 끊겼어요.',
    notconn: '이 저장소는 연결에 없어요. GitHub에서 저장소를 추가해 주세요.', readonly: '이 저장소는 쓰기 권한이 없어요. GitHub에서 권한을 확인해 주세요.', denied: '이 저장소에 쓸 수 있는 권한이 없어요.',
    limitPr: '오늘 PR 만들기를 다 썼어요. 내일 다시 해 주세요.', limitAct: '오늘 GitHub 작업을 다 썼어요. 내일 다시 해 주세요.',
    toobig: '파일이 너무 커서 읽지 못했어요. 더 작은 파일이나 폴더를 말해 주세요.', nopick: '고칠 파일을 정하지 못했어요. 어느 파일인지 말해 주세요.', nofiles: '저장소에 읽을 수 있는 파일이 없어요.', noplan: 'AI 답을 읽지 못했어요. 다시 말해 주세요.',
    none: '요청대로 고칠 곳을 정하지 못했어요.', noname: '저장소 이름을 영어와 숫자로 알려 주세요. 예: notes-2027', notours: 'Taloric이 연 PR만 합칠 수 있어요.', nopr: '열린 Taloric PR이 없어요.', nopr2: '그 PR을 찾지 못했어요.', unmerged: '아직 합치지 않은 PR이에요.'
  };
  function lineFor(code, j, kind) {
    switch (code) {
      case 'login': return { lead: L.login, action: 'login' };
      case 'unlinked': forget(); return { lead: L.lost, action: 'connect' };
      case 'unconfigured': return { lead: L.off };
      case 'not_connected': return { lead: L.notconn, action: 'manage' };
      case 'readonly': return { lead: L.readonly, action: 'manage' };
      case 'denied': return { lead: L.denied, action: 'manage' };
      case 'limit': return { lead: kind === 'fix' ? L.limitPr : L.limitAct };
      case 'toobig': return { lead: L.toobig };
      case 'nopick': return { lead: L.nopick };
      case 'nofiles': case 'empty': return { lead: L.nofiles };
      case 'noplan': return { lead: L.noplan };
      case 'nopr': return { lead: j && j.numbers ? L.nopr : L.nopr2 };
      case 'not_ours': return { lead: L.notours };
      case 'notmerged': return { lead: L.unmerged };
      case 'ghrate': case 'gh': return { lead: L.busy };
      case 'net': return { lead: L.net };
      default: return { lead: L.fail };
    }
  }

  // ---------- 질문에 답하기 ----------
  // 돌려주는 값: { lead, card?, action?: 'login'|'connect'|'setup'|'manage' } 또는 null(GitHub 말이 아님)
  function answer(q, signal) {
    var c = classify(q), cont = c ? null : continuation(q);
    if (!c && !cont) return Promise.resolve(null);
    if (cont) {   // 되물은 뒤의 짧은 대답: 앞 말에 이어 붙인다
      var reply = String(q).trim();
      c = Object.assign({}, cont.c);
      if (cont.what === 'number') c.number = parseInt(reply.replace(/\D/g, ''), 10) || 0;
      else if (cont.what === 'name') c.name = reply;
      q = cont.q + ' ' + reply;
    }
    pending = null;
    if (!signedIn()) return Promise.resolve({ lead: L.login, action: 'login' });
    return status(true).then(function (s) {
      if (!s) return { lead: L.fail };
      if (!s.configured) return s.admin ? { lead: L.setup, action: 'setup' } : { lead: L.off };
      if (!s.linked) return { lead: L.link, action: 'connect' };
      return dispatch(c, q, s, signal);
    }).catch(function (e) {
      if (signal && signal.aborted) return null;
      var Ag = root.TaloricAgent;
      if (e && e.code === 'net') return { lead: L.net };
      if (e && e.code === 'login') return { lead: L.login, action: 'login' };
      return { lead: e && e.message && Ag && Ag.errorText && /AI|오늘|서비스|요청/.test(e.message) ? e.message : L.fail };
    });
  }
  function ask(what, repos, c, q, lead) { pending = { what: what, repos: repos || [], c: c, q: q, t: Date.now() }; return { lead: lead }; }

  function dispatch(c, q, s, signal) {
    if (c.kind === 'fix') return fix(q, signal);
    if (c.kind === 'repo') return repoPlan(c, q);
    return prFlow(c, q, signal);
  }
  function fix(q, signal) {
    return post('read', { q: q }, signal, TIMEOUT).then(function (r) {
      if (r.j.error === 'ask_repo') return ask('repo', r.j.repos || [], { kind: 'fix' }, q, '어느 저장소인가요? ' + (r.j.repos || []).join(', '));
      if (r.s !== 200 || r.j.status !== 'pick') return lineFor(r.j.error, r.j, 'fix');
      var repo = r.j.repo, sha = r.j.sha;
      return ai(r.j.prompt, signal).then(function (t1) {
        if (!String(t1 || '').trim()) return null;   // AI 가 거절했거나 빈 글을 줬다: 막지 않고 평소 채팅으로 넘어간다
        return post('read', { q: q, repo: repo, sha: sha, pick: String(t1) }, signal, TIMEOUT);
      }).then(function (r2) {
        if (!r2) return null;
        if (r2.s !== 200 || r2.j.status !== 'edit') return lineFor(r2.j.error, r2.j, 'fix');
        return ai(r2.j.prompt, signal).then(function (t2) {
          if (!String(t2 || '').trim()) return null;
          return post('plan', { repo: repo, sha: sha, q: q, ai: String(t2) }, signal, LONG);
        });
      }).then(function (p) {
        if (!p || p.s === undefined) return p;
        if (p.s !== 200) return lineFor(p.j.error, p.j, 'fix');
        if (p.j.status === 'none') return { lead: p.j.reason ? L.none + ' ' + p.j.reason : L.none };
        if (p.j.status !== 'plan') return { lead: L.fail };
        return { lead: '이렇게 고칠게요. 아직 GitHub에는 아무것도 올리지 않았어요.', card: { type: 'pr', plan_id: p.j.plan_id, repo: p.j.repo, base: p.j.base, sha: p.j.sha, title: p.j.title, branch: p.j.branch, files: p.j.files, diff: p.j.diff, more: p.j.more || 0 } };
      });
    });
  }
  function prFlow(c, q, signal) {
    return post('pr', { q: q, number: c.number || 0 }, signal).then(function (r) {
      if (r.j.error === 'ask_repo') return ask('repo', r.j.repos || [], c, q, '어느 저장소인가요? ' + (r.j.repos || []).join(', '));
      if (r.j.error === 'ask_number') return ask('number', [], c, q, 'PR 번호를 말해 주세요. (' + (r.j.numbers || []).map(function (n) { return '#' + n; }).join(', ') + ')');
      if (r.s !== 200 || r.j.status !== 'pr') return lineFor(r.j.error, r.j, c.kind);
      var p = r.j;
      if (p.notOurs) return { lead: L.notours };
      if (c.kind === 'check') return { lead: 'PR #' + p.number + ' 상태예요.', card: { type: 'info', pr: p, repo: p.repo } };
      if (c.kind === 'close') {
        if (p.state !== 'open') return { lead: 'PR #' + p.number + ' 은 이미 ' + (p.state === 'merged' ? '합쳐졌어요.' : '닫혀 있어요.') };
        return post('close', { repo: p.repo, number: p.number }, signal).then(function (x) { return x.j.ok ? { lead: 'PR #' + p.number + ' 을 닫았어요.' } : lineFor(x.j.error, x.j, 'close'); });
      }
      if (c.kind === 'revert') {
        if (p.state !== 'merged') return { lead: L.unmerged };
        return post('revert', { repo: p.repo, number: p.number }, signal, LONG).then(function (x) { return x.j.ok ? { lead: '되돌리는 PR #' + x.j.number + ' 을 초안으로 열었어요.', card: { type: 'done', url: x.j.url, label: 'PR #' + x.j.number } } : lineFor(x.j.error, x.j, 'revert'); });
      }
      if (p.state === 'merged') return { lead: 'PR #' + p.number + ' 은 이미 합쳐졌어요.' };
      if (p.state !== 'open') return { lead: 'PR #' + p.number + ' 은 닫혀 있어요.' };
      return { lead: p.can ? '합치기 전에 확인해 주세요.' : 'PR #' + p.number + ' 은 아직 합칠 수 없어요.', card: { type: 'merge', pr: p, repo: p.repo } };
    });
  }
  function repoPlan(c, q) {
    if (!c.name) return Promise.resolve(ask('name', [], c, q, L.noname));
    return post('repoplan', { name: c.name, private: !c.pub }).then(function (r) {
      if (r.s !== 200 || r.j.status !== 'plan') return r.j.error === 'badname' ? { lead: L.noname } : lineFor(r.j.error, r.j, 'repo');
      return { lead: '저장소를 만들기 전에 확인해 주세요.', card: { type: 'repo', plan_id: r.j.plan_id, owner: r.j.owner, name: r.j.name, private: r.j.private } };
    });
  }

  // ---------- 연결 ----------
  function randHex() {
    var v = '';
    try { var a = new Uint8Array(12); (root.crypto || root.msCrypto).getRandomValues(a); for (var i = 0; i < a.length; i++) v += ('0' + a[i].toString(16)).slice(-2); } catch (e) { v = ''; }
    return v;
  }
  function sha256(s) {
    return root.crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)).then(function (b) { return Array.prototype.map.call(new Uint8Array(b), function (x) { return ('0' + x.toString(16)).slice(-2); }).join(''); });
  }
  function safeOpen(url) { if (/^https:\/\/github\.com\//.test(String(url || ''))) { try { var w = root.open(url, '_blank', 'noopener,noreferrer'); return !!w || true; } catch (e) { return false; } } return false; }
  // 새 탭 한 개로 GitHub 승인까지 간다. 클릭 처리 안에서 불러야 팝업으로 막히지 않아서 빈 창을 먼저 연다. 열었으면 true.
  function startConnect(onFail) {
    var st = randHex(); if (!st) return false;
    var w = null; try { w = root.open('', '_blank'); } catch (e) { w = null; }
    if (!w) return false;
    try { w.opener = null; } catch (e) { /* 무시 */ }
    store(ST_KEY, st + '|' + Date.now()); store(DONE_KEY, null);
    sha256(st).then(function (h) { return post('connect', { st_hash: h, next: root.location.origin + root.location.pathname }); }).then(function (r) {
      if (r.s === 200 && /^https:\/\/github\.com\//.test(String(r.j.url))) { w.location.href = r.j.url; return; }
      try { w.close(); } catch (e) { /* 무시 */ }
      store(ST_KEY, null); if (onFail) onFail(r.j && r.j.error === 'unconfigured' ? L.off : L.fail);
    }, function () { try { w.close(); } catch (e) { /* 무시 */ } store(ST_KEY, null); if (onFail) onFail(L.fail); });
    return true;
  }
  // 앱 만들기(관리자): 같은 방식으로 새 탭
  function startSetup(onFail) {
    var w = null; try { w = root.open('', '_blank'); } catch (e) { w = null; }
    if (!w) return false;
    try { w.opener = null; } catch (e) { /* 무시 */ }
    post('app-start', { next: root.location.origin + root.location.pathname }).then(function (r) {
      if (r.s === 200 && /^https:\/\//.test(String(r.j.url))) { w.location.href = r.j.url; return; }
      try { w.close(); } catch (e) { /* 무시 */ }
      if (onFail) onFail(r.j && r.j.error === 'exists' ? '이미 만들어져 있어요.' : L.fail);
    }, function () { try { w.close(); } catch (e) { /* 무시 */ } if (onFail) onFail(L.fail); });
    return true;
  }
  var ERR = { err_cancel: '연결을 취소했어요.', err_install: 'GitHub에서 저장소를 하나 이상 골라 설치해 주세요.', err_off: L.off, err_code: '연결하지 못했어요. 다시 해 주세요.', err_user: '연결하지 못했어요. 다시 해 주세요.', err_fail: '연결하지 못했어요. 다시 해 주세요.' };
  function done(ok, msg) { store(DONE_KEY, JSON.stringify({ ok: !!ok, msg: msg || '', t: Date.now() })); }
  function toast(msg) {
    if (!doc || !msg) return;
    var n = doc.createElement('div'); n.className = 'coach-toast'; n.setAttribute('role', 'status'); n.textContent = msg;
    doc.body.appendChild(n); setTimeout(function () { try { n.remove(); } catch (e) { /* 무시 */ } }, 8000);
  }
  function waitSignedIn() {
    return new Promise(function (res) { var t0 = Date.now(); (function poll() { if (signedIn()) return res(true); if (Date.now() - t0 > 8000) return res(false); setTimeout(poll, 150); })(); });
  }
  // GitHub 에서 돌아온 새 탭: 주소 끝의 #ghcb=표 를 읽어 내 브라우저가 맞는지(st) 확인하고 연결을 끝낸다
  function finish(tag) {
    var fail = function (msg) { done(false, msg); toast(msg); return false; };
    if (/^err_/.test(tag)) return Promise.resolve(fail(ERR[tag] || L.fail));
    if (!/^[0-9a-f]{32}$/.test(tag)) return Promise.resolve(false);
    var p = String(store(ST_KEY) || '').split('|'), st = p[0], fresh = Date.now() - Number(p[1]) < ST_TTL;
    store(ST_KEY, null);
    if (!st || !fresh) return Promise.resolve(fail('시간이 지났어요. 다시 연결해 주세요.'));
    return waitSignedIn().then(function (ok) {
      if (!ok) return fail('Taloric에 로그인해 주세요.');
      return post('finish', { ticket: tag, st: st }, null, 15000).then(function (r) {
        if (r.s === 200 && r.j.ok) { forget(); done(true, r.j.login || ''); toast('GitHub를 연결했어요' + (r.j.login ? ': ' + r.j.login : '')); try { root.close(); } catch (e) { /* 스스로 연 탭이 아니면 닫히지 않는다 */ } return true; }
        return fail(r.j.error === 'stale' ? '시간이 지났어요. 다시 연결해 주세요.' : '연결하지 못했어요. 다시 해 주세요.');
      });
    }).catch(function () { return fail('연결하지 못했어요. 다시 해 주세요.'); });
  }
  function consumeHash() {
    var h = String(root.location && root.location.hash || ''), m = /^#ghcb=([0-9a-z_]+)$/.exec(h), a = /^#ghapp=(ok|err)$/.exec(h);
    if (!m && !a) return Promise.resolve(false);
    try { root.history.replaceState(null, '', root.location.pathname + root.location.search); } catch (e) { /* 무시 */ }
    if (a) { forget(); toast(a[1] === 'ok' ? 'GitHub 앱을 만들었어요.' : 'GitHub 앱을 만들지 못했어요.'); done(a[1] === 'ok', ''); return Promise.resolve(true); }
    return finish(m[1]);
  }
  function onDone(cb) {
    var called = false;
    function fire(v) { if (called) return; called = true; try { root.removeEventListener('storage', h); } catch (e) { /* 무시 */ } cb(v); }
    function h(e) { if (e.key !== DONE_KEY || !e.newValue) return; try { fire(JSON.parse(e.newValue)); } catch (x) { fire({ ok: false, msg: '' }); } }
    root.addEventListener('storage', h);
    return function () { called = true; try { root.removeEventListener('storage', h); } catch (e) { /* 무시 */ } };
  }
  function unlink() { return post('unlink', {}).then(function (r) { if (r.s !== 200) throw new Error('http'); forget(); return true; }); }

  // ---------- 화면 ----------
  function el(tag, cls, text) { var e = doc.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function waitLogin(cb) {
    var n = 0;
    (function poll() { n++; var a = A(); if (a && a.recheck) a.recheck(); if (signedIn()) { forget(); return cb(); } if (n < 120) setTimeout(poll, 2500); })();
  }
  // 답 아래 단추 하나. action: 'login'|'connect'|'setup'|'manage'. again: 끝난 뒤 같은 질문을 다시 보내는 함수
  var ACT_LABEL = { login: '로그인', connect: 'GitHub 연결', setup: 'GitHub 앱 만들기', manage: '저장소 바꾸기' };
  function attachAction(node, action, again) {
    if (!node || !ACT_LABEL[action] || node.querySelector(':scope > .coach-act')) return null;
    var row = el('div', 'coach-act'), btn = el('button', 'btn', ACT_LABEL[action]); btn.type = 'button';
    var note = el('span', 'coach-wait'); note.hidden = true;
    row.appendChild(btn); row.appendChild(note);
    function say(t) { note.textContent = t; note.hidden = !t; }
    btn.addEventListener('click', function () {
      if (action === 'login') {
        if (!A() || !A().loginFFTab || !A().loginFFTab()) return say('새 탭을 열지 못했어요. 팝업을 허용해 주세요.');
        btn.hidden = true; say('새 탭에서 로그인을 끝내 주세요.'); waitLogin(function () { row.remove(); if (again) again(); }); return;
      }
      if (action === 'manage') {
        status(true).then(function (s) { if (!(s && s.manage_url && safeOpen(s.manage_url))) say('GitHub 설정을 열지 못했어요.'); });
        return;
      }
      var started = action === 'setup' ? startSetup(say) : startConnect(say);
      if (!started) return say('새 탭을 열지 못했어요. 팝업을 허용해 주세요.');
      btn.hidden = true; say(action === 'setup' ? '새 탭에서 GitHub 앱 만들기를 끝내 주세요.' : '새 탭에서 GitHub 승인을 끝내 주세요.');
      onDone(function (r) { if (r && r.ok) { forget(); row.remove(); if (again) again(); } else { say((r && r.msg) || '연결하지 못했어요.'); btn.hidden = false; } });
    });
    var bubble = node.querySelector(':scope > .bubble'), after = node.querySelector(':scope > .gh-card') || bubble;
    if (after && after.nextSibling) node.insertBefore(row, after.nextSibling); else node.appendChild(row);
    return row;
  }

  function dl(rows) {
    var d = el('dl', 'gh-dl');
    rows.forEach(function (r) { if (r[1] == null || r[1] === '') return; d.appendChild(el('dt', null, r[0])); var dd = el('dd', null, String(r[1])); if (r[2]) dd.className = r[2]; d.appendChild(dd); });
    return d;
  }
  function diffBox(lines, more) {
    var box = el('div', 'gh-diff');
    (lines || []).slice(0, 80).forEach(function (l) { box.appendChild(el('div', l.t === 'a' ? 'a' : l.t === 'd' ? 'd' : 'c', String(l.s == null ? '' : l.s))); });
    if (more > 0) box.appendChild(el('div', 'c', '… ' + more + '줄 더 있어요 …'));
    return box;
  }
  function link(url, text) {
    if (!/^https:\/\/github\.com\//.test(String(url || ''))) return el('span', null, text);
    var a = el('a', null, text); a.href = url; a.target = '_blank'; a.rel = 'noopener noreferrer'; return a;
  }
  function head(card, title, tag) {
    var h = el('div', 'cc-head'); h.appendChild(el('span', 'cc-chip', 'GitHub')); h.appendChild(el('span', 'cc-title', title)); if (tag) h.appendChild(el('span', 'cc-tag', tag));
    card.appendChild(h);
  }
  function checksText(c) { if (!c) return ''; if (!c.total) return '검사 없음'; return c.failed ? '실패 ' + c.failed + '개 (' + c.failedNames.slice(0, 3).join(', ') + ')' : c.pending ? c.pending + '개 진행 중' : c.total + '개 모두 통과'; }
  function errText(code, j) {
    switch (code) {
      case 'expired': return '시간이 지났어요. 다시 말해 주세요.';
      case 'used': return '이미 처리했어요.';
      case 'changed': return '카드를 띄운 뒤 PR이 바뀌었어요. 다시 말해 주세요.';
      case 'blocked': return j && j.reasons && j.reasons.length ? j.reasons.join(' ') : '합칠 수 없어요.';
      case 'exists': return '같은 이름의 저장소가 이미 있어요.';
      case 'unlinked': forget(); return L.lost;
      case 'denied': return L.denied;
      case 'limit': return L.limitAct;
      case 'net': return L.net;
      case 'ghrate': case 'gh': return L.busy;
      default: return L.fail;
    }
  }
  function record(kind, label, after) {
    var Act = root.TaloricActions;
    if (Act && Act.record) { try { Act.record({ kind: kind, label: label, after: after }); } catch (e) { /* 기록이 안 돼도 일은 끝났다 */ } }
  }
  function btnRow(card) { var r = el('div', 'gh-btns'); card.appendChild(r); return r; }
  function mkBtn(text, cls) { var b = el('button', 'btn' + (cls ? ' ' + cls : ''), text); b.type = 'button'; return b; }

  // 카드를 만든다. 반환: 말풍선 밑에 붙일 요소
  function build(spec) {
    var card = el('div', 'calc-card gh-card'), body = el('div', 'cc-sec');
    function out(text, bad) { var p = el('p', 'gh-out' + (bad ? ' bad' : ''), text); body.appendChild(p); return p; }
    if (spec.type === 'pr') {
      head(card, spec.title, '되돌릴 수 있어요');
      body.appendChild(dl([['저장소', spec.repo], ['기준', (spec.base || 'main') + ' · ' + String(spec.sha || '').slice(0, 7)], ['새 가지', spec.branch], ['PR', '초안(draft)으로 열어요'], ['바뀌는 파일', spec.files.length + '개 (' + spec.files.map(function (f) { return f.path.split('/').pop() + (f.isNew ? ' 새 파일' : ''); }).slice(0, 4).join(', ') + ')']]));
      body.appendChild(diffBox(spec.diff, spec.more));
      body.appendChild(el('p', 'gh-note', '이 저장소의 검사(CI)는 PR을 열면 저장소가 알아서 돌려요. Taloric은 코드를 실행하지 않아요.'));
      var br = btnRow(body), go = mkBtn('가지 만들고 PR 열기', 'pri'), no = mkBtn('취소');
      br.appendChild(go); br.appendChild(no);
      no.addEventListener('click', function () { br.remove(); out('취소했어요.'); });
      go.addEventListener('click', function () {
        go.disabled = no.disabled = true; go.textContent = '여는 중…';
        post('run', { kind: 'pr', plan_id: spec.plan_id }, null, LONG).then(function (r) {
          br.remove();
          if (r.s !== 200 || !r.j.ok) return out(errText(r.j.error, r.j), true);
          var p = out('PR #' + r.j.number + ' 을 열었어요. '); p.appendChild(link(r.j.url, '열어 보기'));
          record('github.pr_open', 'PR #' + r.j.number + ' 을 열었어요: ' + r.j.repo, { repo: r.j.repo, number: r.j.number });
          var cb = btnRow(body), close = mkBtn('PR 닫기'); cb.appendChild(close);
          close.addEventListener('click', function () {
            close.disabled = true;
            post('close', { repo: r.j.repo, number: r.j.number }).then(function (x) { cb.remove(); out(x.j.ok ? 'PR #' + r.j.number + ' 을 닫았어요.' : errText(x.j.error, x.j), !x.j.ok); }, function () { close.disabled = false; });
          });
        }, function (e) { br.remove(); out(errText(e && e.code, null), true); });
      });
      card.appendChild(body); return { el: card, focus: null };
    }
    if (spec.type === 'merge') {
      var p = spec.pr;
      head(card, 'PR #' + p.number + ' 합치기', p.can ? 'main이 바뀌어요' : '');
      body.appendChild(dl([['저장소', spec.repo], ['제목', p.title], ['합치는 곳', p.base || 'main'], ['방식', '하나로 합치기(squash) · 가지는 그대로 둬요'], ['검사', checksText(p.checks), p.checks && p.checks.failed ? 'bad' : ''], ['바뀌는 파일', p.files + '개 · +' + p.additions + ' −' + p.deletions], ['초안', p.draft ? '초안이라 합치기 전에 준비 상태로 바꿔요' : ''], ['확인한 상태', String(p.head_sha || '').slice(0, 7) + ' (카드를 띄운 뒤 바뀌면 합치지 않아요)']]));
      if (!p.can) { (p.reasons || []).forEach(function (t) { body.appendChild(el('p', 'gh-out bad', t)); }); card.appendChild(body); return { el: card, focus: null }; }
      body.appendChild(el('p', 'gh-note', '합친 뒤 되돌리려면 “되돌리는 PR”을 새로 만들어요. main을 직접 되돌리지는 않아요.'));
      var mr = btnRow(body), mg = mkBtn('합치기', 'pri'), mn = mkBtn('취소');
      mr.appendChild(mg); mr.appendChild(mn);
      mn.addEventListener('click', function () { mr.remove(); out('취소했어요.'); });
      mg.addEventListener('click', function () {
        mg.disabled = mn.disabled = true; mg.textContent = '합치는 중…';
        post('merge', { repo: spec.repo, number: p.number, sha: p.head_sha }, null, LONG).then(function (r) {
          mr.remove();
          if (r.s !== 200 || !r.j.ok) return out(errText(r.j.error, r.j), true);
          out('PR #' + p.number + ' 을 ' + (p.base || 'main') + '에 합쳤어요 (' + r.j.sha + ').');
          record('github.pr_merge', 'PR #' + p.number + ' 을 합쳤어요: ' + spec.repo, { repo: spec.repo, number: p.number });
          var rb = btnRow(body), rv = mkBtn('되돌리는 PR 만들기'); rb.appendChild(rv);
          rv.addEventListener('click', function () {
            rv.disabled = true;
            post('revert', { repo: spec.repo, number: p.number }, null, LONG).then(function (x) { rb.remove(); if (x.j.ok) { var q = out('되돌리는 PR #' + x.j.number + ' 을 초안으로 열었어요. '); q.appendChild(link(x.j.url, '열어 보기')); } else out(errText(x.j.error, x.j), true); }, function () { rv.disabled = false; });
          });
        }, function (e) { mr.remove(); out(errText(e && e.code, null), true); });
      });
      card.appendChild(body);
      return { el: card, focus: mn };   // 되돌릴 수 없는 일: 처음 포커스는 「취소」
    }
    if (spec.type === 'repo') {
      head(card, '저장소 만들기', 'GitHub에 새로 생겨요');
      body.appendChild(dl([['위치', spec.owner + ' / ' + spec.name], ['공개', spec.private ? '비공개 (나만 볼 수 있어요)' : '공개 (누구나 볼 수 있어요)', spec.private ? '' : 'bad'], ['처음 파일', 'README.md 하나'], ['연결', '만든 뒤 Taloric이 이 저장소를 볼 수 있게 돼요']]));
      var rr = btnRow(body), rg = mkBtn('만들기', 'pri'), rn = mkBtn('취소');
      rr.appendChild(rg); rr.appendChild(rn);
      rn.addEventListener('click', function () { rr.remove(); out('취소했어요.'); });
      rg.addEventListener('click', function () {
        rg.disabled = rn.disabled = true; rg.textContent = '만드는 중…';
        post('run', { kind: 'repo', plan_id: spec.plan_id }, null, LONG).then(function (r) {
          rr.remove();
          if (r.s === 200 && r.j.ok) {
            var p1 = out('저장소를 만들었어요: '); p1.appendChild(link(r.j.url, r.j.name));
            record('github.repo_create', '저장소를 만들었어요: ' + r.j.name, { name: r.j.name });
            if (!r.j.added) { out('이 저장소를 Taloric에서 쓰려면 GitHub에서 저장소를 추가해 주세요.'); var ab = btnRow(body), mb = mkBtn('저장소 바꾸기'); ab.appendChild(mb); mb.addEventListener('click', function () { safeOpen(r.j.manage_url); }); }
            return;
          }
          if (r.j.error === 'cant_create') {   // GitHub 앱 권한으로는 저장소를 만들 수 없을 때의 대안
            out('GitHub 앱으로는 저장소를 만들 수 없어요. GitHub에서 만든 뒤 연결해 주세요.', true);
            var fb = btnRow(body), nb = mkBtn('GitHub에서 만들기', 'pri'), mb2 = mkBtn('저장소 바꾸기'); fb.appendChild(nb); fb.appendChild(mb2);
            nb.addEventListener('click', function () { safeOpen('https://github.com/new?name=' + encodeURIComponent(spec.name) + '&visibility=' + (spec.private ? 'private' : 'public')); });
            mb2.addEventListener('click', function () { status(true).then(function (s) { if (!(s && s.manage_url && safeOpen(s.manage_url))) out('GitHub 설정을 열지 못했어요.', true); }); });
            return;
          }
          out(errText(r.j.error, r.j), true);
        }, function (e) { rr.remove(); out(errText(e && e.code, null), true); });
      });
      card.appendChild(body);
      return { el: card, focus: rn };
    }
    if (spec.type === 'info') {
      var q = spec.pr;
      head(card, 'PR #' + q.number + ' ' + q.title, q.state === 'merged' ? '합쳐졌어요' : q.state === 'open' ? (q.draft ? '초안' : '열려 있어요') : '닫혔어요');
      body.appendChild(dl([['저장소', spec.repo], ['가지', q.branch], ['검사', checksText(q.checks), q.checks && q.checks.failed ? 'bad' : ''], ['바뀐 파일', q.files + '개 · +' + q.additions + ' −' + q.deletions]]));
      if (q.state === 'open') (q.reasons || []).forEach(function (t) { body.appendChild(el('p', 'gh-out bad', t)); });
      var lk = el('p', 'gh-note'); lk.appendChild(link(q.url, 'GitHub에서 열기')); body.appendChild(lk);
      card.appendChild(body); return { el: card, focus: null };
    }
    head(card, spec.label || 'GitHub', '');
    var lp = el('p', 'gh-note'); lp.appendChild(link(spec.url, '열어 보기')); body.appendChild(lp); card.appendChild(body);
    return { el: card, focus: null };
  }
  // 말풍선 밑에 카드를 붙인다
  function attach(node, spec) {
    if (!node || !spec) return null;
    var b = build(spec), bubble = node.querySelector(':scope > .bubble');
    if (bubble && bubble.nextSibling) node.insertBefore(b.el, bubble.nextSibling); else node.appendChild(b.el);
    if (b.focus) { try { b.focus.focus({ preventScroll: true }); } catch (e) { /* 무시 */ } }
    return b.el;
  }

  // ---------- 활동 기록의 되돌리기 ----------
  (function reg() {
    var Act = root.TaloricActions; if (!Act || !Act.register) return;
    Act.register('github.pr_open', { undo: function (e) {
      var a = e && e.after; if (!a || !a.repo || !a.number) return Promise.reject(new Error('되돌릴 내용이 없어요.'));
      return post('close', { repo: a.repo, number: a.number }).then(function (r) { if (!r.j.ok) throw new Error(errText(r.j.error, r.j)); });
    } });
    Act.register('github.pr_merge', { undo: function (e) {
      var a = e && e.after; if (!a || !a.repo || !a.number) return Promise.reject(new Error('되돌릴 내용이 없어요.'));
      return post('revert', { repo: a.repo, number: a.number }, null, LONG).then(function (r) { if (!r.j.ok) throw new Error(errText(r.j.error, r.j)); return { after: { revertPr: r.j.number } }; });
    } });
  })();

  // ---------- 설정 > 계정의 GitHub 한 줄 ----------
  function paintAccount() {
    var row = doc && doc.getElementById('acctGithub'); if (!row) return;
    status(true).then(function (s) {
      var show = !!(s && !s.anon && (s.configured || s.admin));
      row.hidden = !show; if (!show) return;
      var t = doc.getElementById('acctGithubName'), sub = doc.getElementById('acctGithubSub'), b1 = doc.getElementById('acctGithubA'), b2 = doc.getElementById('acctGithubB');
      var linked = !!s.linked;
      if (t) t.textContent = linked ? 'GitHub · ' + s.login : 'GitHub';
      if (sub) sub.textContent = !s.configured ? '앱을 아직 만들지 않았어요' : linked ? '저장소 ' + (s.repos ? s.repos.length : 0) + '개' : '연결 안 됨';
      if (b1) { b1.textContent = !s.configured ? '앱 만들기' : linked ? '저장소 바꾸기' : '연결'; b1.setAttribute('data-act', !s.configured ? 'setup' : linked ? 'manage' : 'connect'); }
      if (b2) { b2.hidden = !linked; b2.textContent = '연결 해제'; }
    });
  }
  function initAccount() {
    var b1 = doc && doc.getElementById('acctGithubA'), b2 = doc && doc.getElementById('acctGithubB'); if (!b1 || b1.getAttribute('data-bound')) return;
    b1.setAttribute('data-bound', '1');
    var sub = doc.getElementById('acctGithubSub');
    function say(t) { toast(t); }
    b1.addEventListener('click', function () {
      var act = b1.getAttribute('data-act');
      if (act === 'manage') { status(true).then(function (s) { if (!(s && s.manage_url && safeOpen(s.manage_url))) say('GitHub 설정을 열지 못했어요.'); }); return; }
      var ok = act === 'setup' ? startSetup(say) : startConnect(say);
      if (!ok) return say('새 탭을 열지 못했어요. 팝업을 허용해 주세요.');
      onDone(function () { forget(); paintAccount(); });
    });
    if (b2) b2.addEventListener('click', function () { b2.disabled = true; unlink().then(function () { paintAccount(); }, function () { say('해제하지 못했어요.'); }).then(function () { b2.disabled = false; }); });
    if (A() && A().onChange) A().onChange(function () { forget(); paintAccount(); });
    paintAccount();
  }
  if (doc) {
    var boot = function () { initAccount(); consumeHash(); };
    if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', boot); else boot();
  }

  var api = { linkedNow: function () { return stCache ? !!stCache.linked : null; }, classify: classify, wants: wants, answer: answer, attach: attach, build: build, attachAction: attachAction, status: status, paintAccount: paintAccount, finish: finish, consumeHash: consumeHash, startConnect: startConnect, onDone: onDone, unlink: unlink, prNumber: prNumber, _reset: function () { pending = null; forget(); } };
  root.TaloricGitHub = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
