'use strict';
// 실행: node test/trace.test.js   (설정 > 실시간 보기: 신호를 모아 줄로 만드는 계산. 서버가 알려 준 값만 쓰고 짐작해서 채우지 않는다)
const assert = require('assert');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
const T = require('../js/trace.js');

ok(T.money(0) === '$0' && T.money(0.0012) === '$0.0012' && T.money(0.00001) === '$0.00001' && T.money(0.0234) === '$0.0234' && T.money(1) === '$1', '돈 모양');
ok(T.money(-1) === '-' && T.money('x') === '-', '이상한 값은 -');
ok(T.percent(0.634) === '63.4%' && T.percent(0) === '0%' && T.percent(0.001) === '0.1%' && T.percent(null) === '' && T.percent(undefined) === '', '남은 양');

let s = T.reduce(T.fresh(0), { kind: 'start' }, 1000);
ok(s.running && s.t0 === 1000 && s.calls === 0 && !s.costSeen, '시작');
let r = T.rows(s, 1500, 0);
ok(r[0][0] === '시간' && r[0][1] === '0.5초', '시간');
ok(r.some(x => x[0] === '크레딧' && x[1] === '$0'), '끝난 호출이 없으면 $0(합계)');
ok(!r.some(x => x[0] === '자료 검색' || x[0] === '모델' || x[0] === '남은 양' || x[0] === '오늘 합계'), '모르는 값은 줄을 만들지 않는다');

s = T.reduce(s, { kind: 'search', n: 5 }, 1100);
s = T.reduce(s, { kind: 'model', model: 'claude-haiku' }, 1200);
s = T.reduce(s, { kind: 'text', chars: 10 }, 1300);
s = T.reduce(s, { kind: 'text', chars: 4 }, 1310);
ok(s.chars === 10, '글자 수는 줄지 않는다');
s = T.reduce(s, { kind: 'tool', name: 'run_code' }, 1320);
s = T.reduce(s, { kind: 'done', cost: 0.001, left: 0.7 }, 1400);
s = T.reduce(s, { kind: 'done', cost: 0.0005, left: 0.69 }, 1500);
ok(s.calls === 2 && Math.abs(s.cost - 0.0015) < 1e-12 && s.left === 0.69, '호출마다 비용을 더하고 남은 양은 마지막 값');
s = T.reduce(s, { kind: 'end', ok: true }, 2000);
r = T.rows(s, 9999, 0.0123);
const m = Object.fromEntries(r);
ok(m['시간'] === '1초', '끝난 뒤엔 시간이 멈춘다');
ok(m['자료 검색'] === '5건' && m['모델'] === 'claude-haiku' && m['글자'] === '10자' && m['도구'] === 'run_code' && m['AI 호출'] === '2번', '줄');
ok(m['크레딧'] === '$0.0015' && m['남은 양'] === '69%' && m['오늘 합계'] === '$0.0123', '크레딧·남은 양·오늘 합계');

let e = T.reduce(T.reduce(T.fresh(0), { kind: 'start' }, 0), { kind: 'end', ok: true }, 100);
ok(Object.fromEntries(T.rows(e, 999, 0))['크레딧'] === '$0', 'AI 를 안 부른 답은 $0');
let e2 = T.reduce(T.reduce(T.fresh(0), { kind: 'start' }, 0), { kind: 'done', cost: 0, left: null }, 50);
ok(T.reduce(e2, { kind: 'end', ok: false }, 100).ok === false, '실패 표시');
ok(T.reduce(s, { kind: 'done', cost: 99, left: 5 }, 3).cost === s.cost && T.reduce(s, { kind: 'done', cost: 99, left: 5 }, 3).left === s.left, '말도 안 되는 값은 버린다');
ok(T.reduce(s, null) === s && T.reduce(s, { kind: 'zzz' }) === s, '모르는 신호는 무시');
ok(T.reduce(T.fresh(0), { kind: 'start' }, 5).tools.length === 0, '새 질문은 처음부터');
ok(T.secs(2534) === '2.534초' && T.secs(2500) === '2.5초', '시간은 잰 그대로');
ok(T.money(0.0001 + 0.0002) === '$0.0003' && T.money(0.000012345) === '$0.000012345' && T.money(0.123456) === '$0.123456', '크레딧은 반올림 없이');
ok(T.reduce(T.fresh(0), { kind: 'text', chars: 3, text: '안녕하' }, 1).text === '안녕하', '출력 글을 그대로 담는다');
let g = T.reduce(T.fresh(0), { kind: 'start' }, 0);
g = T.reduce(g, { kind: 'search', n: 2, items: [{ title: '바이킹', heading: '스킬', category: 'game' }, { title: '바이킹', heading: '스킬', category: 'game' }, { title: '표', heading: '', category: '' }] }, 1);
g = T.reduce(g, { kind: 'search', n: 2, items: [{ title: '바이킹', heading: '스킬', category: 'game' }] }, 2);
ok(g.log.length === 2 && g.log[0] === '읽는 자료 · 바이킹 › 스킬 (game)' && g.log[1] === '읽는 자료 · 표', '읽는 자료는 한 번씩 줄로');
g = T.reduce(g, { kind: 'tool', name: 'run_code', input: { a: 1 } }, 3);
ok(g.log[2] === '도구 · run_code {"a":1}', '도구 줄');
g = T.reduce(g, { kind: 'text', chars: 3, text: '안녕하' }, 4);
g = T.reduce(g, { kind: 'done', cost: 0.5, left: 0.9 }, 5);
ok(g.text === '' && g.log[3] === 'AI 출력 1\n안녕하' && g.calls === 1 && Object.fromEntries(T.rows(g, 6, 0))['크레딧'] === '$0.5', '끝난 호출의 출력은 줄로 남고 크레딧은 합계');
ok(T.reduce(T.fresh(0), { kind: 'step', text: '판단 · 질문 종류 calc' }, 1).log[0] === '판단 · 질문 종류 calc', '앱의 판단 줄');
let th = T.reduce(T.reduce(T.fresh(0), { kind: 'think', text: '먼저 ' }, 1), { kind: 'think', text: '찾자' }, 2);
th = T.reduce(T.reduce(th, { kind: 'text', chars: 1, text: '답' }, 3), { kind: 'done', cost: 0 }, 4);
ok(th.think === '' && th.log[0] === 'AI 생각 1\n먼저 찾자' && th.log[1] === 'AI 출력 1\n답', '생각 글은 답과 따로, 호출이 끝나면 줄로');
console.log('trace.test.js ok ' + n);
