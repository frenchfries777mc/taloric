'use strict';
// 실행: node test/discord.test.js   (바깥에 접속하지 않는다) Discord 말 알아보기(js/discord.js)
const assert = require('assert');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; }, eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
require('../js/ops.js'); const D = require('../js/discord.js'), Ops = globalThis.TaloricOps;
const c = (q) => D.rule(q);   // AI 가 안 될 때의 옛 규칙
eq(c('디스코드에 「오늘 8시에 모여요」 보내 줘'), { kind: 'text', text: '오늘 8시에 모여요' }, '글 보내기');
eq(c('discord 로 보내 줘\n```\n# 공지\n- 8시\n```'), { kind: 'text', text: '# 공지\n- 8시' }, '코드 블록');
eq(c('이 링크 디스코드로 보내 줘 https://taloric.frenchfries777.com/#/s/' + 'a'.repeat(22)), { kind: 'text', text: 'https://taloric.frenchfries777.com/#/s/' + 'a'.repeat(22) }, '대화 공유 링크');
eq(c('디스코드로 방금 답 보내 줘'), { kind: 'last' }, '방금 AI 답');
eq(c('디스코드로 보내 줘'), { kind: 'text', text: '' }, '내용이 없으면 비워서 되묻는다');
['디스코드가 뭐야', '디스코드 웹훅 만드는 방법', '디스코드 어떻게 써', '디스코드 가격', '오늘 날씨', '방금 답 보내 줘'].forEach((q) => ok(c(q) === null, '무시: ' + q));
ok(Ops.classify('디스코드로 방금 답 보내 줘').svc === 'discord', 'ops 에 서비스로 등록돼 있다');
console.log('discord.test: ' + n + ' ok');
