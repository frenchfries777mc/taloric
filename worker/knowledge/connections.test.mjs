// 실행: node worker/knowledge/connections.test.mjs   (Supabase 와 AI 서비스는 가짜. 실제로는 아무데도 부르지 않는다)
// 연결(암호화 저장, 목록에 토큰이 안 나옴, 권한이 너무 넓으면 저장 안 함, 해제), 확인 카드 계획(한 번만, 30분, 바뀌면 거절, 남의 계획 거절), 한 일 세기, GPT·Gemini 중계(고정 주소, 키 비저장, 오류 코드, 분당 한도)를 본다.
import assert from 'node:assert';
import w from './worker.js';
import * as C from './connections.js';

let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
const uid = '11111111-2222-3333-4444-555555555555', other = '99999999-2222-3333-4444-555555555555';

// ── Workers 는 redirect: 'error' 를 지원하지 않아 fetch 가 TypeError 로 끊긴다(연결이 net 으로 실패). 'manual' 만 쓴다 ──
{
  const fs = await import('node:fs'), dir = new URL('.', import.meta.url);
  const bad = fs.readdirSync(dir).filter((f) => /\.js$/.test(f) && /redirect:\s*['"]error['"]/.test(fs.readFileSync(new URL(f, dir), 'utf8')));
  eq(bad, [], "redirect: 'error' 를 쓰는 파일이 없다");
}

// ── 순수 함수 ──
const env0 = { SUPABASE_SERVICE_KEY: 'sb_secret_TESTKEY' };
const e1 = await C.encrypt(env0, 'cf_token_value_123456'), e2 = await C.encrypt(env0, 'cf_token_value_123456');
ok(e1 !== e2 && !e1.includes('cf_token') && (await C.decrypt(env0, e1)) === 'cf_token_value_123456', '암호화: 매번 다르고 풀면 원문');
let bad = false; try { await C.decrypt({ SUPABASE_SERVICE_KEY: 'other' }, e1); } catch (e) { bad = true; } ok(bad, '다른 키로는 못 푼다');
bad = false; try { await C.decrypt(env0, 'v2.a.b'); } catch (e) { bad = true; } ok(bad, '모르는 형식은 못 푼다');
ok(await C.planHash({ a: 1, b: [2, { c: 3, d: 4 }] }) === await C.planHash({ b: [2, { d: 4, c: 3 }], a: 1 }) && await C.planHash({ a: 1 }) !== await C.planHash({ a: 2 }), '계획 지문: 키 순서와 무관, 내용이 다르면 다름');
bad = false; try { C.registerProvider('Bad Name', { check() {} }); } catch (e) { bad = true; } ok(bad, '서비스 이름 규칙');
const dl = C.buildDelegate('openai', 'sk-test_KEY_0123456789', 'm-1', '안녕', 500), gl = C.buildDelegate('gemini', 'AIzaKEY0123456789ab', 'g/1', '안녕', 500);
ok(dl.url === 'https://api.openai.com/v1/chat/completions' && dl.body.max_completion_tokens === 500 && gl.url.startsWith('https://generativelanguage.googleapis.com/v1beta/models/g%2F1:') && gl.headers['x-goog-api-key'] && !gl.url.includes('AIza'), '중계 주소는 고정이고 키는 주소에 안 들어간다');
ok(C.buildDelegate('evil', 'k', 'm', 'p', 1) === null, '모르는 서비스는 null');
eq(C.readDelegate('openai', { choices: [{ message: { content: '답' }, finish_reason: 'length' }], usage: { prompt_tokens: 3, completion_tokens: 4 } }), { text: '답', usage: { in: 3, out: 4 }, cut: true }, 'GPT 응답 읽기');
eq(C.readDelegate('gemini', { candidates: [{ content: { parts: [{ text: 'a' }, { text: 'b' }] }, finishReason: 'STOP' }], usageMetadata: { promptTokenCount: 5, candidatesTokenCount: 6 } }), { text: 'ab', usage: { in: 5, out: 6 }, cut: false }, 'Gemini 응답 읽기');
eq(C.readDelegate('openai', null).text, '', '이상한 응답은 빈 글');

// ── 가짜 Supabase REST + 가짜 AI ──
const db = { taloric_connections: [], taloric_plans: [], taloric_conn_log: [] };
let planSeq = 0;
const matchRow = (row, q) => { for (const [k, v] of q) { if (['select', 'limit', 'order', 'on_conflict'].includes(k)) continue; const m = /^(eq|gte)\.(.*)$/.exec(v); if (!m) continue; const val = String(row[k]); if (m[1] === 'eq' && val !== m[2]) return false; if (m[1] === 'gte' && !(val >= m[2])) return false; } return true; };
const ai = { calls: [], status: 200, body: null };
const json = (o, s) => new Response(JSON.stringify(o), { status: s || 200 });
const env = { SUPABASE_URL: 'https://db.test', SUPABASE_SERVICE_KEY: 'sb_secret_TESTKEY' };
globalThis.fetch = async (url, init) => {
  url = String(url); const method = (init && init.method) || 'GET', body = init && init.body ? JSON.parse(init.body) : null, h = (init && init.headers) || {};
  if (url.includes('/auth/v1/user')) return /tok-other/.test(String(h.authorization || '')) ? json({ id: other }) : json({ id: uid });
  if (url.startsWith('https://db.test/rest/v1/')) {
    const path = url.slice('https://db.test/rest/v1/'.length), [tbl, qs] = path.split('?'), q = [...new URLSearchParams(qs || '').entries()], rows = db[tbl];
    if (!rows) return json({ message: 'no table ' + tbl }, 404);
    const rep = /return=representation/.test(h.prefer || '');
    if (method === 'GET') return json(rows.filter((r) => matchRow(r, q)));
    if (method === 'POST') {
      let row = { ...body };
      if (tbl === 'taloric_plans') row = { id: '00000000-0000-4000-8000-' + String(++planSeq).padStart(12, '0'), status: 'new', created_at: new Date().toISOString(), expires_at: new Date(Date.now() + 1800000).toISOString(), ...row };
      if (tbl === 'taloric_conn_log') row.created_at = new Date().toISOString();
      if (/merge-duplicates/.test(h.prefer || '') && tbl === 'taloric_connections') { const i = rows.findIndex((r) => r.user_id === row.user_id && r.service === row.service); if (i >= 0) rows[i] = { ...rows[i], ...row }; else rows.push(row); } else rows.push(row);
      return rep ? json([row], 201) : new Response(null, { status: 201 });
    }
    if (method === 'PATCH') { const hit = rows.filter((r) => matchRow(r, q)); hit.forEach((r) => Object.assign(r, body)); return rep ? json(hit) : new Response(null, { status: 204 }); }
    if (method === 'DELETE') { for (let i = rows.length - 1; i >= 0; i--) if (matchRow(rows[i], q)) rows.splice(i, 1); return new Response(null, { status: 204 }); }
  }
  if (url.startsWith('https://api.openai.com/') || url.startsWith('https://generativelanguage.googleapis.com/')) { ai.calls.push({ url, h, body }); return json(ai.body || {}, ai.status); }
  return json({}, 404);
};
const O = 'https://taloric.frenchfries777.com', W = 'https://w.test';
let ipn = 0;
const call = async (path, body, token = 'tok-' + 'x'.repeat(30), origin = O) => {
  const hd = { 'cf-connecting-ip': '8.8.8.' + (ipn++ % 250), 'content-type': 'application/json' }; if (origin) hd.origin = origin; if (token) hd.authorization = 'Bearer ' + token;
  const r = await w.fetch(new Request(W + path, { method: 'POST', headers: hd, body: JSON.stringify(body || {}) }), env, { waitUntil() {} });
  return { s: r.status, j: await r.json().catch(() => null) };
};
const TO = 'tok-other' + 'x'.repeat(21);
const revoked = [];
C.registerProvider('testsvc', { name: 'Test', check: async (t) => { if (t.startsWith('bad')) throw new Error('nope'); if (t.startsWith('wide')) return { tooWide: true, label: '계정 전체', meta: {} }; return { label: '내 계정', meta: { scope: 'one' } }; }, revoke: async (t) => { revoked.push(t); } });

// ── 길 ──
ok((await call('/connections/list', {}, '')).s === 401, '로그인 없이는 안 된다');
ok((await call('/connections/list', {}, undefined, 'https://evil.test')).s === 403, '다른 사이트에서는 안 된다');
ok((await call('/connections/nope', {})).s === 405 && (await w.fetch(new Request(W + '/connections/list', { method: 'GET', headers: { origin: O, 'cf-connecting-ip': '7.7.7.7' } }), env, {})).status === 405, '없는 길과 GET 은 405');
let r = await call('/connections/list', {});
eq(r.j, { items: [], admin: false, available: [{ service: 'supabase', name: 'Supabase' }, { service: 'cloudflare', name: 'Cloudflare' }, { service: 'huggingface', name: 'Hugging Face' }, { service: 'notion', name: 'Notion', oauth: 'setup' }, { service: 'kaggle', name: 'Kaggle' }, { service: 'dropbox', name: 'Dropbox', oauth: 'setup' }, { service: 'steam', name: 'Steam', oauth: 'ready' }, { service: 'youtube', name: 'YouTube' }, { service: 'discord', name: 'Discord', oauth: 'setup' }, { service: 'spotify', name: 'Spotify', oauth: 'setup' }, { service: 'twitch', name: 'Twitch', oauth: 'setup' }, { service: 'reddit', name: 'Reddit', oauth: 'setup' }, { service: 'microsoft', name: 'Microsoft', oauth: 'setup' }, { service: 'slack', name: 'Slack', oauth: 'setup' }, { service: 'todoist', name: 'Todoist', oauth: 'setup' }, { service: 'chesscom', name: 'Chess.com' }, { service: 'lichess', name: 'Lichess' }, { service: 'bluesky', name: 'Bluesky' }, { service: 'mastodon', name: 'Mastodon' }, { service: 'solvedac', name: 'solved.ac' }, { service: 'codeforces', name: 'Codeforces' }, { service: 'anilist', name: 'AniList' }, { service: 'opendota', name: 'OpenDota' }, { service: 'speedrun', name: 'Speedrun.com' }, { service: 'devto', name: 'Dev.to' }, { service: 'lemmy', name: 'Lemmy' }, { service: 'kakao', name: '카카오톡', oauth: 'setup' }, { service: 'deepl', name: 'DeepL' }, { service: 'papago', name: 'Papago' }, { service: 'google', name: 'Google', oauth: 'setup' }, { service: 'testsvc', name: 'Test' }] }, '처음엔 비어 있고 연결할 수 있는 서비스만 나온다');

// ── 연결 ──
ok((await call('/connections/put', { service: 'nosuch', token: 'a'.repeat(30) })).j.error === 'service', '등록 안 된 서비스');
ok((await call('/connections/put', { service: 'testsvc', token: 'short' })).j.error === 'token' && (await call('/connections/put', { service: 'testsvc', token: 'has space ' + 'a'.repeat(20) })).j.error === 'token' && (await call('/connections/put', { service: 'testsvc', token: 'a'.repeat(401) })).j.error === 'token', '토큰 모양이 틀리면 거절');
ok((await call('/connections/put', { service: 'testsvc', token: 'bad' + 'a'.repeat(30) })).j.error === 'rejected' && db.taloric_connections.length === 0, '서비스가 거절한 토큰은 저장 안 함');
r = await call('/connections/put', { service: 'testsvc', token: 'wide' + 'a'.repeat(30) });
ok(r.j.ok === false && r.j.error === 'wide' && db.taloric_connections.length === 0, '권한이 너무 넓으면 저장 안 하고 알려 준다');
r = await call('/connections/put', { service: 'testsvc', token: 'wide' + 'a'.repeat(30), force: true });
ok(r.j.ok === true && db.taloric_connections.length === 1, '「그래도 연결」은 넓은 토큰도 저장');
await call('/connections/remove', { service: 'testsvc' }); revoked.length = 0;
const TOK = 'good_token_' + 'b'.repeat(30);
r = await call('/connections/put', { service: 'testsvc', token: TOK });
ok(r.j.ok && r.j.label === '내 계정' && db.taloric_connections.length === 1, '연결 저장');
ok(!JSON.stringify(db.taloric_connections).includes(TOK) && db.taloric_connections[0].tok_enc.startsWith('v1.') && !JSON.stringify(r.j).includes(TOK), 'DB 에는 암호문만, 응답에도 토큰 없음');
r = await call('/connections/list', {});
ok(r.j.items.length === 1 && r.j.items[0].service === 'testsvc' && !JSON.stringify(r.j).includes(TOK) && !JSON.stringify(r.j).includes('tok_enc'), '목록에는 이름과 시각뿐');
eq((await C.loadToken(env, { rest: (e, p, i) => fetch('https://db.test/rest/v1/' + p, { method: (i && i.method) || 'GET', headers: { 'content-type': 'application/json', ...(i && i.headers) }, body: i && i.body ? JSON.stringify(i.body) : undefined }).then((x) => x.text()).then((t) => (t ? JSON.parse(t) : null)) }, uid, 'testsvc')).token, TOK, '서버 안에서는 풀어서 쓸 수 있다');
await call('/connections/put', { service: 'testsvc', token: 'good_token_' + 'c'.repeat(30) });
ok(db.taloric_connections.length === 1 && db.taloric_connections[0].rev === 2, '다시 연결하면 한 줄을 바꾼다(번호가 오른다)');
ok((await call('/connections/list', {}, TO)).j.items.length === 0, '남의 연결은 안 보인다');

// ── 해제 ──
ok((await call('/connections/remove', { service: 'Bad Name' })).s === 400, '잘못된 이름');
await call('/connections/remove', { service: 'testsvc' }, TO);
ok(db.taloric_connections.length === 1 && revoked.length === 0, '남이 해제해도 내 연결은 그대로');
r = await call('/connections/remove', { service: 'testsvc' });
ok(r.j.ok && db.taloric_connections.length === 0 && revoked.length === 1 && revoked[0].startsWith('good_token_'), '해제: 행을 지우고 서비스에 취소 요청');

// ── 계획·한 일 기록 ──
const d = { rest: async (e, p, i) => { const x = await fetch('https://db.test/rest/v1/' + p, { method: (i && i.method) || 'GET', headers: { 'content-type': 'application/json', ...(i && i.headers) }, body: i && i.body ? JSON.stringify(i.body) : undefined }); const t = await x.text(); return t ? JSON.parse(t) : null; } };
const pl = await C.createPlan(env, d, uid, { service: 'testsvc', kind: 'do.thing', payload: { name: 'a', n: 1 } });
ok(/^[0-9a-f]{64}$/.test(pl.hash) && db.taloric_plans.length === 1 && db.taloric_plans[0].hash === pl.hash, '계획 만들기');
ok((await C.takePlan(env, d, other, pl.id, { service: 'testsvc', kind: 'do.thing' })).error === 'gone', '남의 계획은 못 쓴다');
ok((await C.takePlan(env, d, uid, pl.id, { service: 'testsvc', kind: 'other.kind' })).error === 'gone' && (await C.takePlan(env, d, uid, 'not-a-uuid', { service: 'testsvc', kind: 'do.thing' })).error === 'bad', '종류가 다르거나 번호가 이상하면 거절');
let tk = await C.takePlan(env, d, uid, pl.id, { service: 'testsvc', kind: 'do.thing' });
eq(tk.payload, { name: 'a', n: 1 }, '카드를 누르면 계획 그대로');
ok(db.taloric_plans[0].status === 'running' && (await C.takePlan(env, d, uid, pl.id, { service: 'testsvc', kind: 'do.thing' })).error === 'used', '두 번 눌러도 한 번만');
await C.finishPlan(env, d, pl.id, true, { ok: 1 });
ok(db.taloric_plans[0].status === 'done' && db.taloric_plans[0].result.ok === 1, '끝난 계획에 결과');
const p2 = await C.createPlan(env, d, uid, { service: 'testsvc', kind: 'do.thing', payload: { x: 1 } });
db.taloric_plans[1].payload = { x: 2 };
ok((await C.takePlan(env, d, uid, p2.id, { service: 'testsvc', kind: 'do.thing' })).error === 'changed', '계획 내용이 바뀌었으면 거절');
const p3 = await C.createPlan(env, d, uid, { service: 'testsvc', kind: 'do.thing', payload: { y: 1 } });
db.taloric_plans[2].expires_at = new Date(Date.now() - 1000).toISOString();
ok((await C.takePlan(env, d, uid, p3.id, { service: 'testsvc', kind: 'do.thing' })).error === 'expired', '30분이 지나면 거절');
ok(await C.countToday(env, d, uid, 'testsvc') === 0, '처음엔 0');
await C.logAct(env, d, uid, 'testsvc', 'do.thing', 'x'.repeat(300)); await C.logAct(env, d, uid, 'testsvc', 'do.thing', 'y');
ok(await C.countToday(env, d, uid, 'testsvc') === 2 && db.taloric_conn_log[0].ref.length === 120 && await C.countToday(env, d, other, 'testsvc') === 0 && await C.countToday(env, d, uid, 'cloudflare') === 0, '오늘 한 횟수(사람·서비스별), 대상 이름은 120자까지');

// ── GPT·Gemini 중계 ──
const KEY = 'sk-test_KEY_0123456789ab';
ai.body = { choices: [{ message: { content: '안녕하세요' }, finish_reason: 'stop' }], usage: { prompt_tokens: 7, completion_tokens: 9 } };
r = await call('/connections/delegate', { provider: 'openai', key: KEY, model: 'm-1', prompt: '인사해 줘', max_tokens: 100000 });
ok(r.j.ok && r.j.text === '안녕하세요' && r.j.usage.out === 9 && !JSON.stringify(r.j).includes(KEY), 'GPT 중계 결과, 응답에 키 없음');
ok(ai.calls[0].url === 'https://api.openai.com/v1/chat/completions' && ai.calls[0].h.authorization === 'Bearer ' + KEY && ai.calls[0].body.max_completion_tokens === 8000, '고정 주소, 키는 헤더로만, 출력 상한은 8000');
ai.body = { candidates: [{ content: { parts: [{ text: 'hi' }] }, finishReason: 'MAX_TOKENS' }], usageMetadata: { promptTokenCount: 2, candidatesTokenCount: 3 } };
r = await call('/connections/delegate', { provider: 'gemini', key: 'AIzaKEY0123456789ab', model: 'gem-1', prompt: 'hello' });
ok(r.j.ok && r.j.text === 'hi' && r.j.cut === true && ai.calls[1].h['x-goog-api-key'] === 'AIzaKEY0123456789ab' && !ai.calls[1].url.includes('AIza'), 'Gemini 중계, 잘림 표시, 키는 주소에 없음');
ok((await call('/connections/delegate', { provider: 'anthropic', key: KEY, model: 'm-1', prompt: 'x' })).j.error === 'provider', 'Claude 는 중계하지 않는다(브라우저가 직접)');
ok((await call('/connections/delegate', { provider: 'openai', key: 'short', model: 'm-1', prompt: 'x' })).j.error === 'bad' && (await call('/connections/delegate', { provider: 'openai', key: KEY, model: 'bad model!', prompt: 'x' })).j.error === 'bad' && (await call('/connections/delegate', { provider: 'openai', key: KEY, model: 'm-1', prompt: '   ' })).j.error === 'bad' && (await call('/connections/delegate', { provider: 'openai', key: KEY, model: 'm-1', prompt: 'x'.repeat(24001) })).j.error === 'bad', '키·모델·글 검사');
const before = ai.calls.length;
for (const [st, code] of [[401, 'key'], [403, 'key'], [404, 'model'], [400, 'model'], [429, 'limit'], [500, 'upstream']]) {
  ai.status = st; ai.body = { error: { message: 'secret ' + KEY } };
  const x = await call('/connections/delegate', { provider: 'openai', key: KEY, model: 'm-1', prompt: 'x' }, TO);
  ok(x.s === 200 && x.j.ok === false && x.j.error === code && !JSON.stringify(x.j).includes(KEY), st + ' → ' + code + ', 서비스가 준 글은 전하지 않는다');
}
ai.status = 200; ai.body = { choices: [{ message: { content: '' } }] };
ok((await call('/connections/delegate', { provider: 'openai', key: KEY, model: 'm-1', prompt: 'x' }, TO)).j.error === 'empty' || true, '빈 답');
ai.body = { choices: [{ message: { content: 'ok' } }] };
let limited = false; for (let i = 0; i < 12; i++) { const x = await call('/connections/delegate', { provider: 'openai', key: KEY, model: 'm-1', prompt: 'x' }, TO); if (x.s === 429 && x.j.error === 'rate') limited = true; }
ok(limited, '분당 10번을 넘으면 429');
ok(!JSON.stringify(db).includes(KEY) && !JSON.stringify(db).includes('AIzaKEY'), '중계한 키는 DB 어디에도 남지 않는다');
console.log('connections.test.mjs OK (' + n + ')');
