'use strict';
// 실행: node test/csvcalc.test.js   (내 파일로 계산하기: 읽기, 계획 검사, 계산, 카드 모양. 바깥에 접속하지 않는다)
const assert = require('assert');
const C = require('../js/csvcalc.js');
const Calc = require('../js/calc.js');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; }; const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };

const CSV = `날짜,분류,내용,금액
2026-03-01,식비,점심,"12,000원"
2026-03-02,교통,버스,1500원
2026-03-05,식비,저녁,8500원
2026-03-09,식비,커피,abc
2026-04-01,식비,점심,13000원
2026-04-03,쇼핑,옷,"45,900원"
`;
const T = C.parse(CSV, '가계부.csv');
const plan = (p) => C.cleanPlan(p, [T]);
const run = (p) => C.compute(plan(p), [T], 'ko');

// 읽기
ok(T && T.rows.length === 6 && T.cols.length === 4, '6행 4열');
eq(T.cols.map((c) => c.type), ['date', 'text', 'text', 'number'], '열 모양');
eq(T.cols[3].unit, '원', '단위');
eq(T.rows.map((r) => r.no), [2, 3, 4, 5, 6, 7], '행 번호는 파일 안 번호(맨 윗줄이 1)');
ok(C.parse('a;b;c\n1;2;3\n4;5;6\n', 'x') && C.parse('a;b;c\n1;2;3\n4;5;6\n', 'x').cols.length === 3, '세미콜론');
ok(C.parse('a\tb\n1\t2\n3\t4\n', 'x').cols.length === 2, '탭');
ok(C.parse('﻿a,b\r\n1,2\r\n3,4\r\n', 'x').cols[0].name === 'a', 'BOM 과 윈도우 줄바꿈');
eq(C.parse('이름,메모\n"홍,길동","한 줄\n두 줄"\n김,ok\n', 'x').rows[0].c, ['홍,길동', '한 줄\n두 줄'], '따옴표 안 쉼표와 줄바꿈');
eq(C.parse('1,2\n3,4\n5,6\n', 'x').cols.map((c) => c.name), ['열1', '열2'], '맨 윗줄이 숫자면 이름이 없는 표');
ok(C.parse('안녕하세요, 오늘은 날씨가 좋네요.\n저는, 그래서, 산책을 했어요.\n그리고 집에 왔어요.\n', 'x') === null, '그냥 글은 표가 아님');
ok(C.parse('a,b\n', 'x') === null && C.parse('', 'x') === null, '빈 표');
eq(C.parse('a,b,a\n1,2,3\n4,5,6\n', 'x').cols.map((c) => c.name), ['a', 'b', 'a(2)'], '같은 열 이름');

// 숫자와 날짜
const pn = (s) => { const x = C.parseNum(s); return x && C.fmtFrac(x.n, 10n ** BigInt(x.d), x.d); };
eq([pn('12,000원'), pn('₩1,500'), pn('(3,500)'), pn('-3.50'), pn('12%'), pn('1,5'), pn('abc'), pn(''), pn('2026-03-01')], ['12,000', '1,500', '-3,500', '-3.5', '12', null, null, null, null], '칸 읽기');
ok(C.parseDate('2026.3.5').key === 20260305 && C.parseDate('2026년 3월 5일').m === 3 && C.parseDate('2026-13-01') === null && C.parseDate('12,000') === null, '날짜');
{ const t = C.parse('a,b\nx,0.1\ny,0.2\nz,0.3\n', 'f'); const r = C.compute(C.cleanPlan({ op: 'sum', col: 'b' }, [t]), [t], 'ko'); ok(/0\.6이/.test(r.lead) && !/0\.6000/.test(r.lead), '0.1+0.2+0.3 = 0.6 (소수 오차 없음): ' + r.lead); }

// 계획 검사: 파일에 없는 열이나 맞지 않는 종류는 null
ok(plan({ op: 'sum', col: '없는열' }) === null, '없는 열');
ok(plan({ op: 'sum', col: '내용' }) === null, '글자 열은 합계 못 냄');
ok(plan({ op: 'none' }) === null && plan({ op: 'drop table' }) === null && plan(null) === null, 'none 과 이상한 op');
ok(plan({ op: 'sum', col: '금액', filters: [{ col: '날짜', op: 'month', value: 13 }] }) === null, '13월');
ok(plan({ op: 'sum', col: '금액', filters: [{ col: '분류', op: 'gt', value: '가' }] }) === null, '글자 열에 크기 비교');
ok(plan({ op: 'sum', col: '금액', groupBy: '금액' }) === null, '숫자 열로 묶기');
ok(plan({ op: 'sum', col: '금액', file: 2 }) === null, '없는 파일 번호');
ok(plan({ op: 'sum', col: '금 액' }) !== null, '열 이름 공백 차이는 맞춰 줌');

// 계산
let r = run({ op: 'sum', col: '금액', filters: [{ col: '날짜', op: 'month', value: 3 }, { col: '분류', op: 'eq', value: '식비' }] });
ok(/조건\(날짜 3월 · 분류 식비\)에 맞는 3행의 금액 합계는 20,500원이에요/.test(r.lead), r.lead);
eq(r.status, 'partial', '숫자 아닌 칸이 있으면 일부만 계산');
ok(r.card.steps.some((s) => s.warn && /행 5/.test(s.f)), '뺀 칸의 행 번호를 알려 줌');
eq(r.card.table.rows.map((x) => x.c[0]), ['2', '4', '5'], '근거 표에 파일 행 번호');
ok(r.card.priv === 1 && r.card.source.title === '내 파일 › 가계부.csv' && !r.card.source.url, '출처와 priv');
const cl = Calc.clean(r.card); ok(cl && cl.priv === 1 && cl.table.rows.length === 3 && cl.steps.length === 3, '계산 카드 걸러내기를 통과하고 priv 가 남음');
r = run({ op: 'sum', col: '금액', groupBy: '분류' });
ok(/쇼핑 45,900원, 식비 33,500원, 교통 1,500원 순/.test(r.lead), r.lead);
eq(r.card.table.rows.map((x) => x.c[2]), ['56.7%', '41.4%', '1.9%'], '비율');
eq(r.card.table.foot, { label: '전체', v: '80,900원', ok: 1 }, '묶음 합이 전체와 같음 ✓');
r = run({ op: 'sum', col: '금액', groupBy: '날짜', by: 'month' });
ok(/월별 금액 합계는 2026-03 22,000원, 2026-04 58,900원/.test(r.lead), '월별(날짜순): ' + r.lead);
r = run({ op: 'avg', col: '금액', filters: [{ col: '분류', op: 'eq', value: '식비' }] });
ok(/평균은 11,166\.6667원|평균은 11,166\.67원/.test(r.lead), r.lead);
r = run({ op: 'max', col: '금액' });
ok(/최댓값은 45,900원이에요\. 쇼핑 \(행 7\)/.test(r.lead) && r.card.table.rows[0].use === 1, r.lead);
r = run({ op: 'min', col: '금액' });
ok(/최솟값은 1,500원/.test(r.lead) && /교통/.test(r.lead), r.lead);
r = run({ op: 'median', col: '금액' });
ok(/중앙값은 10,000원/.test(r.lead) || /중앙값은 1[0-9],?[0-9]*/.test(r.lead), r.lead);
r = run({ op: 'count', filters: [{ col: '분류', op: 'in', value: ['식비', '교통'] }] });
ok(/5개예요/.test(r.lead), r.lead);
r = run({ op: 'count', filters: [{ col: '금액', op: 'ge', value: 10000 }] });
ok(/3개예요/.test(r.lead), '숫자 조건: ' + r.lead);
r = run({ op: 'count', filters: [{ col: '날짜', op: 'ge', value: '2026-04-01' }] });
ok(/2개예요/.test(r.lead), '날짜 조건: ' + r.lead);
r = run({ op: 'sum', col: '금액', filters: [{ col: '분류', op: 'eq', value: '취미' }] });
ok(r.status === 'partial' && /조건\(분류 취미\)에 맞는 행이 없어요\. 분류에 있는 값: 식비, 교통, 쇼핑/.test(r.lead), '맞는 행이 없으면 있는 값을 알려 줌: ' + r.lead);
r = run({ op: 'sum', col: '금액', groupBy: '분류', top: 1 });
ok(/쇼핑 45,900원/.test(r.lead) && r.card.table.rows.length === 1, 'top');
r = C.compute(plan({ op: 'sum', col: '금액', groupBy: '분류' }), [T], 'en'); ok(/By 분류|total/i.test(r.lead), '영어 말투: ' + r.lead);
// 큰 표: 12행까지만 보여 주고 나머지는 +N
{ let big = 'k,v\n'; for (let i = 1; i <= 100; i++) big += 'a' + i + ',' + i + '\n'; const t = C.parse(big, 'big.csv'); const x = C.compute(C.cleanPlan({ op: 'sum', col: 'v' }, [t]), [t], 'ko'); ok(/5,050/.test(x.lead) && x.card.table.rows.length === 12 && x.card.table.more === 88, '100행 합계 ' + x.lead); }
// 음수/빈 칸
{ const t = C.parse('a,b\nx,10\ny,\nz,-4\n', 'f'); const x = C.compute(C.cleanPlan({ op: 'sum', col: 'b' }, [t]), [t], 'ko'); ok(/6이에요/.test(x.lead) && x.card.steps.some((s) => /빈 칸/.test(s.f)), '빈 칸은 빼고 알려 줌: ' + x.lead); }

// 그림: 모양은 값에서 코드가 정하고, 길이는 계산한 값에서 나온다
r = run({ op: 'sum', col: '금액', groupBy: '분류' });
ok(r.card.chart && r.card.chart.kind === 'pie' && r.card.chart.pts.length === 3 && r.card.chart.pts[0].x === 45900 && r.card.chart.pts[0].v === '45,900원', '분류별 합계는 원: ' + JSON.stringify(r.card.chart));
r = run({ op: 'sum', col: '금액', groupBy: '날짜', by: 'month' });
ok(r.card.chart && r.card.chart.kind === 'bar' && r.card.chart.pts.length === 2, '월 2개는 선이 아니라 막대(선은 3개부터)');
r = run({ op: 'avg', col: '금액', groupBy: '분류' });
ok(r.card.chart && r.card.chart.kind === 'bar' && r.card.chart.hi === 0, '평균은 막대, 가장 큰 막대 강조');
r = run({ op: 'sum', col: '금액', groupBy: '분류', top: 2 });
ok(r.card.chart && r.card.chart.kind === 'bar' && r.card.chart.pts.length === 2, '위 몇 개만 고르면 막대');
r = run({ op: 'sum', col: '금액' });
ok(r.card.chart === undefined, '한 값은 그림 없음');
{ // 월별 선(3개 이상) 과 음수 섞인 막대, 원이 못 되는 경우
  const t = C.parse('날짜,분류,금액\n2026-01-05,a,100\n2026-02-05,b,-40\n2026-03-05,a,250\n2026-04-05,c,120\n', 'm.csv');
  const x = C.compute(C.cleanPlan({ op: 'sum', col: '금액', groupBy: '날짜', by: 'month' }, [t]), [t], 'ko');
  ok(x.card.chart.kind === 'line' && x.card.chart.pts.map((q) => q.x).join() === '100,-40,250,120' && x.card.chart.pts[0].l === '2026-01', '월별은 선, 날짜순');
  const y = C.compute(C.cleanPlan({ op: 'sum', col: '금액', groupBy: '분류' }, [t]), [t], 'ko');
  ok(y.card.chart.kind === 'bar', '분류 b 합이 음수라 원이 아니라 막대');
  const t2 = C.parse('분류,금액\na,5\nb,-3\nc,2\n', 'n.csv');
  const z = C.compute(C.cleanPlan({ op: 'sum', col: '금액', groupBy: '분류' }, [t2]), [t2], 'ko');
  ok(z.card.chart.kind === 'bar', '음수가 있으면 원 대신 막대');
  const t3 = C.parse('분류,금액\n' + Array.from({ length: 9 }, (_, i) => 'g' + i + ',' + (i + 1)).join('\n') + '\n', 'o.csv');
  const w = C.compute(C.cleanPlan({ op: 'sum', col: '금액', groupBy: '분류' }, [t3]), [t3], 'ko');
  ok(w.card.chart.kind === 'bar' && w.card.chart.pts.length === 9, '묶음 7개 이상이면 막대');
}
// 카드 걸러내기: 이상한 그림 자료는 버린다
{ const base = { chip: '내 파일 계산', title: 't', steps: [{ f: 'a', r: 'b' }] };
  const mk = (ch) => Calc.clean(Object.assign({}, base, { chart: ch }));
  ok(mk({ kind: 'bar', pts: [{ l: 'a', v: '1', x: 1 }, { l: 'b', v: '2', x: 2 }] }).chart.pts.length === 2, '정상');
  ok(mk({ kind: 'bar', pts: [{ l: 'a', v: '1', x: 1 }] }).chart === undefined, '1개는 버림');
  ok(mk({ kind: 'pie', pts: [{ l: 'a', v: '1', x: 1 }, { l: 'b', v: '2', x: -2 }] }).chart === undefined, '원에 음수는 버림');
  ok(mk({ kind: 'cube', pts: [{ l: 'a', v: '1', x: 1 }, { l: 'b', v: '2', x: 2 }] }).chart === undefined, '모르는 종류');
  ok(mk({ kind: 'bar', pts: [{ l: 'a', v: '1', x: 'NaN' }, { l: 'b', v: '2', x: Infinity }] }).chart === undefined, '숫자 아닌 값은 버림');
  ok(mk({ kind: 'line', pts: Array.from({ length: 40 }, (_, i) => ({ l: 'm' + i, v: String(i), x: i })) }).chart.pts.length === 24, '24개까지');
}

// 대화에서 찾기
const item = (name, full) => ({ kind: 'text', name, text: String(full).slice(0, 50), full });
const m1 = { role: 'user', text: '합계', att: [item('가계부.csv', CSV), item('메모.txt', 'x'), { kind: 'image', name: 'a.jpg' }] };
const m2 = { role: 'bot', text: '답' }, m3 = { role: 'user', text: '그럼 4월은?' };
ok(C.has({ messages: [m1, m2, m3] }) && !C.has({ messages: [m2, m3] }) && !C.has(null), 'has');
let f = C.find([m1, m2, m3]); ok(f && f.tables.length === 1 && !f.fresh && f.tables[0].rows.length === 6, '앞에 붙인 표');
f = C.find([m2, m1]); ok(f && f.fresh, '방금 붙인 표');
ok(C.find([m2, m3]) === null && C.find(null) === null, '표 없음');
ok(C.find([{ role: 'user', att: [item('a.csv', 'hello world')] }]) === null, '표가 아닌 csv');

// AI 에게 가는 글: 열 이름, 앞 3줄, 값이 적은 열의 값만. 4번째 줄 이후의 칸은 보내지 않는다.
const pp = C.planPrompt('3월 식비 합계', [T]);
ok(/금액 \(숫자\)/.test(pp) && /분류 \(글자\) 값: 식비 \/ 교통 \/ 쇼핑/.test(pp) && /2026-03-01 \| 식비 \| 점심 \| 12,000원/.test(pp), '프롬프트에 열과 값 목록, 앞 줄');
ok(!/45,900원/.test(pp) && !/커피/.test(pp), '4번째 줄부터의 칸은 보내지 않음');
ok(!/숫자를 만들|합계는 \d/.test(pp) && /숫자는 절대 쓰지 말고/.test(pp), 'AI 에게 숫자를 쓰지 말라고 함');

(async () => {
  const q = (txt, text) => C.answer({ tables: [T], question: txt, ask: () => Promise.resolve(text) });
  let a = await q('3월 식비 합계', '```json\n{"op":"sum","col":"금액","filters":[{"col":"날짜","op":"month","value":3},{"col":"분류","op":"eq","value":"식비"}]}\n```');
  ok(a && a.card && /20,500원/.test(a.lead) && /숫자가 아닌 1칸은 뺐어요/.test(a.lead), '질문 → 계획 → 카드, 뺀 칸은 문장에도: ' + (a && a.lead));
  ok((await q('안녕', '{"op":"none"}')) === null, 'none 이면 평소 답');
  ok((await q('합계', '죄송하지만 도와드릴 수 없어요')) === null, '거절 글');
  ok((await q('합계', '{"op":"sum","col":"없는열"}')) === null, '없는 열');
  ok((await C.answer({ tables: [T], question: '합계', ask: () => Promise.reject(new Error('net')) })) === null, 'AI 실패는 평소 답');
  ok((await C.answer({ tables: [], question: '합계', ask: () => Promise.resolve('{}') })) === null, '표 없음');
  console.log('csvcalc.test.js: ' + n + ' checks passed');
})().catch((e) => { console.error(e); process.exit(1); });
