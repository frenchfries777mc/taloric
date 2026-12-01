// Hugging Face 연결 (/connections/hfsearch, hfmine, hfplan, hfrun). 사용자가 붙여넣은 액세스 토큰(hf_…)으로 Hub API 를 부른다.
// 할 수 있는 일: 모델·데이터셋·스페이스 검색(토큰 없이도, 공개 자료), 내 저장소 목록(비공개 포함), 새 모델·데이터셋 저장소 만들기, 내 저장소 공개 범위 바꾸기.
// 지우기와 파일 올리기는 없다. 쓰는 일은 확인 카드(계획+지문)를 눌러야 하고, 비공개를 공개로 바꾸는 일은 빨강 카드(저장소 이름을 쳐야 실행)다.
// 확인 못 한 것: whoami-v2 응답의 토큰 종류 칸 모양(없으면 넓은 토큰으로 보지 않는다), 요청 한도 숫자. Hub API 경로는 공식 문서(OpenAPI)로 정해져 있으나 이 코드는 실제 계정으로 시험하지 못했다.
import { registerProvider, registerRoute, loadToken, createPlan, takePlan, finishPlan, logAct, countToday } from './connections.js';

export const HF_LIMITS = { search: 8, mine: 30, writeDay: 20, searchMin: 20, timeoutMs: 20000 };
const API = 'https://huggingface.co/api';
const TYPES = ['model', 'dataset', 'space'], PLURAL = { model: 'models', dataset: 'datasets', space: 'spaces' };
const NAME_RE = /^[A-Za-z0-9](?:[A-Za-z0-9._-]{0,94}[A-Za-z0-9])?$/;
const recent = new Map();

async function hf(token, method, path, body) {
  const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), HF_LIMITS.timeoutMs);
  try {
    const r = await fetch(API + path, { method, headers: { ...(token ? { authorization: 'Bearer ' + token } : {}), ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined, signal: ctl.signal, redirect: 'manual' });
    const j = await r.json().catch(() => null);
    return { s: r.status, j };
  } catch (e) { return { s: 0, j: null }; } finally { clearTimeout(timer); }
}
const failOf = (r) => (r.s === 401 || r.s === 403 ? 'denied' : r.s === 404 ? 'nofound' : r.s === 409 ? 'exists' : r.s === 429 ? 'limit' : r.s === 0 ? 'net' : 'upstream');
const str = (v, n) => (typeof v === 'string' ? v.slice(0, n) : '');
const item = (x) => ({ id: str(x && (x.id || x.modelId), 140), downloads: Number(x && x.downloads) || 0, likes: Number(x && x.likes) || 0, tag: str(x && x.pipeline_tag, 40), updated: str(x && x.lastModified, 30), private: !!(x && x.private) });

registerProvider('huggingface', {
  name: 'Hugging Face',
  async check(token) {
    if (!/^hf_[A-Za-z0-9]{20,}$/.test(token)) throw new Error('shape');
    const r = await hf(token, 'GET', '/whoami-v2');
    if (r.s !== 200 || !r.j || typeof r.j.name !== 'string' || !/^[A-Za-z0-9][\w.-]{0,95}$/.test(r.j.name)) throw new Error('rejected');
    const role = str(r.j.auth && r.j.auth.accessToken && r.j.auth.accessToken.role, 20);
    return { label: r.j.name, tooWide: role === 'write', meta: { user: r.j.name, role } };   // write 토큰은 내 저장소 전부에 쓸 수 있으니 넓다고 알린다(세분화 토큰은 좁다)
  }
});

async function search(env, d, uid, b) {
  const q = str(b.q, 100).trim(), type = TYPES.includes(b.type) ? b.type : 'model';
  if (!q) return { s: 400, body: { error: 'bad' } };
  const now = Date.now(), hits = (recent.get(uid) || []).filter((t) => now - t < 60000);
  if (hits.length >= HF_LIMITS.searchMin) return { s: 429, body: { error: 'limit' } };
  hits.push(now); recent.set(uid, hits); if (recent.size > 2000) recent.clear();
  const r = await hf('', 'GET', '/' + PLURAL[type] + '?search=' + encodeURIComponent(q) + '&limit=' + HF_LIMITS.search + '&sort=downloads&direction=-1');
  if (r.s !== 200 || !Array.isArray(r.j)) return { body: { error: failOf(r) } };
  return { body: { type, q, items: r.j.map(item).filter((x) => x.id) } };
}
async function mine(env, d, uid) {
  const c = await loadToken(env, d, uid, 'huggingface');
  if (!c || !c.meta.user) return { body: { error: 'unlinked' } };
  const out = {};
  for (const t of TYPES) {
    const r = await hf(c.token, 'GET', '/' + PLURAL[t] + '?author=' + encodeURIComponent(c.meta.user) + '&limit=' + HF_LIMITS.mine);
    if (r.s === 401 || r.s === 403) return { body: { error: 'denied' } };
    out[PLURAL[t]] = r.s === 200 && Array.isArray(r.j) ? r.j.map(item).filter((x) => x.id) : [];
  }
  return { body: { user: c.meta.user, ...out } };
}
async function plan(env, d, uid, b) {
  const c = await loadToken(env, d, uid, 'huggingface');
  if (!c || !c.meta.user) return { body: { error: 'unlinked' } };
  if ((await countToday(env, d, uid, 'huggingface', 'write')) >= HF_LIMITS.writeDay) return { s: 429, body: { error: 'limit' } };
  const user = c.meta.user, kind = str(b.kind, 12), type = TYPES.includes(b.type) ? b.type : 'model';
  if (kind === 'create') {
    const name = str(b.name, 100).trim();
    if (!['model', 'dataset'].includes(type)) return { body: { status: 'blocked', why: '모델과 데이터셋 저장소만 만들 수 있어요.' } };
    if (!NAME_RE.test(name) || /--|\.\./.test(name)) return { body: { status: 'blocked', why: '저장소 이름은 영문·숫자·-_. 만 쓸 수 있어요.' } };
    const ex = await hf(c.token, 'GET', '/' + PLURAL[type] + '/' + user + '/' + name);
    if (ex.s === 200) return { body: { status: 'exists', repo: user + '/' + name } };
    const payload = { user, type, name, private: b.private !== false, rev: c.rev };
    const pl = await createPlan(env, d, uid, { service: 'huggingface', kind: 'create', payload });
    return { body: { status: 'plan', kind: 'create', plan_id: pl.id, hash: pl.hash, user, type, name, private: payload.private, red: false } };
  }
  if (kind === 'visibility') {
    const repo = str(b.repo, 200).trim(), m = /^([A-Za-z0-9][\w.-]{0,95})\/([A-Za-z0-9][\w.-]{0,95})$/.exec(repo);
    if (!m || m[1] !== user) return { body: { status: 'blocked', why: '내 계정(' + user + ')의 저장소만 바꿀 수 있어요.' } };
    const cur = await hf(c.token, 'GET', '/' + PLURAL[type] + '/' + repo);
    if (cur.s === 404) return { body: { status: 'nofound', repo } };
    if (cur.s !== 200 || !cur.j) return { body: { error: failOf(cur) } };
    const to = b.private === true;
    if (!!cur.j.private === to) return { body: { status: 'same', repo, private: to } };
    const payload = { user, type, repo, private: to, rev: c.rev };
    const pl = await createPlan(env, d, uid, { service: 'huggingface', kind: 'visibility', payload });
    return { body: { status: 'plan', kind: 'visibility', plan_id: pl.id, hash: pl.hash, user, type, repo, private: to, red: !to } };   // 공개로 바꾸면 빨강
  }
  return { s: 400, body: { error: 'kind' } };
}
async function run(env, d, uid, b) {
  const kind = str(b.kind, 12);
  if (kind !== 'create' && kind !== 'visibility') return { s: 400, body: { error: 'kind' } };
  const confirm = str(b.confirm, 200).trim().toLowerCase();
  const t = await takePlan(env, d, uid, str(b.plan_id, 60), { service: 'huggingface', kind, hash: str(b.hash, 80), verify: (p) => (kind === 'visibility' && p.private === false && confirm !== String(p.repo).toLowerCase() ? 'confirm' : '') });
  if (t.error) return { s: t.error === 'used' ? 409 : t.error === 'confirm' ? 400 : 410, body: { error: t.error } };
  const p = t.payload, fail = async (e) => { await finishPlan(env, d, t.id, false, { error: e }).catch(() => null); return { body: { error: e } }; };
  const c = await loadToken(env, d, uid, 'huggingface');
  if (!c || c.rev !== p.rev || c.meta.user !== p.user) return fail('changed');
  if (kind === 'create') {
    if (!NAME_RE.test(p.name) || !['model', 'dataset'].includes(p.type)) return fail('changed');
    const r = await hf(c.token, 'POST', '/repos/create', { type: p.type, name: p.name, private: p.private === true });
    if (r.s < 200 || r.s >= 300) return fail(failOf(r));
    await logAct(env, d, uid, 'huggingface', 'write', 'create ' + p.type + ' ' + p.user + '/' + p.name).catch(() => null);
    await finishPlan(env, d, t.id, true, { repo: p.user + '/' + p.name }).catch(() => null);
    return { body: { ok: true, repo: p.user + '/' + p.name, type: p.type, private: p.private === true } };
  }
  const m = /^([^/]+)\/(.+)$/.exec(p.repo);
  if (!m || m[1] !== p.user) return fail('changed');
  const r = await hf(c.token, 'PUT', '/' + PLURAL[p.type] + '/' + p.repo + '/settings', { private: p.private === true });
  if (r.s < 200 || r.s >= 300) return fail(failOf(r));
  await logAct(env, d, uid, 'huggingface', 'write', 'visibility ' + p.repo).catch(() => null);
  await finishPlan(env, d, t.id, true, { repo: p.repo }).catch(() => null);
  return { body: { ok: true, repo: p.repo, type: p.type, private: p.private === true } };
}
registerRoute('hfsearch', search);
registerRoute('hfmine', mine);
registerRoute('hfplan', plan);
registerRoute('hfrun', run);
