// 실행: node worker/knowledge/follow.test.mjs   (바깥에는 접속하지 않는다: Supabase 와 서비스는 모두 가짜)
// 지켜보기(follow.js): 목록 검사, 서비스별 비교, 만들기·중복·한도·연결 없음, 멈추기, 프로젝트로 옮기기(남의 프로젝트 거절), 크론 확인(기준 → 새 것만 알림, 하루 한도, 실패 쌓이면 멈춤)
import assert from 'node:assert';
import { call, install, json, db, env, uid } from './connfake.mjs';
import * as F from './follow.js';
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; }, eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };

// ── 순수 ──
eq(F.cleanParams('gh_release', { repo: 'https://github.com/cli/cli/' }), { repo: 'cli/cli' }, '저장소 주소를 이름으로');
eq(F.cleanParams('gh_release', { repo: 'a b/c' }), null, '이상한 저장소');
eq(F.cleanParams('gh_release', {}), null, '저장소 없음');
eq(F.cleanParams('evil', {}), null, '목록에 없는 것');
eq(F.cleanParams('steam_sale', { x: 1 }), {}, '필요 없는 값은 버린다');
let d = F.diffSale(null, [{ appid: 1, pct: 50 }, { appid: 2, pct: 0 }]);
ok(d.first && d.events.length === 0 && d.state.sale[1] === 50 && !d.state.sale[2], '세일: 처음엔 기준만(이미 세일 중인 건 알리지 않는다)');
d = F.diffSale({ sale: { 1: 50 } }, [{ appid: 1, pct: 50 }, { appid: 2, pct: 30 }, { appid: 3, pct: 0 }]);
eq(d.events.map((x) => x.appid), [2], '세일: 새로 시작한 것만');
d = F.diffSale({ sale: { 1: 50 } }, [{ appid: 1, pct: 75 }]); eq(d.events.map((x) => x.appid), [1], '세일: 할인이 커지면 알린다');
d = F.diffSale({ sale: { 1: 50 } }, [{ appid: 1, pct: 0 }]); ok(d.events.length === 0 && !d.state.sale[1], '세일: 끝나면 기준에서 빠진다(다음 세일은 다시 알린다)');
d = F.diffContests(null, [{ id: 1 }, { id: 2 }]); ok(d.first && !d.events.length && d.state.ids.length === 2, '대회: 처음엔 기준만');
d = F.diffContests({ ids: [1] }, [{ id: 1 }, { id: 2 }]); eq(d.events, [{ id: 2 }], '대회: 새 것만');
d = F.diffRating({ cid: 5 }, { contestId: 6 }); eq(d.events.length, 1, '레이팅: 새 대회 결과');
d = F.diffRating({ cid: 6 }, { contestId: 6 }); eq(d.events.length, 0, '레이팅: 같으면 조용');
d = F.diffRelease({ tag: 'v1' }, { tag: 'v2' }); eq(d.events.length, 1, '릴리스: 태그가 바뀌면');
d = F.diffRelease(null, { tag: 'v2' }); ok(d.first && !d.events.length, '릴리스: 처음엔 기준만');

// ── 가짜 세계 ──
const OTHER = '99999999-2222-3333-4444-555555555555', PRJ = '33333333-3333-3333-3333-333333333333', PRJ_OTHER = '44444444-3333-3333-3333-333333333333';
db.taloric_follows = []; db.taloric_notifications = []; db.taloric_projects = [{ id: PRJ, user_id: uid }, { id: PRJ_OTHER, user_id: OTHER }];
const world = { contests: [{ id: 100, name: '라운드 100', phase: 'BEFORE', startTimeSeconds: 2000000000, durationSeconds: 7200 }], tag: 'v1', lastContest: 7, fail: false };
install(async (url) => {
  const u = new URL(url), p = u.pathname;
  if (u.hostname === 'codeforces.com') {
    if (world.fail) return json({}, 500);
    if (p === '/api/contest.list') return json({ status: 'OK', result: world.contests });
    if (p === '/api/user.info') return u.searchParams.get('handles') === 'pri' ? json({ status: 'OK', result: [{ handle: 'pri' }] }) : json({ status: 'FAILED' }, 400);
    if (p === '/api/user.rating') return json({ status: 'OK', result: [{ contestId: world.lastContest, contestName: '대회', oldRating: 1300, newRating: 1400, rank: 5 }] });
  }
  if (u.hostname === 'api.github.com' && p === '/repos/cli/cli/releases/latest') return json({ tag_name: world.tag, name: '릴리스 ' + world.tag, html_url: 'https://github.com/cli/cli/releases/tag/' + world.tag });
  return null;
});
const rest = async (e, path, init) => { const i = init || {}; const r = await fetch(e.SUPABASE_URL + '/rest/v1/' + path, { method: i.method || 'GET', headers: { 'content-type': 'application/json', ...(i.headers || {}) }, body: i.body == null ? undefined : JSON.stringify(i.body) }); const t = await r.text(); return t ? JSON.parse(t) : null; };
const dd = { rest };
let idn = 0; const fix = () => db.taloric_follows.forEach((f) => { if (!f.id) f.id = '00000000-0000-4000-8000-' + String(++idn).padStart(12, '0'); });

// ── 길 ──
let r = await call('/connections/followadd', { feed: 'evil' }); eq(r.j.error, 'bad', '목록에 없는 건 거절');
r = await call('/connections/followadd', { feed: 'gh_release', params: { repo: '../x' } }); eq(r.j.error, 'bad', '이상한 저장소 거절');
r = await call('/connections/followadd', { feed: 'cf_rating' }); eq(r.j.error, 'unlinked', '연결이 없으면 만들지 않는다');
r = await call('/connections/followadd', { feed: 'cf_contest', note: '코포 대회 열리면 알려줘', conv_id: 'c1', project_id: PRJ_OTHER });
ok(r.j.ok && r.j.intro.includes('라운드 100') && r.j.follow.project_id === null && db.taloric_follows.length === 1, '대회 지켜보기 만들기(남의 프로젝트는 붙지 않는다), 지금 예정된 것을 알려 준다');
fix();
r = await call('/connections/followadd', { feed: 'cf_contest' }); eq(r.j.error, 'dup', '같은 것은 두 번 만들지 않는다');
r = await call('/connections/put', { service: 'codeforces', token: 'pri' }); ok(r.j.ok, '코드포시스 연결');
r = await call('/connections/followadd', { feed: 'cf_rating', project_id: PRJ }); ok(r.j.ok && r.j.follow.project_id === PRJ, '레이팅 지켜보기는 내 프로젝트에 속한다'); fix();
r = await call('/connections/followadd', { feed: 'gh_release', params: { repo: 'cli/cli' } }); ok(r.j.ok && r.j.intro.includes('v1'), '릴리스'); fix();
r = await call('/connections/followlist', {}); eq(r.j.items.length, 3, '목록');
r = await call('/connections/followmove', { id: db.taloric_follows[0].id, project_id: PRJ_OTHER }); eq(r.j.error, 'noproject', '남의 프로젝트로는 못 옮긴다');
r = await call('/connections/followmove', { id: db.taloric_follows[0].id, project_id: PRJ }); ok(r.j.ok && db.taloric_follows[0].project_id === PRJ && db.taloric_follows[0].conv_id === null, '프로젝트로 옮기면 알림은 프로젝트 대화로');
r = await call('/connections/followmove', { id: db.taloric_follows[0].id, conv_id: 'c9' }); ok(r.j.ok && db.taloric_follows[0].conv_id === 'c9' && db.taloric_follows[0].project_id === PRJ, '프로젝트는 그대로 두고 이 대화로 받기');
r = await call('/connections/followmove', { id: db.taloric_follows[0].id, project_id: null, conv_id: 'c9' }); ok(r.j.ok && db.taloric_follows[0].project_id === null, '프로젝트에서 빼기');
r = await call('/connections/followmove', { id: db.taloric_follows[0].id }); eq(r.j.error, 'bad', '바꿀 게 없으면 거절');

// ── 크론 ──
const due = () => db.taloric_follows.forEach((f) => { f.next_check_at = '2000-01-01T00:00:00.000Z'; f.status = f.status === 'stopped' ? 'stopped' : 'active'; });
due(); let st = await F.followTick(env, dd, Date.now());
ok(st.due === 3 && st.notified === 0 && db.taloric_notifications.length === 0, '바뀐 게 없으면 조용하다');
world.contests.push({ id: 101, name: '라운드 101', phase: 'BEFORE', startTimeSeconds: 2000100000, durationSeconds: 7200 }); world.tag = 'v2'; world.lastContest = 8;
due(); st = await F.followTick(env, dd, Date.now());
const titles = db.taloric_notifications.map((x) => x.title).sort();
ok(st.notified === 3 && titles.some((t) => t === '라운드 101') && titles.some((t) => t === 'cli/cli v2') && titles.some((t) => t.includes('1300 → 1400') || t.includes('레이팅')), '새 대회, 새 릴리스, 레이팅 변화가 알림으로');
ok(db.taloric_notifications.every((x) => x.kind === 'follow' && x.user_id === uid && x.follow_id), '알림 종류와 주인');
due(); st = await F.followTick(env, dd, Date.now()); eq(st.notified, 0, '같은 것은 두 번 알리지 않는다');
// 하루 한도
db.taloric_notifications.length = 0; for (let i = 0; i < 10; i++) db.taloric_notifications.push({ user_id: uid, kind: 'follow', created_at: new Date().toISOString() });
world.tag = 'v3'; due(); st = await F.followTick(env, dd, Date.now()); ok(!db.taloric_notifications.some((x) => x.title === 'cli/cli v3'), '하루 알림 한도(10개)가 넘으면 더 보내지 않는다');
// 실패가 쌓이면 멈춘다
db.taloric_notifications.length = 0; world.fail = true;
for (let i = 0; i < 6; i++) { due(); db.taloric_follows.forEach((f) => { if (f.status === 'paused') f.status = 'paused'; }); await F.followTick(env, dd, Date.now()); }
const cf = db.taloric_follows.find((f) => f.feed === 'cf_contest');
ok(cf.status === 'paused' && db.taloric_notifications.some((x) => x.follow_id === cf.id && x.title === '지켜보기를 멈췄어요'), '계속 실패하면 멈추고 한 번 알린다');
// 멈추기
r = await call('/connections/followstop', { id: db.taloric_follows[1].id }); ok(r.j.ok && db.taloric_follows[1].status === 'stopped', '멈추기');
r = await call('/connections/followstop', { id: 'zzz' }); eq(r.j.error, 'bad', '잘못된 번호');
console.log('follow.test.mjs ok: ' + n);
