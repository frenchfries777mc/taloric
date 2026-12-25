'use strict';
// 실행: node test/analyze-then.test.js   (바깥에 접속하지 않는다) 서비스 글 분석: 하이쿠는 분석 메모, 최종 답은 고른 모델
const assert = require('assert');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; }, eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
require('../js/ops.js'); const Ops = globalThis.TaloricOps;
(async () => {
  const realAi = Ops.ai, seen = [];
  Ops.ai = async (p) => { seen.push(['haiku', p]); return '메모: 핵심 둘'; };
  // 고른 모델이 없으면(시험·구버전) 메모가 그대로 답
  eq(await Ops.analyzeThen('분석 글', '분석해 줘'), '메모: 핵심 둘', '고른 모델 없음');
  // 고른 모델이 있으면 메모를 받아 최종 답을 쓴다
  globalThis.TaloricAgent = { answerFrom: async (q, notes) => { seen.push(['metis', q, notes]); return ' 탈로릭이 쓴 답 '; } };
  eq(await Ops.analyzeThen('분석 글', '분석해 줘'), '탈로릭이 쓴 답', '최종 답은 고른 모델');
  eq(seen[seen.length - 1], ['metis', '분석해 줘', '메모: 핵심 둘'], '메모와 사용자 말을 넘긴다');
  // 고른 모델 실패 → 하이쿠 글을 몰래 내지 않고 빈 글(호출한 쪽이 실패 문구)
  globalThis.TaloricAgent = { answerFrom: async () => { throw new Error('fail'); } };
  eq(await Ops.analyzeThen('분석 글', 'x'), '', '고른 모델 실패는 빈 글');
  // 멈춤은 그대로 던진다
  globalThis.TaloricAgent = { answerFrom: async () => { const e = new Error('stop'); e.code = 'stop'; throw e; } };
  let thrown = false; try { await Ops.analyzeThen('분석 글', 'x'); } catch (e) { thrown = true; } ok(thrown, '멈춤은 던진다');
  // 하이쿠가 빈 글이면 고른 모델을 부르지 않는다
  globalThis.TaloricAgent = { answerFrom: async () => { throw new Error('부르면 안 됨'); } };
  Ops.ai = async () => '  ';
  eq(await Ops.analyzeThen('분석 글', 'x'), '', '빈 메모');
  // askAbout 도 같은 길
  Ops.ai = async () => '메모'; globalThis.TaloricAgent = { answerFrom: async (q, m) => '최종:' + m };
  eq((await Ops.askAbout('라벨', '자료', '요청', undefined, null)).lead, '최종:메모', 'askAbout');
  Ops.ai = realAi; delete globalThis.TaloricAgent;
  console.log('ok ' + n);
})().catch((e) => { console.error(e); process.exit(1); });
