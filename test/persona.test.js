'use strict';
// 실행: node test/persona.test.js   (채팅 말투 7가지: 자료 사본 일치, 블록 규칙, 화면과 Worker 가 같은 글을 만드는지, 기본 말투는 예전과 똑같은지)
const assert = require('assert'), fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
(async () => {
  const P = require('../js/persona.js'), sync = require('../tools/persona/sync.js');
  const data = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'persona.json'), 'utf8'));
  ok(fs.readFileSync(path.join(ROOT, 'worker', 'knowledge', 'persona-data.js'), 'utf8') === sync.render(), 'Worker 사본이 data/persona.json 과 달라요: node tools/persona/sync.js');
  ok(P.list.length === 7 && P.list.map((p) => p.day).join() === 'Lunes,Martes,Miercoles,Jueves,Viernes,Sabado,Domingo', '요일 이름 7개');
  ok(P.list.every((p) => data.personas.some((d) => d.id === p.id && d.name === p.name && d.day === p.day)), '자료의 이름이 코드와 같다');
  ok(P.get() === 'lunes', '기본은 Lunes');
  ok(P.block(data, 'lunes', '질문') === '' && P.block(data, 'nope', '질문') === '' && P.block(null, 'martes', 'q') === '', '기본·모르는 id·자료 없음이면 아무것도 붙이지 않는다');
  for (const p of P.list.slice(1)) {
    const b = P.block(data, p.id, '감자튀김은?');
    ok(b.startsWith('[말투: ' + p.name + ' (' + p.day + ')]') && b.includes('사실, 숫자, 계산, 도구 결과, 출처는'), p.id + ' 블록 모양');
    ok(b.length < 1800, p.id + ' 블록은 짧다: ' + b.length);
  }
  ok(/다네/.test(P.block(data, 'jueves', 'q')) && /수락한다/.test(P.block(data, 'jueves', 'q')), 'NPC 블록');
  const dom = P.block(data, 'domingo', 'q');
  ok(/욕설/.test(dom) && /혐오/.test(dom) && /자해/.test(dom) && /진지한 주제/.test(dom), 'Domingo 안전 규칙이 블록에 있다');
  ok(P.block(data, 'martes', 'q').includes('줴줴이야~'), '사장님 예시 문장이 그대로 들어간다');
  const wd = P.block(data, 'domingo', '질문'), wm = P.block(data, 'miercoles', '질문');
  ok(/딱 맞는 것만 한두 개/.test(wd) && /딱 맞는 것만 한두 개/.test(wm) && wd.split('끼워 넣지 마): ')[1].split('\n')[0].split(', ').length === 12, '단어 자료는 12개씩 보인다');
  ok(P.block(data, 'domingo', 'a') !== P.block(data, 'domingo', 'ab') || P.block(data, 'domingo', 'ab') !== P.block(data, 'domingo', 'abc'), '질문마다 단어를 돌려 쓴다');
  // 사장님이 쓴 뜻(meanings): 단어 뒤에 괄호로 붙고, 어떤 질문에서도 블록이 1800자(Worker 가 자르는 길이)를 넘지 않는다
  ok(/ㅅㅂ\(당황했을 때\)/.test(P.block({ personas: [{ id: 'domingo', rule: 'r', words: ['ㅅㅂ'], meanings: { 'ㅅㅂ': '당황했을 때' } }] }, 'domingo', 'q')) && !/\(\)/.test(P.block(data, 'domingo', 'q')), '뜻이 단어 뒤에 붙는다');
  let mx = 0; for (let i = 0; i < 400; i++) for (const id of ['domingo', 'martes', 'miercoles']) mx = Math.max(mx, P.block(data, id, 'q' + i + String.fromCharCode(44032 + i)).length);
  ok(mx < 1800, '뜻을 붙여도 말투 블록은 1800자 안: ' + mx);
  ok(!/니얼굴/.test(JSON.stringify(data)) && /ㅅㅂ/.test(JSON.stringify(data)), '얼굴 놀리기(니얼굴)는 자료에 넣지 않는다');
  const jk = P.jokeText({ q: '딸기가 직장을 잃으면?', a: '딸기시럽' }); ok(jk.includes('덤으로 아재개그 하나!') && jk.includes('답: 딸기시럽') && P.jokeText(null) === '' && P.wantsJoke() === false, '아재개그 덧붙이는 글');
  // 언어별 단어 칸: 영어·일본어 질문은 그 칸, 비어 있으면 ko 칸. 언어는 글자로만 판정한다
  ok(P.lang('야') === 'ko' && P.lang('hello') === 'en' && P.lang('こんにちは') === 'ja' && P.lang('안녕 hello') === 'ko' && P.lang('123') === 'ko' && P.lang('') === 'ko', '언어 판정');
  const ml = { personas: [{ id: 'domingo', rule: 'r', words: { ko: ['한1', '한2'], en: ['en1'], ja: [] } }] };
  ok(P.block(ml, 'domingo', 'what').includes(': en1') && P.block(ml, 'domingo', '뭐').includes('한1, 한2') && P.block(ml, 'domingo', 'こんにちは').includes('한1, 한2'), '영어 칸, 한국어 칸, 일본어 칸이 비면 한국어 칸');
  ok(P.block({ personas: [{ id: 'domingo', rule: 'r', words: ['a', 'b'] }] }, 'domingo', 'q').includes('a, b') && !P.block({ personas: [{ id: 'domingo', rule: 'r', words: { en: [], ko: [] } }] }, 'domingo', 'q').includes('자주 쓰는 말'), '예전 배열 모양도 읽고, 칸이 모두 비면 단어 줄이 없다');
  ok(data.personas.filter((x) => x.words).every((x) => Array.isArray(x.words.ko) && x.words.ko.length > 0 && Array.isArray(x.words.en) && Array.isArray(x.words.ja)), '자료는 ko, en, ja 칸을 가진다');
  // 예시가 많으면 질문마다 3개
  const big = { personas: [{ id: 'martes', rule: 'r', shots: [1, 2, 3, 4, 5, 6].map((i) => ({ q: 'q' + i, a: 'a' + i })) }] };
  ok((P.block(big, 'martes', '가나다').match(/^질문:/gm) || []).length === 3 && P.block(big, 'martes', 'x') === P.block(big, 'martes', 'x'), '예시 6개면 3개를 같은 질문에는 같게 고른다');
  ok(!/[\u0000-\u0008]/.test(P.block({ personas: [{ id: 'martes', rule: 'a\u0001b', shots: [] }] }, 'martes', 'q')), '제어 문자는 지운다');
  // 저장
  const store = {}; global.localStorage = undefined;
  ok(P.choices().length === 0, '기본에서는 선택 단추가 없다');
  // Worker 와 같은 글
  const W = await import('../worker/knowledge/persona.js'), PD = await import('../worker/knowledge/persona-data.js');
  for (const p of P.list) for (const q of ['감자튀김', '', 'x'.repeat(50)]) ok(W.personaBlock(p.id, q, PD.PERSONA_DATA) === P.block(data, p.id, q), '화면과 Worker 가 같은 블록: ' + p.id);
  ok(W.personaId('martes') === 'martes' && W.personaId('<script>') === 'lunes' && W.personaId(5) === 'lunes' && W.personaId(undefined) === 'lunes', 'id 는 목록에 있는 것만');
  // 라마·Fledge 글틀
  const K = await import('../worker/knowledge/worker.js');
  const res = [{ title: 't', heading: 'h', url: 'https://x.y', category: '게임', text: '입장권은 4,000원이에요.' }];
  const base = K.chatPrompt('입장권?', res, []), same = K.chatPrompt('입장권?', res, [], 'lunes'), bad = K.chatPrompt('입장권?', res, [], '아무거나');
  ok(base.prompt === same.prompt && base.prompt === bad.prompt, '기본 말투는 라마 글틀이 예전과 글자 하나 다르지 않다');
  const mar = K.chatPrompt('입장권?', res, [], 'martes');
  ok(mar.prompt.includes('[말투: 농담친구') && mar.prompt.indexOf('[말투') < mar.prompt.indexOf('<|eot_id|>') && mar.prompt.includes('입장권은 4,000원이에요.'), '라마 글틀: 말투는 시스템 쪽, 자료는 그대로');
  ok(K.fledgeInput('입장권?', base.docs, []).messages[0].content === K.fledgeInput('입장권?', base.docs, [], '').messages[0].content, 'Fledge 기본 그대로');
  ok(K.fledgeInput('입장권?', mar.docs, [], mar.tone).messages[0].content.includes('[말투: 농담친구'), 'Fledge 에도 말투가 붙는다');
  // 숫자 검사는 말투와 상관없이 그대로
  ok(K.fledgeNumbersOk('야, 입장권은 4,000원이래!!\n출처: x', '입장권은 4,000원이에요.') && !K.fledgeNumbersOk('입장권은 5,000원이다네', '입장권은 4,000원이에요.'), '숫자 검사는 그대로');
  // 빈 화면 문구: 말투마다 3개, 고른 말투 것 중 하나, 없는 말투 id 는 기본 것, 자료 없으면 ''
  for (const id of ['lunes', 'martes', 'miercoles', 'jueves', 'viernes', 'domingo', 'sabado']) ok(data.personas.find((x) => x.id === id).hello.length === 3, id + ' 문구 3개');
  const lun = data.personas.find((x) => x.id === 'lunes').hello, dom3 = data.personas.find((x) => x.id === 'domingo').hello;
  for (let i = 0; i < 30; i++) ok(dom3.includes(P.hello('domingo', data)) && data.personas.find((x) => x.id === 'martes').hello.includes(P.hello('martes', data)) && data.personas.find((x) => x.id === 'viernes').hello.includes(P.hello('viernes', data)) && lun.includes(P.hello('nope', data)), '문구는 말투 것 중 하나');
  ok(P.hello('domingo', { personas: [] }) === '' && new Set(Array.from({ length: 60 }, () => P.hello('sabado', data))).size > 1, '자료 없으면 빈 글, 열 때마다 달라진다');
  console.log('persona.test.js ok ' + n);
})().catch((e) => { console.error(e); process.exit(1); });
