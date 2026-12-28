'use strict';
// 실행: node test/notion.test.js   (바깥에 접속하지 않는다) Notion 말 알아보기(js/notion.js)
const assert = require('assert');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; }, eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
require('../js/ops.js'); const N = require('../js/notion.js'), Ops = globalThis.TaloricOps;
const c = (q) => N.rule(q);   // AI 가 안 될 때의 옛 규칙
eq(c('노션에서 회의록 찾아 줘'), { kind: 'search', q: '회의록' }, '찾기');
eq(c('노션에서 회의 있어?'), { kind: 'search', q: '회의' }, '낱말 속 글자는 건드리지 않는다');
eq(c('노션 회의록 페이지 읽어 줘'), { kind: 'read', q: '회의록' }, '읽기');
eq(c('Notion 주간 보고 열어 줘'), { kind: 'read', q: '주간 보고' }, '영문 이름');
eq(c('노션 회의록 페이지에 「오늘 결정」 추가해 줘'), { kind: 'append', page: '회의록', text: '오늘 결정' }, '덧붙이기');
eq(c('노션 회의록 페이지 끝에 "내일 다시" 적어 줘'), { kind: 'append', page: '회의록', text: '내일 다시' }, '따옴표');
eq(c('노션 회의록 아래에 「12월 계획」 페이지 만들어 줘 「할 일 목록」'), { kind: 'create', parent: '회의록', title: '12월 계획', text: '할 일 목록' }, '새 페이지');
ok(c('노션 회의록 페이지에 추가해 줘').text === '', '내용이 없으면 비워서 되묻는다');
['노션이 뭐야', '노션 어떻게 써', '노션 토큰 만드는 방법', '오늘 날씨', '회의록 찾아 줘', '노션 가격이 어떻게 돼'].forEach((q) => ok(c(q) === null, '무시: ' + q));
ok(Ops.classify('노션에서 회의록 찾아 줘').svc === 'notion', 'ops 에 서비스로 등록돼 있다');
ok(Ops.classify('노션 내용 분석해줘').svc === 'notion', '분석해 달라는 말도 노션 후보로 잡는다(뜻은 AI 가 정한다)');
ok(N.classify('오늘 날씨') === null, '노션 낱말이 없으면 후보가 아니다');
eq(N.fromAi({ intent: 'analyze', page: '회의록' }, '노션 회의록 분석해줘'), { kind: 'analyze', q: '회의록', id: '', ask: '노션 회의록 분석해줘' }, 'AI 분석');
eq(N.fromAi({ intent: 'analyze', page: '' }, '노션 분석해줘').q, '', '페이지 말이 없어도 분석');
ok(N.fromAi({ intent: 'none' }, '노션이 뭐야') === null, 'none 은 평소 채팅으로');
eq(N.idOf('https://www.notion.so/ws/회의록-0123456789abcdef0123456789abcdef?pvs=4'), '0123456789abcdef0123456789abcdef', '주소에서 id');
eq(N.fromAi({ intent: 'read', page: 'x' }, 'https://notion.so/Page-0123456789abcdef0123456789abcdef 읽어줘').id, '0123456789abcdef0123456789abcdef', '링크로 읽기');
// 분석 흐름: AI 가 뜻을 정하고, 서버가 읽은 글을 AI 에게 넘겨 답한다
(async () => {
  const calls = [], realPost = Ops.post, realAi = Ops.ai;
  Ops.ai = async (p) => (/JSON 한 줄/.test(p) ? '{"intent":"analyze","page":""}' : '분석 결과');
  Ops.post = async (path, b) => { calls.push([path, b]); return path === 'notionsearch' ? { s: 200, j: { items: [{ id: 'a', title: 'A' }, { id: 'b', title: 'B' }] } } : { s: 200, j: { status: 'ok', page: { title: b.id }, text: '글 ' + b.id, cut: false } }; };
  const r = await N.flow('노션 분석해줘', { kind: 'ask' }, { service: 'notion' });
  Ops.post = realPost; Ops.ai = realAi;
  ok(r && r.lead === '분석 결과' && r.card.type === 'ntana' && r.card.titles.join() === 'a,b', '페이지 말이 없으면 최근 페이지를 읽어 AI 가 분석한다');
  ok(calls.filter((x) => x[0] === 'notionread').length === 2 && calls[1][1].max === 16000, '읽기 상한을 늘려 요청한다');
  // 「최근 페이지 보여 줘」: 낱말을 묻지 않고 최근에 고친 페이지를 보여 준다(2026-12-25)
  for (const [q, page] of [['노션에서 최근 페이지 몇 개 보여줘', ''], ['노션 최근 페이지', '최근 페이지'], ['노션 페이지 목록', '노션 페이지 목록']]) {
    const c2 = []; Ops.ai = async () => JSON.stringify({ intent: 'search', page }); Ops.post = async (path, b) => { c2.push([path, b]); return { s: 200, j: { items: [{ id: 'a', title: 'A', url: 'https://notion.so/a' }] } }; };
    const r2 = await N.flow(q, { kind: 'ask' }, { service: 'notion' });
    ok(r2 && r2.card && r2.card.type === 'ntsearch' && c2.length === 1 && c2[0][1].q === '', '최근 페이지: ' + q);
  }
  { const c3 = []; Ops.ai = async () => '{"intent":"search","page":"레시피"}'; Ops.post = async (path, b) => { c3.push([path, b]); return { s: 200, j: { items: [] } }; };
    await N.flow('노션에서 레시피 찾아줘', { kind: 'ask' }, { service: 'notion' }); ok(c3.length === 1 && c3[0][1].q === '레시피', '낱말이 있으면 그 낱말로 찾는다'); }
  Ops.post = realPost; Ops.ai = realAi;
  console.log('notion.test: ' + n + ' ok');
})();
console.log('notion.test: ' + n + ' ok');
