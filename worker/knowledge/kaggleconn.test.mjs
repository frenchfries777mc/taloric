// 실행: node worker/knowledge/kaggleconn.test.mjs   (Kaggle API 는 가짜. 실제로는 아무데도 부르지 않는다)
// 연결(「사용자이름:키」 모양, 틀린 키 거절), 내 노트북 목록, 실행 상태, 남의 노트북 거절, 분당 한도, 토큰 비노출, 학습 쪽이 읽는 저장 모양.
import assert from 'node:assert';
import { db, call, install, json, uid, env } from './connfake.mjs';
import { loadToken } from './connections.js';
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
const KEY = 'abcdef0123456789abcdef0123456789', TOKEN = 'me:' + KEY;
const kg = { calls: [] };
install(async (url, init, body, h) => {
  if (!url.startsWith('https://www.kaggle.com/api/v1')) return null;
  const p = url.slice('https://www.kaggle.com/api/v1'.length); kg.calls.push({ p, auth: h.authorization });
  if (h.authorization !== 'Basic ' + btoa(TOKEN)) return json({ code: 401 }, 401);
  if (p.startsWith('/kernels/list')) return json(p.includes('pageSize=1&') || p.endsWith('pageSize=1') ? [{ ref: 'me/lora-train' }] : [{ ref: 'me/lora-train', title: 'LoRA 학습', lastRunTime: '2026-12-01T00:00:00Z', enableGpu: true, isPrivate: true }, { ref: 'bad' }, { title: 'no ref' }]);
  if (p.startsWith('/kernels/status')) return json({ status: 'KernelWorkerStatus.COMPLETE', failureMessage: '' });
  return null;
});
let r = await call('/connections/put', { service: 'kaggle', token: 'me' }); ok(r.j.error === 'token' || r.j.error === 'rejected', '콜론이 없으면 거절');
r = await call('/connections/put', { service: 'kaggle', token: 'me:short' }); ok(r.j.error === 'token' || r.j.error === 'rejected', '짧은 키');
r = await call('/connections/put', { service: 'kaggle', token: 'me:' + 'z'.repeat(32) }); ok(r.j.error === 'rejected', '틀린 키는 Kaggle 이 401 → 거절');
r = await call('/connections/put', { service: 'kaggle', token: TOKEN }); ok(r.j.ok && r.j.label === 'me' && r.j.meta.user === 'me', '연결(사용자 이름이 이름표)');
ok(!JSON.stringify(db.taloric_connections).includes(KEY) && !JSON.stringify((await call('/connections/list', {})).j).includes(KEY), '키는 암호문, 목록에 없다');
const d = { rest: async (e, path, o) => (await fetch(env.SUPABASE_URL + '/rest/v1/' + path, { method: (o && o.method) || 'GET', headers: (o && o.headers) || {}, body: o && o.body ? JSON.stringify(o.body) : undefined })).json() };
const c = await loadToken(env, d, uid, 'kaggle').catch(() => null);
ok(c && c.token === TOKEN && c.meta.user === 'me', '학습 쪽이 읽는 모양: 「사용자이름:키」 한 줄 + meta.user');
r = await call('/connections/kagglelist', {}); ok(r.j.user === 'me' && r.j.items.length === 1 && r.j.items[0].slug === 'lora-train' && r.j.items[0].gpu === true && r.j.items[0].private === true, '내 노트북 목록(이상한 줄은 뺀다)');
r = await call('/connections/kagglestatus', { ref: 'me/lora-train' }); ok(r.j.status === 'complete' && r.j.ref === 'me/lora-train', '실행 상태');
r = await call('/connections/kagglestatus', { ref: 'other/their-kernel' }); ok(r.s === 400, '남의 노트북은 보지 않는다');
r = await call('/connections/kagglestatus', { ref: '../x' }); ok(r.s === 400, '이상한 이름');
for (let i = 0; i < 30; i++) await call('/connections/kagglelist', {}); r = await call('/connections/kagglelist', {}); ok(r.s === 429, '분당 한도');
ok(kg.calls.every((x) => x.auth === 'Basic ' + btoa('me:' + KEY) || x.auth === 'Basic ' + btoa('me:' + 'z'.repeat(32))), '인증은 Basic 만');
await call('/connections/remove', { service: 'kaggle' }); r = await call('/connections/kagglelist', {}); ok(r.j.error === 'unlinked', '해제하면 연결 없음');
console.log('kaggleconn.test.mjs OK (' + n + ')');
