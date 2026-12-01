// 실행: node worker/knowledge/hfconn.test.mjs   (Hugging Face Hub API 는 가짜. 실제로는 아무데도 부르지 않는다)
// 연결(토큰 모양, write 토큰은 넓다고 알림), 검색(토큰 없이 공개 자료, 분당 한도), 내 저장소 목록, 저장소 만들기 계획·실행, 공개 범위 바꾸기(공개로 바꾸면 빨강+이름 입력), 남의 저장소 거절, 한도.
import assert from 'node:assert';
import { db, call, install, json, uid } from './connfake.mjs';
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
const TOKEN = 'hf_' + 'aBcDeFgHiJ'.repeat(3), WRITE = 'hf_' + 'WrItEwRiTe'.repeat(3);
const hub = { calls: [], repos: { 'me/pet-model': { id: 'me/pet-model', private: true, downloads: 3, likes: 1 }, 'me/open-data': { id: 'me/open-data', private: false } }, created: [], settings: [], role: 'fineGrained' };
install(async (url, init, body, h, method) => {
  if (!url.startsWith('https://huggingface.co/api')) return null;
  const p = url.slice('https://huggingface.co/api'.length); hub.calls.push({ p, method, auth: h.authorization });
  if (p === '/whoami-v2') return /Bearer hf_/.test(String(h.authorization || '')) ? json({ name: 'me', auth: { accessToken: { role: h.authorization.includes('WrItEwRiTe') ? 'write' : hub.role } } }) : json({ error: 'no' }, 401);
  if (p.startsWith('/models?search=')) return json([{ id: 'org/best-model', downloads: 1000, likes: 50, pipeline_tag: 'text-generation', lastModified: '2026-01-01T00:00:00Z' }, { modelId: 'org/second', downloads: 5 }, { nothing: 1 }]);
  if (p.startsWith('/datasets?search=')) return json([{ id: 'org/ds', downloads: 9 }]);
  const mine = /^\/(models|datasets|spaces)\?author=me/.exec(p);
  if (mine) return /Bearer hf_/.test(String(h.authorization || '')) ? json(mine[1] === 'models' ? [hub.repos['me/pet-model']] : mine[1] === 'datasets' ? [hub.repos['me/open-data']] : []) : json({}, 401);
  if (p === '/repos/create' && method === 'POST') { if (body.name === 'taken') return json({ error: 'exists' }, 409); hub.created.push(body); return json({ url: 'https://huggingface.co/me/' + body.name }); }
  let m = /^\/(models|datasets)\/me\/([^/]+)$/.exec(p);
  if (m && method === 'GET') { const r = hub.repos['me/' + m[2]]; return r ? json(r) : json({ error: 'nf' }, 404); }
  m = /^\/(models|datasets)\/me\/([^/]+)\/settings$/.exec(p);
  if (m && method === 'PUT') { hub.settings.push({ repo: 'me/' + m[2], ...body }); hub.repos['me/' + m[2]].private = body.private; return json({}); }
  return null;
});

// ── 연결 ──
let r = await call('/connections/put', { service: 'huggingface', token: 'hf_short' }); ok(r.j.error === 'token' || r.j.error === 'rejected', '짧은 토큰');
r = await call('/connections/put', { service: 'huggingface', token: 'xx_' + 'a'.repeat(30) }); ok(r.j.error === 'rejected', 'hf_ 가 아니면 거절');
r = await call('/connections/put', { service: 'huggingface', token: WRITE }); ok(r.j.ok === false && r.j.error === 'wide', 'write 토큰은 넓다고 알린다');
r = await call('/connections/put', { service: 'huggingface', token: TOKEN }); ok(r.j.ok && r.j.label === 'me' && r.j.meta.user === 'me', '세분화 토큰은 바로 연결');
ok(!JSON.stringify(db.taloric_connections).includes(TOKEN) && !JSON.stringify((await call('/connections/list', {})).j).includes(TOKEN), '토큰은 암호문, 목록에 없다');
// ── 검색 ──
r = await call('/connections/hfsearch', { q: 'llama', type: 'model' }); ok(r.j.items.length === 2 && r.j.items[0].id === 'org/best-model' && r.j.items[0].tag === 'text-generation' && r.j.items[1].id === 'org/second', '모델 검색(이상한 줄은 뺀다)');
ok(hub.calls.filter((c) => c.p.startsWith('/models?search=')).every((c) => !c.auth), '검색에는 내 토큰을 보내지 않는다(공개 자료)');
r = await call('/connections/hfsearch', { q: 'x', type: 'dataset' }); ok(r.j.items[0].id === 'org/ds', '데이터셋 검색');
r = await call('/connections/hfsearch', { q: '  ' }); ok(r.s === 400, '빈 검색어');
for (let i = 0; i < 20; i++) await call('/connections/hfsearch', { q: 'z' }); r = await call('/connections/hfsearch', { q: 'z' }); ok(r.s === 429, '검색 분당 한도');
// ── 내 저장소 ──
r = await call('/connections/hfmine', {}); ok(r.j.user === 'me' && r.j.models[0].private === true && r.j.datasets[0].id === 'me/open-data' && r.j.spaces.length === 0, '내 저장소 목록(비공개 표시)');
// ── 만들기 ──
r = await call('/connections/hfplan', { kind: 'create', type: 'model', name: 'my model' }); ok(r.j.status === 'blocked', '이름 규칙');
r = await call('/connections/hfplan', { kind: 'create', type: 'space', name: 'a-space' }); ok(r.j.status === 'blocked', '스페이스는 아직 안 만든다');
r = await call('/connections/hfplan', { kind: 'create', type: 'model', name: 'pet-model' }); ok(r.j.status === 'exists', '있는 이름');
r = await call('/connections/hfplan', { kind: 'create', type: 'model', name: 'new-model' }); ok(r.j.status === 'plan' && r.j.private === true && !r.j.red && hub.created.length === 0, '새 저장소 카드: 기본은 비공개, 누르기 전엔 만들지 않는다');
const planC = r.j;
r = await call('/connections/hfrun', { kind: 'create', plan_id: planC.plan_id, hash: 'f'.repeat(64) }); ok(r.s === 410 && hub.created.length === 0, '지문이 다르면 거절');
r = await call('/connections/hfrun', { kind: 'create', plan_id: planC.plan_id, hash: planC.hash }); ok(r.j.ok && r.j.repo === 'me/new-model' && hub.created[0].private === true && hub.created[0].type === 'model', '만들기 실행');
r = await call('/connections/hfrun', { kind: 'create', plan_id: planC.plan_id, hash: planC.hash }); ok(r.s === 409 && hub.created.length === 1, '두 번 눌러도 한 번만');
r = await call('/connections/hfplan', { kind: 'create', type: 'dataset', name: 'pub-data', private: false }); const planP = r.j; ok(planP.status === 'plan' && planP.private === false, '공개로 만들겠다고 하면 공개');
// ── 공개 범위 ──
r = await call('/connections/hfplan', { kind: 'visibility', type: 'model', repo: 'other/their-model', private: true }); ok(r.j.status === 'blocked', '남의 저장소는 못 바꾼다');
r = await call('/connections/hfplan', { kind: 'visibility', type: 'model', repo: 'me/nope', private: true }); ok(r.j.status === 'nofound', '없는 저장소');
r = await call('/connections/hfplan', { kind: 'visibility', type: 'model', repo: 'me/pet-model', private: true }); ok(r.j.status === 'same', '이미 그 상태');
r = await call('/connections/hfplan', { kind: 'visibility', type: 'model', repo: 'me/pet-model', private: false }); const planV = r.j;
ok(planV.status === 'plan' && planV.red === true && hub.settings.length === 0, '비공개 → 공개는 빨강 카드');
r = await call('/connections/hfrun', { kind: 'visibility', plan_id: planV.plan_id, hash: planV.hash }); ok(r.s === 400 && r.j.error === 'confirm' && hub.settings.length === 0, '저장소 이름을 쳐야 한다');
r = await call('/connections/hfrun', { kind: 'visibility', plan_id: planV.plan_id, hash: planV.hash, confirm: 'ME/Pet-Model' }); ok(r.j.ok && hub.settings.length === 1 && hub.settings[0].private === false, '이름을 맞게 치면 실행');
r = await call('/connections/hfplan', { kind: 'visibility', type: 'model', repo: 'me/pet-model', private: true }); const planB = r.j; ok(planB.status === 'plan' && planB.red === false, '공개 → 비공개는 빨강 아님');
r = await call('/connections/hfrun', { kind: 'visibility', plan_id: planB.plan_id, hash: planB.hash }); ok(r.j.ok && hub.settings[1].private === true, '비공개로 되돌리기');
// ── 연결을 바꾸면 이전 계획 무효, 한도, 해제 ──
r = await call('/connections/hfplan', { kind: 'create', type: 'model', name: 'later-model' }); const planL = r.j;
await call('/connections/put', { service: 'huggingface', token: TOKEN });
r = await call('/connections/hfrun', { kind: 'create', plan_id: planL.plan_id, hash: planL.hash }); ok(r.j.error === 'changed' && hub.created.length === 1, '그새 연결을 바꿨으면 계획은 못 쓴다');
db.taloric_conn_log.push(...Array.from({ length: 20 }, () => ({ user_id: uid, service: 'huggingface', kind: 'write', ref: 'x', created_at: new Date().toISOString() })));
r = await call('/connections/hfplan', { kind: 'create', type: 'model', name: 'over-limit' }); ok(r.s === 429, '하루 한도');
ok(!JSON.stringify(db.taloric_plans).includes(TOKEN) && !JSON.stringify(db.taloric_conn_log).includes(TOKEN), '계획과 기록에 토큰이 없다');
await call('/connections/remove', { service: 'huggingface' }); r = await call('/connections/hfmine', {}); ok(r.j.error === 'unlinked', '해제하면 연결 없음');
console.log('hfconn.test.mjs OK (' + n + ')');
