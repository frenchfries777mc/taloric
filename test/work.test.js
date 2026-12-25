// 실행: node test/work.test.js   (작업 진행기 화면 쪽: 후보 말, 이해 카드 글, 결과 글 만들기, 맡기기·따라가기·받기 흐름. 서버·맡긴 일 카드·대화 넣기는 가짜)
'use strict';
const assert = require('assert');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; }, eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
const timers = []; let signedIn = true; const calls = [], delivered = [], jobCards = [], store = {}, marked = [];
global.window = global;
global.localStorage = { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); } };
global.TaloricAuth = { state: () => ({ signedIn }), onChange() {}, client: async () => ({ from: () => ({ select: () => ({ eq: () => ({ is: () => ({ like: () => ({ limit: async () => ({ data: [{ id: 'n1' }] }) }) }) }) }) }), rpc: async (f, a) => { marked.push(a.p_ids); return {}; } }) };
global.TaloricApp = { activeId: () => 'c1', deliverBot: (o) => { delivered.push(o); return 'c1'; } };
global.TaloricJobs = { start: (o) => { const c = { o, notes: [], fin: null }; jobCards.push(c); return { note: (t) => c.notes.push(t), finish: (ok2, t, opt) => { c.fin = { ok: ok2, t, opt }; } }; } };
global.TaloricModelPick = { get: () => 'fledge' };
const proj = []; global.TaloricProjState = { afterJob: async (p, run, files) => { proj.push([p, run, files]); } };
const real = global.setTimeout; global.setTimeout = (f) => { timers.push(f); return 1; };
let script = {};
global.TaloricOps = { post: async (path, body) => { calls.push([path, body]); const f = script[path]; return f ? f(body) : { s: 200, j: {} }; } };
const W = require('../js/work.js');
const flush = async () => { for (let i = 0; i < 6; i++) await new Promise((r) => real(r, 0)); };
const tick = async () => { const f = timers.shift(); if (f) f(); await flush(); };

// 후보 말: 만들 것 + 맡기는 말이 같이 있어야
ok(W.wanted('계산기 웹페이지 알아서 만들어 놔') && W.wanted('이 스크립트 짜서 돌려 보고 고쳐서 파일로 줘 끝나면 알려줘'), '맡기는 말');
ok(!W.wanted('파이썬 리스트 정렬하는 코드 알려줘') && !W.wanted('계산기 웹페이지 만들어 줘') && !W.wanted('알아서 해'), '그냥 질문·짧은 말·맡김 없는 부탁은 후보 아님');
signedIn = false; ok(!W.wanted('계산기 웹페이지 알아서 만들어 놔'), '로그인 전엔 후보 아님'); signedIn = true;
const pl = W.plan('계산기 웹페이지 알아서 만들어 놔'); eq([pl.kind, pl.quote], ['work', '계산기 웹페이지 알아서 만들어 놔'], '이해 카드'); ok(pl.desc.length > 10, '카드 설명');
// 결과 글
const t = W.resultText({ goal: '계산기', status: 'done', summary: '만들었어요' }, [{ path: 'index.html', text: '<p>hi</p>\n' }, { path: 'a.py', text: 'print(1)' }]);
ok(t.startsWith('작업 끝: 계산기\n만들었어요') && t.includes('**index.html**\n```html\n<p>hi</p>\n```') && t.includes('```python\nprint(1)\n```'), '결과 글: ' + t);
ok(W.resultText({ goal: 'x', status: 'fail', summary: '못 했어요' }, []).startsWith('작업 못 끝냄: x'), '실패 글');
const bt = W.fence('a.md', '```\nx\n```'); ok(bt.startsWith('**a.md**\n````') && bt.endsWith('````'), '글 안에 ``` 가 있어도 안 깨짐');
ok(W.fence('a.txt', 'x'.repeat(7000)).includes('\n…\n'), '긴 파일은 잘라서 …');
ok(W.resultText({ goal: 'x', status: 'done' }, Array.from({ length: 6 }, (_, i) => ({ path: 'f' + i + '.txt', text: 'y'.repeat(6000) }))).length < 16000, '전체 길이 상한');

(async () => {
  // 맡기기
  script.jobstart = (b) => ({ s: 200, j: { ok: true, id: 'abcdef0123456789', max: 25 } });
  let r = await W.start({ id: 'c1', projectId: 'p-1' }, '계산기 웹페이지 알아서 만들어 놔');
  eq(r, '맡겼어요. 끝나면 알려 드릴게요.', '약속'); eq(calls[0], ['jobstart', { goal: '계산기 웹페이지 알아서 만들어 놔', conv: 'c1', project: 'p-1', model: 'fledge' }], '고른 모델과 대화를 보냄');
  eq([jobCards.length, jobCards[0].o.kind, jobCards[0].o.convId], [1, 'work', 'c1'], '맡긴 일 카드');
  // 도는 중 → 끝남
  script.jobget = () => ({ s: 200, j: { job: { id: 'abcdef0123456789', status: 'run', steps: 3, max: 25 } } }); await tick(); eq(jobCards[0].notes, ['3/25'], '진행 표시');
  script.jobget = () => ({ s: 200, j: { job: { id: 'abcdef0123456789', goal: '계산기', status: 'done', summary: '만들었어요', conv: 'c1', project: 'p-1', delivered: false } } });
  script.jobfiles = () => ({ s: 200, j: { files: [{ path: 'index.html', text: '<p>1</p>' }] } });
  await tick(); await flush();
  eq(delivered.length, 1, '대화에 한 번'); ok(delivered[0].convId === 'c1' && delivered[0].text.includes('index.html'), '맡긴 대화로'); eq(jobCards[0].fin.ok, true, '카드 끝'); ok(jobCards[0].fin.opt.persisted && jobCards[0].fin.opt.visible, '이미 대화에 넣음·지금 보임');
  ok(calls.some((c) => c[0] === 'joback'), '받았다고 알림'); eq(marked, [['n1']], '알림함 읽음'); eq(proj[0], ['p-1', '작업: 계산기', ['index.html']], '프로젝트 상태판에 기록');
  eq(timers.length, 0, '끝나면 더 안 따라감');
  // 이유 전하기
  for (const [e, w] of [['user_busy', '지금 하는 작업이 있어요. 끝난 뒤에 맡겨 주세요.'], ['limit', '오늘 맡길 수 있는 작업을 다 썼어요.'], ['off', '작업을 지금은 쓸 수 없어요.'], ['zzz', '작업을 맡기지 못했어요.']]) { script.jobstart = () => ({ s: 429, j: { error: e } }); eq(await W.start({ id: 'c1' }, '계산기 웹페이지 알아서 만들어 놔'), w, e); }
  script.jobstart = () => { const x = new Error('login'); x.code = 'login'; throw x; }; eq(await W.start({ id: 'c1' }, '계산기 웹페이지 알아서 만들어 놔'), '로그인한 뒤에 맡길 수 있어요.', '로그인 필요');
  // 다시 열었을 때: 도는 것은 따라가고, 끝났는데 못 받은 것은 대화로, 이미 받은 것은 받음 표시만
  delivered.length = 0; jobCards.length = 0; calls.length = 0; for (const k in store) delete store[k];
  script.joblist = () => ({ s: 200, j: { jobs: [
    { id: 'aaaaaaaaaaaa0001', goal: '돌고 있는 일', status: 'run', steps: 2, max: 25, conv: 'c2', project: '', delivered: false },
    { id: 'aaaaaaaaaaaa0002', goal: '끝난 일', status: 'done', summary: '됐어요', conv: 'c3', project: '', delivered: false },
    { id: 'aaaaaaaaaaaa0003', goal: '이미 받은 일', status: 'done', summary: 'x', conv: 'c3', project: '', delivered: true },
    { id: 'aaaaaaaaaaaa0004', goal: '멈춘 일', status: 'stop', summary: '', conv: 'c3', project: '', delivered: false }] } });
  script.jobfiles = () => ({ s: 200, j: { files: [] } });
  eq(await W.resume(), 2, '이어서 따라갈 것 둘'); await flush();
  eq([jobCards.length, jobCards[0].o.title], [1, '돌고 있는 일'], '도는 일은 카드로'); eq(delivered.map((d) => d.convId), ['c3'], '끝난 일만 대화로'); ok(store['taloric.v1.workDelivered'].includes('aaaaaaaaaaaa0002'), '받은 번호를 적어 둠');
  eq(await W.resume(), 0 + 1, '다시 열어도 같은 걸 두 번 넣지 않음(도는 일만 센다)'); await flush(); eq(delivered.length, 1, '대화엔 한 번');
  signedIn = false; eq(await W.resume(), 0, '로그인 전엔 안 함');
  global.setTimeout = real;
  console.log('work.test.js ok: ' + n);
})().catch((e) => { console.error(e); process.exit(1); });
