/* 소리 카드 (TaloricSoundUI): AI가 만든 8비트 소리 데이터(js/chiptune.js)를 대화 안의 재생 카드로 그린다.
   카드에는 재생, 정지, 반복, 템포와 볼륨 슬라이더, 빠른 고치기 단추(더 빠르게 / 느리게 / 높게 / 낮게), 숫자 자가 점검, WAV 받기, 데이터 복사가 있다.
   - 소리는 사용자가 [재생]을 눌렀을 때만 난다. 재생 중에는 [정지]가 항상 보인다. 다른 카드를 재생하면 앞 카드는 멈춘다.
   - 빠른 고치기와 슬라이더는 데이터만 바꾸고 이 기기에서 다시 합성한다(AI 를 부르지 않는다). 바뀐 데이터는 대화에 저장돼서,
     다음에 AI 에게 "여기서 조금 더…" 라고 하면 AI 가 바뀐 값을 본다.
   - 화면에 넣는 글은 전부 textContent 로만 넣는다. 받기는 사용자가 누를 때만 한다. */
(function (root) {
  'use strict';
  var C = root.TaloricChiptune;
  var VOL_KEY = 'taloric.v1.sound.vol';

  function doc() { return root.document; }
  function el(tag, cls, text) { var e = doc().createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function btn(cls, text, label) { var b = el('button', 'sc-btn ' + cls, text); b.type = 'button'; if (label) b.setAttribute('aria-label', label); return b; }
  var NS = 'http://www.w3.org/2000/svg';
  function icon() {
    var box = el('span', 'sc-ic'), svg = doc().createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('width', '18'); svg.setAttribute('height', '18'); svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor'); svg.setAttribute('stroke-width', '1.9'); svg.setAttribute('stroke-linecap', 'round'); svg.setAttribute('stroke-linejoin', 'round'); svg.setAttribute('aria-hidden', 'true');
    svg.innerHTML = '<path d="M9 18V6l10-2v12"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="16.5" cy="16" r="2.5"/>';   // 고정 문자열만 넣는다
    box.appendChild(svg);
    return box;
  }
  function volGet() { try { var v = parseFloat(root.localStorage.getItem(VOL_KEY)); if (v >= 0 && v <= 1) return v; } catch (e) { /* 기본값 */ } return 0.6; }
  function volSet(v) { try { root.localStorage.setItem(VOL_KEY, String(v)); } catch (e) { /* 저장이 막혀도 이 탭에서는 동작 */ } }

  function copyText(t) {
    var nav = root.navigator;
    if (nav && nav.clipboard && nav.clipboard.writeText) return nav.clipboard.writeText(t);
    return new Promise(function (ok, no) {
      var ta = el('textarea'); ta.value = t; ta.setAttribute('readonly', ''); ta.style.cssText = 'position:fixed;left:-9999px;top:0';
      doc().body.appendChild(ta); ta.select();
      var yes = false; try { yes = doc().execCommand('copy'); } catch (e) { /* 아래에서 실패로 */ }
      ta.remove();
      if (yes) ok(); else no(new Error('copy'));
    });
  }
  function saveBlob(blob, name) {
    var url = root.URL.createObjectURL(blob), a = el('a'); a.href = url; a.download = name; a.rel = 'noopener'; a.hidden = true;
    doc().body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { root.URL.revokeObjectURL(url); }, 10000);
  }
  function fileBase(d) { return (String(d.title || 'sound').replace(/[^0-9A-Za-z가-힣_-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40)) || 'sound'; }

  // 합성은 한 번에 하나씩 차례로(대화에 소리 카드가 여러 개여도 화면이 멈추지 않게)
  var queue = [], busyQ = false;
  function later(fn) { queue.push(fn); if (!busyQ) { busyQ = true; setTimeout(pump, 0); } }
  function pump() { var f = queue.shift(); if (!f) { busyQ = false; return; } try { f(); } catch (e) { /* 카드가 알아서 오류를 보인다 */ } setTimeout(pump, 10); }

  function liveCard() {
    var card = el('div', 'snd-card'), head = el('div', 'sc-head');
    card.dataset.state = 'live';
    head.appendChild(icon()); head.appendChild(el('div', 'sc-t', '소리를 만드는 중…'));
    card.appendChild(head);
    return card;
  }

  function buildCard(src, hooks) {
    var st = { doc: src, orig: src, r: null, rep: null, loop: true, dirty: false, timer: null, poll: null, seq: 0 };
    var isSong = function () { return st.doc.kind === 'song'; };
    var card = el('div', 'snd-card'), id = 'sc' + Math.random().toString(36).slice(2, 8);
    card.dataset.state = 'ready';
    card.setAttribute('role', 'group'); card.setAttribute('aria-label', '소리 카드');
    var head = el('div', 'sc-head'), t = el('div', 'sc-t'), name = el('b', 'sc-name'), meta = el('span', 'sc-meta');
    t.appendChild(name); t.appendChild(meta);
    head.appendChild(icon()); head.appendChild(t); card.appendChild(head);

    // 재생 줄
    var ctl = el('div', 'sc-ctl'), play = btn('pri sc-play', '▶ 재생'), stop = btn('sc-stop', '■ 정지'), loopL = el('label', 'sc-loop'), loopI = el('input'), prog = el('progress', 'sc-prog');
    loopI.type = 'checkbox'; loopI.checked = true; loopL.appendChild(loopI); loopL.appendChild(doc().createTextNode(' 반복'));
    prog.max = 1; prog.value = 0; prog.setAttribute('aria-label', '재생 위치');
    stop.disabled = true;
    ctl.appendChild(play); ctl.appendChild(stop); ctl.appendChild(loopL); ctl.appendChild(prog);
    card.appendChild(ctl);

    // 슬라이더
    var sl = el('div', 'sc-sl');
    function slider(label, min, max, step, val) {
      var l = el('label', 'sc-s'), s = el('span', 'sc-sl-t', label), i = el('input'), o = el('output', 'sc-out');
      i.type = 'range'; i.min = min; i.max = max; i.step = step; i.value = val; i.setAttribute('aria-label', label);
      l.appendChild(s); l.appendChild(i); l.appendChild(o);
      sl.appendChild(l);
      return { row: l, input: i, out: o };
    }
    var tempo = slider('템포', C.LIMITS.bpmMin, C.LIMITS.bpmMax, 1, 120), vol = slider('볼륨', 0, 100, 1, Math.round(volGet() * 100));
    card.appendChild(sl);

    // 빠른 고치기
    var quick = el('div', 'sc-quick'), qb = {
      faster: btn('', '더 빠르게'), slower: btn('', '더 느리게'), higher: btn('', '더 높게'), lower: btn('', '더 낮게'), reset: btn('', '처음으로')
    };
    quick.setAttribute('role', 'group'); quick.setAttribute('aria-label', '빠른 고치기');
    Object.keys(qb).forEach(function (k) { quick.appendChild(qb[k]); });
    card.appendChild(quick);

    // 숫자 점검
    var check = el('div', 'sc-check'), line = el('p', 'sc-line', '숫자를 점검하는 중…'), det = el('details', 'sc-det'), sum = el('summary', null, '점검 숫자 자세히'), table = el('table', 'sc-tab');
    check.setAttribute('role', 'status');
    det.appendChild(sum); det.appendChild(table); check.appendChild(line); check.appendChild(det);
    card.appendChild(check);

    // 받기와 복사
    var acts = el('div', 'sc-acts'), dlWav = btn('', 'WAV 받기'), cpJson = btn('', 'JSON 복사'), dlJson = btn('', 'JSON 받기'), cpCode = btn('', '내 게임용 코드 복사'), ok = el('span', 'sc-ok');
    ok.setAttribute('role', 'status');
    [dlWav, cpJson, dlJson, cpCode].forEach(function (b) { acts.appendChild(b); }); acts.appendChild(ok);
    card.appendChild(acts);

    function say(msg) { ok.textContent = msg; clearTimeout(st.timer); st.timer = setTimeout(function () { ok.textContent = ''; }, 2400); }
    function ensure() {
      if (st.r) return st.r;
      st.r = C.render(st.doc);
      st.rep = C.analyze(st.doc, st.r);
      return st.r;
    }
    function paintCheck() {
      var rep = st.rep;
      line.textContent = (rep.ok ? '✓ ' : '⚠ ') + rep.line + (rep.ok ? '' : ' — ' + rep.warns.join(' / '));
      card.dataset.check = rep.ok ? 'ok' : 'warn';
      table.textContent = '';
      rep.rows.forEach(function (r) {
        var tr = el('tr', r[2]), th = el('th', null, r[0]), td = el('td', null, r[1]);
        tr.appendChild(th); tr.appendChild(td); table.appendChild(tr);
      });
    }
    function paint() {
      var d = st.doc, song = isSong();
      name.textContent = d.title; name.title = d.title;
      meta.textContent = song ? '곡 · ' + d.bpm + ' BPM · ' + d.bars + '마디 · 파트 ' + d.channels.length + '개' + (st.dirty ? ' · 고쳤어요' : '')
        : '효과음 · 소리 층 ' + d.layers.length + '개' + (st.dirty ? ' · 고쳤어요' : '');
      tempo.row.hidden = !song; loopL.hidden = !song;
      qb.faster.textContent = song ? '더 빠르게' : '더 짧고 빠르게'; qb.slower.textContent = song ? '더 느리게' : '더 길고 느리게';
      if (song) { tempo.input.value = d.bpm; tempo.out.textContent = d.bpm + ' BPM'; }
      vol.out.textContent = vol.input.value + '%';
      qb.reset.disabled = !st.dirty;
      play.textContent = playingMe() ? '▶ 처음부터' : (song ? '▶ 재생' : '▶ 듣기');
    }
    function playingMe() { return st.playing; }
    function tick() {
      if (!card.isConnected) { C.stop(); return; }   // 대화를 옮겨서 카드가 사라졌다
      if (st.r) prog.value = Math.min(1, C.position() / (st.r.samples.length / st.r.sr));
    }
    function ended() {
      st.playing = false; stop.disabled = true; clearInterval(st.poll); st.poll = null;
      card.classList.remove('playing'); prog.value = 0; paint();
    }
    function begin(offsetFrac) {
      var r;
      try { r = ensure(); } catch (e) { say('소리를 만들지 못했어요'); return; }
      var secs = r.samples.length / r.sr;
      try {
        C.start(r, { volume: vol.input.value / 100, loop: st.loop && isSong(), offset: (offsetFrac || 0) * secs, onend: ended });
      } catch (e) { say(e && e.message ? e.message : '소리를 낼 수 없어요'); return; }
      st.playing = true; stop.disabled = false; card.classList.add('playing');
      clearInterval(st.poll); st.poll = setInterval(tick, 100);
      paint();
    }
    // 데이터가 바뀌었다: 다시 합성하고, 재생 중이면 같은 위치에서 이어서 들려준다
    function changed(save) {
      var wasPlaying = st.playing, frac = wasPlaying && st.r ? C.position() / (st.r.samples.length / st.r.sr) : 0;
      st.r = null; st.rep = null; st.dirty = JSON.stringify(st.doc) !== JSON.stringify(st.orig);
      if (wasPlaying) { C.stop(); }
      var seq = ++st.seq;
      try { ensure(); } catch (e) { line.textContent = '⚠ 소리를 만들지 못했어요'; return; }
      if (seq !== st.seq) return;
      paintCheck(); paint();
      if (wasPlaying) begin(frac);
      if (save && hooks.onChange) hooks.onChange(st.doc);
    }
    function apply(nd, why) {
      if (!nd) { say('더 바꿀 수 없어요(' + why + ')'); return; }
      st.doc = nd; changed(true);
    }

    play.addEventListener('click', function () { begin(0); });
    stop.addEventListener('click', function () { C.stop(); });
    loopI.addEventListener('change', function () { st.loop = loopI.checked; if (st.playing) begin(C.position() / (st.r.samples.length / st.r.sr)); });
    vol.input.addEventListener('input', function () { vol.out.textContent = vol.input.value + '%'; C.setVolume(vol.input.value / 100); });
    vol.input.addEventListener('change', function () { volSet(vol.input.value / 100); });
    tempo.input.addEventListener('input', function () {
      tempo.out.textContent = tempo.input.value + ' BPM';
      var nd = C.setBpm(st.doc, +tempo.input.value);
      if (!nd) return;
      st.doc = nd; clearTimeout(st.tt); st.tt = setTimeout(function () { changed(false); }, 180);   // 끄는 동안은 잠깐 기다렸다 한 번만 다시 합성한다
    });
    tempo.input.addEventListener('change', function () { clearTimeout(st.tt); changed(true); });
    qb.faster.addEventListener('click', function () { apply(C.faster(st.doc, 1.1), '더 이상 빠르게 못 해요'); });
    qb.slower.addEventListener('click', function () { apply(C.faster(st.doc, 1 / 1.1), '더 이상 느리게 못 해요'); });
    qb.higher.addEventListener('click', function () { apply(C.transpose(st.doc, 2), '음 범위 끝이에요'); });
    qb.lower.addEventListener('click', function () { apply(C.transpose(st.doc, -2), '음 범위 끝이에요'); });
    qb.reset.addEventListener('click', function () { st.doc = st.orig; changed(true); });
    dlWav.addEventListener('click', function () {
      try { saveBlob(new Blob([C.wav(ensure())], { type: 'audio/wav' }), fileBase(st.doc) + '.wav'); say('WAV 를 내려받았어요'); } catch (e) { say('내려받지 못했어요'); }
    });
    cpJson.addEventListener('click', function () { copyText(JSON.stringify(st.doc, null, 1)).then(function () { say('JSON 을 복사했어요'); }, function () { say('복사하지 못했어요'); }); });
    dlJson.addEventListener('click', function () {
      try { saveBlob(new Blob([JSON.stringify(st.doc, null, 1) + '\n'], { type: 'application/json' }), fileBase(st.doc) + '.json'); say('JSON 을 내려받았어요'); } catch (e) { say('내려받지 못했어요'); }
    });
    cpCode.addEventListener('click', function () { copyText(C.snippet(st.doc)).then(function () { say('코드를 복사했어요'); }, function () { say('복사하지 못했어요'); }); });

    card._dispose = function () { clearInterval(st.poll); if (st.playing) C.stop(); };
    paint();
    later(function () {
      try { ensure(); paintCheck(); } catch (e) { line.textContent = '⚠ 소리를 만들지 못했어요: ' + (e && e.message || ''); }
      paint();
    });
    return card;
  }

  // node(.msg) 안의 소리 카드 묶음을 sounds 에 맞춘다. sounds: [{ doc, done }] (done=false 는 오는 중).
  // opts.onChange(i, doc): 사용자가 고친 데이터를 저장하라고 알린다. 이미 있는 카드는 같은 데이터면 그대로 둔다(고친 상태 유지).
  function sync(node, sounds, final, opts) {
    var box = node.querySelector(':scope > .snds');
    sounds = (sounds || []).filter(function (s) { return s.doc || !s.done; });   // 읽지 못한 데이터는 카드 대신 답 글에 안내가 붙는다
    if (!sounds || !sounds.length) { if (box) { dispose(box); box.remove(); } return; }
    if (!box) {
      box = el('div', 'snds'); box.setAttribute('role', 'group'); box.setAttribute('aria-label', 'AI가 만든 소리');
      var after = node.querySelector(':scope > .files') || node.firstChild;
      node.insertBefore(box, after ? after.nextSibling : null);
    }
    box._opts = opts || box._opts || {};
    sounds.forEach(function (s, i) {
      var cur = box.children[i], key = s.doc ? JSON.stringify(s.doc) : '';
      if (cur && cur._key === key && (s.doc ? !cur._live : cur._live)) return;
      var next;
      if (s.doc) next = buildCard(s.doc, { onChange: function (d) { var o = box._opts; if (o && o.onChange) o.onChange(i, d); } });
      else next = liveCard();
      next._key = key; next._live = !s.doc;
      if (cur) { if (cur._dispose) cur._dispose(); box.replaceChild(next, cur); } else box.appendChild(next);
    });
    while (box.children.length > sounds.length) { var x = box.lastChild; if (x._dispose) x._dispose(); box.removeChild(x); }
  }
  function dispose(box) { Array.prototype.forEach.call(box.children, function (c) { if (c._dispose) c._dispose(); }); }

  // ---- 설정 창 스위치(index.html 의 #soundSw) ----
  function mount() {
    var sw = doc().getElementById('soundSw'), note = doc().getElementById('soundNote');
    if (!sw) return;
    function paint() {
      var on = C.enabled();
      sw.setAttribute('aria-checked', String(on));
      if (note) note.textContent = on ? '켜져 있어요. 배경음악이나 효과음을 부탁하면 재생 카드로 만들어 줘요. 재생 단추를 누를 때만 소리가 나요.' : '꺼져 있어요. 소리 부탁을 해도 카드를 만들지 않아요(이미 만든 카드는 그대로 들을 수 있어요).';
    }
    sw.addEventListener('click', function () { C.setEnabled(!C.enabled()); paint(); });
    paint();
  }

  var api = { sync: sync, buildCard: buildCard };
  if (C) {
    root.TaloricSoundUI = api;
    if (root.document) root.document.addEventListener('DOMContentLoaded', mount);
  }
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
