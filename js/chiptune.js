/* 칩튠 사운드 스튜디오 (TaloricChiptune): 2D 픽셀 게임용 8비트 배경음악(BGM)과 효과음을 만들고 듣는다.
   - AI는 소리 파일이 아니라 작은 JSON(박자, 파트, 음 목록 / 효과음은 주파수 변화 + 소리 크기 곡선)만 쓴다. 이 파일의 합성기가 그것을 소리로 바꾼다.
     음성 AI 모델도, 바깥 서버도, 추가 비용도 없다. 같은 데이터는 언제나 같은 소리가 나온다(난수 없음).
   - 데이터는 엄격하게 검사한다(validate): 틀린 값은 거절하고, 파트 8개, 64마디, 180초, 효과음 3초를 넘으면 거절한다. 모르는 항목은 버린다.
     AI의 글은 JSON.parse 로만 읽고 eval 이나 new Function 은 쓰지 않는다.
   - AI는 귀가 없으니, 만든 소리를 실제로 합성해서 숫자로 점검한다(analyze): BPM, 길이, 가장 짧은 음, 최고음량, 평균음량, 클리핑, 반복 이음새.
   - 소리는 사용자가 재생 버튼을 눌렀을 때만 난다(브라우저의 자동 재생 규칙). 재생 중에는 언제나 정지 버튼이 보인다.
   - 합성기(render)와 점검, WAV 만들기는 Node 에서도 돌아간다(test/chiptune.test.js). 재생(play)만 브라우저의 Web Audio 가 필요하다.
   - 이 파일은 따로 떼어 내 사용자의 게임 페이지에서도 쓸 수 있다: Chiptune.play(데이터). (카드의 "코드 복사") */
(function (root) {
  'use strict';

  var KEY = 'taloric.v1.sound';
  var SR = 44100;
  var LIMITS = {
    channels: 8, bars: 64, maxSec: 180, steps: 1024, tokens: 1024, notesChars: 8000,
    bpmMin: 40, bpmMax: 240, sfxSec: 3, layers: 4, sounds: 2, title: 40, name: 12, json: 40000, history: 6000
  };
  var MIDI_LO = 24, MIDI_HI = 108;   // C1 ~ C8
  var WAVES = ['pulse', 'triangle', 'saw', 'noise'], SFX_WAVES = ['pulse', 'triangle', 'saw', 'sine', 'noise'];
  var DUTIES = [0.125, 0.25, 0.5, 0.75];
  var MIX = 0.24, PEAK = 0.89, ARP_HZ = 50, TAIL = Math.ceil(2.6 * SR);
  var TAG = '<taloric-sound', CLOSE = '</taloric-sound>', OPEN_RE = /<taloric-sound\s*>/;

  // ---- 설정(기본은 켜짐): 끄면 AI 에게 소리 만드는 법을 알려 주지 않는다. 이미 만든 카드는 계속 보인다. ----
  function enabled() { try { return root.localStorage.getItem(KEY) !== '0'; } catch (e) { return true; } }
  function setEnabled(v) { try { root.localStorage.setItem(KEY, v ? '1' : '0'); } catch (e) { /* 저장이 막혀도 이 탭에서는 동작 */ } }

  // ---- 음 이름 ----
  var SEMI = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }, NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
  var NOTE_RE = /^([A-G])([#b]?)(\d)$/;
  function midiOf(s) {
    var m = NOTE_RE.exec(s);
    return m ? SEMI[m[1]] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0) + 12 * (+m[3] + 1) : -1;
  }
  function nameOf(n) { return NAMES[((n % 12) + 12) % 12] + (Math.floor(n / 12) - 1); }
  function hz(n) { return 440 * Math.pow(2, (n - 69) / 12); }
  var DRUMS = 'KSHOT';

  // ---- 음 목록 글 → 이벤트 ----
  // 모양: 공백(또는 쉼표, |)으로 나눈 칸 목록. "E5:2", 쉼표 "R:4", 화음 "C4+E4+G4:4", 드럼 "K:2". 칸 수를 안 쓰면 1칸.
  // 돌려주는 값: { events: [{ step, len, notes: [midi]|null, drum: 'K'|null }], steps, tokens } 또는 { error }
  function splitTokens(str) { return String(str).split(/[\s,|]+/).filter(Boolean); }
  function parseNotes(str, noise) {
    var toks = splitTokens(str), events = [], step = 0;
    if (toks.length > LIMITS.tokens) return { error: '칸이 ' + LIMITS.tokens + '개를 넘어요' };
    for (var i = 0; i < toks.length; i++) {
      var m = /^([^:]+?)(?::(\d{1,2}))?$/.exec(toks[i]);
      if (!m) return { error: '"' + toks[i].slice(0, 12) + '" 를 읽지 못했어요' };
      var len = m[2] === undefined ? 1 : +m[2], head = m[1];
      if (len < 1 || len > 64) return { error: '"' + toks[i] + '" 의 칸 수는 1~64 예요' };
      if (head === 'R' || head === '-') { step += len; continue; }
      if (noise) {
        if (head.length !== 1 || DRUMS.indexOf(head) < 0) return { error: '드럼 파트에는 K S H O T R 만 써요("' + head.slice(0, 8) + '")' };
        events.push({ step: step, len: len, notes: null, drum: head });
      } else {
        var parts = head.split('+'), ns = [];
        if (parts.length > 4) return { error: '화음은 4음까지예요' };
        for (var j = 0; j < parts.length; j++) {
          var md = midiOf(parts[j]);
          if (md < MIDI_LO || md > MIDI_HI) return { error: '"' + parts[j].slice(0, 8) + '" 는 C1~C8 밖이거나 음 이름이 아니에요' };
          ns.push(md);
        }
        events.push({ step: step, len: len, notes: ns, drum: null });
      }
      step += len;
    }
    return { events: events, steps: step, tokens: toks.length };
  }
  // 모든 음을 semis 반음만큼 옮긴 글. 범위(C1~C8)를 벗어나면 null.
  function shiftNotes(str, semis) {
    var out = [], toks = splitTokens(str);
    for (var i = 0; i < toks.length; i++) {
      var m = /^([^:]+?)(:\d{1,2})?$/.exec(toks[i]);
      if (!m) return null;
      var head = m[1];
      if (head !== 'R' && head !== '-') {
        var parts = head.split('+').map(function (p) { var n = midiOf(p); return n < 0 ? -999 : n + semis; });
        if (parts.some(function (n) { return n < MIDI_LO || n > MIDI_HI; })) return null;
        head = parts.map(nameOf).join('+');
      }
      out.push(head + (m[2] || ''));
    }
    return out.join(' ');
  }

  // ---- 검사(validate) ----
  function isObj(o) { return !!o && typeof o === 'object' && !Array.isArray(o); }
  function num(v) { return typeof v === 'number' && isFinite(v); }
  function clean(s, max, fb) { var t = String(s == null ? '' : s).replace(/[\u0000-\u001f\u007f​-‏‪-‮⁠-⁩﻿]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max); return t || fb; }
  function round(v, d) { var k = Math.pow(10, d); return Math.round(v * k) / k; }
  // 범위 안의 숫자 하나를 읽는다. 없으면 기본값, 틀리면 errs 에 이유를 적는다.
  function rd(o, key, lo, hi, dflt, errs, where, int) {
    var v = o[key];
    if (v === undefined) return dflt;
    if (!num(v) || v < lo || v > hi || (int && Math.floor(v) !== v)) { errs.push(where + '"' + key + '" 는 ' + lo + '~' + hi + (int ? ' 정수' : ' 숫자') + '여야 해요'); return dflt; }
    return v;
  }
  function pick(o, key, list, dflt, errs, where) {
    var v = o[key];
    if (v === undefined) return dflt;
    if (list.indexOf(v) < 0) { errs.push(where + '"' + key + '" 는 ' + list.join(' / ') + ' 중 하나예요'); return dflt; }
    return v;
  }
  function vibOf(o, errs, where) {
    if (o.vib === undefined) return null;
    if (!isObj(o.vib)) { errs.push(where + '"vib" 모양이 틀려요'); return null; }
    var v = { rate: rd(o.vib, 'rate', 0, 14, 5, errs, where + 'vib.'), depth: rd(o.vib, 'depth', 0, 1, 0.15, errs, where + 'vib.') };
    return v.depth > 0 ? v : null;
  }

  function validSong(d, errs) {
    var out = { v: 1, kind: 'song' };
    out.title = clean(d.title, LIMITS.title, '이름 없는 곡');
    out.bpm = rd(d, 'bpm', LIMITS.bpmMin, LIMITS.bpmMax, 120, errs, '');
    out.beats = rd(d, 'beats', 2, 7, 4, errs, '', true);
    out.sub = rd(d, 'sub', 1, 6, 4, errs, '', true);
    out.bars = rd(d, 'bars', 1, LIMITS.bars, 8, errs, '', true);
    if (d.loop !== undefined && typeof d.loop !== 'boolean') errs.push('"loop" 는 true 나 false 예요');
    out.loop = d.loop === false ? false : true;
    var total = out.bars * out.beats * out.sub, sec = out.bars * out.beats * 60 / out.bpm;
    if (total > LIMITS.steps) errs.push('전체가 ' + total + '칸이에요. ' + LIMITS.steps + '칸(마디 × 박 × 칸)을 넘지 않게 해 주세요');
    if (sec > LIMITS.maxSec) errs.push('곡 길이가 ' + Math.round(sec) + '초예요. ' + LIMITS.maxSec + '초를 넘지 않게 해 주세요');
    if (!Array.isArray(d.channels) || !d.channels.length) { errs.push('"channels" (파트 목록)가 필요해요'); return out; }
    if (d.channels.length > LIMITS.channels) { errs.push('파트는 ' + LIMITS.channels + '개까지예요(받은 개수: ' + d.channels.length + ')'); return out; }
    out.channels = [];
    d.channels.forEach(function (c, i) {
      var w = '파트 ' + (i + 1) + ': ';
      if (!isObj(c)) { errs.push(w + '모양이 틀려요'); return; }
      var ch = { name: clean(c.name, LIMITS.name, '파트' + (i + 1)) };
      ch.wave = pick(c, 'wave', WAVES, 'pulse', errs, w);
      if (ch.wave === 'pulse') ch.duty = pick(c, 'duty', DUTIES, 0.5, errs, w);
      ch.vol = rd(c, 'vol', 0, 1, 0.8, errs, w);
      if (ch.wave !== 'noise') {
        var e = isObj(c.env) ? c.env : {}, dflt = ch.wave === 'triangle' ? { a: 0.004, d: 0, s: 1, r: 0.03 } : { a: 0.004, d: 0.1, s: 0.55, r: 0.04 };
        if (c.env !== undefined && !isObj(c.env)) errs.push(w + '"env" 모양이 틀려요');
        ch.env = { a: rd(e, 'a', 0, 0.5, dflt.a, errs, w + 'env.'), d: rd(e, 'd', 0, 2, dflt.d, errs, w + 'env.'), s: rd(e, 's', 0, 1, dflt.s, errs, w + 'env.'), r: rd(e, 'r', 0, 2, dflt.r, errs, w + 'env.') };
        var vib = vibOf(c, errs, w); if (vib) ch.vib = vib;
      }
      if (c.repeat !== undefined && typeof c.repeat !== 'boolean') errs.push(w + '"repeat" 는 true 나 false 예요');
      ch.repeat = c.repeat === true;
      if (typeof c.notes !== 'string') { errs.push(w + '"notes" (음 목록 글)가 필요해요'); return; }
      if (c.notes.length > LIMITS.notesChars) { errs.push(w + '"notes" 가 너무 길어요'); return; }
      var p = parseNotes(c.notes, ch.wave === 'noise');
      if (p.error) { errs.push(w + p.error); return; }
      if (!p.events.length) { errs.push(w + '소리가 하나도 없어요'); return; }
      if (p.steps > total) { errs.push(w + '음 목록이 ' + p.steps + '칸으로 곡 길이(' + total + '칸 = ' + out.bars + '마디 × ' + out.beats + '박 × ' + out.sub + '칸)보다 길어요'); return; }
      if (ch.repeat && p.steps < 1) { errs.push(w + '반복할 내용이 없어요'); return; }
      ch.notes = splitTokens(c.notes).join(' ');
      out.channels.push(ch);
    });
    return out;
  }

  function validSfx(d, errs) {
    var out = { v: 1, kind: 'sfx', title: clean(d.title, LIMITS.title, '이름 없는 효과음') };
    if (!Array.isArray(d.layers) || !d.layers.length) { errs.push('"layers" (소리 층 목록)가 필요해요'); return out; }
    if (d.layers.length > LIMITS.layers) { errs.push('소리 층은 ' + LIMITS.layers + '개까지예요'); return out; }
    out.layers = [];
    var end = 0;
    d.layers.forEach(function (l, i) {
      var w = '층 ' + (i + 1) + ': ';
      if (!isObj(l)) { errs.push(w + '모양이 틀려요'); return; }
      var y = { wave: pick(l, 'wave', SFX_WAVES, 'pulse', errs, w) };
      if (y.wave === 'pulse') y.duty = pick(l, 'duty', DUTIES, 0.5, errs, w);
      if (y.wave === 'noise') y.lfsr = pick(l, 'lfsr', ['long', 'short'], 'long', errs, w);
      y.f0 = rd(l, 'f0', 20, 16000, 440, errs, w); y.f1 = rd(l, 'f1', 20, 16000, y.f0, errs, w);
      y.curve = pick(l, 'curve', ['exp', 'lin'], 'exp', errs, w);
      y.dur = rd(l, 'dur', 0.01, LIMITS.sfxSec, 0.2, errs, w);
      y.delay = rd(l, 'delay', 0, LIMITS.sfxSec, 0, errs, w);
      y.vol = rd(l, 'vol', 0, 1, 0.8, errs, w);
      y.a = rd(l, 'a', 0, 0.5, 0.002, errs, w);
      y.shape = pick(l, 'shape', ['exp', 'lin', 'hold'], 'exp', errs, w);
      if (y.wave !== 'noise') { var vib = vibOf(l, errs, w); if (vib) y.vib = vib; }
      if (y.delay + y.dur > LIMITS.sfxSec + 1e-9) errs.push(w + '시작 + 길이가 ' + LIMITS.sfxSec + '초를 넘어요');
      end = Math.max(end, y.delay + y.dur);
      out.layers.push(y);
    });
    return out;
  }

  // 받은 값(이미 JSON.parse 한 것)을 검사한다. 돌려주는 값: { ok, value, errors }. 모르는 항목은 버리고, 틀린 값은 거절한다.
  function validate(d) {
    var errs = [];
    if (!isObj(d)) return { ok: false, errors: ['소리 데이터는 { } 모양이어야 해요'] };
    if (d.v !== undefined && d.v !== 1) errs.push('"v" 는 1 이어야 해요');
    var value = null;
    if (d.kind === 'song') value = validSong(d, errs);
    else if (d.kind === 'sfx') value = validSfx(d, errs);
    else errs.push('"kind" 는 "song"(곡) 또는 "sfx"(효과음)이어야 해요');
    if (!errs.length && value && value.kind === 'song' && !value.channels.length) errs.push('쓸 수 있는 파트가 없어요');
    if (!errs.length && value && value.kind === 'sfx' && !value.layers.length) errs.push('쓸 수 있는 소리 층이 없어요');
    return errs.length ? { ok: false, errors: errs.slice(0, 4) } : { ok: true, value: value, errors: [] };
  }
  function fromJSON(text) {
    var t = String(text == null ? '' : text);
    if (t.length > LIMITS.json) return { ok: false, errors: ['소리 데이터가 너무 길어요'] };
    var d;
    try { d = JSON.parse(t); } catch (e) { return { ok: false, errors: ['JSON 을 읽지 못했어요'] }; }
    return validate(d);
  }
  // 저장된 대화에서 불러올 때 한 번 더 거른다
  function sanitizeSaved(list) {
    var out = [];
    (Array.isArray(list) ? list : []).forEach(function (d) { if (out.length < LIMITS.sounds) { var r = validate(d); if (r.ok) out.push(r.value); } });
    return out;
  }

  // ---- 합성 ----
  function blep(t, dt) {
    if (t < dt) { t /= dt; return t + t - t * t - 1; }
    if (t > 1 - dt) { t = (t - 1) / dt; return t * t + t + t + 1; }
    return 0;
  }
  function osc(wave, p, dt, duty) {
    if (wave === 'pulse') { var v = p < duty ? 1 : -1; v += blep(p, dt); v -= blep((p - duty + 1) % 1, dt); return v; }
    if (wave === 'triangle') { var tr = 1 - 4 * Math.abs(p - 0.5); return Math.round((tr + 1) * 7.5) / 7.5 - 1; }   // 16단계(4비트) 삼각파
    if (wave === 'saw') return 2 * p - 1 - blep(p, dt);
    return Math.sin(2 * Math.PI * p);   // sine
  }
  function lfsr(short) {
    var r = 0x4000;
    return function () { var bit = (r ^ (r >> (short ? 6 : 1))) & 1; r = (r >> 1) | (bit << 14); return (r & 1) ? 1 : -1; };
  }

  function envAt(env, i, gate, a, dcy) {
    if (i < a) return i / a;
    if (env.d > 0 && i < a + dcy) return 1 - (1 - env.s) * ((i - a) / dcy);
    return env.d > 0 ? env.s : 1;
  }
  function voice(buf, start, gate, freqs, ch) {
    var env = ch.env, a = Math.max(env.a, 0.002) * SR, dcy = env.d * SR, rel = Math.max(env.r, 0.004) * SR;
    var end = Math.min(buf.length, start + gate + Math.ceil(rel)), phase = 0, arpStep = Math.round(SR / ARP_HZ), g = ch.vol * MIX;
    var relFrom = envAt(env, gate, gate, a, dcy), vib = ch.vib, duty = ch.duty || 0.5, n = freqs.length;
    for (var i = 0; start + i < end; i++) {
      var amp = i < gate ? envAt(env, i, gate, a, dcy) : relFrom * (1 - (i - gate) / rel);
      var f = freqs[n > 1 ? Math.floor(i / arpStep) % n : 0];
      if (vib) f *= Math.pow(2, vib.depth * Math.sin(2 * Math.PI * vib.rate * i / SR) * Math.min(1, i / (0.12 * SR)) / 12);
      var dt = f / SR;
      phase += dt; if (phase >= 1) phase -= Math.floor(phase);
      buf[start + i] += osc(ch.wave, phase, dt, duty) * amp * g;
    }
  }
  // 드럼 한 번(K 킥, S 스네어, H 닫힌 하이햇, O 열린 하이햇, T 탐)
  var DRUM = {
    K: { dur: 0.2, tone: function (t) { return 150 * Math.exp(-t * 24) + 42; }, tamp: 18, noise: 0 },
    T: { dur: 0.24, tone: function (t) { return 100 + 120 * Math.exp(-t * 14); }, tamp: 12, noise: 0 },
    S: { dur: 0.18, tone: function () { return 190; }, tamp: 40, tgain: 0.35, noise: 11025, namp: 22 },
    H: { dur: 0.06, noise: 16000, short: true, namp: 75 },
    O: { dur: 0.26, noise: 14000, short: true, namp: 13 }
  };
  function drum(buf, start, kind, vol) {
    var d = DRUM[kind], len = Math.ceil(d.dur * SR), end = Math.min(buf.length, start + len), g = vol * MIX * 1.25, ph = 0;
    var rnd = d.noise ? lfsr(d.short) : null, nph = 0, nv = 1;
    for (var i = 0; start + i < end; i++) {
      var t = i / SR, s = 0;
      if (d.tone) { ph += d.tone(t) / SR; s += Math.sin(2 * Math.PI * ph) * Math.exp(-t * d.tamp) * (d.tgain || 1); }
      if (rnd) { nph += d.noise / SR; while (nph >= 1) { nph -= 1; nv = rnd(); } s += nv * Math.exp(-t * d.namp) * (d.tone ? 0.8 : 0.9); }
      var fade = i < 20 ? i / 20 : 1;
      buf[start + i] += s * fade * g;
    }
  }

  // 같은 파트를 곡 길이만큼 되풀이한 이벤트 목록
  function eventsOf(ch, total) {
    var p = parseNotes(ch.notes, ch.wave === 'noise');
    if (p.error) return [];
    if (!ch.repeat || !p.steps) return p.events;
    var out = [];
    for (var k = 0; k * p.steps < total; k++) p.events.forEach(function (e) {
      var s = e.step + k * p.steps;
      if (s < total) out.push({ step: s, len: Math.min(e.len, total - s), notes: e.notes, drum: e.drum });
    });
    return out;
  }
  function finish(buf, loopN) {
    var N = loopN || buf.length, out;
    if (loopN) {   // 곡 끝에 걸친 소리의 꼬리를 처음에 겹쳐서 반복 이음새를 매끄럽게 한다
      out = new Float32Array(N);
      for (var j = 0; j < buf.length; j++) out[j % N] += buf[j];
    } else {
      var last = buf.length - 1;
      while (last > N && Math.abs(buf[last]) < 1e-4) last--;
      out = buf.slice(0, Math.max(N, Math.min(buf.length, last + 1 + 441)));
    }
    var peak = 0, clipped = 0, i;
    for (i = 0; i < out.length; i++) { var a = Math.abs(out[i]); if (a > peak) peak = a; if (a > 1) clipped++; }
    var gain = peak > PEAK ? PEAK / peak : 1;
    if (gain !== 1) for (i = 0; i < out.length; i++) out[i] *= gain;
    return { samples: out, sr: SR, loop: !!loopN, loopLen: N, rawPeak: peak, gain: gain, clipped: clipped };
  }

  function renderSong(d) {
    var total = d.bars * d.beats * d.sub, N = Math.round(d.bars * d.beats * 60 / d.bpm * SR), stepS = N / total;
    var buf = new Float32Array(N + TAIL);
    d.channels.forEach(function (ch) {
      eventsOf(ch, total).forEach(function (e) {
        var start = Math.round(e.step * stepS);
        if (ch.wave === 'noise') drum(buf, start, e.drum, ch.vol);
        else voice(buf, start, Math.max(1, Math.round(e.len * stepS)), e.notes.map(hz), ch);
      });
    });
    var r = finish(buf, d.loop ? N : 0);
    r.kind = 'song'; r.N = N; r.stepSec = N / total / SR;
    return r;
  }
  function renderSfx(d) {
    var end = 0;
    d.layers.forEach(function (l) { end = Math.max(end, l.delay + l.dur); });
    var N = Math.ceil(end * SR) + 441, buf = new Float32Array(N);
    d.layers.forEach(function (l) {
      var s0 = Math.round(l.delay * SR), len = Math.round(l.dur * SR), a = Math.max(l.a, 0.001) * SR, ph = 0, nph = 0, nv = 1, rnd = l.wave === 'noise' ? lfsr(l.lfsr === 'short') : null;
      for (var i = 0; i < len && s0 + i < N; i++) {
        var u = i / len, f = l.curve === 'exp' ? l.f0 * Math.pow(l.f1 / l.f0, u) : l.f0 + (l.f1 - l.f0) * u;
        if (l.vib) f *= Math.pow(2, l.vib.depth * Math.sin(2 * Math.PI * l.vib.rate * i / SR) / 12);
        var amp = l.shape === 'exp' ? (Math.exp(-4 * u) - Math.exp(-4)) / (1 - Math.exp(-4)) : l.shape === 'lin' ? 1 - u : Math.min(1, (len - i) / (0.008 * SR));
        if (i < a) amp *= i / a;
        var v;
        if (rnd) { nph += f / SR; while (nph >= 1) { nph -= 1; nv = rnd(); } v = nv; }
        else { var dt = f / SR; ph += dt; if (ph >= 1) ph -= Math.floor(ph); v = osc(l.wave, ph, dt, l.duty || 0.5); }
        buf[s0 + i] += v * amp * l.vol * 0.5;
      }
    });
    var r = finish(buf, 0);
    r.kind = 'sfx'; r.N = N;
    return r;
  }
  function render(d) {
    var v = validate(d);
    if (!v.ok) throw new Error(v.errors[0]);
    return v.value.kind === 'song' ? renderSong(v.value) : renderSfx(v.value);
  }

  // ---- 숫자 자가 점검 ----
  function db(x) { return x > 1e-6 ? 20 * Math.log10(x) : -120; }
  function fix1(x) { return (Math.round(x * 10) / 10).toFixed(1); }
  function fixed(x, d) { return x.toFixed(d); }
  // 돌려주는 값: { line, rows: [[이름, 값, 'ok'|'warn']], warns: [글], ok }
  function analyze(d, r) {
    var v = validate(d);
    if (!v.ok) throw new Error(v.errors[0]);
    d = v.value; r = r || render(d);
    var s = r.samples, n = s.length, i, sum = 0, peak = 0;
    for (i = 0; i < n; i++) { sum += s[i] * s[i]; var a = Math.abs(s[i]); if (a > peak) peak = a; }
    var rms = Math.sqrt(sum / Math.max(1, n)), rows = [], warns = [], sec = n / r.sr;
    function row(k, val, bad, why) { rows.push([k, val, bad ? 'warn' : 'ok']); if (bad) warns.push(why || (k + ': ' + val)); }
    var clip = r.clipped ? '합친 소리가 ' + r.clipped + '곳 넘쳐서 ' + fix1(-db(r.gain)) + 'dB 낮췄어요' : '없음 (합친 최고 ' + fix1(db(r.rawPeak)) + 'dBFS)';
    var loudBad = rms > 0 && db(rms) < -32, loudHi = db(rms) > -8;
    var lines = [];
    if (d.kind === 'song') {
      var total = d.bars * d.beats * d.sub, stepMs = 60 / d.bpm / d.sub * 1000, minMs = Infinity, lo = 999, hi = -1, notes = 0;
      d.channels.forEach(function (ch) {
        eventsOf(ch, total).forEach(function (e) {
          notes++;
          if (ch.wave === 'noise') return;
          minMs = Math.min(minMs, e.len * stepMs);
          e.notes.forEach(function (m) { lo = Math.min(lo, m); hi = Math.max(hi, m); });
        });
      });
      row('템포', d.bpm + ' BPM · ' + d.beats + '박자 · 한 박을 ' + d.sub + '칸으로 (1칸 ' + Math.round(stepMs) + 'ms)', stepMs < 45, '1칸이 ' + Math.round(stepMs) + 'ms 라 너무 빨라 뭉개질 수 있어요');
      row('길이', d.bars + '마디 · ' + fixed(r.N / r.sr, 1) + '초 (한 마디 ' + fixed(60 / d.bpm * d.beats, 2) + '초)', false);
      row('가장 짧은 음', isFinite(minMs) ? Math.round(minMs) + 'ms' : '없음', isFinite(minMs) && minMs < 40, '가장 짧은 음이 ' + Math.round(minMs) + 'ms 라 소리가 안 들릴 수 있어요');
      row('음 범위', hi < 0 ? '없음' : nameOf(lo) + ' ~ ' + nameOf(hi), false);
      row('파트 수와 음 개수', d.channels.length + '개 파트 · 음 ' + notes + '개', false);
      var sec2 = d.loop;
      if (sec2) {
        var jump = Math.abs(s[0] - s[n - 1]), inside = 0;
        for (i = 1; i < n; i++) { var df = Math.abs(s[i] - s[i - 1]); if (df > inside) inside = df; }
        var seamBad = jump > inside * 1.05 + 0.01;
        row('반복 이음새', '끝→처음 차이 ' + fixed(jump, 3) + ' (곡 안 최대 변화 ' + fixed(inside, 3) + ', 이음새 길이는 정확히 ' + n + '샘플)', seamBad, '반복할 때 이음새에서 딱 소리가 날 수 있어요');
      } else row('반복', '꺼짐 (한 번만 재생)', false);
      lines = ['♩' + d.bpm, d.bars + '마디', fixed(r.N / r.sr, 1) + '초'];
    } else {
      var first = Math.abs(s[0]), lastv = Math.abs(s[n - 1]), f0 = d.layers[0].f0, f1 = d.layers[0].f1;
      row('길이', Math.round(sec * 1000) + 'ms (' + d.layers.length + '층)', sec > 2.5, '효과음이 2.5초를 넘어요. 보통은 1초 안쪽이 좋아요');
      row('음높이 변화', Math.round(f0) + 'Hz → ' + Math.round(f1) + 'Hz (첫 층)', false);
      row('시작과 끝', '시작 ' + fixed(first, 3) + ' · 끝 ' + fixed(lastv, 3), first > 0.05 || lastv > 0.02, '시작이나 끝이 0 이 아니라 딱 소리가 날 수 있어요');
      lines = [Math.round(sec * 1000) + 'ms', d.layers.length + '층'];
    }
    row('최고 음량', fix1(db(peak)) + ' dBFS', peak < 0.05, '소리가 너무 작아요');
    row('평균 음량', fix1(db(rms)) + ' dBFS (RMS)', loudBad || loudHi, loudBad ? '평균 음량이 작아요' : '평균 음량이 너무 커서 답답하게 들릴 수 있어요');
    row('클리핑', clip, false);
    lines.push('최고 ' + fix1(db(peak)) + 'dB', '평균 ' + fix1(db(rms)) + 'dB', r.clipped ? '클리핑 ' + r.clipped + '곳(자동으로 낮춤)' : '클리핑 없음');
    if (d.kind === 'song' && d.loop) lines.push(warns.some(function (w) { return /이음새/.test(w); }) ? '이음새 주의' : '이음새 이상 없음');
    return { line: lines.join(' · '), rows: rows, warns: warns, ok: !warns.length, rms: rms, peak: peak };
  }

  // ---- WAV (16비트 모노) ----
  function wav(r) {
    var s = r.samples, n = s.length, out = new Uint8Array(44 + n * 2), dv = new DataView(out.buffer);
    function str(o, t) { for (var i = 0; i < t.length; i++) out[o + i] = t.charCodeAt(i); }
    str(0, 'RIFF'); dv.setUint32(4, 36 + n * 2, true); str(8, 'WAVE'); str(12, 'fmt ');
    dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, 1, true); dv.setUint32(24, r.sr, true);
    dv.setUint32(28, r.sr * 2, true); dv.setUint16(32, 2, true); dv.setUint16(34, 16, true); str(36, 'data'); dv.setUint32(40, n * 2, true);
    for (var i = 0; i < n; i++) { var x = Math.max(-1, Math.min(1, s[i])); dv.setInt16(44 + i * 2, x < 0 ? Math.round(x * 32768) : Math.round(x * 32767), true); }
    return out;
  }

  // ---- 빠른 고치기(전부 이 기기에서 데이터만 바꾼다. AI 를 부르지 않는다) ----
  // 검사를 거쳐 빠진 값이 기본값으로 채워진 복사본(고칠 데이터는 늘 이걸로 시작한다)
  function copy(d) { var v = validate(d); return v.ok ? JSON.parse(JSON.stringify(v.value)) : null; }
  // 템포: 곡은 BPM 을 곱하고, 효과음은 모든 시간을 나눈다. 안 되면 null.
  function faster(d, factor) {
    var c = copy(d); if (!c) return null;
    if (c.kind === 'song') {
      c.bpm = Math.min(LIMITS.bpmMax, Math.max(LIMITS.bpmMin, Math.round(c.bpm * factor)));
      if (c.bpm === d.bpm) return null;
    } else {
      c.layers.forEach(function (l) { l.dur = round(Math.max(0.01, l.dur / factor), 4); l.delay = round(l.delay / factor, 4); l.a = round(l.a / factor, 4); });
    }
    var v = validate(c);
    return v.ok ? v.value : null;
  }
  function setBpm(d, bpm) {
    if (d.kind !== 'song') return null;
    var c = copy(d); if (!c) return null; c.bpm = Math.min(LIMITS.bpmMax, Math.max(LIMITS.bpmMin, Math.round(bpm)));
    var v = validate(c);
    return v.ok ? v.value : null;
  }
  // 음높이: 노이즈(드럼)를 뺀 모든 음을 반음 단위로. 범위를 벗어나면 null.
  function transpose(d, semis) {
    var c = copy(d); if (!c) return null;
    if (c.kind === 'song') {
      for (var i = 0; i < c.channels.length; i++) {
        if (c.channels[i].wave === 'noise') continue;
        var t = shiftNotes(c.channels[i].notes, semis);
        if (t === null) return null;
        c.channels[i].notes = t;
      }
    } else {
      var k = Math.pow(2, semis / 12);
      for (var j = 0; j < c.layers.length; j++) {
        c.layers[j].f0 = round(c.layers[j].f0 * k, 2); c.layers[j].f1 = round(c.layers[j].f1 * k, 2);
        if (c.layers[j].f0 > 16000 || c.layers[j].f1 > 16000 || c.layers[j].f0 < 20 || c.layers[j].f1 < 20) return null;
      }
    }
    var v = validate(c);
    return v.ok ? v.value : null;
  }

  // ---- 답 글에서 소리 데이터 떼어 내기 ----
  function unfence(c, done) {
    var f = /^(`{3,}|~{3,})[\w+.-]*[ \t]*\n/.exec(c);
    if (!f) return c;
    var inner = c.slice(f[0].length), closed = /\n?(`{3,}|~{3,})[ \t]*$/.exec(inner);
    if (done && !closed) return c;
    return closed ? inner.slice(0, closed.index) : inner;
  }
  function isPartialOpen(t) { return t.length <= 24 && (TAG.indexOf(t) === 0 || (t.indexOf(TAG) === 0 && t.indexOf('>') < 0)); }
  // final=false 는 글이 아직 오는 중: 덜 온 여는 태그와 닫는 태그 조각은 내지 않는다.
  // 돌려주는 값: { text: 소리를 뺀 글, sounds: [{ doc, done, error }] }  (done=false 는 아직 오는 중)
  function parse(input, final) {
    var s = String(input == null ? '' : input).replace(/\r\n?/g, '\n'), prose = '', sounds = [], pos = 0, over = 0, notes = [];
    for (;;) {
      var rest = s.slice(pos), m = OPEN_RE.exec(rest);
      if (!m) {
        var lt = rest.lastIndexOf('<');
        if (!final && lt >= 0 && isPartialOpen(rest.slice(lt))) rest = rest.slice(0, lt);
        prose += rest;
        break;
      }
      prose += rest.slice(0, m.index);
      var from = pos + m.index + m[0].length, end = s.indexOf(CLOSE, from), done = end >= 0;
      var body = done ? s.slice(from, end) : s.slice(from);
      pos = done ? end + CLOSE.length : s.length;
      if (sounds.length >= LIMITS.sounds) over++;
      else if (!done && !final) sounds.push({ doc: null, done: false });
      else {
        var r = fromJSON(unfence(body.replace(/^\n+/, '').replace(/\s+$/, ''), done));
        if (!done) r = { ok: false, errors: ['답이 중간에 끊겨서 소리 데이터가 덜 왔어요'] };
        if (r.ok) sounds.push({ doc: r.value, done: true });
        else { sounds.push({ doc: null, done: true, error: r.errors[0] }); notes.push(r.errors.join(' / ')); }
      }
      if (!done) break;
    }
    prose = prose.replace(/\n{3,}/g, '\n\n').trim();
    if (over) prose += '\n\n(소리는 한 번에 ' + LIMITS.sounds + '개까지만 보여 드려요.)';
    if (final && notes.length) prose += '\n\n⚠ 소리 카드를 만들지 못했어요: ' + notes[0] + '. 다시 만들어 달라고 말해 주세요.';
    return { text: prose.trim(), sounds: sounds };
  }

  // ---- 소리 부탁인지 가리는 규칙(AI 를 더 부르지 않는다) ----
  var SOUND_NOUN = /(효과음|배경\s*음악|배경음|bgm|브금|8\s*비트|8\s*-?\s*bit|칩튠|chiptune|사운드|음악|노래|멜로디|작곡|비트\s*(?:를|좀)?\s*(?:만|찍)|(?:점프|동전|코인|폭발|타격|공격|피격|레이저|파워\s*업|레벨\s*업|게임\s*오버|클리어)\s*(?:소리|음))/i;
  var MAKE_VERB = /(만들|작곡|찍어|짜\s*줘|써\s*줘|써줘|들려|틀어|넣어|줘|주세요|해\s*줘|해줘|부탁|듣고|원해|싶어)/;
  var NOT_MAKE = /(추천|뜻이|뭐야|무엇|설명|가사|악보\s*보|이란|란\s*뭐|어떻게\s*들어|저작권)/;
  var TWEAK = /(빠르|느리|느려|빨라|템포|박자|bpm|높게|낮게|높이|낮추|높아|낮아|음이|음을|키를|옥타브|조금|좀\s|더\s|바꿔|고쳐|수정|다시|길게|짧게|세게|약하게|부드럽|거칠|무겁|가볍|밝게|어둡게|드럼|베이스|멜로디|파트|소리)/;
  // prevSound: 바로 앞 AI 답이 소리 카드를 만들었는지
  function wants(text, prevSound) {
    var t = String(text == null ? '' : text);
    if (t.length < 4) return false;
    if (SOUND_NOUN.test(t) && MAKE_VERB.test(t) && !NOT_MAKE.test(t)) return true;
    return !!(prevSound && TWEAK.test(t) && t.length <= 200);
  }

  // ---- AI 에게 주는 안내(소리 부탁일 때만 방금 보낸 말 앞에 붙는다) ----
  var EX_SFX = '{"v":1,"kind":"sfx","title":"동전","layers":[{"wave":"pulse","duty":0.5,"f0":988,"f1":988,"dur":0.07,"vol":0.8},{"wave":"pulse","duty":0.5,"f0":1319,"f1":1319,"delay":0.07,"dur":0.28,"vol":0.8}]}';
  var EX_SONG = '{"v":1,"kind":"song","title":"모험","bpm":132,"beats":4,"sub":4,"bars":4,"loop":true,"channels":[{"name":"멜로디","wave":"pulse","duty":0.25,"vol":0.8,"notes":"E5:2 G5:2 A5:4 G5:2 E5:2 D5:4 C5:2 D5:2 E5:4 R:4 | E5:2 G5:2 A5:4 B5:4 A5:2 G5:2 E5:8"},{"name":"베이스","wave":"triangle","vol":0.9,"repeat":true,"notes":"C3:4 C3:4 G2:4 G2:4"},{"name":"드럼","wave":"noise","vol":0.6,"repeat":true,"notes":"K:4 H:2 H:2 S:4 H:2 H:2"}]}';
  function instruction() {
    return '[소리 만들기 켜짐: 사용자가 2D 게임용 배경음악(BGM)이나 효과음을 부탁하면 답 글 안에 JSON 하나를 아래 모양으로 넣으세요. 화면이 그 JSON 으로 8비트 소리를 만들어 재생 카드로 보여 주고, 사용자가 재생을 눌러야 소리가 나요. 소리 데이터를 파일 카드(<taloric-file>)로 만들지는 마세요. 당신은 소리를 들을 수 없으니 박자와 길이는 숫자로 정확히 맞추세요. ' +
      '<taloric-sound>{JSON}</taloric-sound> ' +
      '곡(song): {"v":1,"kind":"song","title":"이름","bpm":' + LIMITS.bpmMin + '~' + LIMITS.bpmMax + ',"beats":한 마디의 박 수(2~7, 기본 4),"sub":한 박을 나눈 칸 수(1~6, 기본 4),"bars":마디 수(1~' + LIMITS.bars + '),"loop":true,"channels":[파트 최대 ' + LIMITS.channels + '개]}. ' +
      '파트: {"name":"이름","wave":"pulse"(맑은 소리, "duty":0.125|0.25|0.5|0.75) | "triangle"(둥근 베이스) | "saw" | "noise"(드럼),"vol":0~1,"env":{"a":공격 초,"d":감쇠 초,"s":유지 0~1,"r":여운 초}(생략 가능),"vib":{"rate":Hz,"depth":반음}(생략 가능),"repeat":true 면 notes 를 곡 끝까지 되풀이,"notes":"음 목록"}. ' +
      'notes 는 공백으로 나눈 칸 목록이에요: 음은 "E5:2"(음 이름 + 옥타브 : 칸 수, 칸 수를 안 쓰면 1칸), 쉼표는 "R:4", 샵·플랫은 C#4, Bb3, 화음 아르페지오는 "C4+E4+G4:4"(4음까지), 마디 선 "|"는 무시돼요. 음 범위는 C1~C8. 드럼(noise) 파트는 K(킥) S(스네어) H(닫힌 하이햇) O(열린 하이햇) T(탐)와 R 만 써요. ' +
      '한 파트의 칸 수 합은 bars × beats × sub 를 넘으면 안 되고(모자라면 뒤는 쉼), 넘으면 카드가 거절돼요. 드럼과 베이스처럼 되풀이되는 파트는 한 마디만 쓰고 "repeat":true 로 하세요. 처음에는 4~16마디, 파트 3~4개로 짧게 쓰세요. ' +
      '효과음(sfx): {"v":1,"kind":"sfx","title":"이름","layers":[소리 층 최대 ' + LIMITS.layers + '개]}. 층: {"wave":"pulse|triangle|saw|sine|noise","duty":(pulse만),"f0":시작 Hz,"f1":끝 Hz(20~16000, 내려가는 소리는 f0>f1),"curve":"exp|lin","dur":초,"delay":시작 시간 초,"vol":0~1,"a":공격 초,"shape":"exp|lin|hold"(소리가 줄어드는 모양),"vib":{"rate":Hz,"depth":반음},"lfsr":"long|short"(noise만, 짧을수록 금속성)}. 전체(delay+dur)는 ' + LIMITS.sfxSec + '초 안이에요. 점프는 f0<f1 로 짧게 올라가고, 타격은 noise 에 빠르게 줄어드는 shape, 폭발은 noise 의 f0>>f1 로 길게, 동전은 두 음을 delay 로 이어 쓰세요. ' +
      '예(효과음): ' + EX_SFX + ' 예(곡): ' + EX_SONG + ' ' +
      '답에는 태그를 한 번만 쓰고(둘 이상 필요하면 2개까지), 앞뒤에 한두 문장으로 분위기와 조성, 박자만 설명하세요. BPM, 길이, 클리핑, 반복 이음새는 화면이 직접 합성해서 숫자로 점검해 카드에 보여 주니 따로 계산해서 쓰지 마세요. 고쳐 달라는 부탁이면 앞의 JSON 에서 바뀌어야 하는 값만 바꾼 JSON 전체를 새로 내세요. 이전 점검 결과가 [소리 점검]으로 붙어 있으면 그 숫자를 보고 판단하세요.]';
  }
  // 앞서 만든 소리를 AI 가 다시 볼 수 있게 하는 글(고쳐 달라는 부탁에 필요). withCheck 면 숫자 점검 결과도 붙인다.
  function toBlocks(list, withCheck) {
    var out = '', budget = LIMITS.history;
    (Array.isArray(list) ? list : []).forEach(function (d) {
      var v = validate(d);
      if (!v.ok || budget <= 0) return;
      var js = JSON.stringify(v.value).slice(0, budget), note = '';
      budget -= js.length;
      if (withCheck) { try { note = '\n[소리 점검: ' + analyze(v.value).line + ']'; } catch (e) { /* 점검이 안 되면 데이터만 */ } }
      out += '\n\n' + TAG + '>' + js + CLOSE + note;
    });
    return out;
  }

  // ---- 내 게임에서 쓰는 코드 ----
  function snippet(d) {
    var v = validate(d);
    if (!v.ok) throw new Error(v.errors[0]);
    var js = JSON.stringify(v.value);
    return '// 1) 페이지에 한 번: <script src="https://taloric.frenchfries777.com/js/chiptune.js"><\/script>\n' +
      '// 2) 사용자가 처음 누르거나 키를 누른 뒤에 부르세요(브라우저는 그 전에는 소리를 막아요)\n' +
      'const sound = ' + js + ';\n' +
      'Chiptune.play(sound, { volume: 0.6' + (v.value.kind === 'song' ? ', loop: true' : '') + ' });   // 끌 때: Chiptune.stop()\n';
  }

  // ---- 재생(브라우저 Web Audio). 소리는 이 함수들을 사용자가 누를 때 부르는 쪽에서만 난다. ----
  var P = { ac: null, src: null, gain: null, t0: 0, dur: 0, loop: false, vol: 0.6, onend: null };
  function ctx() {
    if (!P.ac) { var AC = root.AudioContext || root.webkitAudioContext; if (!AC) throw new Error('이 브라우저는 소리를 낼 수 없어요'); P.ac = new AC(); }
    if (P.ac.state === 'suspended') P.ac.resume();
    return P.ac;
  }
  function stop() {
    var s = P.src, g = P.gain;
    P.src = null; P.gain = null;
    if (!s) return;
    s.onended = null;
    try {
      var t = P.ac.currentTime;
      g.gain.cancelScheduledValues(t); g.gain.setTargetAtTime(0, t, 0.01);   // 뚝 끊기는 소리를 줄이려 아주 빨리 줄인다
      s.stop(t + 0.06);
    } catch (e) { try { s.stop(); } catch (e2) { /* 이미 멈춤 */ } }
    if (P.onend) { var f = P.onend; P.onend = null; f(); }
  }
  // r: render() 결과. opts: { volume 0~1, loop, offset(초), onend }
  function start(r, opts) {
    opts = opts || {};
    stop();
    var ac = ctx(), buf = ac.createBuffer(1, r.samples.length, r.sr);
    if (buf.copyToChannel) buf.copyToChannel(r.samples, 0); else buf.getChannelData(0).set(r.samples);
    var src = ac.createBufferSource(), g = ac.createGain();
    src.buffer = buf; src.loop = !!(opts.loop && r.loop);
    P.vol = typeof opts.volume === 'number' ? Math.max(0, Math.min(1, opts.volume)) : P.vol;
    g.gain.value = P.vol;
    src.connect(g); g.connect(ac.destination);
    var off = Math.max(0, Math.min(buf.duration - 0.01, opts.offset || 0));
    P.src = src; P.gain = g; P.dur = buf.duration; P.loop = src.loop; P.t0 = ac.currentTime - off; P.onend = opts.onend || null;
    src.onended = function () { if (P.src === src) { P.src = null; P.gain = null; var f = P.onend; P.onend = null; if (f) f(); } };
    src.start(0, off);
    return true;
  }
  function playing() { return !!P.src; }
  function position() { if (!P.src || !P.ac) return 0; var t = P.ac.currentTime - P.t0; return P.loop ? t % P.dur : Math.min(t, P.dur); }
  function setVolume(v) { P.vol = Math.max(0, Math.min(1, v)); if (P.gain) P.gain.gain.setTargetAtTime(P.vol, P.ac.currentTime, 0.02); }
  // 게임에서 바로 쓰는 창구: Chiptune.play(데이터, { volume, loop })
  function play(d, opts) { return start(render(d), opts); }

  var api = {
    LIMITS: LIMITS, SR: SR, enabled: enabled, setEnabled: setEnabled,
    validate: validate, fromJSON: fromJSON, sanitizeSaved: sanitizeSaved, parseNotes: parseNotes, shiftNotes: shiftNotes, midiOf: midiOf, nameOf: nameOf,
    render: render, analyze: analyze, wav: wav, faster: faster, setBpm: setBpm, transpose: transpose,
    parse: parse, wants: wants, instruction: instruction, toBlocks: toBlocks, snippet: snippet,
    examples: { sfx: JSON.parse(EX_SFX), song: JSON.parse(EX_SONG) },
    start: start, stop: stop, play: play, playing: playing, position: position, setVolume: setVolume
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Chiptune = root.TaloricChiptune = api;
})(typeof window !== 'undefined' ? window : globalThis);
