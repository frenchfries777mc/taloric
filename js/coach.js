/* 내 기록 코치 (화면 쪽). 대화 안에 내장돼 있어서 칩도 메뉴도 설정 스위치도 없다. "실버까지 몇 판 남았어?" 같은 질문이면 알아보고,
   계산은 js/coach-calc.js 가 코드로 한다(AI 는 숫자를 만들지 않는다). 이 파일이 하는 일:
   1) 질문이 코치 질문인지 알아보고, 연동·내 활동 상태에 따라 한 줄 안내 + 단추 하나, 또는 계산 카드를 돌려준다.
   2) 내 기록은 서버 함수(taloric_coach_data)를 내 로그인 토큰으로 불러 온다(함수가 auth.uid()로만 읽는다). 계정 저장은 압축 글자라 여기서 푼다.
   3) Taloric 계정을 Frenchfries777 계정에 연동하는 흐름(chat 인증 화면 → 돌아올 때 임시 세션 → Worker /coach/link).
   코치 카드와 답은 AI 회의·기억·공유·서버 대화 동기화에서 뺀다(대화에 co 표시를 붙인다). */
(function (root) {
  'use strict';
  var SB_URL = 'https://kebsbuvuutilitwlvxzv.supabase.co';
  var SB_KEY = 'sb_publishable_4Egu0zm3p6cxWGvP_-GlIw_mlCpO1Nf';   // 공개용 값(비밀 키 아님). js/auth.js 와 같다.
  var ST_KEY = 'taloric.v1.coachSt', DONE_KEY = 'taloric.v1.coachDone', ST_TTL = 10 * 60 * 1000, TIMEOUT = 9000;
  var AUTH_URL = 'https://chat.frenchfries777.com/auth/';
  var CC = root.TaloricCoachCalc, RK = root.TaloricRankCalc;
  var doc = root.document;

  function cfg() { return root.TALORIC_CONFIG || {}; }
  function base() { return String(cfg().knowledgeUrl || '').replace(/\/+$/, ''); }
  function A() { return root.TaloricAuth; }
  function signedIn() { var a = A(); return !!(a && a.state && a.state().signedIn); }
  function store(k, v) { try { if (v === undefined) return root.localStorage.getItem(k); if (v === null) root.localStorage.removeItem(k); else root.localStorage.setItem(k, v); } catch (e) { /* 저장소가 막혀도 동작한다 */ } return null; }

  // ---------- 서버 부르기 ----------
  function rpc(name, body) {
    var a = A();
    return (a && a.token ? a.token() : Promise.resolve('')).then(function (t) {
      if (!t) { var e0 = new Error('login'); e0.code = 'login'; throw e0; }
      var ctl = typeof AbortController === 'function' ? new AbortController() : null, timer = ctl ? setTimeout(function () { ctl.abort(); }, TIMEOUT) : 0;
      return root.fetch(SB_URL + '/rest/v1/rpc/' + name, { method: 'POST', signal: ctl ? ctl.signal : undefined, headers: { apikey: SB_KEY, authorization: 'Bearer ' + t, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : '{}' })
        .then(function (res) {
          clearTimeout(timer);
          if (!res.ok) { var e = new Error('http'); e.code = 'http'; throw e; }
          return res.json();
        }, function () { clearTimeout(timer); var e = new Error('net'); e.code = 'net'; throw e; });
    });
  }

  var stCache = null, stAt = 0;
  function status(force) {
    if (!signedIn()) return Promise.resolve({ login: false, linked: false });
    if (!force && stCache && Date.now() - stAt < 30000) return Promise.resolve(stCache);
    return rpc('taloric_coach_status').then(function (r) {
      stCache = { login: true, linked: !!(r && r.linked), self: !!(r && r.self), nick: r && typeof r.nick === 'string' ? r.nick.replace(/[\u0000-\u001f<>]+/g, ' ').slice(0, 15) : '' };
      stAt = Date.now();
      return stCache;
    }).catch(function () { return null; });   // 서버 함수가 아직 없거나 네트워크가 안 되면 null: 평소 답으로 간다
  }
  function forget() { stCache = null; stAt = 0; }

  // 계정 저장(gzip+base64)을 푼다. 못 풀면 null.
  function b64ToBytes(s) { var bin = root.atob(s), buf = new Uint8Array(bin.length); for (var i = 0; i < bin.length; i++) buf[i] = bin.charCodeAt(i); return buf; }
  function unpack(p) {
    if (!p || typeof p !== 'object' || typeof p.d !== 'string' || p.d.length > 12000) return Promise.resolve(null);
    try {
      if (p.z === 1) {
        if (typeof root.DecompressionStream !== 'function' || typeof root.Blob !== 'function' || typeof root.Response !== 'function') return Promise.resolve(null);
        return new root.Response(new root.Blob([b64ToBytes(p.d)]).stream().pipeThrough(new root.DecompressionStream('gzip'))).text().then(function (t) { return JSON.parse(t); }, function () { return null; });
      }
      return Promise.resolve(JSON.parse(p.d));
    } catch (e) { return Promise.resolve(null); }
  }

  // ---------- 질문 알아보기와 답 ----------
  var OTHER = /(친구|형|누나|언니|오빠|동생|걔|그\s*사람|남의|다른\s*사람|상대)(의|가|는|은)?\s*[^?]{0,10}(기록|랭크|계급|퀘스트|전적|몇\s*판)|[가-힣A-Za-z0-9_]{2,12}\s*(님|씨)(의|이|가)?\s*(기록|랭크|계급|퀘스트)/;
  function rankClass(q) { return RK && CC ? RK.classify(q, CC.findModes) : null; }
  function extras() { return [root.TaloricPatchFx, root.TaloricRecap].filter(Boolean); }   // 내 기록 포스터, 패치 영향 카드(js/recap.js, js/patchfx.js)
  // 계정 연동 부탁("frenchfries777 계정 연동해 줘", "연동 버튼 줘", "마스터리 보려면 연동 어떻게 해?"): AI 를 거치지 않고 연동 단추를 바로 준다.
  // 다른 서비스 연결(GitHub, Google, Discord 같은 것)을 말한 말은 아니다. 해제는 설정 > 계정에서 한다.
  var LINK_OTHER = /github|깃허브|google|구글|gmail|discord|디스코드|notion|노션|steam|스팀|dropbox|드롭박스|kaggle|캐글|hugging|허깅|cloudflare|클라우드플레어|youtube|유튜브|spotify|스포티파이|chess|체스|notepia|노트피아|lichess|naver|네이버|kakao|카카오|supabase|확장|extension|api\s*키|폴더/i;
  var LINK_FF = /frenchfries\s*777|french\s*fries\s*777|프렌치\s*프라이\S{0,2}\s*777|ff\s*777|스틱세움|stickseum|마스터리|mastery/i;
  var LINK_WORD = /연동|link/i;
  var LINK_ASK = /(계정|아이디|기록|마스터리)\s*(을|를|이|가|도|좀)?\s*연동|연동\s*(을|를|이|가|좀)?\s*(단추|버튼|해제|끊|해\s*줘|해\s*주|해\s*봐|하고\s*싶|하자|할래|할게|하기|해야|하려면|하는\s*(법|방법)|어떻게|어케|방법|시켜|좀|부탁|ㄱ|가\s*안|이\s*안|안\s*돼|안\s*되|\?|$)|^\s*연동\s*[?!.~]*\s*$|\blink\s+(my\s+)?(account|ff777|frenchfries)/i;
  function linkAsk(q) {
    var t = String(q == null ? '' : q).trim();
    if (!t || t.length > 120 || !LINK_WORD.test(t)) return false;
    var ff = LINK_FF.test(t);
    if (!ff && LINK_OTHER.test(t)) return false;
    return ff ? /연동|연결|link/i.test(t) : LINK_ASK.test(t);
  }
  var LINE_LINK_ASK = '아래 단추를 누르면 새 탭에서 Frenchfries777 계정으로 인증하고 연동돼요. 연동하면 마스터리, 랭크, 퀘스트 같은 내 기록을 볼 수 있어요.';
  var LINE_LINK_LOGIN = '먼저 Taloric에 로그인해야 연동할 수 있어요. 아래 단추로 Frenchfries777 계정으로 로그인해 주세요.';
  var LINE_LINKED = '이미 Frenchfries777 계정과 연동돼 있어요. 마스터리나 랭크를 물어보시면 바로 답해요. 해제는 설정 > 계정에서 할 수 있어요.';
  var LINE_UNLINK = '연동 해제는 설정 > 계정의 「Frenchfries777 연동」 줄에서 할 수 있어요.';
  function linkAnswer(q) {
    var off = /해제|끊|풀어|풀기|취소|unlink/i.test(String(q || ''));
    if (!signedIn()) return Promise.resolve({ lead: LINE_LINK_LOGIN, action: 'login' });
    return status(true).then(function (s) {
      if (s && s.linked) return { lead: off ? LINE_UNLINK : LINE_LINKED };
      if (off) return { lead: '지금은 연동된 Frenchfries777 계정이 없어요. 연동하려면 아래 단추를 눌러 주세요.', action: 'link' };
      return { lead: LINE_LINK_ASK, action: 'link' };
    });
  }
  function wants(q) { return !!(linkAsk(q) || rankClass(q) || (CC && CC.classify(q)) || extras().some(function (x) { return x.wants(q); })); }

  var LINE_LINK = 'Frenchfries777 계정을 연동해 주세요.', LINE_ON = '내 기록으로 계산하려면 내 활동을 켜야 해요.', LINE_NONE = '아직 기록이 없어요. 한 판 하면 내 숫자로 답해요.', LINE_OTHER = '내 기록만 볼 수 있어요.', LINE_FAIL = '지금은 내 기록을 불러오지 못했어요. 잠시 뒤에 다시 물어봐 주세요.';

  // 돌려주는 값: { lead, card?, action?: 'link'|'login'|'activity' } 또는 null(코치가 답하지 않음: 평소 답으로)
  // 내 순위 비교("내 판당 킬 상위 몇 %야?"): 서버가 인원과 등수만 돌려주고 퍼센트와 카드는 js/rank-calc.js 가 만든다.
  function rankAnswer(rc, signal) {
    if (rc.unsupported) return Promise.resolve({ lead: RK.LINES.unsupported });
    if (!signedIn()) return Promise.resolve({ lead: LINE_LINK, action: 'login' });
    return status(false).then(function (s) {
      if (!s) return { lead: LINE_FAIL };
      if (!s.linked) return { lead: LINE_LINK, action: 'link' };
      var items = RK.plan(rc);
      if (!items.length) return { lead: LINE_NONE };
      return rpc('taloric_rank_many', { p: items }).then(function (d) {
        if (signal && signal.aborted) return null;
        if (!d || d.linked === false) { forget(); return { lead: LINE_LINK, action: 'link' }; }
        if (d.off) return { lead: LINE_ON, action: 'activity' };
        var r = RK.answer(d.items);
        return { lead: r.lead, card: r.card || null };
      }).catch(function () { return { lead: LINE_FAIL }; });
    });
  }

  function answer(q, signal) {
    if (linkAsk(q)) return linkAnswer(q);
    var rc = rankClass(q);
    if (rc) return OTHER.test(q) ? Promise.resolve({ lead: LINE_OTHER }) : rankAnswer(rc, signal);
    var c = CC && CC.classify(q);
    if (!c) {   // 코치 계산이 아니면 포스터·패치 영향 카드가 맡는다
      var ex = extras().filter(function (x) { return x.wants(q); })[0];
      return ex ? ex.answer(q, signal) : Promise.resolve(null);
    }
    if (OTHER.test(q)) return Promise.resolve({ lead: LINE_OTHER });
    if (!signedIn()) return Promise.resolve({ lead: LINE_LINK, action: 'login' });
    return status(false).then(function (s) {
      if (!s) return { lead: LINE_FAIL };
      if (!s.linked) return { lead: LINE_LINK, action: 'link' };
      return rpc('taloric_coach_data').then(function (d) {
        if (signal && signal.aborted) return null;
        if (!d || d.linked === false) { forget(); return { lead: LINE_LINK, action: 'link' }; }
        if (d.off) return { lead: LINE_ON, action: 'activity' };
        return unpack(d.save).then(function (sv) {
          var inp = { now: new Date(), ranked: d.ranked && isFinite(Number(d.ranked.rating)) ? { rating: Number(d.ranked.rating), wins: Number(d.ranked.wins) || 0, losses: Number(d.ranked.losses) || 0 } : null, stats: CC.cleanStats(d.stats), save: CC.cleanSave(sv) };
          // 기록이 하나도 없으면 계산하지 않는다
          if (!inp.ranked && !inp.stats.rows.length && !inp.stats.recent.length && !inp.save) return { lead: LINE_NONE };
          var r = CC.answer(c, inp);
          if (!r) return { lead: LINE_NONE };
          return { lead: r.lead, card: r.card || null };
        });
      }).catch(function () { return { lead: LINE_FAIL }; });
    });
  }

  // ---------- 연동 ----------
  function randHex() {
    var v = '';
    try { var a = new Uint8Array(12); (root.crypto || root.msCrypto).getRandomValues(a); for (var i = 0; i < a.length; i++) v += ('0' + a[i].toString(16)).slice(-2); } catch (e) { v = ''; }
    return v;
  }
  // 새 탭으로 chat 인증 화면을 연다. 클릭 처리 안에서 불러야 팝업으로 막히지 않는다. 열었으면 true.
  function startLink() {
    var st = randHex();
    if (!st) return false;
    store(ST_KEY, st + '|' + Date.now());
    store(DONE_KEY, null);
    var next = root.location.origin + root.location.pathname;
    var w = null;
    try { w = root.open(AUTH_URL + '?next=' + encodeURIComponent(next) + '&st=' + st, '_blank'); } catch (e) { w = null; }
    if (!w) { store(ST_KEY, null); return false; }
    try { w.opener = null; } catch (e) { /* 무시 */ }
    return true;
  }
  // 돌아온 표의 st 가 내가 만든 값인지(맞으면 한 번만 쓰고 지운다). 연동 표인지 로그인 표인지 가르는 데도 쓴다.
  function claim(st) {
    var ok = false;
    try { var p = String(store(ST_KEY) || '').split('|'); ok = !!st && p[0] === st && Date.now() - Number(p[1]) < ST_TTL; if (p[0] === st) store(ST_KEY, null); } catch (e) { ok = false; }
    return ok;
  }
  var ERR = { stale: '인증이 오래됐어요. 다시 연동해 주세요.', token: '인증을 확인하지 못했어요. 다시 연동해 주세요.', no_profile: 'Frenchfries777 사이트 계정이 아니에요.', full: '이 Frenchfries777 계정에는 더 연동할 수 없어요.', same: '이미 같은 계정이에요.', rate: '잠시 뒤에 다시 해 주세요.', auth: 'Taloric에 로그인해 주세요.' };
  function done(ok, msg) { store(DONE_KEY, JSON.stringify({ ok: !!ok, msg: msg || '', t: Date.now() })); }
  function toast(msg) {
    if (!doc || !msg) return;
    var n = doc.createElement('div'); n.className = 'coach-toast'; n.setAttribute('role', 'status'); n.textContent = msg;
    doc.body.appendChild(n); setTimeout(function () { try { n.remove(); } catch (e) { /* 무시 */ } }, 8000);
  }
  function waitSignedIn() {
    return new Promise(function (res) {
      var t0 = Date.now();
      (function poll() { if (signedIn()) return res(true); if (Date.now() - t0 > 8000) return res(false); setTimeout(poll, 150); })();
    });
  }
  // chat 인증을 마치고 돌아온 새 탭에서: 표로 임시 세션(저장 안 함)을 만들고, 그 토큰과 내 Taloric 토큰을 Worker 에 보낸다.
  function finishLink(tok) {
    var fail = function (msg) { done(false, msg); toast(msg); return false; };
    var url = base();
    if (!url || !A() || !A().client) return Promise.resolve(fail(ERR.token));
    return waitSignedIn().then(function (ok) {
      if (!ok) return fail(ERR.auth);
      return A().client().then(function () {
        var tmp = root.supabase.createClient(SB_URL, SB_KEY, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false, storageKey: 'taloric-coach-tmp' } });
        return tmp.auth.verifyOtp({ token_hash: tok, type: 'magiclink' }).then(function (r) { return r.error ? tmp.auth.verifyOtp({ token_hash: tok, type: 'email' }) : r; });
      }).then(function (r) {
        var bt = r && r.data && r.data.session && r.data.session.access_token;
        if (!bt) return fail(ERR.token);
        return A().token().then(function (at) {
          if (!at) return fail(ERR.auth);
          var ctl = typeof AbortController === 'function' ? new AbortController() : null, timer = ctl ? setTimeout(function () { ctl.abort(); }, 12000) : 0;
          return root.fetch(url + '/coach/link', { method: 'POST', signal: ctl ? ctl.signal : undefined, headers: { 'content-type': 'application/json', authorization: 'Bearer ' + at }, body: JSON.stringify({ token: bt }) })
            .then(function (res) { clearTimeout(timer); return res.json().catch(function () { return {}; }).then(function (j) { return { s: res.status, j: j || {} }; }); });
        });
      }).then(function (x) {
        if (x === false) return false;
        if (x.s === 200 && x.j.ok) { forget(); done(true, x.j.nick || ''); toast('연동했어요' + (x.j.nick ? ': ' + x.j.nick : '')); try { root.close(); } catch (e) { /* 스스로 연 탭이 아니면 닫히지 않는다 */ } return true; }
        return fail(ERR[x.j && x.j.error] || '연동하지 못했어요. 다시 해 주세요.');
      }).catch(function () { return fail('연동하지 못했어요. 다시 해 주세요.'); });
    });
  }
  // 다른 탭에서 연동이 끝나면 알려 준다(storage 이벤트). cb({ok, msg}) 는 한 번만 부른다.
  function onDone(cb) {
    var called = false;
    function fire(v) { if (called) return; called = true; try { root.removeEventListener('storage', h); } catch (e) { /* 무시 */ } cb(v); }
    function h(e) { if (e.key !== DONE_KEY || !e.newValue) return; try { fire(JSON.parse(e.newValue)); } catch (x) { fire({ ok: false, msg: '' }); } }
    root.addEventListener('storage', h);
    return function () { called = true; try { root.removeEventListener('storage', h); } catch (e) { /* 무시 */ } };
  }
  function unlink() {
    var url = base();
    if (!url) return Promise.reject(new Error('off'));
    return A().token().then(function (t) {
      if (!t) throw new Error('login');
      return root.fetch(url + '/coach/unlink', { method: 'POST', headers: { authorization: 'Bearer ' + t, 'content-type': 'application/json' }, body: '{}' });
    }).then(function (r) { if (!r.ok) throw new Error('http'); forget(); return true; });
  }

  // 내가 쓴 캐릭터별 판 수(Stickseum 판 기록). 연동하고 내 활동을 켠 사람만. 못 얻으면 null(패치 카드는 표시만 빠진 채로 나온다)
  function myChars() {
    if (!signedIn() || !CC) return Promise.resolve(null);
    return status(false).then(function (s) {
      if (!s || !s.linked) return null;
      return rpc('taloric_coach_data').then(function (d) {
        if (!d || d.linked === false || d.off) return null;
        var st = CC.cleanStats(d.stats), chars = {};
        st.rows.forEach(function (r) { chars[r.w] = (chars[r.w] || 0) + r.m; });
        return { chars: chars };
      });
    }).catch(function () { return null; });
  }

  // ---------- 말풍선 아래 단추 ----------
  function el(tag, cls, text) { var e = doc.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  // action: 'link' | 'login' | 'activity'. again: 끝난 뒤 같은 질문을 다시 보내는 함수
  function attachAction(node, action, again) {
    if (!node || !action || node.querySelector(':scope > .coach-act')) return null;
    var row = el('div', 'coach-act'), btn = el('button', 'btn', action === 'activity' ? '내 활동 켜고 계산' : 'Frenchfries777 계정 연동');
    btn.type = 'button';
    var note = el('span', 'coach-wait'); note.hidden = true;
    row.appendChild(btn); row.appendChild(note);
    btn.addEventListener('click', function () {
      if (action === 'login') {
        if (!A() || !A().loginFFTab || !A().loginFFTab()) { note.textContent = '새 탭을 열지 못했어요. 팝업을 허용해 주세요.'; note.hidden = false; return; }
        btn.hidden = true; note.textContent = '새 탭에서 로그인을 끝내 주세요.'; note.hidden = false;
        waitLogin(function () { row.remove(); if (again) again(); });
        return;
      }
      if (action === 'link') {
        if (!startLink()) { note.textContent = '새 탭을 열지 못했어요. 팝업을 허용해 주세요.'; note.hidden = false; return; }
        btn.hidden = true; note.textContent = '새 탭에서 인증을 끝내 주세요.'; note.hidden = false;
        onDone(function (r) {
          if (r && r.ok) { row.remove(); if (again) again(); }
          else { note.textContent = (r && r.msg) || '연동하지 못했어요.'; btn.hidden = false; }
        });
        return;
      }
      btn.disabled = true;
      var Act = root.TaloricActivity;
      (Act && Act.setEnabled ? Act.setEnabled(true) : Promise.reject(new Error('off'))).then(function (s) {
        if (s && s.enabled) { row.remove(); if (again) again(); } else { btn.disabled = false; note.textContent = '켜지 못했어요.'; note.hidden = false; }
      }, function () { btn.disabled = false; note.textContent = '켜지 못했어요.'; note.hidden = false; });
    });
    var bubble = node.querySelector(':scope > .bubble'), card = node.querySelector(':scope > .calc-card');
    var after = card || bubble;
    if (after && after.nextSibling) node.insertBefore(row, after.nextSibling); else node.appendChild(row);
    return row;
  }
  // 포스터·패치 영향 카드 붙이기. ex: { kind:'recap'|'patch', data } 또는 { kind:'action', action:'login'|'link' }(FF777 계정 로그인 단추)
  function attachExtra(node, ex, again) {
    if (!node || !ex) return null;
    if (ex.kind === 'recap' && root.TaloricRecap) return root.TaloricRecap.attach(node, ex.data);
    if (ex.kind === 'patch' && root.TaloricPatchFx) return root.TaloricPatchFx.attach(node, ex.data);
    if (ex.kind === 'action' && root.TaloricFF777 && root.TaloricFF777.attachAction) return root.TaloricFF777.attachAction(node, ex.action, again);
    return null;
  }
  // 새 탭에서 사이트 계정으로 로그인하는 동안(기존 로그인 흐름) 끝나면 한 번 부른다
  function waitLogin(cb) {
    var n = 0;
    (function poll() {
      n++;
      var a = A(); if (a && a.recheck) a.recheck();
      if (signedIn()) { forget(); return cb(); }
      if (n < 120) setTimeout(poll, 2500);
    })();
  }

  // ---------- 설정 > 계정의 연동 한 줄 ----------
  function paintAccount() {
    var row = doc && doc.getElementById('acctCoach'); if (!row) return;
    status(true).then(function (s) {
      var show = !!(s && s.linked && !s.self);
      row.hidden = !show;
      var t = doc.getElementById('acctCoachName'); if (t) t.textContent = show ? 'Frenchfries777 연동' + (s.nick ? ' · ' + s.nick : '') : '';
    });
  }
  function initAccount() {
    var b = doc && doc.getElementById('acctCoachBtn'); if (!b || b.getAttribute('data-bound')) return;
    b.setAttribute('data-bound', '1');
    b.addEventListener('click', function () {
      b.disabled = true;
      unlink().then(function () { paintAccount(); }, function () { toast('해제하지 못했어요.'); }).then(function () { b.disabled = false; });
    });
    if (A() && A().onChange) A().onChange(function () { forget(); paintAccount(); });
    paintAccount();
  }
  if (doc) { if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', initAccount); else initAccount(); }

  var api = { wants: wants, linkAsk: linkAsk, answer: answer, startLink: startLink, claim: claim, finishLink: finishLink, onDone: onDone, unlink: unlink, status: status, attachAction: attachAction, attachExtra: attachExtra, myChars: myChars, paintAccount: paintAccount, unpack: unpack, LINES: { link: LINE_LINK, on: LINE_ON, none: LINE_NONE, other: LINE_OTHER } };
  root.TaloricCoach = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
