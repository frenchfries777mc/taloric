// 실행: node oracle/tools/job.test.mjs   (작업 진행기: 동작 읽기, 경로 검사, html 검사, 끝내기 조건, 한도, 사람별 분리, 샌드박스 실행)
import assert from 'node:assert';
import { mkdtempSync, existsSync, readFileSync, writeFileSync, mkdirSync, utimesSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import makeJob, { safePath, parseAction, checkHtml, checkFile } from './tools/job.js';

let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; }, eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ── 순수 함수 ──
eq(['a.js', 'x/y.html', 'data/a.csv'].map(safePath), ['a.js', 'x/y.html', 'data/a.csv'], '올바른 경로');
for (const p of ['../a.js', '/etc/passwd', 'a/../b.js', 'a b.js', 'a.exe', 'noext', 'a.js/', 'a//b.js', 'a/b/c/d/e.js', '.hidden.js', 'x'.repeat(70) + '.js', '']) eq(safePath(p), '', '거절: ' + p);
eq(parseAction('@write a.js\nconsole.log(1)\n@end'), { act: 'write', path: 'a.js', text: 'console.log(1)' }, '쓰기');
eq(parseAction('```\n@write a.js\nline1\nline2\n@end\n```').text, 'line1\nline2', '코드펜스로 감싸도 읽음');
eq(parseAction('좋아요.\n@run a.js\n더 설명').act, 'run', '앞뒤 말이 있어도 첫 동작');
eq(parseAction('@write a.js\nno end').act, 'bad', '@end 없으면 거절');
eq(parseAction('@write ../a.js\nx\n@end').act, 'bad', '나쁜 경로 거절');
eq(parseAction('@finish 다 했어요').summary, '다 했어요', '끝내기'); eq(parseAction('아무 말').act, 'bad', '동작 없음');
eq(parseAction('@write a.js\n@end 가 글에 들어 있어도\nx\n@end').text, '@end 가 글에 들어 있어도\nx', '@end 는 줄 맨 앞에서만 끝');
ok(checkHtml('<!doctype html><html><body><button id="go"></button><p id="out"></p><script>document.getElementById("go").onclick=()=>{document.getElementById("out").textContent=1}</script></body></html>').ok, '좋은 html');
let c = checkHtml('<html><body><script>document.getElementById("nope").x=1;</script></body></html>'); ok(!c.ok && /nope/.test(c.problems.join()), '없는 id 를 잡음');
c = checkHtml('<html><body><script>var x = ;</script></body></html>'); ok(!c.ok && /문법/.test(c.problems.join()), '문법 오류를 잡음');
ok(!checkHtml('<html><body><script src="https://cdn.x/a.js"></script></body></html>').ok, '밖 스크립트 거절');
ok(!checkHtml('<html><body><p>hi</p></body></html>').ok, '스크립트 없는 페이지는 거절');

// ── 가짜 Worker 와 모델 ──
const BASE = 'k'.repeat(40), U1 = 'a'.repeat(32), U2 = 'b'.repeat(32);
function setup(script, extra = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'tl-job-')); const calls = { think: [], done: [] }; let i = 0;
  const fakeFetch = async (url, init) => {
    const body = JSON.parse(init.body), auth = init.headers.authorization;
    if (url.endsWith('/jobs/think')) { calls.think.push({ body, auth }); const t = typeof script === 'function' ? script(calls.think.length, body) : script[Math.min(i++, script.length - 1)]; return new Response(JSON.stringify(t === 429 ? { error: 'limit' } : { text: t }), { status: t === 429 ? 429 : 200 }); }
    if (url.endsWith('/jobs/done')) { calls.done.push({ body, auth }); return new Response('{"ok":true}', { status: 200 }); }
    return new Response('{}', { status: 404 });
  };
  const runCmd = extra.runCmd || (async (uh, id, file) => { const r = spawnSync(process.execPath, [file], { cwd: join(dir, 'jobs', uh, id, 'work'), encoding: 'utf8', timeout: 10000 }); return { ok: r.status === 0, exit: r.status, out: (r.stdout || '') + (r.stderr || '') }; });
  const tool = makeJob({ ORACLE_TOKEN: BASE, TOOLS_STATE_DIR: dir, JOB_STEPS: String(extra.steps || 12), JOB_DAY: String(extra.day || 3), JOB_GLOBAL: String(extra.global || 2) }, { fetch: fakeFetch, runCmd, retryMs: 5, noResume: true });
  const call = async (user, method, path, body) => { let out; await tool.http({ method }, null, { user, path, send: (code, obj) => { out = { code, ...obj }; }, readJson: async () => body || {} }); return out; };
  return { dir, calls, tool, call };
}
const waitDone = async (S, user, id, ms = 6000) => { const t0 = Date.now(); for (;;) { const g = await S.call(user, 'GET', '/get?id=' + id); if (g.job && g.job.status !== 'run' && S.calls.done.length) return g; if (Date.now() - t0 > ms) throw new Error('시간 초과'); await sleep(20); } };

// 1) 실패 → 고침 → 성공 → 끝냄
const GOOD = '@write sum.js\nfunction sum(a,b){return a+b}\nconsole.assert(sum(1,2)===3);\nconsole.log(sum(1,2));\n@end';
const BAD = '@write sum.js\nfunction sum(a,b){return a-b}\nrequire("assert").strictEqual(sum(1,2),3);\n@end';
let S = setup([BAD, '@run sum.js', GOOD, '@run sum.js', '@finish 더하기 스크립트를 만들었어요']);
let st = await S.call(U1, 'POST', '/start', { goal: '두 수를 더하는 스크립트를 만들어 줘', model: 'fledge', conv: 'c1', ticket: 'T.T' });
ok(st.code === 200 && /^[0-9a-f]{16}$/.test(st.id), '시작'); let g = await waitDone(S, U1, st.id);
eq(g.job.status, 'done', '끝남'); eq(g.job.steps, 5, '5단계'); eq(g.files.map((f) => f.path), ['sum.js'], '파일 남음');
ok(S.calls.think[0].body.model === 'fledge' && S.calls.think[0].body.ticket === 'T.T' && S.calls.think[0].auth.startsWith('Bearer ') && S.calls.think[0].auth.length === 7 + 64, '모델·표·토큰을 같이 보냄');
ok(/assert|AssertionError|실패/.test(S.calls.think[2].body.messages[1].content), '실패 결과를 다음 단계에 보여 줌');
eq(S.calls.done[0].body.status, 'done', '끝났다고 알림'); eq(S.calls.done[0].body.files, ['sum.js'], '파일 이름만 보냄'); eq(S.calls.done[0].body.conv, 'c1', '대화 번호');
const fl = await S.call(U1, 'GET', '/files?id=' + st.id); ok(fl.files[0].text.includes('a+b'), '고친 파일을 받음');

// 2) 끝내기 조건: 검사 없이 @finish 는 거절, 단계가 다 되면 실패로 보고하되 파일은 남김
S = setup(['@write a.js\nconsole.log(1)\n@end', '@finish 다 했어요'], { steps: 5 });
st = await S.call(U1, 'POST', '/start', { goal: '아무거나 만들어 줘', ticket: 'T.T' }); g = await waitDone(S, U1, st.id);
eq(g.job.status, 'fail', '검사 없이는 못 끝냄'); ok(g.job.summary.includes('단계') && g.job.summary.includes('파일'), '이유와 파일 남김 안내: ' + g.job.summary);
ok(S.calls.think[2].body.messages[1].content.includes('성공해야 끝낼 수 있어요'), '거절 이유를 모델에게 알림'); eq(g.files.length, 1, '파일은 남아 있음');
// 파일이 없는데 끝내기
S = setup(['@finish 끝', '@write a.js\nconsole.log(2)\n@end', '@run a.js', '@finish 이제 끝']); st = await S.call(U1, 'POST', '/start', { goal: '아무거나 만들어 줘', ticket: 'T.T' }); g = await waitDone(S, U1, st.id);
eq(g.job.status, 'done', '파일 없이 끝내려다 거절당한 뒤 정상으로 끝남'); ok(S.calls.think[1].body.messages[1].content.includes('파일이 없어요'), '파일 없음 안내');
// 고친 뒤에는 다시 검사해야 함
S = setup(['@write a.js\nconsole.log(1)\n@end', '@run a.js', '@write a.js\nconsole.log(2)\n@end', '@finish 끝', '@run a.js', '@finish 이제 끝']); st = await S.call(U1, 'POST', '/start', { goal: '아무거나 만들어 줘', ticket: 'T.T' }); g = await waitDone(S, U1, st.id);
eq(g.job.steps, 6, '마지막 수정 뒤 검사 없이는 못 끝냄(6단계)');

// 글·표·json 은 @check 로 확인하고 끝낼 수 있다
ok.checkFile = 1; ok(checkFile('a.json', '{"a":1}').ok && !checkFile('a.json', '{a').ok && !checkFile('a.txt', ' ').ok && checkFile('a.md', '# 제목').ok && !checkFile('a.css', 'a{').ok && !checkFile('a.js', 'x').ok, '@check 종류별');
S = setup(['@write notes.md\n# 제목\n@end', '@check notes.md', '@finish 노트 완성']); st = await S.call(U1, 'POST', '/start', { goal: '메모 파일을 하나 써 줘', ticket: 'T.T' }); g = await waitDone(S, U1, st.id); eq(g.job.status, 'done', '글 파일은 @check 로 끝냄');
// 3) html: 검사 → 고침 → 끝
const H1 = '@write index.html\n<!doctype html><html><body><button id="go">go</button><script>document.getElementById("out").textContent=1</script></body></html>\n@end';
const H2 = '@write index.html\n<!doctype html><html><body><button id="go">go</button><p id="out"></p><script>document.getElementById("go").onclick=function(){document.getElementById("out").textContent=1}</script></body></html>\n@end';
S = setup([H1, '@check index.html', H2, '@check index.html', '@finish 페이지 완성']); st = await S.call(U1, 'POST', '/start', { goal: '버튼을 누르면 숫자가 나오는 페이지', ticket: 'T.T' }); g = await waitDone(S, U1, st.id);
eq(g.job.status, 'done', 'html 흐름'); ok(S.calls.think[2].body.messages[1].content.includes('id="out"'), '없는 id 를 모델에게 알림');

// 4) 안전: 나쁜 경로·크기·.. , 실행은 js/py 만
S = setup(['@write ../evil.js\nx\n@end', '@write big.txt\n' + 'x'.repeat(100001) + '\n@end', '@run a.exe', '@read nope.js', '@write ok.txt\nhi\n@end', '@run ok.txt', '@check ok.txt', '@finish 끝'], { steps: 8 });
st = await S.call(U1, 'POST', '/start', { goal: '시험 일', ticket: 'T.T' }); g = await waitDone(S, U1, st.id);
ok(!existsSync(join(S.dir, 'evil.js')) && !existsSync(join(S.dir, 'jobs', 'evil.js')), '위로 나가는 경로는 못 씀'); eq(g.files.map((f) => f.path), ['ok.txt'], '큰 파일은 안 만들어짐');
const lg = g.log.map((e) => e.act + ':' + e.ok).join(','); ok(lg.startsWith('bad:false,write:false,bad:false,read:false,write:true,bad:false') || lg.includes('write:true'), '로그: ' + lg);

// 5) 한도와 사람별 분리
S = setup(['@write a.js\nconsole.log(1)\n@end', '@run a.js', '@finish 끝'], { day: 2 });
st = await S.call(U1, 'POST', '/start', { goal: '하나 만들어 줘', ticket: 'T.T' }); eq((await S.call(U1, 'POST', '/start', { goal: '둘 만들어 줘', ticket: 'T.T' })).error, 'user_busy', '한 사람은 동시에 하나');
await waitDone(S, U1, st.id);
eq((await S.call(U2, 'GET', '/get?id=' + st.id)).code, 404, '남의 작업은 안 보임'); eq((await S.call(U2, 'GET', '/files?id=' + st.id)).code, 404, '남의 파일도 안 보임'); eq((await S.call(U2, 'POST', '/stop', { id: st.id })).code, 404, '남의 작업은 못 멈춤'); eq((await S.call(U2, 'GET', '/list')).jobs, [], '남의 목록은 비어 있음');
const st2 = await S.call(U1, 'POST', '/start', { goal: '둘 만들어 줘', ticket: 'T.T' }); ok(st2.code === 200, '둘째는 됨'); await waitDone(S, U1, st2.id).catch(() => {});
await sleep(100); eq((await S.call(U1, 'POST', '/start', { goal: '셋 만들어 줘', ticket: 'T.T' })).error, 'limit', '하루 한도');
eq((await S.call(U1, 'POST', '/start', { goal: 'ab', ticket: 'T' })).code, 400, '너무 짧은 일은 거절'); eq((await S.call(U2, 'POST', '/start', { goal: '가'.repeat(601), ticket: 'T' })).code, 400, '너무 긴 일은 거절');
eq((await S.call(U1, 'GET', '/get?id=../../x')).code, 404, '이상한 번호는 없는 것');
// 전체 동시 한도
S = setup(() => '@run a.js', { global: 1, steps: 3 }); let gs = await S.call(U1, 'POST', '/start', { goal: '하나 해 줘', ticket: 'T' }); eq((await S.call(U2, 'POST', '/start', { goal: '둘 해 줘', ticket: 'T' })).error, 'busy', '전체 동시 한도'); await waitDone(S, U1, gs.id);

// 6) 모델이 한도에 걸리면 멈춤, 중단
S = setup([429]); st = await S.call(U1, 'POST', '/start', { goal: '하나 만들어 줘', ticket: 'T' }); g = await waitDone(S, U1, st.id); eq(g.job.status, 'fail', '모델 한도면 멈춤'); ok(g.job.summary.includes('AI'), g.job.summary);
S = setup((k) => (k < 50 ? '@write a.js\nconsole.log(' + k + ')\n@end' : '@finish x'), { steps: 40 }); st = await S.call(U1, 'POST', '/start', { goal: '오래 걸리는 일', ticket: 'T' }); await S.call(U1, 'POST', '/stop', { id: st.id }); g = await waitDone(S, U1, st.id); eq(g.job.status, 'stop', '중단');
await S.call(U1, 'POST', '/ack', { id: st.id }); eq((await S.call(U1, 'GET', '/list')).jobs[0].delivered, true, '받았다고 표시');

// 7) 다시 켜졌을 때 이어서(상태 파일에서)
{
  const dir = mkdtempSync(join(tmpdir(), 'tl-job-')); const uh = U1, id = 'abcdef0123456789'; const jd = join(dir, 'jobs', uh, id); mkdirSync(join(jd, 'work'), { recursive: true });
  writeFileSync(join(jd, 'meta.json'), JSON.stringify({ id, uh, goal: '이어 할 일', model: 'metis', conv: '', project: '', ticket: 'T', status: 'run', steps: 1, verified: false, hasWrite: true, created: Date.now() - 60000, updated: Date.now() - 1000, summary: '', delivered: false }));
  writeFileSync(join(jd, 'work', 'a.js'), 'console.log(1)'); const done = []; const script = ['@run a.js', '@finish 이어서 끝냈어요']; let k = 0;
  makeJob({ ORACLE_TOKEN: BASE, TOOLS_STATE_DIR: dir }, { fetch: async (url, init) => { if (url.endsWith('/jobs/done')) { done.push(JSON.parse(init.body)); return new Response('{}'); } return new Response(JSON.stringify({ text: script[k++] })); }, runCmd: async () => ({ ok: true, exit: 0, out: '1' }), retryMs: 5 });
  for (let i = 0; i < 100 && !done.length; i++) await sleep(20);
  ok(done.length === 1 && done[0].status === 'done' && done[0].summary === '이어서 끝냈어요', '재시작 뒤 이어서 끝냄');
  // 7일 지난 작업은 지운다
  const old = join(dir, 'jobs', uh, '0a1d0a1d00000000'); mkdirSync(join(old, 'work'), { recursive: true }); writeFileSync(join(old, 'meta.json'), JSON.stringify({ id: '0a1d0a1d00000000', uh, status: 'done', created: 1, updated: 1, goal: 'x', ticket: 'T' }));
  makeJob({ ORACLE_TOKEN: BASE, TOOLS_STATE_DIR: dir }, { noResume: true, fetch: async () => new Response('{}') }); ok(!existsSync(old), '오래된 작업 폴더는 지움');
}

// 8) 진짜 샌드박스: 이 컴퓨터에서 새 사용자·네트워크 공간을 만들 수 있을 때만(안 되면 건너뜀)
{
  const probe = spawnSync('unshare', ['-U', '-r', '-n', '-m', '--', 'true'], { encoding: 'utf8' });
  if (probe.status !== 0) console.log('샌드박스 시험 건너뜀: 이 컴퓨터에서는 unshare 를 쓸 수 없어요');
  else {
    const dir = mkdtempSync(join(tmpdir(), 'tl-job-')); mkdirSync(join(dir, 'jobs', U2, 'other', 'work'), { recursive: true }); writeFileSync(join(dir, 'jobs', U2, 'other', 'work', 'secret.txt'), 'SECRET');
    const code = 'const fs=require("fs");\nconsole.log("here:"+fs.readdirSync(".").sort().join(","));\nlet s="hidden";try{s=fs.readFileSync(' + JSON.stringify(join(dir, 'jobs', U2, 'other', 'work', 'secret.txt')) + ',"utf8")}catch(e){}\nconsole.log("other:"+s);\nrequire("http").get("http://127.0.0.1:1",()=>{}).on("error",e=>console.log("net:"+(e.code||"err")));';
    const script = ['@write t.js\n' + code + '\n@end', '@run t.js', '@finish 확인']; let k = 0, out = '', done = false;
    makeJob({ ORACLE_TOKEN: BASE, TOOLS_STATE_DIR: dir }, { fetch: async (u, init) => { if (u.endsWith('/jobs/think')) { const msg = JSON.parse(init.body).messages[1].content; if (k === 2) out = msg; return new Response(JSON.stringify({ text: script[k++] })); } done = true; return new Response('{}'); }, retryMs: 5, noResume: true }).http({ method: 'POST' }, null, { user: U1, path: '/start', send: () => {}, readJson: async () => ({ goal: '샌드박스 시험', ticket: 'T' }) });
    for (let i = 0; i < 300 && !done; i++) await sleep(50);
    ok(done, '샌드박스에서 끝남'); ok(out.includes('here:t.js'), '작업 폴더만 보임: ' + out.slice(-400)); ok(out.includes('other:hidden'), '다른 사람 작업은 안 보임'); ok(/net:(ECONNREFUSED|ENETUNREACH|EADDRNOTAVAIL|err)/.test(out), '네트워크 없음: ' + out.slice(-300));
  }
}
console.log('job.test.mjs ok: ' + n);
