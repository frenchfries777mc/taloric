/* 말로 묻기 (idea 42). 입력창이 비어 있으면 보내기 단추 자리가 마이크가 된다(단추가 늘지 않는다).
   누르면 듣고(브라우저 내장 음성 인식: 서버로 소리를 보내지 않고 녹음도 저장하지 않는다), 말이 끝나면 글로 보내고,
   말로 물은 질문의 답은 소리로 읽어 준다(글로 친 질문은 읽지 않는다). 읽는 중에 다시 누르면 멈춘다.
   지원하지 않는 브라우저(Firefox 등)에서는 아무것도 하지 않아 보내기 단추가 예전 그대로다. */
(function (root) {
  'use strict';
  var doc = root.document;
  var SR = root.SpeechRecognition || root.webkitSpeechRecognition;
  var LANG = { ko: 'ko-KR', en: 'en-US', es: 'es-ES', ja: 'ja-JP', fr: 'fr-FR' };
  var SPEAK_MAX = 1200, CHUNK = 160, SETTLE = 1500, WAIT_MAX = 90000;

  // ---- 순수 함수(시험이 직접 부른다) ----
  // 답 글에서 소리로 읽기 좋은 글만 남긴다: 주소는 "링크", 기호 줄임, 길이 자름
  function speakable(s) {
    s = String(s || '').replace(/https?:\/\/\S+/g, '링크').replace(/[`*_#>|~]/g, ' ').replace(/\s+/g, ' ').trim();
    if (s.length > SPEAK_MAX) {
      var cut = s.slice(0, SPEAK_MAX), p = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('? '), cut.lastIndexOf('! '));
      s = (p > SPEAK_MAX / 2 ? cut.slice(0, p + 1) : cut).trim();
    }
    return s;
  }
  // 한 번에 너무 길면 크롬이 중간에 멈추므로 문장 단위로 쪼갠다
  function chunks(s) {
    var parts = String(s || '').match(/[^.!?。！？\n]+[.!?。！？]*\s*/g) || [], out = [], cur = '';
    parts.forEach(function (p) {
      if (cur && (cur + p).length > CHUNK) { out.push(cur.trim()); cur = ''; }
      while (p.length > CHUNK) { out.push(p.slice(0, CHUNK).trim()); p = p.slice(CHUNK); }
      cur += p;
    });
    if (cur.trim()) out.push(cur.trim());
    return out;
  }
  function langCode() {
    var l = root.TaloricI18n && root.TaloricI18n.lang ? root.TaloricI18n.lang() : 'ko';
    return LANG[l] || 'ko-KR';
  }
  var api = { speakable: speakable, chunks: chunks, supported: !!SR, SPEAK_MAX: SPEAK_MAX };
  if (typeof module !== 'undefined' && module.exports) { module.exports = api; }
  if (!doc || !SR) { root.TaloricVoice = api; return; }

  // ---- 화면 ----
  var sendBtn = doc.getElementById('sendBtn'), input = doc.getElementById('input'), composer = doc.getElementById('composer'), thread = doc.getElementById('thread');
  if (!sendBtn || !input || !composer || !thread) { root.TaloricVoice = api; return; }
  var MIC = '<svg class="ic-mic" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg>';
  var STOP = '<svg class="ic-stop" viewBox="0 0 24 24" width="20" height="20" fill="currentColor" aria-hidden="true"><rect x="6" y="6" width="12" height="12" rx="2.5"/></svg>';
  sendBtn.insertAdjacentHTML('beforeend', MIC + STOP);
  var basePh = input.getAttribute('placeholder') || '';

  var state = 'idle';       // idle | listen | wait(답 기다림) | speak
  var rec = null, submitting = false, voiceAsked = false, obs = null, timer = 0, deadline = 0, phTimer = 0, finalText = '';

  function label(on) {
    var s = on === 'stop' ? '멈추기' : on === 'mic' ? '말로 묻기' : '보내기';
    sendBtn.setAttribute('aria-label', s); sendBtn.title = s;
  }
  // app.js 의 autosize 가 끝에서 부른다: 입력이 비었거나 듣는 중·읽는 중이면 보내기 단추가 마이크/멈춤이 된다
  function sync() {
    var A = root.TaloricAttach, empty = !input.value.trim() && !(A && A.count());
    var stop = state !== 'idle', mic = !stop && empty;   // 듣는 중·답 기다리는 중·읽는 중은 멈춤 모양
    sendBtn.classList.toggle('stop', stop);
    sendBtn.classList.toggle('mic', mic);
    if (stop || mic) { sendBtn.disabled = false; label(stop ? 'stop' : 'mic'); }
    else label('send');
  }
  function setState(s) { state = s; sendBtn.classList.toggle('listening', s === 'listen'); sync(); }
  function hint(text, ms) {
    clearTimeout(phTimer); input.setAttribute('placeholder', text);
    if (ms) phTimer = setTimeout(function () { input.setAttribute('placeholder', basePh); }, ms);
  }
  function unhint() { clearTimeout(phTimer); input.setAttribute('placeholder', basePh); }

  // ---- 듣기 ----
  function listen() {
    stopAll(true);
    var r;
    try { r = new SR(); } catch (e) { hint('마이크를 쓸 수 없어요', 3500); return; }
    rec = r; finalText = '';
    r.lang = langCode(); r.interimResults = true; r.continuous = false; r.maxAlternatives = 1;
    r.onresult = function (ev) {
      var interim = '';
      for (var i = ev.resultIndex; i < ev.results.length; i++) {
        var t = ev.results[i][0] ? ev.results[i][0].transcript : '';
        if (ev.results[i].isFinal) finalText += t; else interim += t;
      }
      input.value = (finalText + interim).slice(0, 4000);
      input.dispatchEvent(new root.Event('input'));
    };
    r.onerror = function (ev) {
      var denied = ev && (ev.error === 'not-allowed' || ev.error === 'service-not-allowed' || ev.error === 'audio-capture');
      if (rec === r) { rec = null; setState('idle'); }
      input.value = ''; input.dispatchEvent(new root.Event('input'));
      if (denied) hint('마이크를 쓸 수 없어요', 3500); else unhint();
    };
    r.onend = function () {
      if (rec !== r) return;       // 이미 멈춘 것
      rec = null;
      var said = (finalText || input.value).trim();
      if (said) { voiceAsked = true; setState('wait'); input.value = said; input.dispatchEvent(new root.Event('input')); submitting = true; try { composer.requestSubmit ? composer.requestSubmit() : composer.dispatchEvent(new root.Event('submit', { cancelable: true })); } finally { submitting = false; } watch(); }
      else { setState('idle'); unhint(); }
    };
    try { r.start(); } catch (e) { rec = null; hint('마이크를 쓸 수 없어요', 3500); return; }
    hint('듣고 있어요…', 0);
    setState('listen');
  }

  // ---- 답 읽기: 말로 보낸 뒤 답 말풍선이 다 그려지면(변화가 SETTLE 동안 없으면) 읽는다 ----
  function watch() {
    unwatch();
    deadline = Date.now() + WAIT_MAX;
    obs = new root.MutationObserver(arm);
    obs.observe(thread, { childList: true, subtree: true, characterData: true });
    arm();
  }
  function unwatch() { if (obs) { obs.disconnect(); obs = null; } clearTimeout(timer); }
  function arm() {
    clearTimeout(timer);
    if (Date.now() > deadline) { unwatch(); if (state === 'wait') setState('idle'); return; }
    timer = setTimeout(check, SETTLE);
  }
  function lastBot() {
    var kids = thread.children, m = kids[kids.length - 1];
    return m && m.classList.contains('msg') && m.classList.contains('bot') ? m : null;
  }
  function check() {
    if (state !== 'wait') { unwatch(); return; }
    var m = lastBot();
    if (!m || m.classList.contains('typing') || m.classList.contains('live') || thread.querySelector('.msg.typing, .msg.live')) { arm(); return; }
    var b = m.querySelector('.bubble'); if (!b) { arm(); return; }
    var c = b.cloneNode(true), junk = c.querySelectorAll('pre, button, .doc, .file-card, .cite, .evidence');
    for (var i = 0; i < junk.length; i++) junk[i].remove();
    var text = speakable(c.textContent);
    unwatch();
    if (!text) { setState('idle'); return; }
    speak(text);
  }
  function speak(text) {
    var ss = root.speechSynthesis;
    if (!ss || !root.SpeechSynthesisUtterance) { setState('idle'); return; }
    ss.cancel();
    var q = chunks(text), voice = null, code = langCode(), n = 0;
    try { var vs = ss.getVoices() || []; for (var i = 0; i < vs.length; i++) if (vs[i].lang && vs[i].lang.slice(0, 2) === code.slice(0, 2)) { voice = vs[i]; break; } } catch (e) { /* 기본 목소리 */ }
    var done = function () { if (state === 'speak') setState('idle'); };
    q.forEach(function (p, idx) {
      var u = new root.SpeechSynthesisUtterance(p); u.lang = code; if (voice) u.voice = voice;
      if (idx === q.length - 1) { u.onend = done; u.onerror = done; }
      ss.speak(u); n++;
    });
    if (n) setState('speak'); else setState('idle');
  }

  // ---- 멈추기 ----
  function stopAll(keepText) {
    unwatch();
    var r = rec; rec = null;
    if (r) { try { r.abort(); } catch (e) { /* 이미 끝남 */ } if (!keepText) { input.value = ''; } }
    try { if (root.speechSynthesis) root.speechSynthesis.cancel(); } catch (e) { /* 무시 */ }
    voiceAsked = false; unhint();
    setState('idle');
  }

  // app.js 의 보내기 단추 처리: 마이크/멈춤 모양일 때는 여기서 쓰고 true 를 돌려줘 글 보내기를 건너뛴다
  function tap() {
    if (submitting) return false;
    if (state === 'listen') {
      // 말한 만큼 바로 보낸다: stop 하면 onend 가 보낸다
      if (rec) { try { rec.stop(); } catch (e) { stopAll(); } } return true;
    }
    if (state === 'speak' || state === 'wait') { stopAll(); return true; }
    if (sendBtn.classList.contains('mic')) { listen(); return true; }
    return false;
  }
  // 글자를 직접 보내거나 새로 치기 시작하면 듣기·읽기는 접는다
  function typed() { if (state === 'listen' && rec) { var r = rec; rec = null; try { r.abort(); } catch (e) { /* 무시 */ } unhint(); setState('idle'); } }
  input.addEventListener('keydown', function (e) { if (((e.key && e.key.length === 1) || e.key === 'Enter') && !e.isComposing) typed(); if (state === 'wait') { unwatch(); setState('idle'); }
    if (state === 'speak') { try { root.speechSynthesis.cancel(); } catch (x) { /* 무시 */ } setState('idle'); } });
  doc.addEventListener('visibilitychange', function () { if (doc.hidden && (state === 'listen' || state === 'speak')) stopAll(); });

  api.sync = sync; api.tap = tap; api.stop = stopAll; api.state = function () { return state; }; api.asked = function () { return voiceAsked; };
  root.TaloricVoice = api;
  sync();
})(typeof window !== 'undefined' ? window : globalThis);
