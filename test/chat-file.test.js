'use strict';
// 실행: node test/chat-file.test.js   (파일 만들기 모드: 서버 라마 글틀과 답 길이 한도)
const assert = require('assert');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
(async () => {
  const W = await import('../worker/knowledge/worker.js');
  const docs = [{ title: '파일 만들기 안내', text: '<taloric-file name="이름.확장자"> … </taloric-file>', long: 1 }];
  const plain = W.chatPrompt('계산기 코드 짜줘', docs, [], undefined, false), file = W.chatPrompt('계산기 코드 짜줘', docs, [], undefined, true);
  ok(/HTML 태그나 마크업은 쓰지 마/.test(plain.prompt), '평소에는 마크업 금지 줄이 그대로');
  ok(!/HTML 태그나 마크업은 쓰지 마/.test(file.prompt) && /파일 만들기 안내/.test(file.prompt), '파일 모드는 그 줄을 파일 안내 줄로 바꿈');
  ok(!/없는 숫자는 만들거나/.test(file.prompt) && /필요한 숫자를 써도 돼/.test(file.prompt), '코드 안 숫자 금지 줄도 바꿈');
  ok(plain.prompt === W.chatPrompt('계산기 코드 짜줘', docs, [], undefined).prompt, 'file 을 안 주면 예전과 글자 하나 다르지 않다');
  ok(W.fileSystem(W.TRAIN_SYSTEM).split('\n').length === W.TRAIN_SYSTEM.split('\n').length, '줄 수는 그대로');
  console.log('chat-file ok:', n);
})().catch((e) => { console.error(e); process.exit(1); });
