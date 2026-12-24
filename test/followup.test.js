'use strict';
// 실행: node test/followup.test.js   (js/agent.js: 이어지는 말 알아보기와 답 첫머리 혼잣말 떼기. 브라우저 없이)
// 「내 노션 분석해줘」 다음 「그거 pdf로 만들어줘」에 「자료가 없는데 pdf로 만들어 달라는 질문이 왔네요.」라고 답했던 일을 막는다.
const fs = require('fs'), assert = require('assert'), path = require('path');
const s = fs.readFileSync(path.join(__dirname, '..', 'js', 'agent.js'), 'utf8');
const cut = (a, b) => { const i = s.indexOf(a), j = s.indexOf(b, i); assert.ok(i > 0 && j > i, '코드를 찾지 못함: ' + a); return s.slice(i, j); };
const T = new Function(cut('var META', '// 말투 섞임 점검') + cut('var BACKREF', '// 화면에 저장된 대화') + '; return { metaScrub: metaScrub, followUp: followUp, prevBot: prevBot, stripFiles: stripFiles };')();
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };

// 답 첫머리 혼잣말
ok(T.metaScrub('자료가 없는데 pdf로 만들어 달라는 질문이 왔네요.\n\n자료가 없기 때문에 만들 수 없어요.') === '자료가 없기 때문에 만들 수 없어요.', '「~ 질문이 왔네요」를 뗀다');
ok(T.metaScrub('사용자가 당근 가격을 물어보셨네요. 당근은 150골드예요.') === '당근은 150골드예요.', '「사용자가 ~ 물어보셨네요」를 뗀다');
ok(T.metaScrub('자료가 없는데 pdf로 만들어 달라는 질문이 왔') === '자료가 없는데 pdf로 만들어 달라는 질문이 왔', '흘러나오는 중 덜 쓴 글은 그대로(다 쓰면 뗀다)');
['당근은 심고 6시간 뒤에 수확해요.', '좋은 질문이네요! 답은 이래요.', '그 말은 틀렸어요.', '이 요청은 서버가 막았어요.', '질문이 왔네요.'].forEach((t) => ok(T.metaScrub(t) === t, '그대로: ' + t));
ok(T.metaScrub('답이에요. 질문이 왔네요.') === '답이에요. 질문이 왔네요.', '첫 문장만 본다');

// 이어지는 말
['그거 pdf로 만들어줘', '이거 표로 정리해 줘', '방금 답 더 짧게', '아까 말한 거 다시'].forEach((q) => ok(T.followUp(q), '이어지는 말: ' + q));
['오늘 날씨 알려줘', '당근케익 만드는 법', '그'.repeat(90)].forEach((q) => ok(!T.followUp(q), '새 말: ' + q.slice(0, 20)));
const list = [{ role: 'user', text: '내 노션 분석해줘' }, { role: 'bot', text: '분석이에요.\n\n<taloric-file name="a.md">\n본문\n</taloric-file>' }, { role: 'bot', text: '' }, { role: 'user', text: '그거 pdf로' }];
ok(T.prevBot(list) === list[1], '바로 앞의 글이 있는 답');
ok(T.prevBot([{ role: 'user', text: 'x' }]) === null, '앞 답이 없으면 null');
ok(T.stripFiles(list[1].text) === '분석이에요.', '파일 카드는 뺀 답 글');
console.log('followup: ' + n + ' 확인 통과');
