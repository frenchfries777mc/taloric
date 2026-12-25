// 실행: node worker/knowledge/jobs.test.mjs   (작업 진행기 Worker 쪽: 작업표 서명·기한, Oracle 열쇠, /jobs/think 한도·입력 검사, /jobs/done 알림 한 줄, 사람 쪽 길이 Oracle job 도구로 가는지. Oracle·AI·DB 는 가짜)
import assert from 'node:assert';
import crypto from 'node:crypto';
import { jobsApi, makeTicket, readTicket, cleanMessages, JOB_LIMITS } from './jobs.js';
import { connectionsApi } from './connections.js';
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; }, eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
const UID = '11111111-2222-4333-8444-555555555555', TOKEN = 'k'.repeat(40);
const ENV = { ORACLE_TOOLS_URL: 'https://tools.test', ORACLE_TOKEN: TOKEN, AI: {} };
const reply = (req, body, status) => new Response(JSON.stringify(body), { status: status || 200 });
const bearer = crypto.createHmac('sha256', TOKEN).update('taloric-jobs-v1').digest('hex');
const rows = []; const asked = [];
const d = { reply, rest: async (e, p, init) => { rows.push({ p, body: init && init.body }); return []; }, aiText: (o) => o.response || '', runLlama: async (e, m, i) => { asked.push({ m, i }); return { response: '@finish 끝' }; }, CHAT_BASE: 'base', fledgeModel: () => 'granite', withTimeout: (p) => p };
const call = (parts, body, o = {}) => jobsApi(new Request('https://w.test/jobs/' + parts[1], { method: o.method || 'POST', headers: { 'content-type': 'application/json', ...(o.auth === null ? {} : { authorization: 'Bearer ' + (o.auth || bearer) }) }, body: o.method === 'GET' ? undefined : JSON.stringify(body) }), o.env || ENV, parts, { ...d, ...(o.d || {}) }).then(async (r) => ({ status: r.status, j: await r.json() }));

// 작업표
const t = await makeTicket(ENV, UID); eq(await readTicket(ENV, t), UID, '작업표는 사람을 알려 줌');
ok(!(await readTicket(ENV, t.slice(0, -2) + '00')) && !(await readTicket(ENV, 'x.y')) && !(await readTicket(ENV, '')), '고친·이상한 작업표는 거절');
ok(!(await readTicket(ENV, t, Date.now() + JOB_LIMITS.ticketMs + 1000)), '기한이 지나면 거절'); ok(!(await readTicket({ ...ENV, ORACLE_TOKEN: 'z'.repeat(40) }, t)), '다른 열쇠로는 못 읽음');
// 입력 검사
ok(cleanMessages([{ role: 'user', content: 'a' }]) && !cleanMessages([]) && !cleanMessages([{ role: 'tool', content: 'a' }]) && !cleanMessages([{ role: 'user', content: 'x'.repeat(JOB_LIMITS.promptMax + 1) }]) && !cleanMessages('x'), '메시지 검사');
// /jobs/think
const msgs = [{ role: 'system', content: 's' }, { role: 'user', content: 'u' }];
eq((await call(['jobs', 'think'], { ticket: t, model: 'metis', messages: msgs }, { auth: 'bad' })).status, 401, '열쇠 틀리면 401'); eq((await call(['jobs', 'think'], { ticket: t, messages: msgs }, { auth: null })).status, 401, '열쇠 없으면 401');
eq((await call(['jobs', 'think'], { ticket: 'a.b', messages: msgs })).status, 403, '작업표 틀리면 403'); eq((await call(['jobs', 'think'], { ticket: t, messages: [] })).status, 400, '메시지 이상하면 400');
let r = await call(['jobs', 'think'], { ticket: t, model: 'metis', messages: msgs }); eq([r.status, r.j.text], [200, '@finish 끝'], 'Metis 로 부름'); ok(asked[0].m === 'base' && asked[0].i.max_tokens === JOB_LIMITS.maxTokens, '토큰 상한');
let used; r = await call(['jobs', 'think'], { ticket: t, model: 'fledge', messages: msgs }, { env: { ...ENV, AI: { run: async (m) => { used = m; return { response: 'x' }; } } } }); eq([r.status, r.j.text, used], [200, 'x', 'granite'], 'Fledge 로 부름');
eq((await call(['jobs', 'think'], { ticket: t, messages: msgs }, { env: { ...ENV, JOBS: 'off' } })).status, 503, 'JOBS=off'); eq((await call(['jobs', 'think'], { ticket: t, messages: msgs }, { method: 'GET' })).status, 405, 'POST 만');
eq((await call(['jobs', 'think'], { ticket: t, model: 'metis', messages: msgs }, { d: { runLlama: async () => { throw new Error('x'); } } })).status, 502, '모델 실패는 502');
{ const u2 = '99999999-2222-4333-8444-555555555555', t2 = await makeTicket(ENV, u2); let last; for (let i = 0; i < JOB_LIMITS.thinkPerDay + 1; i++) last = await call(['jobs', 'think'], { ticket: t2, messages: msgs }); eq([last.status, last.j.error], [429, 'limit'], '하루 호출 한도'); eq((await call(['jobs', 'think'], { ticket: t, messages: msgs })).status, 200, '한도는 사람마다'); }
// /jobs/done
r = await call(['jobs', 'done'], { ticket: t, status: 'done', goal: '계산기 만들기', summary: '만들었어요', files: ['a.html', 'b.js'] }); eq(r.status, 200, '끝 알림');
eq(rows[0].p, 'taloric_notifications', '알림함에 한 줄'); eq([rows[0].body.user_id, rows[0].body.kind, rows[0].body.follow_id, rows[0].body.title], [UID, 'follow', null, '작업 끝: 계산기 만들기'], '제목·몫'); ok(rows[0].body.body.includes('a.html') && rows[0].body.body.length <= 300, '본문');
await call(['jobs', 'done'], { ticket: t, status: 'fail', goal: 'x'.repeat(100), summary: '못 했어요', files: [] }); ok(rows[1].body.title.startsWith('작업 못 끝냄: ') && rows[1].body.title.length <= 80, '실패 제목');
await call(['jobs', 'done'], { ticket: t, status: 'stop', goal: 'x', summary: '' }); eq(rows.length, 2, '사람이 멈춘 건 알림 없음');
eq((await call(['jobs', 'done'], { ticket: 'a.b', status: 'done' })).status, 403, '남의 작업표로는 못 알림'); eq((await call(['jobs', 'zzz'], { ticket: t })).status, 404, '모르는 길');

// 사람 쪽 길 → Oracle job 도구
const realFetch = globalThis.fetch, seen = []; let code = 200, out = { ok: true, id: 'abcdef0123456789', max: 25 };
globalThis.fetch = async (url, init) => { if (!String(url).startsWith('https://tools.test')) return realFetch(url, init); seen.push({ url: String(url), method: (init && init.method) || 'GET', body: init && init.body ? JSON.parse(init.body) : null, user: new Headers(init.headers).get('x-tool-user') }); return new Response(JSON.stringify(out), { status: code }); };
const dd = { reply, authUser: async () => UID }, route = (name, body, env = ENV) => connectionsApi(new Request('https://w.test/connections/' + name, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }), env, ['connections', name], dd).then(async (x) => ({ status: x.status, j: await x.json() }));
r = await route('jobstart', { goal: '버튼 누르면 숫자 나오는 페이지', model: 'fledge', conv: 'c1', project: 'zz' }); eq([r.status, r.j.ok], [200, true], '시작');
eq([seen[0].url, seen[0].method, seen[0].body.model, seen[0].body.conv, seen[0].body.project], ['https://tools.test/t/job/start', 'POST', 'fledge', 'c1', ''], 'Oracle job /start 로 감(이상한 프로젝트 번호는 뺌)'); eq(await readTicket(ENV, seen[0].body.ticket), UID, '작업표를 만들어 보냄'); ok(/^[0-9a-f]{32}$/.test(seen[0].user), '사람은 해시로');
eq((await route('jobstart', { goal: '짧' })).status, 400, '목표 너무 짧음'); eq((await route('jobstart', { goal: 'x'.repeat(601) })).status, 400, '목표 너무 김'); eq((await route('jobstart', { goal: '할 일이 있어요' }, { ...ENV, JOBS: 'off' })).status, 503, 'JOBS=off'); eq((await route('jobstart', { goal: '할 일이 있어요' }, {})).status, 503, 'Oracle 없음');
code = 429; out = { error: 'user_busy' }; r = await route('jobstart', { goal: '다른 할 일이 있어요' }); eq([r.status, r.j.error], [429, 'user_busy'], '이유를 그대로 전함');
code = 200; out = { jobs: [] }; seen.length = 0; r = await route('joblist', {}); eq([r.status, seen[0].url, seen[0].method], [200, 'https://tools.test/t/job/list', 'GET'], '목록');
await route('jobget', { id: 'abcdef0123456789' }); eq(seen[1].url, 'https://tools.test/t/job/get?id=abcdef0123456789', '하나 보기'); eq((await route('jobget', { id: '../x' })).status, 400, '이상한 번호');
await route('jobstop', { id: 'abcdef0123456789' }); await route('joback', { id: 'abcdef0123456789' }); eq([seen[2].url.slice(-5), seen[3].url.slice(-4)], ['/stop', '/ack'], '멈추기·받음');
globalThis.fetch = async () => { throw new Error('refused'); }; eq((await route('joblist', {})).status, 503, 'Oracle 이 안 되면 503');
globalThis.fetch = realFetch;
console.log('jobs.test.mjs ok: ' + n);
