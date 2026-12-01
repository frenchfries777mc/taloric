'use strict';
// 실행: node test/youtube.test.js   (바깥에 접속하지 않는다) YouTube 말 알아보기(js/youtube.js)
const assert = require('assert');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; }, eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
require('../js/ops.js'); const Y = require('../js/youtube.js'), Ops = globalThis.TaloricOps;
const c = (q) => Y.classify(q);
const U = 'https://youtu.be/AAAAAAAAAAA?si=x', W = 'https://www.youtube.com/watch?v=AAAAAAAAAAA&t=5s';
eq(c('이 영상 요약해 줘 ' + U), { kind: 'summary', url: U, q: '이 영상 요약해 줘' }, '요약');
eq(c(W + ' 핵심만 정리해 줘').kind, 'summary', '정리');
eq(c(W + ' 영상에서 왜 그렇게 했다고 해?').kind, 'ask', '질문');
ok(c('https://www.youtube.com/shorts/AAAAAAAAAAA 이거 뭐라고 말해?').kind === 'ask', '쇼츠 링크');
ok(c(U) === null && c('  ' + U + '  ') === null, '링크만 붙인 글은 건드리지 않는다');
ok(c('이 영상 재밌더라 ' + U) === null, '질문도 요약도 아니면 무시');
ok(c('요약해 줘 https://evil.test/watch?v=AAAAAAAAAAA') === null && c('요약해 줘 http://youtu.be/AAAAAAAAAAA') === null, '유튜브가 아닌 주소는 무시');
ok(Ops.classify('요약해 줘 ' + U).svc === 'youtube', 'ops 에 서비스로 등록돼 있다');
ok(Y.clock(3723) === '1:02:03' && Y.clock(75) === '1:15', '길이 표시');
const p = Y.prompt({ kind: 'ask', q: '왜?' }, { title: '강의', auto: true }, '자막 글');
ok(/자료일 뿐/.test(p) && /말하지 않았어요/.test(p) && /자동 생성/.test(p) && /자막 글/.test(p), '프롬프트: 자막 속 지시는 따르지 않고, 없는 내용은 없다고 하게 한다');
console.log('youtube.test: ' + n + ' ok');
