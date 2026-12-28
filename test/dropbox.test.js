'use strict';
// 실행: node test/dropbox.test.js   (바깥에 접속하지 않는다) Dropbox 말 알아보기(js/dropbox.js)
const assert = require('assert');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; }, eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
require('../js/ops.js'); const D = require('../js/dropbox.js'), Ops = globalThis.TaloricOps;
const c = (q) => D.classify(q);
ok(c('드롭박스에 README.text파일 넣어줘, 내용은 \'그냥 테스트 용\'') && c('upload a note named test.txt to Dropbox with the text hello') && c('내 드롭박스에 아무 텍스트 파일 하나 올려봐'), '말 모양과 상관없이 Dropbox 가 나오면 후보');
['오늘 날씨', '/메모 폴더 보여 줘', '노트에 올려 줘'].forEach((q) => ok(c(q) === null, '무시: ' + q));
ok(Ops.classify('드롭박스 폴더 보여 줘').svc === 'dropbox', 'ops 에 서비스로 등록돼 있다');

// 뜻·이름·내용은 하이쿠가 뽑는다(여기서는 가짜 하이쿠). 올리기는 계획(확인 카드)까지만 간다.
(async () => {
  const sent = []; let reply = '';
  Ops.ai = async (prompt) => { sent.push(prompt); return reply; };
  Ops.post = async (path, body) => (path === 'dropboxplan' ? { s: 200, j: { status: 'plan', plan_id: 'p1', hash: 'h', path: body.path, size: body.text.length, preview: body.text, more: false, empty: body.text.length === 0 } } : { s: 200, j: { path: body.path, items: [{ name: 'a.txt', folder: false, size: 3 }], more: false } });
  const run = (q, item, msgs) => D.flow(q, c(q), item === undefined ? {} : item, undefined, msgs);
  reply = '{"intent":"upload","path":"/README.text","text":"그냥 테스트 용"}';
  let r = await run('드롭박스에 README.text파일 넣어줘, 내용은 \'그냥 테스트 용\'');
  eq([r.card.type, r.card.path, r.card.preview], ['dbxplan', '/README.text', '그냥 테스트 용'], '이름·내용을 어떤 모양으로 줘도 확인 카드');
  reply = '{"intent":"upload","path":"/note.txt","text":"Taloric 시험 파일"}';
  r = await run('내 드롭박스에 아무 텍스트 파일 하나 올려봐');
  eq([r.card.type, r.card.path], ['dbxplan', '/note.txt'], '이름을 안 줘도 정해서 확인 카드');
  reply = '{"intent":"upload","path":"/test.txt","text":"hello"}';
  r = await run('upload a note named test.txt to Dropbox with the text hello');
  eq([r.card.path, r.card.preview], ['/test.txt', 'hello'], '영어');
  reply = '{"intent":"upload","path":"/a.md","text":"AI 가 바꾼 글"}';
  r = await run('드롭박스에 a.md 올려 줘\n```\n# 할 일\n- 빨래\n```');
  eq(r.card.preview, '# 할 일\n- 빨래', '코드 블록은 글자 그대로');
  ok(/\[내용\]/.test(sent[sent.length - 1]) && !/빨래/.test(sent[sent.length - 1]), '하이쿠에게는 가린 말만 간다');
  reply = '{"intent":"upload","path":"/a.txt","text":""}';
  r = await run('드롭박스에 a.txt 올려 줘');
  ok(!r.card && /내용/.test(r.lead), '내용이 없으면 되묻는다');
  reply = '{"intent":"list","path":"/메모/"}';
  r = await run('드롭박스 메모 폴더에 뭐 있어?');
  eq([r.card.type, r.card.path], ['dbxlist', '/메모'], '폴더 보기');
  reply = '{"intent":"none","path":"","text":""}';
  eq(await run('드롭박스 가격이 얼마야'), null, '질문은 평소 채팅으로');
  reply = '말이 안 되는 글';
  eq(await run('드롭박스에 올려 줘'), null, '깨진 답은 평소 채팅으로');
  reply = '{"intent":"upload","path":"/a.txt","text":"x"}';
  r = await run('드롭박스에 올려 줘', null);
  eq(r.action, 'connect:dropbox', '연결 안 됐으면 연결 안내');
  r = await run('드롭박스에 올려 줘', {}, [{ role: 'user', text: '파일 이름은 a.txt' }, { role: 'user', text: '드롭박스에 올려 줘' }]);
  ok(/앞 대화/.test(sent[sent.length - 1]) && /a\.txt/.test(sent[sent.length - 1]), '앞 대화도 하이쿠에게 간다');

  // 빈 파일: 내용이 없어도 「빈 파일」이라고 했으면 확인 카드(이름은 정해서). 말하지도 않았으면 되묻는다.
  reply = '{"intent":"upload","path":"/new.txt","text":"","empty":true}';
  r = await run('내 드롭박스에 빈 텍스트 파일 추가 좀');
  eq([r.card.type, r.card.path, r.card.empty, r.card.size], ['dbxplan', '/new.txt', true, 0], '빈 파일이면 확인 카드');
  ok(/빈 파일/.test(sent[sent.length - 1]) && /empty/.test(sent[sent.length - 1]), '하이쿠에게 빈 파일 규칙이 간다');
  // 이어 말하기: 직전 답이 「올릴 내용을 말해 주세요.」일 때 드롭박스라는 말이 없는 대답도 Dropbox 일로 본다(스크린샷 12/28 대화 그대로)
  let msgs = [{ role: 'user', text: '내 드롭박스에 빈 텍스트 파일을 추가하라고' }, { role: 'bot', text: '올릴 내용을 말해 주세요.' }, { role: 'user', text: '좀 빈 파일로 추가해' }];
  ok(Ops.wants('좀 빈 파일로 추가해', msgs) && Ops.follow('좀 빈 파일로 추가해', msgs).svc === 'dropbox', '되물은 뒤의 짧은 대답은 Dropbox 일');
  ok(!Ops.wants('좀 빈 파일로 추가해', [{ role: 'user', text: '안녕' }, { role: 'bot', text: '안녕하세요' }, { role: 'user', text: '좀 빈 파일로 추가해' }]), '되묻지 않았으면 평소 채팅');
  reply = '{"intent":"upload","path":"/new.txt","text":"","empty":true}';
  r = await D.flow('좀 빈 파일로 추가해', Ops.follow('좀 빈 파일로 추가해', msgs), {}, undefined, msgs);
  eq([r.card.type, r.card.path, r.card.empty], ['dbxplan', '/new.txt', true], '대화 전체가 빈 파일 카드로 끝난다');
  ok(/올릴 내용을 말해 주세요/.test(sent[sent.length - 1]) && /빈 판일|빈 파일/.test(sent[sent.length - 1]), '앞 대화(되물은 말)가 하이쿠에게 간다');
  console.log('dropbox.test: ' + n + ' ok');
})().catch((e) => { console.error(e); process.exit(1); });
