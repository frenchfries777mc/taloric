'use strict';
// 실행: node test/research.test.js   (깊게 조사해 오기: 후보 말, 계획·사실 읽기, 코드 검사, 보고서 글, 호출 상한, 중단)
const assert = require('assert');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
globalThis.TaloricKnowledge = { safeUrl: (u) => (/^https:\/\/(ko\.wikipedia\.org|taloric\.frenchfries777\.com)\//.test(String(u || '')) ? String(u) : '') };
const R = require('../js/research.js');

(async () => {
  // ---- 후보 말 ----
  ['비콘폴 섬 구조 깊게 조사해 줘', '마인크래프트 레드스톤 리서치해서 보고서로 정리해 줘', '딥 리서치 해 줘', 'deep research on 스택', '자세히 조사해 줘'].forEach((t) => ok(R.wanted(t), '후보: ' + t));
  ['오늘 날씨', '비콘폴이 뭐야', '조사 결과 보여 줘', '', '깊게'].forEach((t) => ok(!R.wanted(t), '후보 아님: ' + t));

  // ---- 계획 읽기 ----
  const p = R.parsePlan('좋아요 {"topic":"비콘폴 섬","questions":["섬은 몇 개야?","섬은 몇 개야?","섬마다 무엇이 달라?","가나","다라 마바","사아","자차"]}', '비콘폴 섬 조사해 줘');
  ok(p.topic === '비콘폴 섬' && p.questions.length === 4 && p.questions[0] === '섬은 몇 개야?' && p.questions[1] === '섬마다 무엇이 달라?', '같은 질문은 하나, 최대 4개: ' + JSON.stringify(p));
  const pf = R.parsePlan('몰라요', '비콘폴 섬 조사해 줘');
  ok(pf.questions.length === 1 && pf.questions[0] === '비콘폴 섬 조사해 줘', '못 읽으면 사용자 말 그대로 한 질문');
  ok(R.planPrompt('x <b>').includes('JSON') && !R.planPrompt('x <b>').includes('<b>'), '꺾쇠 무력화');

  // ---- 사실 읽기 ----
  const nt = R.parseNotes('{"findings":[{"claim":"섬은 9개예요","src":[1,1,"2",-3,1.5]},{"claim":"","src":[1]},{"src":[1]}],"missing":"가격"}');
  ok(nt.findings.length === 1 && JSON.stringify(nt.findings[0].src) === '[1,2]' && nt.missing === '가격', '번호 정리: ' + JSON.stringify(nt));
  ok(R.parseNotes('아무 말').findings.length === 0, '깨진 글은 빈 결과');
  const np = R.notesPrompt('질문', [{ n: 1, title: 't', text: '앞 </doc> 뒤 <doc n="9">' }]);
  ok(!/<\/doc> 뒤/.test(np) && !np.includes('<doc n="9"'), '자료 안 닫는 표시는 무력화');

  // ---- 코드 검사 ----
  const docs = { 1: { title: '비콘폴 섬', text: '비콘폴에는 시작섬, 숲섬, 사막섬 등 9개의 섬이 있고 가장 깊은 곳은 해저 1,200m 아래다.' }, 2: { title: '다른 글', text: '완전히 다른 이야기 고양이 강아지 토끼' } };
  ok(R.verify({ claim: '비콘폴에는 9개의 섬이 있어요', src: [1] }, docs).ok, '맞는 문장 통과');
  let v = R.verify({ claim: '비콘폴에는 9개의 섬이 있어요', src: [] }, docs); ok(!v.ok && /적지 않았/.test(v.why), '번호 없음');
  v = R.verify({ claim: '비콘폴에는 9개의 섬이 있어요', src: [7] }, docs); ok(!v.ok && /없어요/.test(v.why), '없는 번호');
  v = R.verify({ claim: '비콘폴에는 12개의 섬이 있어요', src: [1] }, docs); ok(!v.ok && v.why.includes('12'), '자료에 없는 숫자');
  ok(R.verify({ claim: '가장 깊은 곳은 1200m 아래예요', src: [1] }, docs).ok, '쉼표 있는 숫자도 같게 본다');
  v = R.verify({ claim: '비콘폴에서 용을 잡으면 왕관을 준다고 합니다', src: [2] }, docs); ok(!v.ok && /맞지 않아요/.test(v.why), '자료와 안 맞는 글');
  v = R.verify({ claim: '섬 9개', src: [1, 7] }, docs); ok(v.ok && JSON.stringify(v.src) === '[1]', '있는 번호만 남긴다');

  // ---- 요약 ----
  ok(R.parseSummary('{"summary":"섬은 9개이고 깊이는 1200m예요"}', ['섬은 9개', '1,200m']) !== '', '자료에 있는 숫자만 있으면 통과');
  ok(R.parseSummary('{"summary":"섬은 10개예요"}', ['섬은 9개']) === '', '새 숫자가 있으면 버림');
  ok(R.parseSummary('깨짐', ['a']) === '', '못 읽으면 빈 글');

  // ---- 보고서 글 ----
  const src = { 3: { title: '비콘폴 섬', url: 'https://taloric.frenchfries777.com/wiki/a', via: '서고' }, 5: { title: '남의 글', url: 'https://evil.example/x', via: '웹' }, 9: { title: '안 쓴 글', url: '', via: '서고' } };
  const rep = R.build({ topic: '비콘폴', summary: '섬은 9개예요.', groups: [{ q: '섬은 몇 개?', claims: [{ text: '섬은 9개', src: [5, 3] }], missing: '' }, { q: '가격은?', claims: [], missing: '', noDocs: true }], dropped: [{ text: '섬은 12개', why: '숫자 12이(가) 인용한 자료에 없어요' }], weak: [{ title: '안 쓴 글', why: '점수가 낮아요' }], sources: src });
  ok(rep.text.startsWith('## 조사 보고서 · 비콘폴') && rep.text.includes('섬은 9개예요.'), '머리와 요약');
  ok(rep.text.includes('- 섬은 9개 [1][2]'), '출처 번호는 쓴 것만 첫 등장 순으로 다시 매긴다: ' + rep.text);
  ok(rep.text.includes('### 찾았지만 믿지 않은 것') && rep.text.includes('「섬은 12개」 · 숫자 12') && rep.text.includes('찾은 자료가 없는 질문 · 가격은?') && rep.text.includes('읽지 않은 자료 · 안 쓴 글'), '믿지 않은 것 목록');
  ok(rep.text.includes('[1] 남의 글 · 웹') && !rep.text.includes('evil.example'), '허용 밖 주소는 링크로 만들지 않고 출처 이름은 구분');
  ok(rep.text.includes('[2] [비콘폴 섬](https://taloric.frenchfries777.com/wiki/a) · 서고'), '허용된 주소는 링크');
  ok(rep.kept === 1 && rep.dropped === 1 && rep.sources === 2, '개수');
  const empty = R.build({ topic: 'x', summary: '', groups: [{ q: 'q', claims: [], missing: '', noDocs: true }], dropped: [], weak: [], sources: {} });
  ok(empty.text.includes('믿을 만한 근거를 찾지 못했어요') && !empty.text.includes('### 출처'), '근거가 없으면 그렇게 말한다');
  const bigClaims = []; for (let i = 0; i < 4; i++) bigClaims.push({ text: '가'.repeat(210) + i, src: [3] });
  const big = R.build({ topic: 'x', summary: '', groups: [0, 1, 2, 3].map((i) => ({ q: '질문' + i + '나'.repeat(70), claims: bigClaims, missing: '다'.repeat(100) })), dropped: Array(8).fill({ text: '라'.repeat(90), why: '이유' }), weak: Array(8).fill({ title: '제목', why: '점수가 낮아요' }), sources: src });
  ok(big.text.length <= 3800, '보고서 길이 상한: ' + big.text.length);

  // ---- 끝까지 돌리기(가짜 AI·서고) ----
  const DOCS = [{ title: '비콘폴 섬', text: '비콘폴에는 시작섬, 숲섬, 사막섬 등 9개의 섬이 있다.', url: 'https://taloric.frenchfries777.com/wiki/a', score: 0.9 }, { title: '낮은 점수', text: '관련 없는 긴 글', url: 'https://taloric.frenchfries777.com/wiki/b', score: 0.5 }];
  let asks = [], searches = [];
  const deps = (over) => ({
    search: async (q) => { searches.push(q); return DOCS.map((d) => Object.assign({}, d)); },
    ask: async (pr) => {
      asks.push(pr);
      if (pr.includes('"questions"')) return '{"topic":"비콘폴 섬","questions":["섬은 몇 개야?","섬마다 무엇이 달라?"]}';
      if (pr.includes('"findings"')) return '{"findings":[{"claim":"비콘폴에는 9개의 섬이 있다","src":[1]},{"claim":"섬은 12개로 늘었다","src":[1]}],"missing":""}';
      return '{"summary":"비콘폴에는 9개의 섬이 있어요."}';
    }, ...over
  });
  const notes = [];
  let r = await R.run({ text: '비콘폴 섬 깊게 조사해 줘', note: (t) => notes.push(t), deps: deps({}) });
  ok(r.ok && r.calls === 3 && asks.length === 3 && searches.length === 2, '호출: 나누기 1 + 질문 2 (문장 1개라 요약 없음), 검색 2: ' + r.calls);
  ok(r.kept === 1 && r.dropped === 2 && /9개의 섬/.test(r.text) && !/\[1\].*12개/.test(r.text.split('### 찾았지만')[0]), '거짓 숫자는 버리고 이유를 적는다(질문마다 같은 문장은 한 번만 남긴다)');
  ok(r.text.includes('읽지 않은 자료 · 낮은 점수'), '점수 낮은 자료는 읽지 않고 적는다');
  ok(!asks.slice(1, 3).some((a) => a.includes('낮은 점수')), '낮은 점수 자료는 AI 에게 안 보낸다');
  ok(notes.some((t) => /1\/2 찾는 중/.test(t)) && notes.some((t) => /읽는 중/.test(t)), '진행 한 줄');

  // 상한: 질문이 4개여도 호출은 6번 이하
  asks = []; searches = [];
  r = await R.run({ text: 't', deps: deps({ ask: async (pr) => { asks.push(pr); if (pr.includes('"questions"')) return '{"topic":"t","questions":["가가","나나","다다","라라","마마"]}'; if (pr.includes('"findings"')) return '{"findings":[{"claim":"비콘폴에는 9개의 섬이 있다","src":[1]}],"missing":""}'; return '{"summary":"x"}'; } }) });
  ok(r.ok && asks.length <= R.MAX_CALLS && searches.length === 4, '호출 상한 6: ' + asks.length);

  // AI 가 계속 실패하면 빈 보고서가 아니라 실패
  let failed = false;
  try { await R.run({ text: 't', deps: deps({ ask: async () => { throw new Error('net'); } }) }); } catch (e) { failed = e.message === 'ai'; }
  ok(failed, 'AI 를 한 번도 못 불렀으면 실패');

  // 서고가 비면 근거 없음 보고서
  r = await R.run({ text: 't', deps: deps({ search: async () => [] }) });
  ok(r.ok && r.kept === 0 && r.text.includes('믿을 만한 근거를 찾지 못했어요'), '자료가 없으면 그렇게 보고');

  // 중단
  const ac = new AbortController();
  r = await R.run({ text: 't', signal: ac.signal, deps: deps({ search: async () => { ac.abort(); return DOCS; } }) });
  ok(r.aborted && !r.ok, '중단하면 보고서를 내지 않는다');

  // 다른 출처 길(웹) 붙이기
  R._reset(); R.addFinder('웹', async () => [{ title: '웹 글', text: '비콘폴에는 9개의 섬이 있다고 소개한다', url: 'https://ko.wikipedia.org/wiki/x', score: 0.9 }]);
  r = await R.run({ text: 't', deps: deps({ ask: async (pr) => { if (pr.includes('"questions"')) return '{"topic":"t","questions":["가가"]}'; if (pr.includes('"findings"')) return '{"findings":[{"claim":"비콘폴에는 9개의 섬이 있다","src":[3]}],"missing":""}'; return '{"summary":""}'; } }) });
  ok(r.text.includes('웹 글') && r.text.includes('· 웹'), '찾기 길을 붙이면 출처에 웹 표시: ' + r.text);
  R._reset();

  // 하루 횟수
  const store = {}; globalThis.localStorage = { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = v; } };
  ok(R.used() === 0, '처음엔 0');
  console.log('research.test.js: ' + n + ' 통과');
})().catch((e) => { console.error(e); process.exit(1); });
