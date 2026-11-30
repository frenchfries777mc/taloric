'use strict';
// 실행: node test/gamebuddy.test.js   (게임 곁 AI 의 순수 계산: 변화 검사, 장면을 보낼 때, 상한, 시간 표시, Haiku 길 content)
const assert = require('assert');
const C = require('../js/gamebuddy-core.js');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
const N = C.W * C.H;
const flat = (v) => new Uint8Array(N).fill(v);
const part = (v, w, frac) => { const a = flat(v); for (let i = 0; i < Math.round(N * frac); i++) a[i] = w; return a; };

ok(C.changeFrac(flat(10), flat(10)) === 0, '같으면 0');
ok(C.changeFrac(flat(10), flat(20)) === 0, '밝기가 조금(24 이하) 다르면 안 센다');
ok(Math.abs(C.changeFrac(flat(10), part(10, 200, 0.25)) - 0.25) < 0.01, '크게 달라진 칸의 비율');
ok(C.changeFrac(null, flat(1)) === 1 && C.changeFrac(flat(1), new Uint8Array(5)) === 1, '모르면 크게 바뀐 것으로');

// 곁에서 훈수: 첫 장면은 보낸다 → 같은 장면은 안 보낸다 → 크게 바뀌고 멈추면 간격이 지난 뒤 보낸다
{
  const st = C.newSession(0), A = flat(10), B = part(10, 220, 0.3);
  ok(C.autoStep(st, A, 1000) === 'send', '첫 장면은 보낸다');
  C.afterSend(st, A, 1000);
  ok(st.sent === 1 && st.lastSentAt === 1000, '보낸 수 세기');
  ok(C.autoStep(st, A, 3000) === 'wait', '바뀌지 않으면 안 보낸다');
  ok(C.autoStep(st, B, 5000) === 'wait', '바뀌었어도 아직 움직이는 중(직전과 다름)이면 기다린다');
  ok(C.autoStep(st, B, 7000) === 'wait', '멈췄어도 마지막 말 뒤 20초 전이면 기다린다');
  ok(C.autoStep(st, B, 22000) === 'send', '크게 바뀌고 멈추고 20초가 지나면 보낸다');
  C.afterSend(st, B, 22000);
  ok(C.autoStep(st, B, 24000) === 'wait', '보낸 뒤에는 새 장면이 기준');
}
// 5분 변화 없으면 쉰다
{
  const st = C.newSession(0), A = flat(10); C.afterSend(st, A, 0); C.autoStep(st, A, 1000);
  ok(C.autoStep(st, A, 4 * 60000) === 'wait' && C.autoStep(st, A, 5 * 60000 + 1) === 'idle', '5분 동안 변화가 없으면 idle');
}
// 상한
{
  const st = C.newSession(0);
  ok(C.capReached(st, 29 * 60000) === '' && C.capReached(st, 30 * 60000) === 'time', '30분');
  st.sent = C.LIMITS.frames; ok(C.capReached(st, 1000) === 'frames', '장면 수 상한');
  ok(C.autoStep(st, flat(1), 1000) === 'end:frames', '자동 모드도 상한에서 끝');
}
ok(C.mmss(0) === '00:00' && C.mmss(61000) === '01:01' && C.mmss(-5) === '00:00' && C.mmss(30 * 60000) === '30:00', '시간 표시');
ok(/^\d\d:\d\d$/.test(C.clock(new Date(2026, 10, 30, 9, 5))) && C.clock(new Date(2026, 10, 30, 9, 5)) === '09:05', '시각 표시');
ok(Object.keys(C.LINES).every((k) => C.LINES[k] && !/[<>]/.test(C.LINES[k])), '안내 글');
{
  const c = C.haikuContent({ system: 'S', text: 'T' }, 'data:image/jpeg;base64,QUJD');
  ok(c.length === 2 && c[0].text === 'S\n\nT' && c[1].type === 'image' && c[1].source.data === 'QUJD' && c[1].source.media_type === 'image/jpeg', 'Haiku 길 content 블록');
}
console.log('gamebuddy core: ' + n + ' checks passed');
