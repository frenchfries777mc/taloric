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
  const SMALL = part(10, 220, 0.03);
  ok(C.autoStep(st, SMALL, 4000) === 'wait', '조금 바뀌었어도 간격(20초) 전에는 기다린다');
  ok(C.autoStep(st, B, 5000) === 'wait', '바뀌었어도 아직 움직이는 중(직전과 다름)이면 기다린다');
  ok(C.autoStep(st, B, 7000) === 'wait', '멈췄어도 마지막 말 뒤 20초 전이면 기다린다');
  ok(C.autoStep(st, B, 22000) === 'send', '크게 바뀌고 멈추고 20초가 지나면 보낸다');
  C.afterSend(st, B, 22000);
  ok(C.autoStep(st, B, 24000) === 'wait', '보낸 뒤에는 새 장면이 기준');
}
// 작은 변화(3%)도 보내고, 큰 변화가 없어도 움직이는 화면이면 1분마다 현재 상태를 읽는다
{
  const st = C.newSession(0), A = flat(10), SMALL = part(10, 220, 0.05), MOVING = part(10, 220, 0.006);
  C.afterSend(st, A, 0); C.autoStep(st, A, 1000);
  ok(C.autoStep(st, SMALL, 25000) === 'wait' && C.autoStep(st, SMALL, 27000) === 'send', '5% 바뀌고 멈추면 20초 뒤 보낸다(게임 화면은 크게 안 바뀐다)');
  const s2 = C.newSession(0); C.afterSend(s2, A, 0);
  ok(C.autoStep(s2, MOVING, 30000) === 'wait' && C.autoStep(s2, part(10, 200, 0.007), 59000) === 'wait', '0.6% 움직임은 60초 전에는 안 보낸다');
  ok(C.autoStep(s2, MOVING, 61000) === 'send', '움직이는 화면이면 60초마다 현재 상태를 읽는다');
  const s3 = C.newSession(0); C.afterSend(s3, A, 0);
  ok(C.autoStep(s3, part(10, 200, 0.001), 70000) === 'wait', '거의 멈춘 화면(0.1%)은 60초가 지나도 안 보낸다');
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
{
  const al = ['3'];
  const d1 = C.decide(C.parseTip('{"say":"킬 3개로 앞서요. 체력이 77 남았어요.","conf":"high","seen":[]}'), al, 'auto');
  ok(d1.status === 'ok' && d1.say === '킬 3개로 앞서요.' && d1.conf === 'mid', '화면 쪽도 나쁜 문장만 버리고 살림');
  ok(C.decide(C.parseTip('{"say":"체력이 77 남았어요.","conf":"high","seen":[]}'), al, 'auto').status === 'unsure', '화면 쪽: 전부 나쁘면 버림');
}
console.log('gamebuddy core: ' + n + ' checks passed');
