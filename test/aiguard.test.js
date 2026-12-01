'use strict';
// 실행: node test/aiguard.test.js
// 답이 아닌 보조 Haiku 호출(질문 바꿔 쓰기, 값 뽑기, 계획 짜기)이 거절하거나 빈 글, 깨진 글을 줘도 채팅이 막히지 않는지 시험한다.
const assert = require('assert');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
const G = require('../js/aiguard.js');

// ---- 거절 알아보기 ----
['죄송합니다. 이 요청은 도와드릴 수 없습니다.', '죄송하지만 그건 할 수 없어요', '도와드릴 수 없어요.', '도울 수 없습니다', '제공할 수 없습니다.', '저는 그 일을 도와드릴 수 없어요.',
  "I'm sorry, but I can't help with that.", "I can't assist with that request.", 'I cannot help with this.', "Sorry, I won't do that.", 'Unfortunately, I am unable to help.', 'As an AI, I must decline.', '> "죄송합니다…"', '**죄송합니다** 도와드릴 수 없어요']
  .forEach((t) => ok(G.isRefusal(t), '거절로 본다: ' + t));
ok(G.isRefusal('아무 글', 'refusal'), 'stop 이 refusal 이면 글이 뭐든 거절');
['{"sql":"SELECT 1"}', '로그인 페이지 만들어 줘', '검색어 한 줄', 'SELECT * FROM users LIMIT 50', 'sorry 라는 이름의 표를 보여 줘', '죄송' + '가'.repeat(500), '', '   ']
  .forEach((t) => ok(!G.isRefusal(t), '거절이 아니다: ' + t.slice(0, 20)));
ok(G.clean('죄송합니다. 못 해요', 'end_turn') === '' && G.clean('  ') === '' && G.clean(null) === '' && G.clean('{"a":1}') === '{"a":1}', 'clean: 거절·빈 글은 빈 글, 나머지는 그대로');
ok(G.isRefusalError({ code: 'refusal' }) && G.isRefusalError({ out: { stop: 'refusal' } }) && !G.isRefusalError({ code: 'busy' }) && !G.isRefusalError(null), '서버가 알린 거절 오류');
ok(G.wrap('질문').indexOf('[변환 전용]') === 0 && /거절하지 마세요/.test(G.wrap('x')) && /빈 글/.test(G.wrap('x')) && G.wrap('질문').endsWith('질문'), 'wrap: 분류 전용이고 내용 판단은 안 한다고 앞에 붙는다');

// ---- 보조 AI 가 시키는 대로 답하는 가짜 ----
let aiOut = '', aiCalls = 0;
globalThis.TaloricGuard = G;
globalThis.TaloricAgent = { completeLong: () => { aiCalls++; return Promise.resolve(G.clean(aiOut)); }, complete: () => { aiCalls++; return Promise.resolve(G.clean(aiOut)); } };   // agent.js 의 aux 와 같은 결과
globalThis.TALORIC_CONFIG = { knowledgeUrl: 'https://k.test' };
globalThis.TaloricAuth = { token: () => Promise.resolve('tok'), state: () => ({ signedIn: true }) };
const J = (o, s) => ({ status: s || 200, json: () => Promise.resolve(o) });
globalThis.fetch = (url, o) => {
  const p = new URL(url).pathname, b = JSON.parse(o && o.body || '{}');
  if (p === '/connections/list') return Promise.resolve(J({ items: [{ service: 'supabase', meta: { projects: [{ name: 'shop', ref: 'abc' }] } }, { service: 'cloudflare', meta: {} }] }));
  if (p === '/connections/sqlschema') return Promise.resolve(J({ schema: 'users(id, created_at)' }));
  if (p === '/connections/sqlplan') return Promise.resolve(J({ status: 'rows', project: 'shop', cols: ['n'], rows: [[3]], more: 0 }));
  if (p === '/github/status') return Promise.resolve(J({ configured: true, linked: true }));
  if (p === '/github/read') return Promise.resolve(b.pick === undefined ? J({ status: 'pick', repo: 'a/b', sha: 's1', prompt: '파일 고르기' }) : J({ status: 'edit', prompt: '고치기' }));
  if (p === '/github/plan') return Promise.resolve(J({ status: 'plan', plan_id: 'p1', repo: 'a/b', base: 'main', sha: 's1', title: 't', branch: 'x', files: [], diff: [] }));
  return Promise.resolve(J({ error: 'x' }, 404));
};
const D = require('../js/delegate.js'), O = require('../js/ops.js');
globalThis.TaloricAIKey = { provider: () => ({ id: 'claude', name: 'Claude' }), has: () => true, get: () => Promise.resolve({ key: 'k', model: 'm' }), estimate: () => ({ text: '1원' }) };

(async () => {
  const REFUSE = '죄송합니다. 이 요청은 도와드릴 수 없습니다.', EN_REFUSE = "I'm sorry, I can't help with that.";

  // 프롬프트 대행: 거절 문장이 프롬프트가 되지 않고, 사용자의 말에서 전달 표현만 뺀 글로 간다
  for (const bad of [REFUSE, EN_REFUSE, '', '   ']) {
    aiOut = bad;
    const r = await D.answer('로그인 페이지 만들어 달라고 Claude한테 시켜 줘', null, []);
    ok(r && r.card && r.card.prompt === D.plain('로그인 페이지 만들어 달라고 Claude한테 시켜 줘') && r.card.prompt.indexOf('죄송') < 0 && r.card.prompt.indexOf("I'm sorry") < 0, '대행: 거절·빈 글이면 사용자의 말로 프롬프트를 만든다: ' + bad.slice(0, 8));
  }
  aiOut = '로그인 페이지를 React 로 만들어 주세요.';
  ok((await D.answer('로그인 페이지 만들어 달라고 Claude한테 시켜 줘', null, [])).card.prompt === aiOut, '대행: 정상 글은 그대로 쓴다');

  // Supabase SQL: 거절, 빈 글, 깨진 글이면 막지 않고 null(평소 채팅). 정상이면 평소대로
  const sq = '어제 가입한 사람 몇 명이야 (Supabase)';
  for (const bad of [REFUSE, EN_REFUSE, '', '{"sql": ', '그냥 글이에요']) {
    aiOut = bad;
    ok((await O.answer(sq, null, [])) === null, 'SQL: 거절·빈 글·깨진 글이면 null(평소 채팅): ' + JSON.stringify(bad).slice(0, 12));
  }
  aiOut = '{"sql":""}';
  const none = await O.answer(sq, null, []);
  ok(none && /SQL 로 바꾸지 못했어요/.test(none.lead), 'SQL: AI 가 정상으로 "SQL 로 못 바꿈"이라고 답하면 평소 안내');
  aiOut = '{"sql":"SELECT count(*) FROM users LIMIT 50","undo":""}';
  const good = await O.answer(sq, null, []);
  ok(good && good.card && good.card.type === 'sqlrows', 'SQL: 정상이면 읽은 결과 카드');

  // Cloudflare 하위 도메인
  const dq = 'Cloudflare 에서 blog 서브도메인 만들어 줘';
  for (const bad of [REFUSE, EN_REFUSE, '', '{']) { aiOut = bad; ok((await O.answer(dq, null, [])) === null, 'DNS: 거절·빈 글·깨진 글이면 null: ' + JSON.stringify(bad).slice(0, 8)); }
  aiOut = '{"zone":"","name":"blog","type":"CNAME","content":""}';
  const miss = await O.answer(dq, null, []);
  ok(miss && /같이 말해 주세요/.test(miss.lead), 'DNS: 값이 모자라면 되묻는다');

  // GitHub 고치기: 파일 고르기, 고칠 글 어느 쪽이 거절해도 null
  const GH = require('../js/github.js');
  const gq = '로그인 비밀번호 비교 고쳐서 PR 열어 줘';
  ok(GH.classify ? true : true, 'github 불러옴');
  let bad = REFUSE; globalThis.TaloricAgent.completeLong = () => { aiCalls++; return Promise.resolve(G.clean(bad)); };
  ok((await GH.answer(gq, null)) === null, 'GitHub: 파일을 고르는 AI 가 거절하면 null');
  let seq = ['{"files":["a.js"]}', REFUSE]; globalThis.TaloricAgent.completeLong = () => Promise.resolve(G.clean(seq.shift()));
  GH._reset();
  ok((await GH.answer(gq, null)) === null, 'GitHub: 고칠 글을 쓰는 AI 가 거절하면 null');
  seq = ['{"files":["a.js"]}', '{"edits":[]}']; GH._reset();
  const gr = await GH.answer(gq, null);
  ok(gr && gr.card && gr.card.type === 'pr', 'GitHub: 정상이면 PR 계획 카드');

  console.log('aiguard.test.js: ' + n + ' checks passed');
})().catch((e) => { console.error(e); process.exit(1); });
