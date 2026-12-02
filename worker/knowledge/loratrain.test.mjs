// 실행: node worker/knowledge/loratrain.test.mjs   (Kaggle 과 Cloudflare 는 가짜. 실제로는 아무데도 부르지 않는다)
// 학습 → 올리기 자동 흐름: 시작 조건, 노트북 껍데기, 상태 따라가기, 모양 5가지 올려 보기(3043 가려내기), 본 학습 자동 시작, 평가 기준으로 켜기, 실패 보고.
import assert from 'node:assert';
import { encrypt } from './connections.js';
import { chatLoraNow } from './worker.js';
import { TRAIN, bootstrapNotebook, kaggleCreds, kgStateOf, logTail, uploadAsset, advance, trainStart, trainState, activeLora, resetActiveCache, diagnose } from './loratrain.js';
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
const env = { SUPABASE_SERVICE_KEY: 'sb_secret_TESTKEY' }, uid = '11111111-2222-3333-4444-555555555555', ACC = 'a'.repeat(32);
const KEY = 'abcdef0123456789abcdef0123456789';

// ---- 가짜 표 ----
const db = { taloric_connections: [], taloric_train_jobs: [] };
let seq = 0;
const match = (row, q) => { for (const [k, v] of q) { if (['select', 'order', 'limit'].includes(k)) continue; let m;
  if ((m = /^eq\.(.*)$/.exec(v))) { if (String(row[k]) !== m[1]) return false; }
  else if ((m = /^in\.\((.*)\)$/.exec(v))) { if (!m[1].split(',').includes(String(row[k]))) return false; }
  else if (v === 'is.true') { if (row[k] !== true) return false; }
  else if (v === 'not.is.null') { if (row[k] == null) return false; } }
  return true; };
const d = {
  isAdmin: async (e, id) => id === uid,
  rest: async (e, path, o) => {
    const [tbl, qs] = path.split('?'), q = [...new URLSearchParams(qs || '').entries()], rows = db[tbl], m = (o && o.method) || 'GET';
    if (!rows) throw new Error('no table');
    if (m === 'GET') { let r = rows.filter((x) => match(x, q)); const lim = q.find((x) => x[0] === 'limit'); if (lim) r = r.slice(0, +lim[1]); return r.map((x) => ({ ...x })); }
    if (m === 'POST') { const row = { id: '00000000-0000-4000-8000-' + String(++seq).padStart(12, '0'), created_at: new Date().toISOString(), updated_at: new Date().toISOString(), active: false, note: '', ...o.body }; rows.push(row); return [{ ...row }]; }
    if (m === 'PATCH') { const hit = rows.filter((x) => match(x, q)); hit.forEach((x) => Object.assign(x, o.body)); return hit.map((x) => ({ ...x })); }
    throw new Error('method');
  }
};
const link = async (service, token, meta) => { db.taloric_connections = db.taloric_connections.filter((r) => r.service !== service); db.taloric_connections.push({ user_id: uid, service, tok_enc: await encrypt(env, token), label: service, meta: meta || {}, rev: 1 }); };

// ---- 가짜 Kaggle, Cloudflare ----
const K = { status: 'running', failure: '', files: [], log: '', pushes: [], pushOk: true };
const CFK = { tests: {}, created: [], assets: [], preflight: 200, uploadFail: null, runs: [] };
const FILES = {};
const J = (o, s) => new Response(JSON.stringify(o), { status: s || 200, headers: { 'content-type': 'application/json' } });
globalThis.fetch = async (url, init) => {
  url = String(url); const method = (init && init.method) || 'GET', h = (init && init.headers) || {};
  if (url.startsWith('https://www.kaggle.com/api/v1/kernels/push')) { const b = JSON.parse(init.body); K.pushes.push({ b, auth: h.authorization }); return K.pushOk ? J({ ref: 'me/' + TRAIN.slug, versionNumber: K.pushes.length }) : J({ error: '이름이 맞지 않아요' }); }
  if (url.startsWith('https://www.kaggle.com/api/v1/kernels/status')) return J({ status: K.status, failureMessage: K.failure });
  if (url.startsWith('https://www.kaggle.com/api/v1/kernels/output')) return J({ files: K.files, log: K.log });
  if (url.startsWith('https://storage.googleapis.com/')) { const f = FILES[url.slice('https://storage.googleapis.com/'.length)]; return f == null ? new Response('no', { status: 404 }) : new Response(f, { status: 200, headers: { 'content-length': String(typeof f === 'string' ? new TextEncoder().encode(f).length : f.length) } }); }
  const cfm = /^https:\/\/api\.cloudflare\.com\/client\/v4\/accounts\/([0-9a-f]{32})(\/.*)$/.exec(url);
  if (cfm) {
    const p = cfm[2];
    if (h.authorization !== 'Bearer CFTOKENCFTOKENCFTOKEN1234') return J({ success: false, errors: [{ code: 10000, message: 'Authentication error' }] }, 403);
    if (p === '/ai/finetunes' && method === 'GET') return CFK.preflight === 200 ? J({ success: true, result: [] }) : J({ success: false, errors: [{ code: 10000, message: 'Authentication error' }] }, CFK.preflight);
    if (p === '/ai/finetunes' && method === 'POST') { const b = JSON.parse(init.body); CFK.created.push(b.name); return J({ success: true, result: { id: 'x', name: b.name } }); }
    const am = /^\/ai\/finetunes\/([^/]+)\/finetune-assets\/$/.exec(p);
    if (am && method === 'POST') {
      const bytes = new Uint8Array(await new Response(init.body).arrayBuffer()), text = new TextDecoder('latin1').decode(bytes);
      CFK.assets.push({ name: am[1], ct: h['content-type'], size: bytes.length, text: text.slice(0, 400) });
      return CFK.uploadFail && am[1].endsWith(CFK.uploadFail) ? J({ success: false, errors: [{ code: 1000, message: 'bad adapter' }] }, 400) : J({ success: true, result: {} });
    }
    if (p.startsWith('/ai/run/') && method === 'POST') {
      const b = JSON.parse(init.body); CFK.runs.push(b.lora);
      const how = CFK.tests[b.lora.slice(b.lora.lastIndexOf('-') + 1)];
      return how === 'ok' ? J({ success: true, result: { response: '안녕하세요! 무엇을 도와드릴까요?' } }) : J({ success: false, errors: [{ code: 3043, message: 'Internal Server Error' }] }, 500);
    }
  }
  return new Response('?', { status: 404 });
};

const report = (o) => ({ ok: true, commit: 'abc', seconds: 100, gpus: ['T4', 'T4'], train: { rows: 12000, steps: 12 }, adapter: { weights: 640, self_attn: 640, unrecognized: [], dtype: 'float16', key_examples: ['base_model.model.language_model.model.layers.0.self_attn.q_proj.lora_A.weight'], config: { r: 32, lora_alpha: 64 } },
  variants: ['t1', 't2', 't3', 't4', 't5'].map((id, i) => ({ id, kind: ['llama', 'llama', 'mllama_lm', 'same', 'same'][i], projs: i === 1 || i === 3 ? 'qv' : 'qkvo', mb: 68 })), ...o });
const outFiles = (rep, ids) => { FILES['report'] = JSON.stringify(rep); const fs = [{ fileName: 'out/report.json', url: 'https://storage.googleapis.com/report' }];
  (ids || ['t1', 't2', 't3', 't4', 't5']).forEach((v) => { FILES[v + 'w'] = new Uint8Array(1000).fill(7); FILES[v + 'c'] = '{"r":32}'; fs.push({ fileName: 'out/' + v + '/adapter_model.safetensors', url: 'https://storage.googleapis.com/' + v + 'w' }, { fileName: 'out/' + v + '/adapter_config.json', url: 'https://storage.googleapis.com/' + v + 'c' }); }); return fs; };

// ---- 작은 것들 ----
ok(kgStateOf('KernelWorkerStatus.COMPLETE') === 'complete' && kgStateOf('running') === 'running' && kgStateOf('QUEUED') === 'queued' && kgStateOf('cancelAcknowledged') === 'error' && kgStateOf('ERROR') === 'error' && kgStateOf('') === 'unknown', '상태 이름 읽기');
ok(kaggleCreds({ token: 'me:' + KEY }).auth === 'Basic ' + btoa('me:' + KEY) && kaggleCreds({ token: 'me' }) === null && kaggleCreds({ token: 'KGAT_' + KEY, meta: { user: 'me' } }).auth === 'Bearer KGAT_' + KEY, '자격: Basic 과 새 토큰');
const nb = JSON.parse(bootstrapNotebook({ mode: 'smoke', round: 2, variants: ['t1'] }));
ok(nb.nbformat === 4 && nb.cells.length === 3 && nb.cells[1].source.join('').includes('git clone') && nb.cells[2].source.join('').includes('auto.py'), '노트북 껍데기');
ok(JSON.parse(JSON.parse(/open\("job\.json", "w"\)\.write\((".*")\)/s.exec(nb.cells[0].source.join(''))[1])).mode === 'smoke', '첫 칸이 job.json 을 쓴다(따옴표가 깨지지 않는다)');
ok(logTail(JSON.stringify([{ stream_name: 'stdout', data: '가나' }, { stream_name: 'stdout', data: '다라\n' }]), 100) === '가나다라' && logTail('plain text  \n', 4) === 'text', '로그 끝 자르기(JSON 줄과 글)');
const dg = diagnose(report({}), [{ step: 'test', err: '3043: Internal Server Error', code: '3043' }, { step: 'test', err: '3043: Internal Server Error', code: '3043' }], null);
ok(dg[0].includes('모두 안 됐어요') && dg[0].includes('3043') && dg.some((x) => x.includes('이름표 예')), '진단 글');

// ---- 업로드: 긴 파일 흐름, 호스트 제한 ----
await link('cloudflare', ACC + ':CFTOKENCFTOKENCFTOKEN1234', { account: ACC });
const S = { account: ACC, token: 'CFTOKENCFTOKENCFTOKEN1234' };
FILES.big = new Uint8Array(5000).fill(9);
let up = await uploadAsset(S, 'zz-t1', 'adapter_model.safetensors', { url: 'https://storage.googleapis.com/big' });
ok(up.s === 200 && CFK.assets.at(-1).size > 5000 && CFK.assets.at(-1).ct.startsWith('multipart/form-data; boundary=') && CFK.assets.at(-1).text.includes('name="file_name"') && CFK.assets.at(-1).text.includes('filename="adapter_model.safetensors"'), '올리기는 multipart(file_name 과 file)');
up = await uploadAsset(S, 'zz-t1', 'adapter_config.json', { url: 'https://evil.example/x' });
ok(up.s === 0 && up.why.includes('evil.example'), '허용 목록 밖 호스트는 받지 않고 이름을 알려 준다');

// ---- 시작 조건 ----
let r = await trainStart(env, { ...d, isAdmin: async () => false }, uid, {}); ok(r.s === 404, '관리자가 아니면 없는 길');
r = await trainStart(env, d, uid, {}); ok(r.body.status === 'need' && r.body.need === 'kaggle', 'Kaggle 연결이 없으면 알려 준다');
await link('kaggle', 'me:' + KEY, { user: 'me' });
db.taloric_connections = db.taloric_connections.filter((x) => x.service !== 'cloudflare');
r = await trainStart(env, d, uid, {}); ok(r.body.status === 'need' && r.body.need === 'cloudflare', 'Cloudflare 연결이 없으면 알려 준다');
await link('cloudflare', ACC + ':CFTOKENCFTOKENCFTOKEN1234', { account: ACC });
CFK.preflight = 403; r = await trainStart(env, d, uid, {}); ok(r.body.status === 'blocked' && r.body.why.includes('Workers AI'), '올리기 권한이 없으면 GPU 를 쓰기 전에 막는다'); ok(K.pushes.length === 0, '막힌 때는 Kaggle 에 안 올린다');
CFK.preflight = 200; K.pushOk = false; r = await trainStart(env, d, uid, {}); ok(r.body.status === 'failed' && r.body.why.includes('이름이 맞지'), 'Kaggle 이 거절하면 이유를 준다'); ok(db.taloric_train_jobs.length === 0, '거절되면 기록도 안 남긴다');
K.pushOk = true; r = await trainStart(env, d, uid, {});
ok(r.body.status === 'started' && r.body.stage === 'smoke' && r.body.auto_full === true && db.taloric_train_jobs.length === 1, '시작: 시험 학습부터');
const p0 = K.pushes[0];
ok(p0.b.slug === 'me/' + TRAIN.slug && p0.b.enableGpu === true && p0.b.enableInternet === true && p0.b.isPrivate === true && p0.b.kernelType === 'notebook' && p0.auth === 'Basic ' + btoa('me:' + KEY), '올린 노트북: 비공개, GPU, 인터넷, Basic 인증');
ok(JSON.parse(p0.b.text).cells[0].source.join('').includes('smoke'), '시험 학습 설정이 들어갔다');
r = await trainStart(env, d, uid, {}); ok(r.body.status === 'busy', '돌고 있으면 또 시작하지 않는다');
let st = await trainState(env, d, uid); ok(st.body.jobs.length === 1 && st.body.jobs[0].state === 'running' && !JSON.stringify(st.body).includes(KEY), '상태 화면: 키가 없다');

// ---- 진행 따라가기 ----
K.status = 'running'; let a = await advance(env, d, { sleepMs: 0 }); ok(a[0].action === 'running' && db.taloric_train_jobs[0].state === 'running', '아직 돌면 그대로');
K.status = 'complete'; K.files = []; a = await advance(env, d, { sleepMs: 0 }); ok(a[0].action === 'wait-output' && db.taloric_train_jobs[0].state === 'running', '결과 목록이 비면 기다린다');
await advance(env, d, { sleepMs: 0 }); await advance(env, d, { sleepMs: 0 }); a = await advance(env, d, { sleepMs: 0 });
ok(db.taloric_train_jobs[0].state === 'failed' && db.taloric_train_jobs[0].note.includes('결과 파일이 없어요'), '계속 비면 실패로 알린다');

// 시험 학습 성공 경로(t1, t2 는 3043, t3 가 된다)
db.taloric_train_jobs.length = 0; K.pushes.length = 0; CFK.created.length = 0; CFK.runs.length = 0;
await trainStart(env, d, uid, {});
CFK.tests = { t1: 'fail', t2: 'fail', t3: 'ok' }; K.status = 'COMPLETE'; K.files = outFiles(report({}));
a = await advance(env, d, { sleepMs: 0, stamp: '2612010930' });
const sj = db.taloric_train_jobs[0];
ok(a[0].action === 'smoke-ok-full-started' && a[0].winner === 't3' && sj.state === 'done' && sj.lora_name === 'taloric-g2612010930-t3' && sj.active === false, '시험 학습: 3번째 모양이 되고, 켜지는 않는다');
ok(CFK.created.join() === 'taloric-g2612010930-t1,taloric-g2612010930-t2,taloric-g2612010930-t3', '되는 걸 찾으면 멈춘다(4, 5번은 안 올린다)');
ok(CFK.runs.length === 5 && sj.report.log.some((x) => x.includes('t1 시험 1회: 실패 3043')) && sj.report.log.some((x) => x.includes('t3 시험: 성공')), '실패한 시험은 한 번 더 해 보고, 결과를 기록한다');
ok(sj.report.winner.kind === 'mllama_lm' && sj.report.diagnosis[0].includes('되는 모양: t3'), '진단: 되는 모양');
ok(db.taloric_train_jobs.length === 2 && db.taloric_train_jobs[1].stage === 'full' && db.taloric_train_jobs[1].state === 'running' && db.taloric_train_jobs[1].run_id === sj.run_id, '본 학습이 이어서 시작됐다');
const jobOf = (push) => JSON.parse(JSON.parse(/open\("job\.json", "w"\)\.write\((".*")\)/s.exec(JSON.parse(push.b.text).cells[0].source.join(''))[1]));
ok(JSON.stringify(db.taloric_train_jobs[1].variants) === '["t3"]' && jobOf(K.pushes.at(-1)).mode === 'full' && JSON.stringify(jobOf(K.pushes.at(-1)).variants) === '["t3"]' && jobOf(K.pushes[0]).mode === 'smoke', '본 학습은 되는 모양만 만든다');

// 본 학습: 평가 점수에 따라 켠다
const fullJob = () => db.taloric_train_jobs[1];
K.files = outFiles(report({ eval: { pass: 42, total: 60 } }), ['t3']); CFK.tests = { t3: 'ok' };
a = await advance(env, d, { sleepMs: 0, stamp: '2612011800' });
ok(a[0].action === 'full-done' && fullJob().state === 'done' && fullJob().active === true && fullJob().lora_name === 'taloric-f2612011800-t3' && fullJob().note.includes('70%'), '평가 70% → 채팅에 켠다');
resetActiveCache(); ok((await activeLora(env, d.rest)) === 'taloric-f2612011800-t3', '채팅이 쓸 이름이 표에서 나온다');
// 점수가 낮으면 켜지 않는다
const low = db.taloric_train_jobs.push({ id: '00000000-0000-4000-8000-0000000000aa', user_id: uid, run_id: 'r', stage: 'full', state: 'running', variants: ['t3'], report: {}, note: '', created_at: new Date().toISOString(), updated_at: new Date().toISOString(), active: false }) - 1;
db.taloric_train_jobs[1].active = false; db.taloric_train_jobs[1].state = 'done';
K.files = outFiles(report({ eval: { pass: 20, total: 60 } }), ['t3']); await advance(env, d, { sleepMs: 0, stamp: '2612011900' });
ok(db.taloric_train_jobs[low].state === 'done' && db.taloric_train_jobs[low].active === false && db.taloric_train_jobs[low].note.includes('33%') && db.taloric_train_jobs[low].note.includes('켜지 않았어요'), '평가 33% → 올리되 켜지 않는다');
resetActiveCache(); ok((await activeLora(env, d.rest)) === null, '켜진 게 없으면 기본 이름을 쓴다');
// 점수가 없으면 켜지 않는다
db.taloric_train_jobs[low].state = 'running';
const rep2 = report({}); delete rep2.eval; K.files = outFiles(rep2, ['t3']); await advance(env, d, { sleepMs: 0, stamp: '2612012000' });
ok(db.taloric_train_jobs[low].active === false && db.taloric_train_jobs[low].note.includes('점수가 없어'), '평가 점수가 없으면 켜지 않는다');

// ---- 모두 실패: 3043 진단을 남긴다 ----
db.taloric_train_jobs.length = 0; K.pushes.length = 0; CFK.tests = {};
await trainStart(env, d, uid, {}); K.files = outFiles(report({}));
a = await advance(env, d, { sleepMs: 0, stamp: '2612021000' });
const fj = db.taloric_train_jobs[0];
ok(a[0].action === 'failed' && fj.state === 'failed' && fj.report.diagnosis[0].includes('모두 안 됐어요') && fj.report.diagnosis[0].includes('3043') && fj.report.diagnosis.some((x) => x.includes('이름표 예')) && fj.report.log.length >= 10, '5가지 모두 3043 → 실패와 진단(이름표 예, 설정, 단계별 기록)');
ok(db.taloric_train_jobs.length === 1, '실패하면 본 학습(8시간)을 시작하지 않는다');
st = await trainState(env, d, uid); ok(st.body.jobs[0].diagnosis.length >= 3 && st.body.jobs[0].state === 'failed', '관리자 화면에 진단이 간다');

// 올리기 단계 실패도 기록
db.taloric_train_jobs.length = 0; CFK.uploadFail = '-t1'; CFK.tests = { t2: 'ok' }; CFK.created.length = 0;
await trainStart(env, d, uid, { mode: 'smoke' }); K.files = outFiles(report({}));
a = await advance(env, d, { sleepMs: 0, stamp: '2612031000' });
ok(db.taloric_train_jobs[0].report.log.some((x) => x.includes('t1 올리기 adapter_model.safetensors: 실패 1000: bad adapter')) && a[0].winner === 't2' && db.taloric_train_jobs.length === 1, '올리기가 거절돼도 다음 모양으로 가고(smoke 단독은 본 학습 안 함), 거절 이유를 남긴다');
CFK.uploadFail = null;

// ---- Kaggle 실패, 학습 스크립트 실패, 시간 초과 ----
db.taloric_train_jobs.length = 0; await trainStart(env, d, uid, {});
K.status = 'error'; K.failure = 'OOM'; K.log = JSON.stringify([{ stream_name: 'stdout', data: '...\nCUDA out of memory\n' }]);
a = await advance(env, d, { sleepMs: 0 }); ok(a[0].action === 'failed' && db.taloric_train_jobs[0].note.includes('OOM') && db.taloric_train_jobs[0].note.includes('CUDA out of memory'), 'Kaggle 가 실패하면 이유와 로그 끝을 남긴다');
db.taloric_train_jobs.length = 0; await trainStart(env, d, uid, {}); K.status = 'complete';
K.files = outFiles({ ok: false, step: '2 위키 글 받기', error: '위키 글을 받지 못했어요: https://x/pages.json' }, []);
a = await advance(env, d, { sleepMs: 0 }); ok(db.taloric_train_jobs[0].state === 'failed' && db.taloric_train_jobs[0].note.includes('2 위키 글 받기') && db.taloric_train_jobs[0].report.script.error.includes('pages.json'), '스크립트가 멈춘 단계와 이유를 그대로 보여 준다');
db.taloric_train_jobs.length = 0; await trainStart(env, d, uid, {}); db.taloric_train_jobs[0].created_at = new Date(Date.now() - 4 * 3600000).toISOString(); K.status = 'running';
a = await advance(env, d, { sleepMs: 0 }); ok(db.taloric_train_jobs[0].state === 'failed' && db.taloric_train_jobs[0].note.includes('제한 시간'), '시험 학습이 3시간을 넘으면 실패로 닫는다');

// ---- 올리는 중 겹침 ----
db.taloric_train_jobs.length = 0; await trainStart(env, d, uid, {}); db.taloric_train_jobs[0].state = 'transfer'; db.taloric_train_jobs[0].updated_at = new Date().toISOString();
a = await advance(env, d, { sleepMs: 0 }); ok(a[0].action === 'transfer-busy', '다른 실행이 올리는 중이면 건드리지 않는다');

// ---- 채팅 이름 고르기: 변수가 먼저, 없으면 켜진 이름(표를 못 읽으면 기본) ----
resetActiveCache(); ok((await chatLoraNow({ CHAT_MODEL: 'taloric-v1' })) === 'taloric-v1' && (await chatLoraNow({ CHAT_MODEL: 'haiku' })) === null && (await chatLoraNow({})) === 'taloric-v2', '변수 우선, haiku 는 끔, 표를 못 읽으면 기본(taloric-v2)');

// ---- 토큰은 기록에 없다 ----
ok(!JSON.stringify(db.taloric_train_jobs).includes(KEY) && !JSON.stringify(db.taloric_train_jobs).includes('CFTOKEN'), '표에는 토큰이 없다');
console.log('loratrain.test.mjs OK (' + n + ')');
