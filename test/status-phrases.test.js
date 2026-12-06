'use strict';
// 실행: node test/status-phrases.test.js  (답 기다리는 동안 보이는 재미있는 상태줄 문구: 문구 목록, 고르는 규칙, 1등 자료의 종류, 화면에 붙이는 동작)
const assert = require('assert');
globalThis.window = undefined;
const S = require('../js/status-phrases.js');
const K = require('../js/knowledge.js');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };

// 문구는 주인이 쓴 그대로
const WANT = {
  wiki: ['하나하나 찾아보는 중...', '많은 문서의 수에 불만을 가지는 중...', '검색하는 중...'],
  game: ['던전의 보스를 격파하는 중...', '죽고 리스폰하는 중...', '한 판만 하고 답변할 계획을 짜는 중...'],
  tool: ['재료 찾는 중...', '망치로 두들기는 중...', '훌륭한 대화수단을 찾는 중...'],
  edu: ['미적분 하는 중...', '21번 서술형 문제 답안 쓰는 중...', '기말고사 벼락치기 중...'],
  wikipedia: ['백과사전 읽는 중...', '100가지의 과일이 죽기 직전에 대해 생각하는 중...', '아인슈타인 따라하는 중...'],
  memory: ['메모리 파일 뒤지는 중...', '기억을 되살리는 중...', '흑역사 떠올리다 그만두는 중...'],
  slow: ['한숨 자는 중...', '늦잠 자는 중...', '귀차니즘에 시달리는 중...'],
  'korean-dictionary': ['꽓의 발음 이해하는 중...', '세종대왕을 찬양하는 중...', '가나다 배우는 중...'],
  code: ['명령어 실행 중...', 'console.log("명령어 실행 중...")', '함수 구성 중...'],
  minecraft: ['엔드 업데이트 기다리는 중...', '물 낙법 시도하는 중...', '엔더 드래곤 잡는 중...'],
  site: ['사이트 들어가보는 중...', '사이트 검색 중...'],
  random: ['아재개그 생각하다 웃는 중...', '심리역사학적으로 인류의 미래를 예측하는 중...', '오늘 점심 생각하는 중...']
};
ok(JSON.stringify(S.PHRASES) === JSON.stringify(WANT), '문구가 주인이 쓴 글과 같다(12개 종류)');

// 1등 자료의 종류
const R = (o) => Object.assign({ title: 't', url: 'https://frenchfries777.com/wiki/#a', category: '위키', id: 'wiki/a', score: 0.9 }, o);
const cat = (rs) => S.categoryOf(rs, K.kindOf);
ok(cat([]) === 'wiki' && cat(null) === 'wiki' && cat([null, 5]) === 'wiki', '결과가 없으면 위키');
ok(cat([R()]) === 'wiki', '일반 사이트 글은 위키');
ok(cat([R({ category: '게임', id: 'game/x' })]) === 'game', '게임 소개');
ok(cat([R({ id: 'wiki/stickseum/start' })]) === 'game', '게임 위키 글');
ok(cat([R({ category: '사이트 안내', url: 'https://frenchfries777.com/tools/a/' })]) === 'tool', '도구 소개');
ok(cat([R({ url: 'https://ko.wikipedia.org/wiki/물', category: 'wikipedia' })]) === 'wikipedia', '위키백과');
ok(cat([R({ url: 'https://edu.frenchfries777.com/quiz/', id: 'edu/quiz' })]) === 'edu' && cat([R({ category: '교육' })]) === 'edu', '교육 게임');
ok(cat([R({ category: '표준국어대사전' })]) === 'korean-dictionary' && cat([R({ id: 'urimalsaem/123' })]) === 'korean-dictionary' && cat([R({ url: 'https://stdict.korean.go.kr/x' })]) === 'korean-dictionary', '국립국어원');
ok(cat([R({ url: 'https://evil.example/?korean.go.kr' })]) === 'wiki', '주소 가운데 들어간 글자는 속지 않는다');
ok(cat([R({ category: '게임', id: 'game/x', score: 0.8 }), R({ url: 'https://ko.wikipedia.org/wiki/a', score: 0.95 })]) === 'wikipedia', '점수가 가장 높은 결과를 본다');
ok(cat([R({ category: '게임', id: 'game/x', score: undefined }), R({ url: 'https://ko.wikipedia.org/wiki/a', score: undefined })]) === 'game', '점수가 없으면 첫 결과');

ok(cat([R({ category: 'code', id: 'code/own/python/a' })]) === 'code' && cat([R({ category: 'code', id: 'code/mdn/x', url: 'https://developer.mozilla.org/ko/docs/a' })]) === 'code', '코딩 자료');
ok(cat([R({ category: 'facts', id: 'facts/games-minecraft-2/마인크래프트-광석' })]) === 'minecraft' && cat([R({ category: 'facts', id: 'facts/games-minecraft/a' })]) === 'minecraft', '마인크래프트 자료는 글 번호로');
ok(cat([R({ category: 'facts', id: 'facts/youtube/a' })]) === 'wiki', '다른 facts 는 그대로 위키');
ok(cat([R({ category: 'site', id: 'site/community', url: 'https://frenchfries777.com/community/' })]) === 'site' && cat([R({ category: 'site', id: 'tools/claude-key/guide' })]) === 'site', '사이트 소개');

// 고르는 규칙 (가짜 난수)
const seq = (...v) => { let i = 0; return () => v[i++ % v.length]; };
{
  const st = S.create({ rand: seq(0.99) });   // 난수가 늘 크면 '랜덤' 끼어들기 없음, 맨 끝 문구 선택
  ok(S.PHRASES.wiki.includes(st.next(0)), '처음엔 위키 문구');
}
{
  // 반복 없음: 난수가 어떻게 나와도 바로 이어서 같은 문구가 나오지 않고, 한 바퀴를 돌 때까지 겹치지 않는다
  for (const r of [0, 0.5, 0.99, 0.3]) {
    const st = S.create({ category: 'game', rand: seq(r, 0.9) });
    const got = [];
    for (let i = 0; i < 12; i++) got.push(st.next(i * 100));
    ok(got.every((p, i) => i === 0 || p !== got[i - 1]), '같은 문구가 이어 나오지 않음: ' + got.join('|'));
  }
  const st = S.create({ category: 'game', rand: seq(0.1, 0.9, 0.5) });
  const a = st.next(0), b = st.next(100);
  ok(S.PHRASES.game.includes(a) && S.PHRASES.game.includes(b) && a !== b, '종류가 바뀐 뒤에도 그 종류의 문구');
}
{
  // 종류 바꾸기: 다음에 고르는 문구부터 바뀐다. 모르는 종류는 무시
  const st = S.create({ rand: seq(0.99) });
  st.next(0); st.setCategory('tool');
  ok(S.PHRASES.tool.includes(st.next(2700)), '검색 결과가 오면 그 종류로');
  st.setCategory('nope'); st.setCategory('slow'); st.setCategory('random');
  ok(st.category === 'tool', 'slow/random/모르는 이름으로는 바뀌지 않음');
}
{
  // 오래 걸리면 slow
  const st = S.create({ category: 'game', rand: seq(0.99) });
  ok(S.PHRASES.game.includes(st.next(0)), '처음엔 종류 문구');
  ok(S.SLOW_MS >= 5000 && S.SLOW_MS <= 6000, '5~6초 사이에 바뀜');
  ok(S.PHRASES.game.includes(st.next(S.SLOW_MS - 1)), '5.5초 전에는 종류 문구');
  const s1 = st.next(S.SLOW_MS), s2 = st.next(S.SLOW_MS + 2800), s3 = st.next(S.SLOW_MS + 5600);
  ok([s1, s2, s3].every((p) => S.PHRASES.slow.includes(p)) && s1 !== s2 && s2 !== s3, '그 뒤로는 오래 걸릴 때 문구만, 이어서 같은 것 없음');
}
{
  // 랜덤: 첫 문구에는 끼지 않고, 확률(15%) 안이면 끼어든다
  const st = S.create({ rand: seq(0.0, 0.0, 0.0) });
  ok(S.PHRASES.wiki.includes(st.next(0)), '첫 문구에는 랜덤이 끼지 않음');
  ok(S.PHRASES.random.includes(st.next(2700)), '확률 안이면 랜덤 문구');
  const never = S.create({ rand: seq(S.RANDOM_P) });   // 딱 확률 값이면 끼지 않음
  never.next(0); ok(S.PHRASES.wiki.includes(never.next(2700)), '확률 밖이면 종류 문구');
  ok(S.RANDOM_P > 0 && S.RANDOM_P <= 0.25, '랜덤은 가끔만');
}
{
  // 기억: 첫 문구 다음에 기억 문구가 번갈아, 끄면 사라짐
  const st = S.create({ memory: true, rand: seq(0.99) });
  const a = st.next(0), b = st.next(2700), c = st.next(5400 - 1000), d = st.next(4500);
  ok(S.PHRASES.wiki.includes(a) && S.PHRASES.memory.includes(b) && S.PHRASES.wiki.includes(c) && S.PHRASES.memory.includes(d), '위키 → 기억 → 위키 → 기억');
  st.setMemory(false);
  ok(!S.PHRASES.memory.includes(st.next(4800)) && !S.PHRASES.memory.includes(st.next(4900)), '기억을 안 읽었으면 기억 문구 없음');
}
{
  // 간격: 2.5~3초
  const lo = S.create({ rand: seq(0) }).delay(), hi = S.create({ rand: seq(0.999999) }).delay();
  ok(lo === 2500 && hi === 3000, '간격 2.5~3초: ' + lo + ',' + hi);
}

// 화면에 붙이기 (가짜 말풍선과 가짜 시계)
function fake() {
  const host = { cl: new Set(['typing']), classList: { contains(c) { return host.cl.has(c); } } };
  const b = { a: {}, parentNode: host, isConnected: true, setAttribute(k, v) { this.a[k] = v; }, removeAttribute(k) { delete this.a[k]; } };
  let t = 0, pending = null, id = 0, cleared = 0;
  const env = { now: () => t, setTimeout: (f, ms) => { pending = { f, ms }; return ++id; }, clearTimeout: () => { pending = null; cleared++; } };
  const advance = (ms) => { t += ms; const p = pending; pending = null; p.f(); };
  return { host, b, env, advance, pending: () => pending, cleared: () => cleared };
}
{
  const x = fake(), seen = [];
  const h = S.attach(x.b, Object.assign({ category: 'tool', rand: seq(0.99) }, x.env));
  ok(x.b.a['aria-label'] === S.STABLE_LABEL && x.b.a.role === 'status', '안내는 바뀌지 않는 한 줄(aria-label)');
  ok(S.PHRASES.tool.includes(x.b.a['data-label']), '붙이자마자 첫 문구');
  seen.push(x.b.a['data-label']);
  ok(x.pending() && x.pending().ms >= 2500 && x.pending().ms <= 3000, '다음 바꿈은 2.5~3초 뒤');
  x.advance(2800); seen.push(x.b.a['data-label']);
  ok(x.b.a['data-label'] !== seen[0], '돌면 다른 문구');
  ok(x.b.a['aria-label'] === S.STABLE_LABEL, '돌아도 aria-label 은 그대로');
  h.setCategory('game');   // (이미 2.8초 흐른 뒤 검색 결과가 왔다)
  x.advance(2000);         // 4.8초: 아직 5.5초 전
  ok(S.PHRASES.game.includes(x.b.a['data-label']), '종류를 알리면 다음 문구부터 바뀜');
  x.advance(2000);         // 6.8초: 오래 걸림
  ok(S.PHRASES.slow.includes(x.b.a['data-label']), '오래 걸리면 slow 문구');
  h.stop();
  ok(!x.pending() && x.b.a['role'] === undefined && x.b.a['aria-label'] === undefined && x.b.a['data-label'] === undefined, 'stop: 타이머와 상태용 속성 정리');
  h.stop(); ok(true, 'stop 은 여러 번 불러도 됨');
}
{
  // 글이 오기 시작해 typing 이 없어지면 다음 차례에 스스로 멈춘다
  const x = fake();
  S.attach(x.b, Object.assign({ rand: seq(0.99) }, x.env));
  x.host.cl.delete('typing'); x.advance(2800);
  ok(!x.pending() && x.b.a['aria-label'] === undefined, 'typing 이 없어지면 멈춤');
  const y = fake();
  S.attach(y.b, Object.assign({ rand: seq(0.99) }, y.env));
  y.b.parentNode = null; y.advance(2800);
  ok(!y.pending(), '말풍선이 떼어지면 멈춤');
}
{
  // 모션 줄이기: 첫 문구에 고정, 타이머 없음
  const x = fake();
  S.attach(x.b, Object.assign({ reduce: true, rand: seq(0.99) }, x.env));
  ok(S.PHRASES.wiki.includes(x.b.a['data-label']) && !x.pending(), '모션 줄이기: 한 문구로 고정, 타이머 없음');
}

// 검색 결과 → 상태줄: lookup 이 돌려주는 값으로 종류를 고른다
(async () => {
  globalThis.TALORIC_CONFIG = { knowledgeUrl: 'https://k.test' };
  const real = globalThis.fetch;
  globalThis.fetch = async () => ({ ok: true, json: async () => ({ results: [R({ category: '게임', id: 'game/x', text: 'x' })], memories: [] }) });
  const f = await K.lookup('보스');
  ok(S.categoryOf(f.results, K.kindOf) === 'game' && f.memories === 0, 'lookup 이 results 와 memories 를 돌려준다');
  globalThis.fetch = async () => { throw new Error('x'); };
  const g = await K.lookup('보스');
  ok(g.results.length === 0 && g.memories === 0 && S.categoryOf(g.results, K.kindOf) === 'wiki', '검색 실패하면 위키 문구');
  globalThis.fetch = real;
  console.log('status-phrases: ' + n + ' ok');
})().catch((e) => { console.error(e); process.exit(1); });
