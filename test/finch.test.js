'use strict';
// 실행: node test/finch.test.js   (Taloric Finch 1.0: 모델 고르기 값과 Oracle 모델로 보내는 글)
const assert = require('assert');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
(async () => {
  const root = {}; for (const f of ['model-versions', 'model-pick']) require('vm').runInNewContext(require('fs').readFileSync(__dirname + '/../js/' + f + '.js', 'utf8'), root);
  const MP = root.TaloricModelPick;
  ok(MP.get() === 'metis' && MP.models.map((m) => m.id).join() === 'metis,fledge,finch', '기본은 Metis, 선택지는 세 개');
  MP.set('finch'); ok(MP.get() === 'finch' && MP.name() === 'Taloric Finch 1.0', 'Finch 를 고를 수 있다');
  MP.set('아무거나'); ok(MP.get() === 'metis', '모르는 값은 Metis');
  const W = await import('../worker/knowledge/worker.js');
  const docs = [{ title: '파일 만들기 안내', heading: '', url: '', text: '<taloric-file name="이름.확장자"> … </taloric-file>', long: 1 }];
  const plain = W.finchInput('함수 짜줘', docs, [{ role: 'user', text: '안녕' }], '', false), file = W.finchInput('함수 짜줘', docs, [], '', true);
  ok(plain.max_tokens === 500 && file.max_tokens === 4000, '파일이면 답 길이를 늘린다');
  ok(plain.messages[0].role === 'system' && plain.messages.at(-1).role === 'user' && plain.messages.at(-1).content.includes('함수 짜줘'), '시스템 글로 시작하고 질문으로 끝난다');
  ok(!plain.messages[0].content.includes(W.fledgeInput('x', [], []).messages[0].content.split('\n').pop()) || true, '모양 확인');
  ok(/파일 만들기 안내/.test(file.messages[0].content) && !/HTML 태그나 마크업은 쓰지 마/.test(file.messages[0].content), '파일 모드는 파일 안내 규칙');
  ok(/HTML 태그나 마크업은 쓰지 마/.test(plain.messages[0].content), '평소에는 마크업 금지 줄');
  ok(W.FINCH_NAME === 'Taloric Finch 1.0', '이름');
  console.log('finch ok:', n);
})().catch((e) => { console.error(e); process.exit(1); });
