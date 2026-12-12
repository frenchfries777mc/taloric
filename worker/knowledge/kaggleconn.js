// Kaggle 연결 (/connections/kagglelist, kagglestatus). 사용자가 붙여넣은 「사용자이름:키」(kaggle.json 의 username 과 key)로 Kaggle 공개 API 를 읽기 전용으로 부른다.
// 할 수 있는 일: 내 노트북 목록, 노트북 실행 상태 보기. 노트북 올리기·실행·결과 받기는 학습 쪽(worker/knowledge/loratrain.js)이 같은 저장 토큰(loadToken(…,'kaggle'): 「사용자이름:키」, meta.user)으로 직접 한다.
// 쓰는 일과 지우기는 이 파일에 없다. 확인 못 한 것: 실제 계정 시험(경로는 kaggle-api 문서의 /api/v1/kernels/list·status 를 따랐다), 요청 한도, 새 방식 API 토큰(KGAT_)의 인증 모양.
import { registerProvider, registerRoute, loadToken } from './connections.js';

export const KAGGLE_LIMITS = { list: 20, readMin: 30, timeoutMs: 20000 };
const API = 'https://www.kaggle.com/api/v1';
const USER_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{1,59}$/;
const recent = new Map();

export const splitToken = (t) => { const i = String(t).indexOf(':'); return i < 0 ? null : { user: t.slice(0, i), key: t.slice(i + 1) }; };
async function kg(token, path) {
  const c = splitToken(token); if (!c) return { s: 0, j: null };
  const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), KAGGLE_LIMITS.timeoutMs);
  try {
    const r = await fetch(API + path, { headers: { authorization: 'Basic ' + btoa(c.user + ':' + c.key), accept: 'application/json' }, signal: ctl.signal, redirect: 'manual' });
    const j = await r.json().catch(() => null);
    return { s: r.status, j };
  } catch (e) { return { s: 0, j: null }; } finally { clearTimeout(timer); }
}
const failOf = (r) => (r.s === 401 || r.s === 403 ? 'denied' : r.s === 404 ? 'nofound' : r.s === 429 ? 'limit' : r.s === 0 ? 'net' : 'upstream');
const str = (v, n) => (typeof v === 'string' ? v.slice(0, n) : '');

registerProvider('kaggle', {
  name: 'Kaggle',
  async check(token) {
    const c = splitToken(token);
    if (!c || !USER_RE.test(c.user) || !/^[A-Za-z0-9_.-]{16,80}$/.test(c.key)) throw new Error('shape');
    const r = await kg(token, '/kernels/list?user=' + encodeURIComponent(c.user) + '&pageSize=1');
    if (r.s !== 200 || !Array.isArray(r.j)) throw new Error('rejected');
    return { label: c.user, meta: { user: c.user } };   // 키는 내 계정 전체에 쓸 수 있다. 읽기만 하는 이 파일은 좁게 쓰지만 키 자체가 좁게 만들어지지는 않는다.
  }
});

async function guard(env, d, uid) {
  const c = await loadToken(env, d, uid, 'kaggle');
  if (!c || !c.meta.user) return { out: { body: { error: 'unlinked' } } };
  const now = Date.now(), hits = (recent.get(uid) || []).filter((t) => now - t < 60000);
  if (hits.length >= KAGGLE_LIMITS.readMin) return { out: { s: 429, body: { error: 'limit' } } };
  hits.push(now); recent.set(uid, hits); if (recent.size > 2000) recent.clear();
  return { c };
}
async function list(env, d, uid) {
  const g = await guard(env, d, uid); if (g.out) return g.out;
  const r = await kg(g.c.token, '/kernels/list?user=' + encodeURIComponent(g.c.meta.user) + '&pageSize=' + KAGGLE_LIMITS.list + '&sortBy=dateRun');
  if (r.s !== 200 || !Array.isArray(r.j)) return { body: { error: failOf(r) } };
  const items = r.j.map((k) => { const ref = str(k && k.ref, 160), m = /^([^/]+)\/([^/]+)$/.exec(ref); return m ? { ref, user: m[1], slug: m[2], title: str(k.title, 120), updated: str(k.lastRunTime, 30), gpu: !!k.enableGpu, private: !!k.isPrivate } : null; }).filter(Boolean);
  return { body: { user: g.c.meta.user, items } };
}
async function status(env, d, uid, b) {
  const g = await guard(env, d, uid); if (g.out) return g.out;
  const m = /^([A-Za-z0-9][A-Za-z0-9_-]{1,59})\/([a-z0-9][a-z0-9-]{0,99})$/.exec(str(b.ref, 200).trim());
  if (!m || m[1] !== g.c.meta.user) return { s: 400, body: { error: 'bad' } };   // 내 노트북만
  const r = await kg(g.c.token, '/kernels/status?userName=' + encodeURIComponent(m[1]) + '&kernelSlug=' + encodeURIComponent(m[2]));
  if (r.s !== 200 || !r.j) return { body: { error: failOf(r) } };
  return { body: { ref: m[1] + '/' + m[2], status: str(r.j.status, 30).replace(/^KernelWorkerStatus\./i, '').toLowerCase(), message: str(r.j.failureMessage, 300) } };
}
registerRoute('kagglelist', list);
registerRoute('kagglestatus', status);
