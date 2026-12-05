// Modrinth 연결 (/connections/modrinthread, modrinthplan, modrinthrun). 읽기: 내 프로젝트(다운로드 수·팔로워·최근 업데이트)와 컬렉션.
// 쓰기(확인 카드의 단추를 눌러야만): ① 새 프로젝트 만들기(항상 임시 저장 초안이라 심사에 올라가지 않는다) ② 내 프로젝트의 이름·한 줄 설명·긴 설명 고치기 ③ 내 프로젝트 버전의 이름·변경 내용 고치기. 지우기와 파일 올리기(새 버전 만들기)는 없다. 하루 쓰기 20번까지.
// 로그인+허용으로 받은 액세스 토큰을 그대로 저장한다. 권한: USER_READ, PROJECT_READ, PROJECT_CREATE, PROJECT_WRITE, VERSION_READ, VERSION_WRITE, COLLECTION_READ.
// 주의: Modrinth 토큰은 14일 뒤 끝나고 리프레시 토큰이 없다. 끝나면 읽기가 401 이 되어 「허용 기간이 지났어요, 다시 연결」로 안내한다.
// Modrinth API 는 User-Agent 를 요구한다. 확인 못 한 것: 실제 계정 시험(경로는 공식 API v2 문서와 labrinth 저장소의 /v2/user, /v2/user/{id}/projects, /v2/user/{id}/collections 를 따랐다).
import { registerProvider, registerRoute, loadToken, createPlan, takePlan, finishPlan, logAct, countToday } from './connections.js';
import { http, str, limiter } from './oaref.js';

export const MR_LIMITS = { listMax: 30, readMin: 20, writeDay: 20, title: [3, 64], summaryMax: 256, bodyMax: 20000, changelogMax: 20000 };
const API = 'https://api.modrinth.com/v2';
const ok = limiter(MR_LIMITS.readMin);
const TOKEN_RE = /^[\w.-]{10,300}$/;
const get = (t, p) => http(API + p, { headers: { authorization: t, 'user-agent': 'Taloric/1.0 (taloric.frenchfries777.com)' } });
const failOf = (r) => (r.s === 401 ? 'expired' : r.s === 403 ? 'denied' : r.s === 404 ? 'nofound' : r.s === 429 ? 'limit' : r.s === 0 ? 'net' : 'upstream');

registerProvider('modrinth', {
  name: 'Modrinth',
  async check(token) {
    if (!TOKEN_RE.test(token)) throw new Error('shape');
    const r = await get(token, '/user'); if (r.s !== 200 || !r.j || typeof r.j.id !== 'string') throw new Error('rejected');
    return { label: str(r.j.username, 80) || 'Modrinth', meta: { id: str(r.j.id, 20) } };   // 이메일은 읽지도 저장하지도 않는다
  }
});

const iso = (v) => (/^\d{4}-\d{2}-\d{2}/.test(str(v, 40)) ? str(v, 40).slice(0, 10) : '');
async function read(env, d, uid, b) {
  const c = await loadToken(env, d, uid, 'modrinth');
  if (!c) return { body: { error: 'unlinked' } };
  if (!ok(uid)) return { s: 429, body: { error: 'limit' } };
  const me = await get(c.token, '/user'); if (me.s !== 200 || !me.j || !/^[A-Za-z0-9]{3,20}$/.test(str(me.j.id, 20))) return { body: { error: failOf(me) } };
  const id = me.j.id;
  if (b.kind === 'collections') {
    const r = await get(c.token, '/user/' + id + '/collections');
    if (r.s !== 200 || !Array.isArray(r.j)) return { body: { error: failOf(r) } };
    return { body: { status: 'collections', items: r.j.slice(0, MR_LIMITS.listMax).map((x) => ({ name: str(x && x.name, 100), count: Array.isArray(x && x.projects) ? x.projects.length : 0, updated: iso(x && x.updated) })).filter((x) => x.name) } };
  }
  const r = await get(c.token, '/user/' + id + '/projects');
  if (r.s !== 200 || !Array.isArray(r.j)) return { body: { error: failOf(r) } };
  const items = r.j.map((x) => ({ title: str(x && x.title, 100), type: str(x && x.project_type, 20), downloads: Math.max(0, Number(x && x.downloads) || 0), followers: Math.max(0, Number(x && x.followers) || 0), status: str(x && x.status, 20), updated: iso(x && x.updated) })).filter((x) => x.title).sort((a, z) => z.downloads - a.downloads).slice(0, MR_LIMITS.listMax);
  return { body: { status: 'projects', user: str(me.j.username, 80), items, totalDownloads: items.reduce((s, x) => s + x.downloads, 0) } };
}
registerRoute('modrinthread', read);

// ---------------- 쓰기(계획 → 확인 → 실행) ----------------
const TYPES = ['mod', 'modpack', 'resourcepack', 'shader', 'plugin', 'datapack'];
const clean = (v, n) => str(v, n + 1).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').trim();
const slugOf = (t) => String(t || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 64);
const blocked = (why) => ({ body: { status: 'blocked', why } });
const same = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();
async function mine(c) {
  const me = await get(c.token, '/user'); if (me.s !== 200 || !me.j || !/^[A-Za-z0-9]{3,20}$/.test(str(me.j.id, 20))) return { err: failOf(me) };
  const r = await get(c.token, '/user/' + me.j.id + '/projects'); if (r.s !== 200 || !Array.isArray(r.j)) return { err: failOf(r) };
  return { projects: r.j.filter((x) => x && /^[A-Za-z0-9]{3,20}$/.test(str(x.id, 20)) && x.title) };
}
function pick(projects, q) {   // 이름·주소 이름이 같은 것, 없으면 포함하는 것이 딱 하나일 때만
  const hit = projects.filter((x) => same(x.title, q) || same(x.slug, q));
  if (hit.length === 1) return hit[0];
  if (hit.length > 1) return null;
  const part = projects.filter((x) => String(x.title).toLowerCase().includes(String(q).toLowerCase()));
  return part.length === 1 ? part[0] : null;
}
async function plan(env, d, uid, b) {
  const c = await loadToken(env, d, uid, 'modrinth');
  if (!c) return { body: { error: 'unlinked' } };
  if ((await countToday(env, d, uid, 'modrinth', 'write')) >= MR_LIMITS.writeDay) return { s: 429, body: { error: 'limit' } };
  const op = str(b.op, 10), title = clean(b.title, 80), summary = clean(b.summary, 300), text = str(b.body, MR_LIMITS.bodyMax + 1).replace(/\r/g, '').trim();
  const [tmin, tmax] = MR_LIMITS.title;
  if (title && (title.length < tmin || title.length > tmax)) return blocked('프로젝트 이름은 ' + tmin + '~' + tmax + '자로 해 주세요.');
  if (summary.length > MR_LIMITS.summaryMax) return blocked('한 줄 설명은 ' + MR_LIMITS.summaryMax + '자까지만 넣어요.');
  if (text.length > MR_LIMITS.bodyMax) return blocked('긴 설명이 너무 길어요(' + MR_LIMITS.bodyMax + '자까지).');
  if (op === 'create') {
    const type = TYPES.includes(str(b.type, 20)) ? str(b.type, 20) : 'mod';
    if (!title || !summary) return blocked('새 프로젝트에는 이름과 한 줄 설명이 필요해요.');
    const m = await mine(c); if (m.err) return { body: { error: m.err } };
    const slug = slugOf(title);
    if (slug.length < 3) return blocked('영문·숫자 이름이 있어야 주소를 만들 수 있어요. 영어 이름을 알려 주세요.');
    if (m.projects.some((x) => same(x.slug, slug))) return blocked('이미 같은 주소(' + slug + ')의 내 프로젝트가 있어요.');
    const payload = { op, rev: c.rev, type, slug, title, summary, text };
    const pl = await createPlan(env, d, uid, { service: 'modrinth', kind: 'write', payload });
    return { body: { status: 'plan', plan_id: pl.id, hash: pl.hash, op, heading: '새 프로젝트 만들기', rows: [['이름', title], ['주소', slug], ['종류', type], ['한 줄 설명', summary], ['긴 설명', text.slice(0, 200)], ['상태', '임시 저장 초안(심사에 올리지 않음)']].filter((x) => x[1]) } };
  }
  const q = clean(b.project, 100); if (!q) return blocked('어느 프로젝트인지 이름을 말해 주세요.');
  const m = await mine(c); if (m.err) return { body: { error: m.err } };
  const pr = pick(m.projects, q);
  if (!pr) return blocked(m.projects.some((x) => String(x.title).toLowerCase().includes(q.toLowerCase())) ? '같은 이름이 여러 개예요. 정확한 이름을 말해 주세요.' : '내 프로젝트 중에 「' + q.slice(0, 40) + '」을 못 찾았어요.');
  if (op === 'edit') {
    const rows = [], set = {};
    if (title && title !== pr.title) { set.title = title; rows.push(['이름', pr.title + ' → ' + title]); }
    if (summary && summary !== pr.description) { set.description = summary; rows.push(['한 줄 설명', str(pr.description, 120) + ' → ' + summary]); }
    if (text) { set.body = text; rows.push(['긴 설명', '새 글로 바꿈(' + text.length + '자)']); }
    if (!rows.length) return blocked('바꿀 내용이 없어요. 이름, 한 줄 설명, 긴 설명 중에서 말해 주세요.');
    const pl = await createPlan(env, d, uid, { service: 'modrinth', kind: 'write', payload: { op, rev: c.rev, pid: pr.id, set } });
    return { body: { status: 'plan', plan_id: pl.id, hash: pl.hash, op, heading: '프로젝트 고치기: ' + str(pr.title, 60), rows } };
  }
  if (op === 'version') {
    const vname = clean(b.vname, 100), changelog = str(b.changelog, MR_LIMITS.changelogMax + 1).replace(/\r/g, '').trim(), vq = clean(b.version, 40);
    if (changelog.length > MR_LIMITS.changelogMax) return blocked('변경 내용이 너무 길어요(' + MR_LIMITS.changelogMax + '자까지).');
    if (!vname && !changelog) return blocked('버전 이름이나 변경 내용 중에서 바꿀 것을 말해 주세요.');
    const r = await get(c.token, '/project/' + pr.id + '/version'); if (r.s !== 200 || !Array.isArray(r.j)) return { body: { error: failOf(r) } };
    const vs = r.j.filter((x) => x && /^[A-Za-z0-9]{3,20}$/.test(str(x.id, 20)));
    const v = vq ? vs.find((x) => same(x.version_number, vq) || same(x.name, vq)) : vs[0];   // 말이 없으면 가장 최근 버전
    if (!v) return blocked(vs.length ? '그 버전을 못 찾았어요. 버전 번호를 정확히 말해 주세요.' : '이 프로젝트에는 버전이 아직 없어요.');
    const rows = [['프로젝트', str(pr.title, 60)], ['버전', str(v.version_number, 40)]], set = {};
    if (vname) { set.name = vname; rows.push(['버전 이름', str(v.name, 80) + ' → ' + vname]); }
    if (changelog) { set.changelog = changelog; rows.push(['변경 내용', '새 글로 바꿈(' + changelog.length + '자)']); }
    const pl = await createPlan(env, d, uid, { service: 'modrinth', kind: 'write', payload: { op, rev: c.rev, vid: v.id, set } });
    return { body: { status: 'plan', plan_id: pl.id, hash: pl.hash, op, heading: '버전 고치기', rows } };
  }
  return { s: 400, body: { error: 'bad' } };
}
async function run(env, d, uid, b) {
  const t = await takePlan(env, d, uid, str(b.plan_id, 60), { service: 'modrinth', kind: 'write', hash: str(b.hash, 80) });
  if (t.error) return { s: t.error === 'used' ? 409 : 410, body: { error: t.error } };
  const p = t.payload, fail = async (e) => { await finishPlan(env, d, t.id, false, { error: e }).catch(() => null); return { body: { error: e } }; };
  const c = await loadToken(env, d, uid, 'modrinth');
  if (!c || c.rev !== p.rev) return fail('changed');
  const H = { authorization: c.token, 'user-agent': 'Taloric/1.0 (taloric.frenchfries777.com)' };
  let r, ref = '';
  if (p.op === 'create') {
    const data = { slug: p.slug, title: p.title, description: p.summary, body: p.text || p.summary, categories: [], client_side: 'unknown', server_side: 'unknown', license_id: 'LicenseRef-All-Rights-Reserved', project_type: p.type, initial_versions: [], is_draft: true };
    const fd = new FormData(); fd.append('data', new Blob([JSON.stringify(data)], { type: 'application/json' }));
    r = await http(API + '/project', { method: 'POST', headers: H, body: fd }); ref = 'create';
  } else if (p.op === 'edit') { r = await http(API + '/project/' + p.pid, { method: 'PATCH', headers: { ...H, 'content-type': 'application/json' }, body: JSON.stringify(p.set) }); ref = 'edit'; }
  else if (p.op === 'version') { r = await http(API + '/version/' + p.vid, { method: 'PATCH', headers: { ...H, 'content-type': 'application/json' }, body: JSON.stringify(p.set) }); ref = 'version'; }
  else return fail('bad');
  if (r.s < 200 || r.s >= 300) return fail(r.s === 400 || r.s === 422 ? 'rejected' : failOf(r));
  await logAct(env, d, uid, 'modrinth', 'write', ref).catch(() => null);
  await finishPlan(env, d, t.id, true, { op: p.op }).catch(() => null);
  return { body: { ok: true, op: p.op, slug: p.op === 'create' ? str(r.j && r.j.slug, 64) || p.slug : '' } };
}
registerRoute('modrinthplan', plan);
registerRoute('modrinthrun', run);
