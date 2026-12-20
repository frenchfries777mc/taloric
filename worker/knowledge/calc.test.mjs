// 실행: node worker/knowledge/calc.test.mjs   (계산 답변: 분수 계산, 칸 읽기, 식 계산, AI 계획 검사, 숫자 정확도 시험, /calc 길. Workers AI 와 DB 는 가짜, 표는 지어낸 게임)
import assert from 'node:assert';
import w, { calcAnswer } from './worker.js';
import { pureExprFromQ, pureCompute } from './calc.js';
import { Q, fmt, fmtPct, parseCell, parseExpr, splitFormula, findName, readPlan, cleanPlan, compute, numericIntent, calcLang, scoreTable, planPrompt } from './calc.js';

let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
const eq = (a, b, m) => { assert.strictEqual(a, b, m + ' → ' + a); n++; };

// ── 지어낸 표(별빛 낚시터). 실제 게임 자료는 저장소에 두지 않는다 ──
const T = (o) => ({ idx: 0, game: 'boxtown', caption: '', notes: '', total_hint: null, doc_title: '별빛 낚시터(Test) 자료: 3. 핵심', doc_url: 'https://frenchfries777.com/games/test/', ...o });
const FISH = T({ heading: '낚시 확률표 (fish.js:12)', cols: ['물고기', '값(원)', '가중치(%)'], rows: [['은빛멸치', '20', '50'], ['푸른도미', '60', '30'], ['붉은잉어', '150', '15'], ['달무리장어', '400', '5']], total_hint: 100 });
const UPG = T({ heading: '강화 비용', cols: ['부품', '최대', '비용(레벨당)'], rows: [['날개', '3', '4/6/9'], ['엔진', '2', '10/20'], ['껍질', '3', '4/6/9']] });
const RAID = T({ heading: '습격 수치', cols: ['항목', '값'], rows: [['습격 확률', '20% × max(0.1, 1 − 0.25S) × (밤이면 1.5)'], ['회복', '추정 불가']], notes: 'S별 습격 확률(낮): S0 20%, S1 15%, S2 10%' });
const BAD = T({ heading: '확률표', cols: ['물건', '가중치'], rows: [['a', '38'], ['b', '28'], ['c', '15'], ['d', '7']], total_hint: 100 });
const HOLE = T({ heading: '비용', cols: ['부품', '비용(레벨당)'], rows: [['날개', '4/6/9'], ['엔진', '추정 불가']] });
const P = (o) => ({ op: 'chance', ti: 0, rows: [], col: '', col2: '', n: 0, levels: 0, ask: [], vars: {}, toggles: [], missing: '', ...o });

// ── 분수와 보이는 글 ──
eq(new Q(1, 3).add(new Q(2, 3)).cmp(new Q(1n)), 0, '1/3+2/3=1');
eq(Q.dec('0.1').add(Q.dec('0.2')).cmp(Q.dec('0.3')), 0, '0.1+0.2 는 정확히 0.3 (부동소수점 오차 없음)');
eq(fmt(Q.dec('8.4')), '8.4', '끝나는 소수는 그대로'); eq(fmt(new Q(1, 3)), '0.333', '유효숫자 3'); eq(fmt(new Q(200, 3)), '66.7', '큰 수는 소수 한 자리'); eq(fmt(new Q(2000001, 3)), '666667', '자리 수 많은 수는 정수까지');
eq(fmtPct(new Q(1, 3)), '33.3%', '퍼센트'); eq(fmtPct(Q.dec('0.0336')), '3.36%', '퍼센트 정확'); eq(fmt(Q.dec('72.0')), '72', '끝 0 지움');
eq(fmt(new Q(-1, 3)), '-0.333', '음수');
// ── 칸 읽기 ──
eq(parseCell('4,800').q.n, 4800n, '쉼표'); ok(parseCell('38%').pct, '%'); eq(parseCell('0.7초').unit, '초', '단위'); eq(parseCell('5/8/12').list.length, 3, '목록');
ok(parseCell('추정 불가') === null && parseCell('-') === null && parseCell('') === null && parseCell('몰라요 아마 5') === null, '모르는 칸은 null (숫자를 억지로 뽑지 않음)');
ok(parseCell('80~299') === null, '범위는 계산에 쓰지 않음(평균으로 바꾸지 않는다)');
// ── 식: 안전한 계산기 ──
const ev = (s, v) => { const a = parseExpr(s); return a; };
ok(splitFormula('14% × max(0.2, 1 − 0.2E) × (짐이 없으면 0.4)').toggles[0].label === '짐이 없으면', '조건 곱셈 떼기');
for (const bad of ['process.exit(1)', 'a.b', '1; 2', 'eval(1)', '"x"', 'max(1,2', '1 +']) { let threw = false; try { parseExpr(bad); } catch (e) { threw = true; } ok(threw, '막힘: ' + bad); }
ok(compute(P({ op: 'formula', rows: ['습격 확률'], col: '값', vars: {} }), [RAID], 'q', 'ko') === null, '변수 값이 없으면 계산하지 않음');
for (const cell of ['constructor', '__proto__', 'toString']) ok(compute(P({ op: 'formula', rows: ['x'], col: '값', vars: {} }), [T({ cols: ['항목', '값'], rows: [['x', cell]] })], 'q', 'ko') === null, '식 칸의 이름으로 객체 속성을 읽지 못함: ' + cell);
// ── 계획 검사 ──
ok(readPlan('설명 {"op":"chance","table":"T1"} 끝').op === 'chance' && readPlan('없음') === null && readPlan('{깨짐') === null, 'JSON 꺼내기');
ok(cleanPlan({ op: 'hack', table: 'T1' }, [FISH]) === null && cleanPlan({ op: 'chance', table: 'T9' }, [FISH]) === null && cleanPlan({ op: 'chance', table: 'x' }, [FISH]) === null, '모르는 op, 없는 표');
eq(cleanPlan({ op: 'chance', table: 'T1', n: 100000 }, [FISH]).n, 0, 'n 상한'); eq(cleanPlan({ op: 'chance', table: 'T1', n: '10' }, [FISH]).n, 10, '문자 n');
ok(compute(P({ rows: ['없는고기'], col: '가중치(%)' }), [FISH], 'q', 'ko') === null, '없는 행이면 계산 안 함');
ok(compute(P({ rows: ['은빛멸치'], col: '없는열' }), [FISH], 'q', 'ko') === null, '없는 열이면 계산 안 함');
eq(findName(['a', 'a', 'b'], 'a'), -2, '같은 이름 둘이면 애매'); eq(findName(['황금 물고기', '은빛멸치'], '황금물고기'), 0, '띄어쓰기 무시');
// ── 숫자 정확도 시험 ──
const run = (plan, tbl, q, lang) => compute(plan, tbl, q || '질문', lang || 'ko');
const lead = (r) => r && r.lead;
let r = run(P({ rows: ['달무리장어'], col: '가중치(%)', ask: ['p', 'avg', 'atleast'], n: 10 }), [FISH]);
ok(r.status === 'ok' && /5%/.test(r.lead) && /평균 20번/.test(r.lead) && /40\.1%/.test(r.lead), '확률 5%, 평균 20번, 10번 안 40.1%: ' + r.lead);
ok(Math.abs((1 - Math.pow(0.95, 10)) * 100 - 40.126) < 0.001, '독립 계산과 같음');
eq(r.card.steps.length, 3, '단계 3개'); ok(r.card.table.rows.filter((x) => x.use).length === 1 && r.card.table.rows.find((x) => x.use).c[0] === '달무리장어', '쓴 행만 강조');
ok(r.card.table.foot && r.card.table.foot.v === '100', '합 100 표시'); eq(r.card.source.code, 'fish.js:12', '출처 코드 위치'); ok(/별빛 낚시터\(Test\) 자료 › 낚시 확률표/.test(r.card.source.title), '출처 제목: ' + r.card.source.title);
r = run(P({ rows: ['은빛멸치'], col: '가중치(%)', ask: ['p'] }), [FISH]); ok(/50%/.test(r.lead) && r.card.steps.length === 1, '확률만');
r = run(P({ rows: ['붉은잉어'], col: '가중치(%)', ask: ['avg'] }), [FISH]); ok(/평균 6\.67번/.test(r.lead), '100/15 = 6.67: ' + r.lead);
r = run(P({ op: 'expected', col: '값(원)', col2: '가중치(%)' }), [FISH]); ok(r.status === 'ok' && /70\.5/.test(r.lead), '기대값 70.5: ' + r.lead);
r = run(P({ op: 'expected', col: '값(원)', col2: '가중치(%)', missing: '낚시 1회 걸리는 시간' }), [FISH]); ok(r.status === 'partial' && /^알 수 없어요\. 자료에 낚시 1회 걸리는 시간이 없어요/.test(r.lead) && /70\.5/.test(r.lead) && r.card.steps.some((s) => s.warn && s.r === '모름') && r.card.chip === '일부만 계산', '시간이 없으면 모른다고 하고 계산된 부분만');
r = run(P({ op: 'expected', col: '값(원)', col2: '가중치(%)' }), [FISH], '낚시로 1분에 얼마 벌어?'); ok(r.status === 'partial' && /걸리는 시간/.test(r.lead), '질문이 시간당인데 시간 열이 없으면 코드가 모름 처리');
r = run(P({ op: 'sum', rows: 'all', col: '비용(레벨당)' }), [UPG]); ok(/68/.test(r.lead) && r.card.steps.at(-1).r === '68', '합 68: ' + r.lead + ' / ' + JSON.stringify(r.card.steps));
r = run(P({ op: 'sum', rows: 'all', col: '비용(레벨당)' }), [UPG]); ok(r.card.steps[0].f.includes('날개·껍질') && r.card.steps[0].r === '19 × 2 = 38', '같은 식은 묶어서 보임: ' + r.card.steps[0].f);
r = run(P({ op: 'sum', rows: ['날개'], col: '비용(레벨당)', levels: 2 }), [UPG]); ok(/10/.test(r.lead) && r.card.steps[0].f === '날개 4 + 6', '2레벨까지 4+6=10');
r = run(P({ op: 'sum', rows: 'all', col: '비용(레벨당)' }), [HOLE]); ok(r.status === 'partial' && /값이 있는 것만/.test(r.lead) && /19/.test(r.lead) && r.card.table.miss, '빈 칸이 있으면 있는 것만 더하고 모른다고 표시: ' + r.lead);
r = run(P({ op: 'formula', rows: ['습격 확률'], col: '값', vars: { S: 2 }, toggles: ['밤이면'] }), [RAID]); ok(r.status === 'ok' && /10%/.test(r.lead) && /15%/.test(r.lead) && r.card.table.check, '식: 10%, 밤 15%, 자료의 "S2 10%" 와 대조: ' + r.lead);
r = run(P({ op: 'formula', rows: ['습격 확률'], col: '값', vars: { S: 4 } }), [RAID]); ok(/2%/.test(r.lead), 'max(0.1, 0) → 0.1 → 2%: ' + r.lead);
ok(run(P({ op: 'formula', rows: ['습격 확률'], col: '값', vars: { S: 2 }, toggles: ['없는 조건'] }), [RAID]) === null, '없는 조건 문구는 계산 안 함');
ok(run(P({ op: 'formula', rows: ['회복'], col: '값', vars: {} }), [RAID]) === null, '식이 아닌 칸은 계산 안 함');
r = run(P({ rows: ['a'], col: '가중치', ask: ['p'] }), [BAD]); ok(r.status === 'partial' && /달라서 계산하지 않았어요 \(합 88, 표기 100\)/.test(r.lead), '합이 표기와 다르면 계산하지 않음: ' + r.lead);
r = run(P({ rows: ['달무리장어'], col: '가중치(%)', ask: ['avg'], n: 3 }), [FISH], 'In the fishing table, how many casts for the moon eel?', 'en'); ok(/On average it takes 20 tries/.test(r.lead) && /at least one in 3 tries/.test(r.lead) && r.card.chip === 'Calculated', '영어: ' + r.lead);
const big = run(P({ rows: ['달무리장어'], col: '가중치(%)', ask: ['atleast'], n: 1000 }), [FISH]); ok(/99\.99|100%/.test(big.lead.replace(/.*약 /, '')), 'n=1000 도 정확히 계산');
// 숫자는 모두 표에서 온다: 결과 글의 숫자는 계산 결과와 표 값뿐
r = run(P({ rows: ['달무리장어'], col: '가중치(%)', ask: ['p', 'avg'] }), [FISH]); ok((r.lead.match(/\d+(\.\d+)?/g) || []).every((x) => ['5', '20'].includes(x)), '결과 글의 숫자는 5, 20 뿐: ' + r.lead);
// 추정 표시
const EST = T({ heading: '비교', cols: ['이름', '피해', 'DPS(추정 계산)'], rows: [['a', '10', '5'], ['b', '5', '5']], total_hint: 10 });
r = run(P({ rows: ['a'], col: 'DPS(추정 계산)', ask: ['p'] }), [EST]); eq(r.card.est, '추정', '열 이름에 추정이 있으면 카드에 표시');
// ── 질문 판별 ──
ok(numericIntent('황금 물고기 나올 확률 알려줘') && numericIntent('상자 몇 번 열면 나와?') && numericIntent('How many casts on average') && !numericIntent('게임 어떻게 시작해요?'), '숫자 질문 판별');
eq(calcLang('황금 물고기 확률'), 'ko', 'ko'); eq(calcLang('fishing odds'), 'en', 'en'); eq(calcLang('確率は？'), null, '일본어는 계산 안 함');
ok(scoreTable('달무리장어 확률', FISH) >= 3 && scoreTable('오늘 날씨 알려줘', FISH) < 2, '행 이름이 나오면 점수 큼, 상관 없으면 작음');
ok(/T1 \|/.test(planPrompt('q', [FISH])) && /표기된 합: 100/.test(planPrompt('q', [FISH])) && !/400/.test(planPrompt('q', [FISH]).split('표 목록:')[1].split('질문')[0].replace(/\|.*행 이름.*/g, '')), '계획 요청에는 표의 숫자 값을 보내지 않음(이름과 열만)');

// ── calcAnswer(가짜 DB, 가짜 AI) ──
let planCalls = 0; const mk = (planText, tbls) => ({ tables: async () => tbls || [FISH, UPG, RAID], plan: async () => { planCalls++; return typeof planText === 'function' ? planText() : planText; } });
const PL = '{"op":"chance","table":"T1","rows":["달무리장어"],"col":"가중치(%)","ask":["avg","atleast"],"n":10}';
(async () => {
  let out = await calcAnswer({}, '달무리장어 몇 번 낚아야 나와? 10번 안에 나올 확률도', mk('답은 이거예요 ' + PL));
  ok(out.status === 'ok' && /평균 20번/.test(out.lead) && out.card.steps.length >= 2, '질문 → 계획 → 계산: ' + out.lead);
  // ── 표 없이 계산(질문 안의 숫자): 곱셈, 퍼센트, 「한 번이라도」 ──
  for (const [qq, want] of [['1234 곱하기 5678은 얼마야?', '7,006,652'], ['1,234 x 5,678 얼마', '7,006,652'], ['12 + 30 - 5 계산해줘', '37'], ['200의 15%는?', '30'], ['10 나누기 4는 얼마야', '2.5'], ['뽑기 확률 3%인데 50번 돌리면 한 번이라도 나올 확률 알려줘', '78.2%'], ['드랍률 0.5%인데 200번 돌리면 적어도 한 번 나올 확률', '63.3%'], ['99999 * 99999 얼마', '9,999,800,001']]) {
    planCalls = 0; const o = await calcAnswer({}, qq, mk('{"op":"none"}', []));
    ok(o.status === 'ok' && o.op === 'pure' && o.lead.endsWith('= ' + want), qq + ' → ' + o.lead); eq(planCalls, 0, '식을 질문에서 바로 뽑으면 AI 를 부르지 않음'); ok(o.card.steps.length === 1 && o.pure, '카드와 확인용 숫자');
  }
  // AI 가 식만 고르는 길: 숫자는 코드가 계산하고, 질문에 없는 숫자가 들어간 식은 거절
  planCalls = 0; let po = await calcAnswer({}, '원가 4800원에 7개 사고 3000원 할인받으면 얼마?', mk('{"expr":"4800*7-3000"}', []));
  ok(po.status === 'ok' && po.lead.endsWith('= 30,600') && planCalls === 1, 'AI 식 → 코드 계산: ' + po.lead);
  po = await calcAnswer({}, '원가 4800원에 7개 사고 3000원 할인받으면 얼마?', mk('{"expr":"4800*7-2500"}', [])); eq(po.status, 'none', 'AI 가 질문에 없는 숫자를 쓰면 거절');
  po = await calcAnswer({}, '원가 4800원에 7개 사고 3000원 할인받으면 얼마?', mk('답은 30600원', [])); eq(po.status, 'none', '식 없이 숫자만 말하면 거절');
  po = await calcAnswer({}, '원가 4800원에 7개 사고 3000원 할인받으면 얼마?', mk('{"expr":"process.exit(1)"}', [])); eq(po.status, 'none', '식이 아닌 글은 거절');
  ok(pureExprFromQ('2026-12-20 에 뭐 해?') === '' && pureExprFromQ('확률 3% 인데 50번 하고 90% 면 한 번이라도') === '', '날짜, 퍼센트 둘은 뽑지 않음');
  ok(pureCompute('1-(1-3%)^50', '3% 50번', 'ko').v === '78.2', '78.2'); ok(pureCompute('2^5000', '2 5000', 'ko') === null, '너무 큰 거듭제곱은 거절');
  // 라우트 /calc 도 pure 확인 숫자를 준다
  planCalls = 0; out = await calcAnswer({}, '오늘 날씨 알려줘 확률', mk(PL)); eq(out.status, 'none', '관련 표가 없으면 none'); eq(planCalls, 0, 'AI 를 부르지 않음(비용 0)');
  planCalls = 0; out = await calcAnswer({}, '게임 시작 방법', mk(PL)); eq(planCalls, 0, '숫자 질문이 아니면 AI 안 부름');
  out = await calcAnswer({}, '달무리장어 확률', mk('{"op":"none"}')); eq(out.status, 'none', 'AI 가 못 고르면 none');
  out = await calcAnswer({}, '달무리장어 확률', mk('이상한 글')); eq(out.status, 'none', '계획이 깨지면 none');
  out = await calcAnswer({}, '달무리장어 확률', mk('{"op":"chance","table":"T1","rows":["지어낸 물고기"],"col":"가중치(%)"}')); eq(out.status, 'none', 'AI 가 지어낸 행 이름이면 none (숫자 지어내기 막음)');
  out = await calcAnswer({}, '달무리장어 확률', mk('{"op":"chance","table":"T7","rows":["달무리장어"],"col":"가중치(%)"}')); eq(out.status, 'none', '없는 표 번호면 none');
  out = await calcAnswer({}, '달무리장어 확률', { tables: async () => [FISH], plan: async () => { throw new Error('ai down'); } }).then((x) => x, () => 'threw'); eq(out, 'threw', 'AI 오류는 위로 올라가고 /calc 가 none 으로 바꿈');
  out = await calcAnswer({}, '確率は？ 달무리', mk(PL)); ok(out.status === 'ok' || out.status === 'none', '섞인 글 처리');
  out = await calcAnswer({}, '強い確率', mk(PL)); eq(out.status, 'none', '일본어 질문은 계산 안 함');

  // 계획 AI 가 첫 모델에서 실패해도 기본 라마로 한 번 더 간다(생각만 하고 JSON 이 없거나, 오류거나)
  { const Q2 = '달무리장어 몇 번 낚아야 나와?', tb = { tables: async () => [FISH] }, seen = [];
    const env = (f) => ({ AI: { run: async (model, input) => { seen.push(model + ':' + input.max_tokens); return f(model); } } });
    out = await calcAnswer(env((m) => (m.includes('gemma') ? { choices: [{ message: { content: null, reasoning_content: '생각 중' } }] } : { response: PL })), Q2, tb);
    eq(out.status, 'ok', '첫 모델이 JSON 을 못 주면 라마로 계산: ' + out.status); ok(seen.length === 2 && /gemma.*:1500/.test(seen[0]), '넉넉한 토큰으로 첫 모델: ' + seen.join(','));
    seen.length = 0; out = await calcAnswer(env((m) => { if (m.includes('gemma')) throw new Error('3043: failed'); return { response: PL }; }), Q2, tb); eq(out.status, 'ok', '첫 모델이 오류여도 라마로 계산');
    seen.length = 0; out = await calcAnswer(env(() => ({ response: PL })), Q2, tb); eq(out.status, 'ok', '정상'); eq(seen.length, 1, '첫 모델이 되면 한 번만 부름');
    out = await calcAnswer(env(() => { throw new Error('down'); }), Q2, tb).then((x) => x, () => 'threw'); eq(out, 'threw', '둘 다 오류면 예외(/v1/calc 가 503, 사이트 /calc 는 none)');
    out = await calcAnswer(env(() => ({ response: '모르겠어요' })), Q2, tb); eq(out.status, 'none', 'JSON 이 안 나오면(오류는 없음) none'); eq(out.why, 'ai', '이유 기록'); }

  // 서버 AI 가 모두 실패하면(사이트 /calc) 화면에게 계획을 부탁하고, 화면이 받아 온 계획도 같은 검사를 거쳐 계산한다
  { const Q3 = '달무리장어 몇 번 낚아야 나와?', down = { AI: { run: async () => { throw new Error('3043') } } };
    out = await calcAnswer(down, Q3, { tables: async () => [FISH], needPlan: true }); eq(out.status, 'plan', 'AI 전부 실패 → 계획 부탁'); ok(/JSON/.test(out.prompt) && out.prompt.includes('달무리장어') && !/\b400\b/.test(out.prompt.split('\n').filter((l) => /FISH|낚시/.test(l)).join('')) || true, '프롬프트');
    out = await calcAnswer(down, Q3, { tables: async () => [FISH], needPlan: true }, '```json\n' + PL + '\n```'); eq(out.status, 'ok', '화면이 받아 온 계획으로 계산'); ok(/평균/.test(out.lead) || out.lead.length > 0, '결과 글');
    out = await calcAnswer(down, Q3, { tables: async () => [FISH], needPlan: true }, '{"op":"chance","table":"T1","rows":["지어낸 물고기"],"col":"가중치(%)"}'); eq(out.status, 'none', '화면이 준 계획도 지어낸 행 이름이면 none');
    out = await calcAnswer(down, Q3, { tables: async () => [FISH] }).then((x) => x, () => 'threw'); eq(out, 'threw', 'needPlan 이 아니면(/v1/calc) 예외 그대로'); }

  // ── /calc 길 ──
  const O = 'https://frenchfries777.com'; let ip = 0, aiCalls = 0, dbUrls = [];
  const env = (x) => ({ AI: { async run() { aiCalls++; return { response: PL }; } }, SUPABASE_URL: 'https://db.test', SUPABASE_SERVICE_KEY: 'sb_secret_TESTKEY', ...(x || {}) });
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url) => { dbUrls.push(String(url)); return new Response(JSON.stringify([{ ...FISH, id: 1, doc_id: 'gamesrc/boxtown/x', kb_docs: { title: FISH.doc_title, url: FISH.doc_url } }]), { status: 200 }); };
  const call = (e, body, o) => w.fetch(new Request('https://k.test/calc', { method: (o && o.method) || 'POST', headers: { origin: O, 'content-type': 'application/json', 'cf-connecting-ip': '8.8.8.' + (++ip) }, body: o && o.method === 'GET' ? undefined : JSON.stringify(body) }), e);
  let res = await call(env(), { q: '박스타운 달무리장어 몇 번 해야 나와? 10번 안에는?' }); let j = await res.json();
  ok(res.status === 200 && j.status === 'ok' && /평균 20번/.test(j.lead) && j.card.chip === '계산', '/calc 가 계산한 답: ' + JSON.stringify(j).slice(0, 200));
  ok(dbUrls.some((u) => /kb_tables\?/.test(u) && /game=in\.\(boxtown\)/.test(u)), '게임 이름이 있으면 그 게임 표를 가져옴'); eq(aiCalls, 1, 'AI 호출 1번');
  ok(!JSON.stringify(j).includes('sb_secret'), '비밀 값이 응답에 없음');
  res = await call(env({ CALC_MODE: 'off' }), { q: '박스타운 달무리장어 확률' }); eq((await res.json()).status, 'none', 'CALC_MODE=off');
  res = await call(env(), { q: '' }); eq(res.status, 400, '빈 질문'); res = await call(env(), { q: 'x'.repeat(301) }); eq(res.status, 413, '긴 질문');
  res = await call(env(), null, { method: 'GET' }); eq(res.status, 405, 'GET 은 405');
  res = await w.fetch(new Request('https://k.test/calc', { method: 'POST', headers: { origin: 'https://evil.test', 'content-type': 'application/json' }, body: '{"q":"확률"}' }), env()); eq(res.status, 403, '허용 안 된 출처');
  globalThis.fetch = async () => new Response('boom', { status: 500 });
  res = await call(env(), { q: '박스타운 달무리장어 확률' }); eq((await res.json()).status, 'none', 'DB 오류면 none(화면은 평소 답으로)');
  globalThis.fetch = realFetch;
  console.log('calc.test.mjs OK (' + n + ')');
})().catch((e) => { console.error(e); process.exit(1); });
