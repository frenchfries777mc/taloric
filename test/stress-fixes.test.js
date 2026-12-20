'use strict';
// 실행: node test/stress-fixes.test.js   (바깥에 접속하지 않는다) 채팅 스트레스 시험(tools/stress)에서 찾은 문제의 고침을 본다.
const assert = require('assert');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; }, eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
global.window = globalThis; globalThis.TALORIC_CONFIG = { knowledgeUrl: 'https://k.test' };
require('../js/ops.js'); require('../js/spotify.js'); const K = require('../js/knowledge.js'), Ops = globalThis.TaloricOps;
(async () => {
  // 1) 로그인 전에 "스포티파이 요금제 알려줘" 같은 평범한 질문이 "먼저 로그인해 주세요"로 새지 않는다
  // 토큰이 없으면(로그인 전) Ops.post 가 login 오류를 던진다
  Ops.ai = async () => '{"intent":"none"}';
  eq(await Ops.answer('스포티파이 요금제 알려줘', undefined, []), null, '로그인 전: 서비스 AI 판정이 none 이면 평소 채팅으로');
  Ops.ai = async () => '{"intent":"now"}';
  eq((await Ops.answer('스포티파이 지금 듣는 곡', undefined, [])).lead, Ops.LINE.login, '로그인 전: 정말 그 서비스에 시키는 말이면 로그인 안내');
  // 2) 판정 글 읽기와 이어 묻는 말 검색어
  eq(K.judgeParse('{"need":"yes","follow":true,"q":"마인크래프트 네더 포털 재료"}'), { yes: true, follow: true, q: '마인크래프트 네더 포털 재료' }, 'JSON 판정');
  eq(K.judgeParse('{"need":"no","follow":false,"q":""}').yes, false, 'need no');
  eq(K.judgeParse('no').yes, false, '예전 한 단어 답도 읽는다');
  eq(K.judgeParse('{"need":"yes","follow":true,"q":""}').follow, false, '검색어가 비면 이어 묻는 말로 보지 않는다');
  eq(K.judgeParse('깨진').yes, true, '깨지면 찾는다');
  const jp = K.judgePrompt('재료 몇 개 필요해?', ['사용자: 마크 네더 포털 만드는 법', 'AI: 흑요석으로 만들어요']);
  ok(jp.includes('follow') && jp.includes('마크 네더 포털') && jp.includes('말: 재료 몇 개 필요해?') && K.judgePrompt('안녕').indexOf('follow') < 0, '앞 대화가 있을 때만 이어 묻는 말 판정을 붙인다');
  ok(K.judgePrompt('안녕').includes('단위 변환'), '단위 변환·간단한 계산은 자료 검색이 필요 없는 말');
  ok(K.judgePrompt('프로젝트의 기능 말해줘', [], true).includes('안에서 말하는 중이다') && !K.judgePrompt('프로젝트의 기능 말해줘', []).includes('안에서 말하는 중이다'), '프로젝트 안 대화에서만: 프로젝트 기능을 묻는 말은 Taloric 자신(self)을 묻는 말');
  const qs = [];
  globalThis.fetch = async (url, init) => { const b = JSON.parse(init.body); qs.push(b.q); return new Response(JSON.stringify({ results: [{ title: 't', text: 'x', url: 'https://frenchfries777.com/a', score: 0.9 }], top: 0.9, min: 0.8 }), { status: 200 }); };
  K._judge((q, prev) => ({ yes: true, follow: true, q: '마크 네더 포털 재료' }));
  let r = await K.lookup('재료 몇 개 필요해?', undefined, undefined, { judge: true, prev: ['사용자: 마크 네더 포털 만드는 법'] });
  ok(r.follow === true && qs[qs.length - 1] === '마크 네더 포털 재료', '이어 묻는 말은 AI 가 고쳐 쓴 검색어로 다시 찾고 follow 로 알린다: ' + qs);
  qs.length = 0;
  K._judge(() => ({ yes: true, follow: false, q: '' }));
  r = await K.lookup('마크 다이아 어디서 나와', undefined, undefined, { judge: true, prev: ['사용자: 안녕'] });
  ok(!r.follow && qs.length === 1, '새 질문이면 다시 찾지 않는다');
  K._judge(null);
  // 3) 라마가 답에 베낀 출처 블록 지우기
  eq(K.stripSources('목성입니다.\n\nhttps://ko.wikibooks.org/wiki/a\nhttps://ko.wikipedia.org/wiki/b'), '목성입니다.', '답 끝에 덩그러니 남은 주소 줄');
  eq(K.stripSources('공식 사이트:\nhttps://a.com'), '공식 사이트:\nhttps://a.com', '콜론으로 안내한 주소는 둔다');
  eq(K.stripSources('어이없다가 맞아요.\n[자료] (1) facts 위키 › 자료 — https://frenchfries777.com/ai/'), '어이없다가 맞아요.', '[자료] 머리를 베낀 줄');
  eq(K.stripSources('삼국시대는 셋이에요.\n(1) wikipedia 위키 › 삼국 시대 › 배경 — https://ko.wikipedia.org/wiki/x\n(2) wikipedia 위키 › y — https://z'), '삼국시대는 셋이에요.', '(n) 위키 › 줄');
  eq(K.stripSources('삼국시대는 셋이에요. (1) wikipedia 위키 › 삼국 시대 — https://ko.wikipedia.org/wiki/x'), '삼국시대는 셋이에요.', '같은 줄에 붙은 것');
  console.log('stress-fixes.test: ' + n + ' ok');
})().catch((e) => { console.error(e); process.exit(1); });
