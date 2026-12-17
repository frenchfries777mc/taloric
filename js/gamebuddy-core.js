/* 게임 곁 AI 의 순수 계산 (TaloricGameBuddyCore). 화면 없이 Node 에서도 돈다(test/gamebuddy.test.js).
   - 언제 장면을 보낼지(변화 검사, 간격, 세션 상한), 장면 수 세기
   - Haiku 길(서버 AI 가 실패했을 때 화면이 대신 묻는 길)에서 쓰는 말 읽기와 숫자 검사: worker/knowledge/gamebuddy.js 와 같은 규칙이다(시험이 둘을 맞춰 본다).
   장면은 서버에 저장하지 않는다. 이 파일은 사진을 만지지 않고 숫자 배열(64x36 흑백)만 비교한다. */
(function (root) {
  'use strict';

  var LIMITS = {
    frames: 30,            // 한 번 공유하는 동안 서버에 보내는 장면 수 상한
    ms: 30 * 60 * 1000,    // 한 번 공유 시간 상한
    gap: 20000,            // 곁에서 훈수: 두 번 보내는 사이 최소 간격
    beat: 60000,           // 장면이 조금이라도 움직이고 있으면 이 시간마다 한 번은 현재 상태를 읽는다(큰 변화가 없어도)
    tick: 2000,            // 변화를 재는 주기(내 기기에서만 비교, 서버로 안 감)
    idle: 5 * 60 * 1000,   // 이만큼 변화가 없으면 쉰다(보내지 않는다)
    change: 0.02,          // 마지막으로 보낸 장면과 이 비율 넘게 달라지면 보낸다(게임 화면은 한 번에 크게 안 바뀐다)
    alive: 0.004,          // 이 비율 넘게 움직이고 있으면 아직 하는 중으로 본다(이보다 적으면 멈춘 화면)
    settle: 0.03,          // 직전 측정과는 이 비율보다 적게 달라야(장면이 멈춘 뒤) 보낸다
    pix: 24                // 한 칸이 "달라졌다"고 볼 밝기 차이(0~255)
  };
  var W = 64, H = 36;

  // 두 흑백 배열(길이 W*H)에서 크게 달라진 칸의 비율(0~1)
  function changeFrac(a, b) {
    if (!a || !b || a.length !== b.length || !a.length) return 1;
    var n = 0;
    for (var i = 0; i < a.length; i++) { var d = a[i] - b[i]; if (d < 0) d = -d; if (d > LIMITS.pix) n++; }
    return n / a.length;
  }

  function newSession(now) { return { startedAt: now, sent: 0, lastSentAt: -1e12, base: null, prev: null, lastChangeAt: now }; }

  // 세션 상한: 'time' | 'frames' | ''
  function capReached(st, now) {
    if (now - st.startedAt >= LIMITS.ms) return 'time';
    if (st.sent >= LIMITS.frames) return 'frames';
    return '';
  }

  // 곁에서 훈수: 측정 한 번마다 부른다. 돌려주는 값은 'send' | 'wait' | 'idle' | 'end:time' | 'end:frames'.
  // 첫 장면(base 없음)은 변화로 친다. 보낸 뒤에는 afterSend 를 불러 기준을 바꾼다.
  function autoStep(st, cur, now) {
    var cap = capReached(st, now);
    if (cap) return 'end:' + cap;
    var frac = st.base ? changeFrac(st.base, cur) : 1;
    var settled = st.prev ? changeFrac(st.prev, cur) < LIMITS.settle : !st.base;
    st.prev = cur;
    if (frac >= LIMITS.alive) st.lastChangeAt = now;
    var gapOk = now - st.lastSentAt >= LIMITS.gap;
    if (frac >= LIMITS.change) { if (settled && gapOk) return 'send'; }
    if (frac >= LIMITS.alive && now - st.lastSentAt >= LIMITS.beat) return 'send';   // 큰 변화가 없어도 움직이는 화면이면 가끔 현재 상태를 읽는다
    if (frac < LIMITS.alive) return now - st.lastChangeAt >= LIMITS.idle ? 'idle' : 'wait';
    return 'wait';
  }
  function afterSend(st, cur, now) { st.sent++; st.lastSentAt = now; st.base = cur; st.lastChangeAt = now; }

  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function mmss(ms) { var s = Math.max(0, Math.floor(ms / 1000)); return pad2(Math.floor(s / 60)) + ':' + pad2(s % 60); }
  function clock(d) { d = d || new Date(); return pad2(d.getHours()) + ':' + pad2(d.getMinutes()); }

  // ---- 서버 오류 → 캐릭터가 하는 한 줄 ----
  var LINES = {
    user: '오늘 볼 수 있는 장면을 다 썼어요. 내일 다시 불러 주세요.',
    total: '지금은 모두가 많이 쓰고 있어요. 조금 뒤에 다시 불러 주세요.',
    login: '로그인이 풀렸어요. 다시 로그인해 주세요.',
    net: '인터넷 연결이 끊겼어요.',
    fail: '지금은 장면을 볼 수 없어요. 조금 뒤에 다시 불러 주세요.',
    quiet: '지금은 딱히 말할 게 없어요.',
    unsure: '화면의 숫자를 확실히 읽지 못했어요. 한 번 더 불러 주세요.',
    frames: '이번에 볼 수 있는 장면을 다 썼어요. 공유를 다시 시작하면 이어서 볼 수 있어요.',
    time: '30분이 지나서 쉬어요. 공유를 다시 시작하면 이어서 볼 수 있어요.'
  };

  // ---- 말 읽기와 숫자 검사 (worker/knowledge/gamebuddy.js 와 같은 규칙) ----
  var CONFS = ['high', 'mid', 'low'];
  function oneLine(s, n) { return String(s == null ? '' : s).replace(/[\u0000-\u001f\u007f<>]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n); }
  function parseTip(text) {
    var t = String(text == null ? '' : text).trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '').trim();
    var m = /\{[\s\S]*\}/.exec(t), j = null;
    if (m) { try { j = JSON.parse(m[0]); } catch (e) { j = null; } }
    if (!j || typeof j !== 'object') return { say: oneLine(t, 140), conf: 'mid', seen: [], json: false };
    var seen = (Array.isArray(j.seen) ? j.seen : []).filter(function (x) { return typeof x === 'string' || typeof x === 'number'; }).map(function (x) { return String(x).slice(0, 40); }).slice(0, 12);
    return { say: typeof j.say === 'string' ? oneLine(j.say, 140) : '', conf: CONFS.indexOf(j.conf) >= 0 ? j.conf : 'mid', seen: seen, json: true };
  }
  function numsOf(s) {
    var out = [];
    String(s == null ? '' : s).replace(/\d+(?:,\d{3})*(?:\.\d+)?/g, function (m) { out.push(m.replace(/,/g, '').replace(/^0+(?=\d)/, '')); return m; });
    return out;
  }
  function guardTip(tip, allow) {
    var ok = {}, bad = [];
    (Array.isArray(allow) ? allow : []).forEach(function (n) { ok[String(n)] = 1; });
    numsOf((tip.seen || []).join(' ')).forEach(function (n) { ok[n] = 1; });
    numsOf(tip.say).forEach(function (n) { if (!ok[n] && bad.indexOf(n) < 0) bad.push(n); });
    return bad.length ? { ok: false, bad: bad.slice(0, 5) } : { ok: true, bad: [] };
  }
  // 근거 없는 숫자가 든 문장만 버리고 나머지는 살린다(서버 gamebuddy.js 의 salvage 와 같다)
  function salvage(tip, allow) {
    var parts = String(tip.say || '').split(/(?<=[.!?。])\s+/).filter(Boolean);
    if (parts.length < 2) return null;
    var keep = parts.filter(function (p) { return guardTip({ say: p, seen: tip.seen }, allow).ok; });
    if (!keep.length || keep.length === parts.length) return null;
    return { say: keep.join(' '), conf: tip.conf === 'high' ? 'mid' : 'low' };
  }
  function decide(tip, allow, mode) {
    if (!tip || !tip.say) return { status: 'quiet' };
    if (!guardTip(tip, allow).ok) {
      var sv = salvage(tip, allow);
      return sv ? { status: 'ok', say: sv.say, conf: sv.conf } : { status: 'unsure', why: 'number' };
    }
    return { status: 'ok', say: tip.say, conf: tip.conf };
  }

  // Haiku 에게 보낼 content 블록(사진은 base64 JPEG, 사진 속 글은 읽을 자료일 뿐)
  function haikuContent(plan, frameDataUrl) {
    var b64 = String(frameDataUrl || '').replace(/^data:image\/jpeg;base64,/, '');
    return [
      { type: 'text', text: String(plan.system || '') + '\n\n' + String(plan.text || '') },
      { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: b64 } }
    ];
  }

  var api = { LIMITS: LIMITS, W: W, H: H, LINES: LINES, changeFrac: changeFrac, newSession: newSession, capReached: capReached, autoStep: autoStep, afterSend: afterSend, mmss: mmss, clock: clock, parseTip: parseTip, numsOf: numsOf, guardTip: guardTip, decide: decide, haikuContent: haikuContent };
  if (typeof module === 'object' && module.exports) module.exports = api; else root.TaloricGameBuddyCore = api;
})(typeof self !== 'undefined' ? self : this);
