/* 게임 곁 AI (TaloricGameBuddy): 게임이 열린 탭을 화면 공유로 지켜보다가, 부르거나 장면이 크게 바뀔 때 캐릭터가 한두 문장으로 훈수한다.
   - 영상은 화면 속 <video> 로만 받고 서버로 보내지 않는다. 장면은 640px JPEG 한 장씩만 knowledge Worker 의 /gamebuddy 로 보내고, 서버도 저장하지 않는다. 훈수 기록은 이 탭의 메모리에만 있다.
   - 로그인한 사람만 쓴다(로그인 전에는 잠긴 모양이고 누르면 로그인 창). 공유 중에는 「공유 중」 표시와 공유 끝 단추가 항상 보이고, 탭 제목에도 표시된다. 브라우저의 공유 중지를 눌러도 바로 끝난다.
   - 방식 두 가지: 「지금 한 번 봐줘」(누를 때만 1장, 기본)와 「곁에서 훈수」(내 기기에서 작은 흑백 그림으로 변화를 재서 크게 바뀌고 멈춘 뒤 20초 이상 지났을 때만 1장). 상한은 한 번 공유에 30장·30분(js/gamebuddy-core.js).
   - 게임 규칙·수치는 서버가 서고 글과 표에서 가져온 것만 말하게 하고, 말 속 숫자가 근거에 없으면 서버가 버린다. 서버 AI 가 안 되면 서버가 준 프롬프트로 Haiku 에게 묻고 같은 숫자 검사를 여기서 한다.
   - 설정 스위치는 없다. 화면 공유가 없는 브라우저(폰)에서는 사진 한 장 물어보기로 안내한다. */
(function (root) {
  'use strict';
  var C = root.TaloricGameBuddyCore, doc = root.document;
  if (!C || !doc) return;
  var cfg0 = function () { return root.TALORIC_CONFIG || {}; };
  var TIMEOUT = 30000, EDGE = 640, LOG_MAX = 30;

  // 입력에서 게임 이름 알아보기(서버가 장면에서 알아보기 전에 먼저 알려 주면 한 번 덜 부른다)
  var GAMES = {
    stickseum: /stick\s?seum|스틱\s?(?:세|시)움/i, crownenvoy: /crown\s?envoy|크라운\s?엔보이/i, tumblecrown: /tumble\s?crown|텀블\s?크라운/i, vowkeep: /vow\s?keep|(?:보|바)우\s?킵/i,
    isleport: /isle\s?port|아일\s?포트/i, dummyparty: /dummy\s?party|더미\s?파티/i, gatecrash: /gate\s?crash|게이트\s?크래시/i, beaconfall: /beacon\s?fall|비콘\s?폴/i,
    boxtown: /box\s?town|박스\s?타운/i, lodestar: /lode\s?star|로드\s?스타/i, kitchendefense: /kitchen\s?defen[cs]e|주방\s?사수대/i, seumarena: /seum\s?arena|(?:세|스)움\s?아레나/i,
    ironline: /iron\s?line|아이언\s?라인/i, beaconscript: /beacon\s?script|비콘\s?스크립트/i
  };
  function gameOf(text) { var k = Object.keys(GAMES); for (var i = 0; i < k.length; i++) if (GAMES[k[i]].test(String(text || ''))) return k[i]; return ''; }
  // 채팅에서 "게임 곁에서 훈수해 줘" 같은 말이면 판을 연다(AI 를 부르지 않는다)
  var INTENT = /(게임|판|화면).{0,12}(곁|옆|같이|함께|동반).{0,12}(봐|보|훈수|도와|코치)|훈수\s*(좀|해|두|부탁)|(게임|화면).{0,8}훈수|화면\s*공유.{0,15}(훈수|코치|봐\s*줘|봐줘)|(play|game)\s*(companion|coach)/i;
  function intent(text) { text = String(text || ''); return text.length <= 120 && INTENT.test(text); }

  function enabled() { var g = cfg0().gamebuddy; return !!String(cfg0().knowledgeUrl || '') && !(g && g.enabled === false); }
  function canShare() { var n = root.navigator; return !!(n && n.mediaDevices && typeof n.mediaDevices.getDisplayMedia === 'function'); }
  function A() { return root.TaloricAuth; }
  function signedIn() { var a = A(); return !!(a && a.state && a.state().signedIn); }
  function base() { return String(cfg0().knowledgeUrl || '').replace(/\/+$/, ''); }

  var S = null;   // 세션: { phase, stream, video, st, mode, log, game, idTries, busy, ... }
  var panel = null, btn = null, titleBefore = '';

  function el(tag, cls, text) { var e = doc.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function button(label, cls, fn) { var b = el('button', 'btn' + (cls ? ' ' + cls : ''), label); b.type = 'button'; b.addEventListener('click', fn); return b; }
  function mountPanel() {
    if (panel) return panel;
    var form = doc.getElementById('composer'); if (!form) return null;
    panel = el('div', 'gb-panel'); panel.id = 'gbPanel'; panel.setAttribute('role', 'region'); panel.setAttribute('aria-label', '게임 곁 AI'); panel.hidden = true;
    form.insertBefore(panel, form.querySelector('.pill'));
    return panel;
  }
  function setOn(on) {
    var L0 = root.TaloricLive; if (L0 && L0.buddy) { try { L0.buddy(!!on); } catch (e) { /* 기록 없이도 화면은 본다 */ } }   // 게임 곁이 켜져 있는 동안은 게임이 보내는 판 기록도 받는다
    if (btn) { btn.classList.toggle('on', !!on); btn.setAttribute('aria-pressed', on ? 'true' : 'false'); }
    if (on) { if (!titleBefore) titleBefore = doc.title; doc.title = '● 공유 중 · ' + titleBefore; }
    else if (titleBefore) { doc.title = titleBefore; titleBefore = ''; }
  }
  function close() { undock(); stopAll(); S = null; if (panel) { panel.hidden = true; panel.textContent = ''; } setOn(false); }

  // ---------- 떠 있는 작은 창 ----------
  // 게임 탭을 보는 동안에는 Taloric 탭이 가려져서 훈수가 안 보인다. 판(훈수 말풍선과 단추)을 작은 창으로 옮겨 게임 위에 띄운다.
  // 크롬·엣지는 Document Picture-in-Picture(항상 위에 뜨는 작은 창), 없는 브라우저는 작은 팝업 창. 둘 다 창을 여는 순간 사용자의 클릭이 필요하다.
  // 창을 닫거나 공유가 끝나면 판은 원래 자리로 돌아온다. 창 안의 글자와 단추는 같은 코드가 그리므로 따로 만들지 않는다.
  var floatWin = null;
  function floating() { return !!floatWin; }
  function copyStyles(w) {
    Array.prototype.forEach.call(doc.querySelectorAll('link[rel="stylesheet"]'), function (l) { var c = w.document.createElement('link'); c.rel = 'stylesheet'; c.href = l.href; w.document.head.appendChild(c); });
    var t = doc.documentElement.getAttribute('data-theme'); if (t) w.document.documentElement.setAttribute('data-theme', t);
    var fs = doc.documentElement.getAttribute('data-fs'); if (fs) w.document.documentElement.setAttribute('data-fs', fs);
    w.document.documentElement.lang = 'ko'; w.document.body.className = 'gb-float';
  }
  function dock() {
    var w = floatWin; floatWin = null;
    if (panel && S && S.phase === 'live') {
      var form = doc.getElementById('composer');
      if (form && panel.ownerDocument !== doc) doc.adoptNode(panel);
      if (form) form.insertBefore(panel, form.querySelector('.pill'));
      panel.hidden = false; panel.classList.remove('gb-in-float');
    }
    if (w) { try { w.close(); } catch (e) { /* 이미 닫힘 */ } }
    syncFloatBtn();
  }
  function undock() {
    if (!floatWin) return;
    var w = floatWin; floatWin = null;
    if (panel && panel.ownerDocument !== doc) { try { doc.adoptNode(panel); } catch (e) { /* 이미 닫힌 창 */ } }
    try { w.close(); } catch (e) { /* 이미 닫힘 */ }
  }
  function attachFloat(w) {
    copyStyles(w);
    floatWin = w;
    w.document.title = '게임 곁 AI';
    w.document.body.appendChild(panel);   // 같은 판을 그대로 옮긴다(단추와 말풍선이 계속 움직인다)
    panel.classList.add('gb-in-float'); panel.hidden = false;
    w.addEventListener('pagehide', function () { if (floatWin === w) dock(); });
    syncFloatBtn();
  }
  function openFloat(auto) {
    if (!S || S.phase !== 'live' || floatWin || !panel) return Promise.resolve(false);
    var dpip = root.documentPictureInPicture;
    var size = { width: 360, height: 300 };
    var p;
    try {
      if (dpip && typeof dpip.requestWindow === 'function') p = dpip.requestWindow(size);
      else if (auto) return Promise.resolve(false);   // 시작할 때 저절로 여는 것은 PiP 만(팝업 창은 단추를 눌렀을 때만)
      else { var w = root.open('', 'taloricGameBuddy', 'popup=yes,width=' + size.width + ',height=' + size.height); p = w ? Promise.resolve(w) : Promise.reject(new Error('blocked')); }
    } catch (e) { p = Promise.reject(e); }
    return p.then(function (w) { if (!S || S.phase !== 'live') { try { w.close(); } catch (e) { /* 무시 */ } return false; } attachFloat(w); return true; }, function () { return false; });
  }
  function syncFloatBtn() { if (ui.floatBtn) ui.floatBtn.textContent = floatWin ? '창 돌려놓기' : '떠 있는 창'; }

  // ---------- 시작 판 ----------
  function showStart(line, hint) {
    var p = mountPanel(); if (!p) return;
    if (!S) S = { phase: 'start', log: [], game: '', idTries: 0 };
    if (hint) S.game = hint;
    stopAll(); S.phase = 'start';
    p.textContent = ''; p.hidden = false;
    p.appendChild(el('h3', 'gb-h', '게임 곁에 두기'));
    if (!canShare()) {
      p.appendChild(el('p', 'gb-note', '이 브라우저에서는 화면 공유를 쓸 수 없어요. 폰에서는 게임 화면을 캡처해서 사진으로 물어보세요.'));
      var a0 = el('div', 'gb-acts');
      a0.appendChild(button('사진으로 묻기', 'pri', function () { close(); var ab = doc.getElementById('attachBtn'); if (ab) ab.click(); }));
      a0.appendChild(button('닫기', '', close));
      p.appendChild(a0); return;
    }
    if (line) p.appendChild(el('p', 'gb-note', line));
    var ol = el('ol', 'gb-steps');
    ['브라우저가 「공유할 화면」을 물어봐요', '게임이 열린 탭 하나를 고르세요 (탭 공유를 추천해요)', '캐릭터가 옆에서 지켜봐요'].forEach(function (t) { ol.appendChild(el('li', '', t)); });
    p.appendChild(ol);
    var acts = el('div', 'gb-acts');
    var go = button(line ? '다시 시작' : '공유 시작', 'pri', begin);
    acts.appendChild(go); acts.appendChild(button('취소', '', close));
    p.appendChild(acts);
    p.appendChild(el('p', 'gb-note', '영상은 저장하지 않고, 서버에는 장면 사진 한 장씩만 보내요.'));
    try { go.focus({ preventScroll: true }); } catch (e) { /* 포커스가 안 돼도 동작한다 */ }
  }

  // ---------- 공유 시작과 끝 ----------
  function begin() {
    if (!S || !canShare()) return;
    var md = root.navigator.mediaDevices, p;
    try { p = md.getDisplayMedia({ video: { frameRate: 5 }, audio: false, selfBrowserSurface: 'exclude' }); } catch (e) { p = Promise.reject(e); }
    p.then(function (stream) {
      if (!S) { stream.getTracks().forEach(function (t) { t.stop(); }); return; }
      var v = doc.createElement('video'); v.muted = true; v.playsInline = true; v.autoplay = true; v.srcObject = stream;
      S.stream = stream; S.video = v; S.st = C.newSession(Date.now()); S.mode = 'ask'; S.busy = false; S.log = []; S.idle = false; S.face = 'idle'; S.say = '';
      var tr = stream.getVideoTracks()[0];
      if (tr) tr.addEventListener('ended', function () { if (S && S.stream === stream) end(''); });
      var pl = v.play(); if (pl && pl.catch) pl.catch(function () { /* 자동 재생이 막혀도 프레임은 읽힌다 */ });
      S.phase = 'live'; setOn(true); renderLive(); startTicks();
      openFloat(true);   // 클릭 직후라면 바로 띄운다(안 되면 「떠 있는 창」 단추로)
      say('지켜보고 있어요. 궁금할 때 「지금 한 번 봐줘」를 눌러 주세요.', 'idle', false);
    }, function () { /* 사용자가 취소했거나 막힘: 시작 판 그대로 */ });
  }
  function stopAll() {
    if (!S) return;
    if (S.worker) { try { S.worker.postMessage({ start: false }); S.worker.terminate(); } catch (e) { /* 이미 끝남 */ } S.worker = null; }
    if (S.timer) { clearInterval(S.timer); S.timer = null; }
    if (S.stream) { S.stream.getTracks().forEach(function (t) { try { t.stop(); } catch (e) { /* 이미 끝남 */ } }); S.stream = null; }
    if (S.video) { try { S.video.srcObject = null; } catch (e) { /* 무시 */ } S.video = null; }
    S.abort && S.abort.abort && S.abort.abort();
  }
  // reason: '' = 사용자가 끝냄(판을 닫는다), 그 밖에는 캐릭터의 한 줄과 함께 다시 시작할 수 있는 판을 보여 준다
  function end(reason) {
    var line = reason && C.LINES[reason] ? C.LINES[reason] : '';
    undock(); stopAll(); setOn(false);
    if (!line) { close(); return; }
    var keep = S; S = { phase: 'start', log: [], game: keep && keep.game || '', idTries: keep ? keep.idTries : 0 };
    showStart(line);
  }

  // ---------- 박자와 장면 ----------
  function startTicks() {
    var ms = C.LIMITS.tick;
    try {
      var w = new root.Worker('js/gamebuddy-tick.js');   // 일꾼의 타이머는 가려진 탭에서도 늦춰지지 않는다
      w.onmessage = tick; S.worker = w; w.postMessage({ start: true, ms: ms });
    } catch (e) { S.timer = root.setInterval(tick, ms); }
  }
  var small = null;
  function gray() {
    var v = S && S.video; if (!v || !v.videoWidth || !v.videoHeight) return null;
    if (!small) { small = doc.createElement('canvas'); small.width = C.W; small.height = C.H; }
    var cx = small.getContext('2d', { willReadFrequently: true });
    cx.drawImage(v, 0, 0, C.W, C.H);
    var d = cx.getImageData(0, 0, C.W, C.H).data, out = new Uint8Array(C.W * C.H);
    for (var i = 0, j = 0; i < d.length; i += 4, j++) out[j] = (d[i] * 3 + d[i + 1] * 6 + d[i + 2]) / 10;
    return out;
  }
  function frameUrl() {
    var v = S && S.video; if (!v || !v.videoWidth) return '';
    var w = v.videoWidth, h = v.videoHeight, k = Math.min(1, EDGE / Math.max(w, h));
    var cv = doc.createElement('canvas'); cv.width = Math.max(1, Math.round(w * k)); cv.height = Math.max(1, Math.round(h * k));
    cv.getContext('2d').drawImage(v, 0, 0, cv.width, cv.height);
    var u = cv.toDataURL('image/jpeg', 0.72);
    return u.length > 190000 ? cv.toDataURL('image/jpeg', 0.5) : u;
  }
  function tick() {
    if (!S || S.phase !== 'live') return;
    var now = Date.now(); tickClock(now);
    var cap = C.capReached(S.st, now);
    if (cap) { end(cap); return; }
    if (S.mode !== 'auto' || S.busy) return;
    var cur = gray(); if (!cur) return;
    var act = C.autoStep(S.st, cur, now);
    if (act === 'send') ask(false, cur);
    else if (act === 'idle') { if (!S.idle) { S.idle = true; renderStatus(); } }
    else if (S.idle) { S.idle = false; renderStatus(); }
  }

  // ---------- 서버에 묻기 ----------
  // 게임이 직접 보낸 이번 판 기록(내 활동을 켜 둔 사람만). 없으면 null.
  function liveInfo() {
    var L = root.TaloricLive;
    if (!L || !L.fetchView) return Promise.resolve(null);
    return L.fetchView().then(function (g) {
      if (!g || !g.g) return null;
      return { game: g.g, state: L.stateText(g), ev: g.events.slice(-30).map(function (e) { return L.mmss(e.sec) + ' ' + e.text + (e.data.length ? ' (' + e.data.map(function (p) { return p[0] + ' ' + p[1]; }).join(', ') + ')' : ''); }) };
    }, function () { return null; });
  }
  function post(frame, manual) {
    var ctl = new root.AbortController(), timer = setTimeout(function () { ctl.abort(); }, TIMEOUT);
    S.abort = ctl;
    var body = { frame: frame, mode: manual ? 'ask' : 'auto', game: S.game || '', recent: S.log.slice(-3).map(function (x) { return x.say; }) };
    if (!S.game && S.idTries >= 3) body.id = 0;
    return Promise.all([A().token ? A().token() : Promise.resolve(''), liveInfo()]).then(function (r) {
      var t = r[0]; if (r[1]) body.live = r[1];
      if (!t) { var e0 = new Error('login'); e0.code = 'login'; throw e0; }
      return root.fetch(base() + '/gamebuddy', { method: 'POST', signal: ctl.signal, headers: { 'content-type': 'application/json', authorization: 'Bearer ' + t }, body: JSON.stringify(body) });
    }).then(function (res) {
      clearTimeout(timer);
      return res.json().catch(function () { return {}; }).then(function (j) { j = j && typeof j === 'object' ? j : {}; j.http = res.status; return j; });
    }, function (e) { clearTimeout(timer); if (e && e.code === 'login') throw e; var er = new Error('net'); er.code = 'net'; throw er; });
  }
  // 서버 AI 가 안 될 때: 서버가 준 프롬프트로 Haiku(ff-ai)에게 같은 장면을 묻고, 같은 숫자 검사를 한다.
  function haiku(plan, frame, manual) {
    var url = String(cfg0().agentUrl || '').replace(/\/+$/, '');
    if (!url || !plan || typeof plan.system !== 'string' || typeof plan.text !== 'string') return Promise.resolve({ status: 'fail' });
    var ctl = new root.AbortController(), timer = setTimeout(function () { ctl.abort(); }, TIMEOUT);
    return (A().token ? A().token() : Promise.resolve('')).then(function (t) {
      var h = { 'content-type': 'application/json' }; if (t) h.authorization = 'Bearer ' + t;
      return root.fetch(url, { method: 'POST', signal: ctl.signal, headers: h, body: JSON.stringify({ task: 'agent.step', messages: [{ role: 'user', content: C.haikuContent(plan, frame) }] }) });
    }).then(function (res) {
      if (!res.ok || !res.body) throw new Error('http');
      var rd = res.body.getReader(), dec = new root.TextDecoder(), buf = '', text = '';
      function line(l) { if (l.indexOf('data:') !== 0) return; var j; try { j = JSON.parse(l.slice(5).trim()); } catch (e) { return; } if (typeof j.t === 'string') text += j.t; else if (j.err) throw new Error('ai'); }
      function pump() { return rd.read().then(function (r) { if (r.done) { if (buf) line(buf); return text; } buf += dec.decode(r.value, { stream: true }); var ls = buf.split('\n'); buf = ls.pop(); ls.forEach(line); return pump(); }); }
      return pump();
    }).then(function (text) {
      clearTimeout(timer);
      var d = C.decide(C.parseTip(text), plan.allow, manual ? 'ask' : 'auto');
      d.game = plan.game || ''; d.byLive = !!plan.byLive; return d;
    }, function () { clearTimeout(timer); return { status: 'fail' }; });
  }
  function ask(manual, cur) {
    if (!S || S.phase !== 'live' || S.busy) return;
    var now = Date.now(), cap = C.capReached(S.st, now);
    if (cap) { end(cap); return; }
    var frame = frameUrl();
    if (!frame) { if (manual) say(C.LINES.fail, 'shy', false); return; }
    if (!signedIn()) { end('login'); return; }
    S.busy = true; renderStatus();
    if (!cur) cur = gray();
    C.afterSend(S.st, cur || null, now);   // 보낸 것으로 센다(서버가 거절해도 상한은 보수적으로)
    var s0 = S;
    post(frame, manual).then(function (j) {
      if (S !== s0 || !S) return null;
      if (j.status === 'plan') return haiku(j, frame, manual);
      if (j.http === 429 || j.error === 'limit') { var lim = { status: 'stop', line: j.reason === 'total' ? 'total' : 'user' }; return lim; }
      if (j.http === 401 || j.error === 'login') return { status: 'stop', line: 'login' };
      if (j.status === 'ok' || j.status === 'quiet' || j.status === 'unsure') return j;
      return { status: 'fail' };
    }, function (e) { return S === s0 ? { status: 'fail', net: e && e.code === 'net' } : null; }).then(function (d) {
      if (!d || S !== s0) return;
      S.busy = false;
      if (d.game && (!S.game || d.byLive)) S.game = String(d.game).slice(0, 30);   // 게임이 직접 알려 준 이름이 화면으로 짐작한 이름보다 믿을 만하다
      else if (!S.game) S.idTries++;
      if (d.status === 'stop') { end(d.line); return; }
      if (d.status === 'ok') say(d.say, d.conf === 'low' ? 'shy' : d.conf === 'mid' ? 'tilt' : 'happy', true, d.conf);
      else if (manual) say(d.status === 'quiet' ? C.LINES.quiet : d.status === 'unsure' ? C.LINES.unsure : d.net ? C.LINES.net : C.LINES.fail, d.status === 'quiet' ? 'idle' : 'shy', false);
      renderStatus();
    });
  }

  // ---------- 화면 ----------
  var ui = {};
  function renderLive() {
    var p = panel; p.textContent = ''; p.hidden = false; ui = {};
    var bar = el('div', 'gb-bar');
    ui.live = el('div', 'gb-live'); bar.appendChild(ui.live);
    ui.floatBtn = button('떠 있는 창', '', function () { if (floatWin) dock(); else openFloat(); });
    bar.appendChild(ui.floatBtn);
    bar.appendChild(button('공유 끝', '', function () { end(''); }));
    p.appendChild(bar);
    var body = el('div', 'gb-body');
    ui.prev = doc.createElement('video'); ui.prev.className = 'gb-prev'; ui.prev.muted = true; ui.prev.playsInline = true; ui.prev.autoplay = true; ui.prev.setAttribute('aria-hidden', 'true'); ui.prev.srcObject = S.stream;
    var pp = ui.prev.play(); if (pp && pp.catch) pp.catch(function () { /* 미리보기만 */ });
    body.appendChild(ui.prev);
    var sy = el('div', 'gb-say');
    ui.av = el('span', 'gb-av'); sy.appendChild(ui.av);
    if (root.TaloricSprite) root.TaloricSprite.mount(ui.av, function () { return S && S.busy ? 'think' : (S && S.face) || 'idle'; }, 3);
    ui.bub = el('div', 'gb-bub'); ui.bub.setAttribute('role', 'status'); ui.bub.setAttribute('aria-live', 'polite'); sy.appendChild(ui.bub);
    body.appendChild(sy); p.appendChild(body);
    ui.log = el('ul', 'gb-log'); ui.log.setAttribute('aria-label', '훈수 기록'); p.appendChild(ui.log);
    var acts = el('div', 'gb-acts');
    ui.askBtn = button('지금 한 번 봐줘', 'pri', function () { ask(true); });
    ui.modeBtn = button('곁에서 훈수', '', function () { S.mode = S.mode === 'auto' ? 'ask' : 'auto'; S.idle = false; renderStatus(); });
    acts.appendChild(ui.askBtn); acts.appendChild(ui.modeBtn); p.appendChild(acts);
    ui.acts = acts; liveBtn();
    var cnt = el('div', 'gb-cnt'); ui.cnt = el('span'); ui.meter = el('span', 'gb-meter'); ui.meter.appendChild(el('i'));
    cnt.appendChild(ui.cnt); cnt.appendChild(ui.meter); p.appendChild(cnt);
    renderStatus(); renderBubble(); renderLog();
  }
  // 게임이 보내는 판 정보를 받으려면 「내 활동」이 켜져 있어야 한다. 꺼져 있으면 여기서 한 번에 켠다(켜진 뒤에는 단추가 사라진다).
  function liveBtn() {
    var T = root.TaloricActivity, sp = S;
    if (!T || !T.state || !T.setEnabled || !sp || !ui.acts) return;
    var show = function () {
      if (S !== sp || ui.lvBtn || T.state().enabled) return;
      ui.lvBtn = button('판 정보 받기', '', function () {
        ui.lvBtn.disabled = true;
        T.setEnabled(true).then(function () {
          if (ui.lvBtn && ui.lvBtn.parentNode) ui.lvBtn.parentNode.removeChild(ui.lvBtn); ui.lvBtn = null;
          if (S === sp) say('이제 게임이 보내는 판 정보를 받아요. 열어 둔 게임 탭은 새로고침하면 바로 연결돼요.', 'happy', false);
        }, function () { if (ui.lvBtn) ui.lvBtn.disabled = false; if (S === sp) say('지금은 켜지 못했어요. 조금 뒤에 다시 눌러 주세요.', 'shy', false); });
      });
      ui.acts.appendChild(ui.lvBtn);
    };
    if (T.state().loaded) show(); else if (T.load) T.load().then(show, function () { /* 못 읽으면 단추를 두지 않는다 */ });
  }
  function tickClock(now) { if (ui.live && S && S.st) { var t = ui.live.querySelector('.gb-time'); if (t) t.textContent = C.mmss(now - S.st.startedAt); } }
  function renderStatus() {
    if (!S || S.phase !== 'live' || !ui.live) return;
    ui.live.textContent = '';
    ui.live.appendChild(el('span', 'gb-dot'));
    var state = S.busy ? '보는 중' : S.mode === 'auto' ? (S.idle ? '쉬는 중' : '곁에서 보는 중') : '공유 중';
    ui.live.appendChild(doc.createTextNode(S.mode === 'auto' && !S.busy ? '공유 중 · ' + state : S.busy ? '공유 중 · ' + state : state));
    ui.live.appendChild(el('span', 'gb-time', C.mmss(Date.now() - S.st.startedAt)));
    ui.askBtn.disabled = !!S.busy;
    ui.modeBtn.textContent = S.mode === 'auto' ? '조용히' : '곁에서 훈수';
    ui.modeBtn.setAttribute('aria-pressed', S.mode === 'auto' ? 'true' : 'false');
    ui.cnt.textContent = '본 장면 ' + S.st.sent + ' / ' + C.LIMITS.frames + '장';
    ui.meter.firstChild.style.width = Math.min(100, Math.round(S.st.sent * 100 / C.LIMITS.frames)) + '%';
  }
  function renderBubble() {
    if (!ui.bub) return; ui.bub.textContent = '';
    ui.bub.className = 'gb-bub' + (S.conf === 'low' ? ' low' : '');
    if (S.at) ui.bub.appendChild(el('span', 'gb-at', S.at));
    ui.bub.appendChild(doc.createTextNode(S.say || ''));
  }
  function renderLog() {
    if (!ui.log) return; ui.log.textContent = '';
    S.log.slice(-8).forEach(function (x) { var li = el('li'); li.appendChild(el('time', '', x.at)); li.appendChild(doc.createTextNode(x.say)); ui.log.appendChild(li); });
    ui.log.hidden = !S.log.length;
  }
  // 캐릭터가 말한다. keep 이 참이면 훈수 기록에 남긴다(이 탭의 메모리에만, 최대 30줄)
  function say(text, face, keep, conf) {
    if (!S) return;
    var at = C.clock();
    S.say = String(text || ''); S.face = face || 'idle'; S.conf = conf || ''; S.at = keep ? at : '';
    if (keep) { S.log.push({ at: at, say: S.say }); if (S.log.length > LOG_MAX) S.log.shift(); }
    renderBubble(); renderLog();
  }

  // ---------- 진입 ----------
  function open(hint) {
    if (!signedIn()) { if (root.TaloricLogin) root.TaloricLogin.open({ reason: '게임 곁 AI는 로그인하면 쓸 수 있어요.' }); return; }
    if (S && S.phase === 'live') { mountPanel(); panel.hidden = false; return; }
    S = null; showStart('', hint || '');
  }
  function sync() {
    if (!btn) return;
    var on = signedIn();
    btn.classList.toggle('locked', !on);
    btn.setAttribute('aria-label', on ? '게임 곁에 두기' : '게임 곁에 두기 (로그인하면 쓸 수 있어요)');
    btn.title = btn.getAttribute('aria-label');
    if (!on && S) close();   // 로그아웃하면 공유도 끝낸다
  }
  function init() {
    btn = doc.getElementById('gbBtn');
    if (!btn) return;
    if (!enabled()) { btn.hidden = true; return; }
    btn.hidden = false;
    btn.addEventListener('click', function (e) { e.preventDefault(); if (S && S.phase === 'live') { if (floatWin) { try { floatWin.focus(); } catch (e) { /* 무시 */ } return; } mountPanel(); panel.hidden = !panel.hidden; return; } open(''); });
    if (A() && A().onChange) A().onChange(sync);
    sync();
    root.addEventListener('pagehide', function () { undock(); stopAll(); });
  }
  if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', init); else init();

  root.TaloricGameBuddy = { open: open, close: close, intent: intent, gameOf: gameOf, enabled: enabled, active: function () { return !!(S && S.phase === 'live'); }, floating: floating, _float: openFloat, _state: function () { return S; } };
})(window);
