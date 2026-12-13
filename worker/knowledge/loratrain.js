// 학습 → 올리기 자동 흐름 (/connections/trainstart, trainstate + 10분마다 도는 advance).
// 사장님이 할 일은 연결 화면에 Kaggle 과 Cloudflare 토큰을 한 번 붙여 넣는 것뿐이다. 그다음은 관리자 화면의 「학습 시작」 한 번이다.
//   ① 시험 학습(smoke, 12스텝)을 Kaggle 에서 돌린다 → 어댑터 이름표 모양 5가지를 Cloudflare 에 올려 불러 본다(3043 이 나는 모양을 가려낸다)
//   ② 되는 모양이 하나라도 있으면 본 학습(full, 약 8시간)을 그 모양으로 돌린다 → 끝나면 올려서 시험하고, 평가 점수가 기준(50%) 이상이면 채팅이 그 이름을 쓰게 한다
// 모든 단계의 결과(올리기·시험의 숫자와 오류 글, 이름표 예, 설정 값)는 표 taloric_train_jobs.report 에 남고 관리자 화면에 보인다.
// 노트북은 아주 짧은 껍데기만 올린다(저장소를 받아 train/kaggle/auto.py 를 부른다). 학습 자료도 노트북이 스스로 만든다(위키 글은 공개 주소에서 받는다).
// 확인 못 한 것: Kaggle 결과 파일 주소의 호스트(아래 FILE_HOST 에 없으면 막고 호스트 이름을 보고한다), Cloudflare 가 어떤 이름표를 받는지(그래서 5가지를 시험한다), 실제 계정으로 돌려 보지 못했다.
import { registerRoute, loadToken } from './connections.js';
import { parseCred } from './cfconn.js';

export const TRAIN = {
  slug: 'taloric-lora-train', title: 'Taloric LoRA train', repo: 'https://github.com/frenchfries777mc/taloric.git', branch: 'main',
  stageH: { smoke: 3, full: 14 }, staleTransferMs: 20 * 60 * 1000, passMin: 0.5, httpMs: 25000, testMs: 60000, logMax: 80, activeCache: 120000
};
export const CF_MODEL = '@cf/meta/llama-3.2-11b-vision-instruct';
const KG = 'https://www.kaggle.com/api/v1', CF = 'https://api.cloudflare.com/client/v4';
const T = 'taloric_train_jobs';
const ALL = ['t1', 't2', 't3', 't4', 't5'];
const LORA_OK = /^[A-Za-z0-9][A-Za-z0-9_.-]{1,59}$/;
const FILE_HOST = /(^|\.)(googleapis\.com|googleusercontent\.com|kaggle\.com|kaggleusercontent\.com|kaggle\.net)$/i;
const short = (s, n) => String(s == null ? '' : s).replace(/\s+/g, ' ').trim().slice(0, n);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const nowIso = () => new Date().toISOString();

// ---------------- 노트북 껍데기 ----------------
export function bootstrapNotebook(job) {
  const lines = (s) => s.split('\n').map((l, i, a) => (i < a.length - 1 ? l + '\n' : l));
  const code = (s) => ({ cell_type: 'code', execution_count: null, metadata: {}, outputs: [], source: lines(s) });
  return JSON.stringify({
    cells: [
      code('import json\nopen("job.json", "w").write(' + JSON.stringify(JSON.stringify(job)) + ')'),
      code('!git clone --depth 1 --branch ' + TRAIN.branch + ' ' + TRAIN.repo + ' repo'),
      code('!python repo/train/kaggle/auto.py job.json')
    ],
    metadata: { kernelspec: { display_name: 'Python 3', language: 'python', name: 'python3' }, language_info: { name: 'python' } }, nbformat: 4, nbformat_minor: 5
  });
}

// ---------------- Kaggle ----------------
// 저장된 토큰은 「사용자이름:키」 한 줄(또는 새 방식 KGAT_… 토큰과 meta.user). 돌려주는 값: { user, auth } | null
export function kaggleCreds(c) {
  if (!c || typeof c.token !== 'string') return null;
  const i = c.token.indexOf(':');
  const user = i > 0 ? c.token.slice(0, i) : String((c.meta && c.meta.user) || ''), key = i > 0 ? c.token.slice(i + 1) : c.token;
  if (!/^[A-Za-z0-9_-]{2,60}$/.test(user) || !/^[\w.-]{16,200}$/.test(key)) return null;
  return { user, auth: i > 0 ? 'Basic ' + btoa(user + ':' + key) : 'Bearer ' + key };
}
async function http(url, init, ms) {
  const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), ms || TRAIN.httpMs);
  try {
    const r = await fetch(url, { ...init, signal: ctl.signal });
    const t = (await r.text()).slice(0, 4000000);
    let j = null; try { j = JSON.parse(t); } catch (e) { j = null; }
    return { s: r.status, t, j };
  } catch (e) { return { s: 0, t: '', j: null }; } finally { clearTimeout(timer); }
}
const kg = (S, method, path, json) => http(KG + path, { method, headers: { authorization: S.auth, accept: 'application/json', ...(json ? { 'content-type': 'application/json' } : {}) }, body: json ? JSON.stringify(json) : undefined, redirect: 'manual' });
export async function kgPush(S, job) {
  const r = await kg(S, 'POST', '/kernels/push', {
    slug: S.user + '/' + TRAIN.slug, newTitle: TRAIN.title, text: bootstrapNotebook(job), language: 'python', kernelType: 'notebook', isPrivate: true,
    enableGpu: true, enableTpu: false, enableInternet: true, datasetDataSources: [], competitionDataSources: [], kernelDataSources: [], modelDataSources: [], categoryIds: []
  });
  if (r.s === 401 || r.s === 403) return { ok: false, why: 'Kaggle 키가 받아들여지지 않아요(' + r.s + ')' };
  if (r.s !== 200 || !r.j || r.j.error) return { ok: false, why: short((r.j && r.j.error) || (r.t ? r.t : 'HTTP ' + r.s), 200) };
  return { ok: true, ref: S.user + '/' + TRAIN.slug, version: r.j.versionNumber || null };
}
// 'queued'|'running'|'complete'|'error'|'unknown' (Kaggle 은 "KernelWorkerStatus.COMPLETE" 처럼 줄 때도 있다)
export function kgStateOf(s) {
  const v = String(s || '').toLowerCase();
  if (/complete/.test(v)) return 'complete';
  if (/error|fail|cancel/.test(v)) return 'error';
  if (/queue/.test(v)) return 'queued';
  if (/run/.test(v)) return 'running';
  return 'unknown';
}
export async function kgStatus(S) {
  const r = await kg(S, 'GET', '/kernels/status?userName=' + encodeURIComponent(S.user) + '&kernelSlug=' + TRAIN.slug);
  if (r.s !== 200 || !r.j) return { state: 'unknown', msg: 'HTTP ' + r.s };
  return { state: kgStateOf(r.j.status), msg: short(r.j.failureMessage, 300) };
}
// 결과 파일 목록과 로그. 돌려주는 값: { files: [{ fileName, url }], log }
export async function kgOutput(S) {
  const files = []; let log = '', token = '';
  for (let page = 0; page < 5; page++) {
    const r = await kg(S, 'GET', '/kernels/output?userName=' + encodeURIComponent(S.user) + '&kernelSlug=' + TRAIN.slug + (token ? '&pageToken=' + encodeURIComponent(token) : ''));
    if (r.s !== 200 || !r.j) { if (!page) return { files: [], log: '', error: 'HTTP ' + r.s }; break; }
    (Array.isArray(r.j.files) ? r.j.files : []).forEach((f) => { if (f && typeof f.fileName === 'string' && typeof f.url === 'string') files.push({ fileName: f.fileName, url: f.url }); });
    if (!log && typeof r.j.log === 'string') log = r.j.log;
    const next = typeof r.j.nextPageToken === 'string' ? r.j.nextPageToken : '';
    if (!next || next === token) break;
    token = next;
  }
  return { files, log };
}
// Kaggle 이 돌려주는 로그는 JSON 줄들일 수 있다([{"stream_name":"stdout","data":"…"}]). 글만 이어서 끝 n 글자를 준다.
export function logTail(log, n) {
  let t = String(log || '');
  try { const a = JSON.parse(t); if (Array.isArray(a)) t = a.map((x) => (x && typeof x.data === 'string' ? x.data : '')).join(''); } catch (e) { /* 그냥 글 */ }
  return t.replace(/\s+$/, '').slice(-(n || 1200));
}
function fileUrlOk(u) { try { const x = new URL(u); return x.protocol === 'https:' && FILE_HOST.test(x.hostname) ? true : x.hostname; } catch (e) { return 'bad'; } }

// ---------------- Cloudflare ----------------
export async function cfCreds(env, d, uid) {
  const c = await loadToken(env, d, uid, 'cloudflare');
  if (!c) return null;
  const cr = parseCred(c.token), account = cr.account || (c.meta && c.meta.account) || '';
  return /^[0-9a-f]{32}$/i.test(account) ? { account: account.toLowerCase(), token: cr.token } : null;
}
const cfHead = (S, extra) => ({ authorization: 'Bearer ' + S.token, ...(extra || {}) });
const cf = (S, method, path, json, ms) => http(CF + '/accounts/' + S.account + path, { method, headers: cfHead(S, json ? { 'content-type': 'application/json' } : {}), body: json ? JSON.stringify(json) : undefined, redirect: 'manual' }, ms);
export const cfErr = (r) => { const e = r && r.j && Array.isArray(r.j.errors) && r.j.errors[0]; return e ? (e.code ? e.code + ': ' : '') + short(e.message, 160) : 'HTTP ' + (r ? r.s : 0); };
const cfOk = (r) => r.s >= 200 && r.s < 300 && r.j && r.j.success !== false;
export async function cfPreflight(S) {   // 올리기 권한이 있는지(Workers AI 편집)
  const r = await cf(S, 'GET', '/ai/finetunes');
  if (r.s === 401 || r.s === 403) return { ok: false, why: 'Cloudflare 토큰에 「Workers AI 편집」 권한이 없어요(' + cfErr(r) + ')' };
  if (r.s === 0) return { ok: false, why: 'Cloudflare 에 닿지 못했어요' };
  return { ok: true };
}
// multipart 로 한 파일을 올린다. 큰 파일은 받으면서 바로 흘려 보낸다(Worker 메모리 한도 때문에 통째로 들고 있지 않는다).
export function multipartParts(fileName) {
  const b = 'taloric' + crypto.randomUUID().replace(/-/g, '');
  const te = new TextEncoder();
  return { ct: 'multipart/form-data; boundary=' + b,
    head: te.encode('--' + b + '\r\nContent-Disposition: form-data; name="file_name"\r\n\r\n' + fileName + '\r\n--' + b + '\r\nContent-Disposition: form-data; name="file"; filename="' + fileName + '"\r\nContent-Type: application/octet-stream\r\n\r\n'),
    tail: te.encode('\r\n--' + b + '--\r\n') };
}
export async function uploadAsset(S, name, fileName, src) {   // src: { url } | { bytes }
  const url = CF + '/accounts/' + S.account + '/ai/finetunes/' + encodeURIComponent(name) + '/finetune-assets';   // 끝에 / 를 붙이면 Cloudflare 가 1000 Route not found 를 낸다(12/13 확인)
  const m = multipartParts(fileName);
  let bodyInit, pump = null, len = 0, rd = null;
  if (src.url) {
    const ok = fileUrlOk(src.url);
    if (ok !== true) return { s: 0, why: '받을 주소의 호스트가 허용 목록에 없어요: ' + ok };
    const dl = await fetch(src.url).catch(() => null);
    if (!dl || !dl.ok) return { s: 0, why: 'Kaggle 에서 파일을 받지 못했어요(' + (dl ? dl.status : '연결') + ')' };
    len = Number(dl.headers.get('content-length')) || 0;
    if (len > 0 && typeof FixedLengthStream !== 'undefined') {   // Workers: 길이를 알면 흘려 보낸다
      const fls = new FixedLengthStream(m.head.length + len + m.tail.length), w = fls.writable.getWriter();
      rd = dl.body.getReader();
      pump = (async () => { await w.write(m.head); for (;;) { const x = await rd.read(); if (x.done) break; await w.write(x.value); } await w.write(m.tail); await w.close(); })().catch(async (e) => { try { await w.abort(e); } catch (e2) { /* 이미 닫힘 */ } throw e; });
      bodyInit = fls.readable;
    } else bodyInit = new Blob([m.head, await dl.arrayBuffer(), m.tail]);
  } else bodyInit = new Blob([m.head, src.bytes, m.tail]);
  const req = fetch(url, { method: 'POST', headers: cfHead(S, { 'content-type': m.ct }), body: bodyInit, redirect: 'manual' }).then(async (r) => { const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch (e) { j = null; } return { s: r.status, j, t }; });
  const [r] = await Promise.all([req, pump].filter(Boolean)).catch((e) => [{ s: 0, j: null, t: '', why: short(e && e.message, 120) }]);
  return r;
}
const TEST_PROMPT = '<|begin_of_text|><|start_header_id|>user<|end_header_id|>\n\n안녕<|eot_id|><|start_header_id|>assistant<|end_header_id|>\n\n';
export async function cfTest(S, lora) {
  const r = await cf(S, 'POST', '/ai/run/' + CF_MODEL, { raw: true, prompt: TEST_PROMPT, lora, max_tokens: 16 }, TRAIN.testMs);
  const text = r.j && r.j.result && typeof r.j.result.response === 'string' ? r.j.result.response : '';
  return { ok: r.s === 200 && !!r.j && r.j.success !== false && r.j.result != null, text: short(text, 60), err: r.s === 200 && r.j && r.j.success !== false ? '' : cfErr(r), code: r.j && r.j.errors && r.j.errors[0] ? String(r.j.errors[0].code || '') : String(r.s) };
}

// ---------------- 한 모양을 올리고 시험 ----------------
export async function tryVariant(S, vid, name, files, log, sleepMs) {
  // files: { weights: {url}, config: {url|bytes} }
  const mk = await cf(S, 'POST', '/ai/finetunes', { model: CF_MODEL, name, description: 'taloric auto ' + vid });
  log.push(vid + ' 만들기: ' + (cfOk(mk) ? '성공' : '실패 ' + cfErr(mk)));
  if (!cfOk(mk)) return { ok: false, step: 'create', err: cfErr(mk) };
  for (const [fn, src] of [['adapter_model.safetensors', files.weights], ['adapter_config.json', files.config]]) {
    const up = await uploadAsset(S, name, fn, src);
    log.push(vid + ' 올리기 ' + fn + ': ' + (up.why ? '실패 ' + up.why : cfOk(up) ? '성공' : '실패 ' + cfErr(up)));
    if (up.why || !cfOk(up)) return { ok: false, step: 'upload', err: up.why || cfErr(up) };
  }
  let t = await cfTest(S, name);
  if (!t.ok) { log.push(vid + ' 시험 1회: 실패 ' + t.err); await sleep(sleepMs == null ? 10000 : sleepMs); t = await cfTest(S, name); }   // 올린 직후라 준비가 덜 됐을 수 있어 한 번 더
  log.push(vid + ' 시험: ' + (t.ok ? '성공 「' + t.text + '」' : '실패 ' + t.err));
  return t.ok ? { ok: true, name, text: t.text } : { ok: false, step: 'test', err: t.err, code: t.code };
}

// ---------------- 진단 글 ----------------
export function diagnose(report, results, winner) {
  const out = [];
  const ad = report && report.adapter;
  if (winner) out.push('되는 모양: ' + winner.id + ' (이름표=' + winner.kind + ', projection=' + winner.projs + ', ' + winner.mb + 'MB)');
  else {
    const codes = {}; results.forEach((x) => { const k = x.step + ' ' + (x.code || x.err); codes[k] = (codes[k] || 0) + 1; });
    out.push('모양 ' + results.length + '가지가 모두 안 됐어요: ' + Object.keys(codes).map((k) => k + ' × ' + codes[k]).join(', '));
  }
  if (ad) {
    out.push('어댑터: 가중치 ' + ad.weights + '개, self_attn ' + ad.self_attn + '개, 못 알아본 이름 ' + (ad.unrecognized || []).length + '개, dtype ' + ad.dtype);
    (ad.key_examples || []).slice(0, 2).forEach((k) => out.push('이름표 예: ' + short(k, 140)));
    out.push('설정: ' + short(JSON.stringify(ad.config), 400));
  }
  return out;
}

// ---------------- 표 ----------------
const insertJob = async (env, d, row) => { const r = await d.rest(env, T, { method: 'POST', headers: { prefer: 'return=representation' }, body: row }); return Array.isArray(r) ? r[0] : null; };
const patchJob = async (env, d, id, body, cond) => { const r = await d.rest(env, T + '?id=eq.' + id + (cond || ''), { method: 'PATCH', headers: { prefer: 'return=representation' }, body: { ...body, updated_at: nowIso() } }); return Array.isArray(r) ? r : []; };
const addNote = (job, line) => short((job.note ? job.note + ' / ' : '') + line, 600);

// 노트북을 올리고 표에 한 줄 넣는다. 돌려주는 값: { ok, job } | { ok:false, why }
export async function launch(env, d, uid, stage, o) {
  const S = kaggleCreds(await loadToken(env, d, uid, 'kaggle'));
  if (!S) return { ok: false, why: 'Kaggle 연결이 없어요' };
  const variants = o && o.variants && o.variants.length ? o.variants : ALL;
  const spec = { mode: stage, round: 2, variants, n_eval: 60, time_budget_h: 11 };
  const p = await kgPush(S, spec);
  if (!p.ok) return { ok: false, why: p.why };
  const job = await insertJob(env, d, { user_id: uid, run_id: (o && o.runId) || crypto.randomUUID(), stage, auto_full: !!(o && o.autoFull), state: 'running', kaggle_ref: p.ref, variants, report: {}, note: '' });
  return job ? { ok: true, job } : { ok: false, why: '진행 기록을 저장하지 못했어요(표 taloric_train_jobs 가 있는지 보세요)' };
}

// ---------------- 관리자 길 ----------------
const publicJob = (j) => ({ id: j.id, stage: j.stage, state: j.state, created_at: j.created_at, updated_at: j.updated_at, kaggle_ref: j.kaggle_ref, lora_name: j.lora_name || null, active: !!j.active, note: j.note || '',
  diagnosis: Array.isArray(j.report && j.report.diagnosis) ? j.report.diagnosis.slice(0, TRAIN.logMax) : [], log: Array.isArray(j.report && j.report.log) ? j.report.log.slice(-TRAIN.logMax) : [],
  eval: j.report && j.report.eval ? { pass: j.report.eval.pass, total: j.report.eval.total } : null, train: j.report && j.report.train ? { rows: j.report.train.rows, steps: j.report.train.steps } : null });
async function adminOnly(env, d, uid) { return typeof d.isAdmin === 'function' && (await d.isAdmin(env, uid)); }

export async function trainStart(env, d, uid, b) {
  if (!(await adminOnly(env, d, uid))) return { s: 404, body: { error: 'not found' } };
  const mode = b && b.mode === 'full' ? 'full' : b && b.mode === 'smoke' ? 'smoke' : 'auto';
  const live = await d.rest(env, T + '?select=id,stage,created_at&state=in.(running,transfer)&order=created_at.desc&limit=1');
  if (Array.isArray(live) && live[0] && Date.now() - Date.parse(live[0].created_at) < TRAIN.stageH[live[0].stage] * 3600000) return { body: { status: 'busy', stage: live[0].stage } };
  if (!kaggleCreds(await loadToken(env, d, uid, 'kaggle'))) return { body: { status: 'need', need: 'kaggle' } };
  const C = await cfCreds(env, d, uid);
  if (!C) return { body: { status: 'need', need: 'cloudflare' } };
  const pre = await cfPreflight(C);
  if (!pre.ok) return { body: { status: 'blocked', why: pre.why } };
  let variants = ALL;
  if (mode === 'full') {   // 시험 학습에서 가려낸 모양이 있으면 그것만
    const last = await d.rest(env, T + '?select=report&stage=eq.smoke&state=eq.done&order=updated_at.desc&limit=1');
    const w = Array.isArray(last) && last[0] && last[0].report && last[0].report.winner;
    if (w && ALL.includes(w.id)) variants = [w.id];
  }
  const out = await launch(env, d, uid, mode === 'full' ? 'full' : 'smoke', { autoFull: mode === 'auto', variants });
  if (!out.ok) return { body: { status: 'failed', why: out.why } };
  return { body: { status: 'started', stage: out.job.stage, auto_full: !!out.job.auto_full } };
}
export async function trainState(env, d, uid) {
  if (!(await adminOnly(env, d, uid))) return { s: 404, body: { error: 'not found' } };
  const rows = await d.rest(env, T + '?select=*&order=created_at.desc&limit=4').catch(() => null);
  return { body: { jobs: Array.isArray(rows) ? rows.map(publicJob) : [], table: Array.isArray(rows) } };
}
registerRoute('trainstart', trainStart);
registerRoute('trainstate', trainState);

// ---------------- 10분마다: 진행 보기 ----------------
async function fetchJson(url) {
  if (fileUrlOk(url) !== true) return null;
  const r = await fetch(url).catch(() => null);
  if (!r || !r.ok) return null;
  try { return JSON.parse(await r.text()); } catch (e) { return null; }
}
async function failJob(env, d, job, why, extra) { await patchJob(env, d, job.id, { state: 'failed', note: addNote(job, why), report: { ...(job.report || {}), ...(extra || {}) } }); return { id: job.id, action: 'failed', why }; }

async function finish(env, d, job, S, opt) {
  const out = await kgOutput(S);
  if (!out.files.length) {   // 결과 목록이 아직 안 보일 수 있다. 몇 번은 기다린다
    const tries = ((job.report && job.report.empty) || 0) + 1;
    if (tries < 4) { await patchJob(env, d, job.id, { state: 'running', report: { ...(job.report || {}), empty: tries } }); return { id: job.id, action: 'wait-output' }; }
    return failJob(env, d, job, 'Kaggle 가 끝났다는데 결과 파일이 없어요. 로그 끝: ' + logTail(out.log, 600));
  }
  const rf = out.files.find((f) => /(^|\/)report\.json$/.test(f.fileName));
  const report = rf ? await fetchJson(rf.url) : null;
  if (!report) return failJob(env, d, job, '결과에 report.json 이 없어요. 로그 끝: ' + logTail(out.log, 600));
  if (!report.ok || !Array.isArray(report.variants) || !report.variants.length) return failJob(env, d, job, '학습 스크립트가 ' + short(report.step, 40) + ' 단계에서 멈췄어요: ' + short(report.error, 500), { script: { step: report.step, error: short(report.error, 800) } });
  const C = await cfCreds(env, d, job.user_id);
  if (!C) return failJob(env, d, job, 'Cloudflare 연결이 사라졌어요(올리기는 못 했고 Kaggle 결과는 남아 있어요)');
  const full = job.stage === 'full', prefix = 'taloric-' + (full ? 'f' : 'g') + (opt && opt.stamp || nowIso().slice(2, 16).replace(/[-:T]/g, ''));
  const log = [], results = []; let winner = null;
  const order = (job.variants || ALL).filter((v) => report.variants.some((x) => x.id === v));
  for (const vid of order) {
    const meta = report.variants.find((x) => x.id === vid);
    const w = out.files.find((f) => f.fileName.endsWith('/' + vid + '/adapter_model.safetensors') || f.fileName === vid + '/adapter_model.safetensors');
    const c = out.files.find((f) => f.fileName.endsWith('/' + vid + '/adapter_config.json') || f.fileName === vid + '/adapter_config.json');
    if (!w || !c) { log.push(vid + ': 결과에 파일이 없어요'); results.push({ step: 'missing', err: 'missing' }); continue; }
    const res = await tryVariant(C, vid, prefix + '-' + vid, { weights: { url: w.url }, config: { url: c.url } }, log, opt && opt.sleepMs);
    results.push(res);
    if (res.ok) { winner = { ...meta, name: res.name }; break; }
  }
  const diagnosis = diagnose(report, results, winner);
  const base = { ...(job.report || {}), diagnosis, log: log.slice(-TRAIN.logMax), eval: report.eval || null, train: report.train || null, adapter: report.adapter || null, gpus: report.gpus || null, commit: report.commit || '', seconds: report.seconds || 0, winner: winner ? { id: winner.id, kind: winner.kind, projs: winner.projs, name: winner.name } : null };
  if (!winner) return failJob(env, d, job, '클라우드플레어가 어떤 모양도 받아 주지 않았어요', base);
  let active = false, note = '';
  if (full) {
    const ev = report.eval, rate = ev && ev.total ? ev.pass / ev.total : null;
    active = rate != null && rate >= TRAIN.passMin;
    note = rate == null ? '평가 점수가 없어 채팅에 켜지 않았어요' : active ? '평가 ' + Math.round(rate * 100) + '% 로 채팅에 켰어요' : '평가 ' + Math.round(rate * 100) + '% 라 기준(' + Math.round(TRAIN.passMin * 100) + '%)에 못 미쳐 채팅에는 켜지 않았어요';
    base.diagnosis = diagnosis.concat([note]);
  }
  await patchJob(env, d, job.id, { state: 'done', lora_name: winner.name, active, note: addNote(job, note), report: base });
  if (!full && job.auto_full) {   // 되는 모양을 알았으니 본 학습을 이어서 돌린다
    const nx = await launch(env, d, job.user_id, 'full', { autoFull: false, variants: [winner.id], runId: job.run_id });
    if (!nx.ok) await patchJob(env, d, job.id, { note: addNote(job, '본 학습을 시작하지 못했어요: ' + nx.why) });
    return { id: job.id, action: nx.ok ? 'smoke-ok-full-started' : 'smoke-ok-full-failed', winner: winner.id };
  }
  return { id: job.id, action: full ? 'full-done' : 'smoke-done', winner: winner.id, active };
}

async function stepJob(env, d, job, opt) {
  const S = kaggleCreds(await loadToken(env, d, job.user_id, 'kaggle'));
  if (!S) return failJob(env, d, job, 'Kaggle 연결이 사라졌어요');
  if (job.state === 'transfer') {   // 올리던 중에 Worker 가 끊긴 경우만 다시 맡는다
    if (Date.now() - Date.parse(job.updated_at) < TRAIN.staleTransferMs) return { id: job.id, action: 'transfer-busy' };
    const got = await patchJob(env, d, job.id, { state: 'transfer' }, '&state=eq.transfer&updated_at=eq.' + encodeURIComponent(job.updated_at));
    return got.length ? finish(env, d, job, S, opt) : { id: job.id, action: 'transfer-busy' };
  }
  const st = await kgStatus(S);
  if (st.state === 'complete') {
    const got = await patchJob(env, d, job.id, { state: 'transfer' }, '&state=eq.running');
    return got.length ? finish(env, d, job, S, opt) : { id: job.id, action: 'taken' };
  }
  if (st.state === 'error') {
    const out = await kgOutput(S).catch(() => ({ log: '' }));
    return failJob(env, d, job, 'Kaggle 실행이 실패했어요' + (st.msg ? '(' + st.msg + ')' : '') + '. 로그 끝: ' + logTail(out.log, 900));
  }
  if (Date.now() - Date.parse(job.created_at) > TRAIN.stageH[job.stage] * 3600000) return failJob(env, d, job, '제한 시간(' + TRAIN.stageH[job.stage] + '시간)을 넘겼어요');
  return { id: job.id, action: st.state };
}
export async function advance(env, d, opt) {
  let rows;
  try { rows = await d.rest(env, T + '?select=*&state=in.(running,transfer)&order=created_at.asc&limit=3'); } catch (e) { return []; }
  const done = [];
  for (const job of Array.isArray(rows) ? rows : []) {
    try { done.push(await stepJob(env, d, job, opt)); } catch (e) { done.push({ id: job.id, action: 'error', why: short(e && e.message, 120) }); }
  }
  return done;
}

// ---------------- 채팅이 쓸 이름 ----------------
let cache = { at: 0, name: null };
export async function activeLora(env, rest) {
  if (Date.now() - cache.at < TRAIN.activeCache) return cache.name;
  let name = cache.name;
  try {
    const rows = await rest(env, T + '?select=lora_name&stage=eq.full&state=eq.done&active=is.true&lora_name=not.is.null&order=updated_at.desc&limit=1');
    name = Array.isArray(rows) && rows[0] && LORA_OK.test(String(rows[0].lora_name)) ? rows[0].lora_name : null;
  } catch (e) { /* 표가 없거나 못 읽으면 이전 값(없으면 기본) */ }
  cache = { at: Date.now(), name };
  return name;
}
export const resetActiveCache = () => { cache = { at: 0, name: null }; };
