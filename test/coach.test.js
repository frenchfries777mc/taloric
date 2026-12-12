'use strict';
// 실행: node test/coach.test.js   (내 기록 코치 화면 쪽: 연동·내 활동 상태별 안내, 서버 값으로 계산, 계정 저장 풀기, 연동 마무리. 서버는 가짜)
const assert = require('assert');
const zlib = require('zlib');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
const mem = {};
globalThis.localStorage = { getItem: (k) => (k in mem ? mem[k] : null), setItem: (k, v) => { mem[k] = String(v); }, removeItem: (k) => { delete mem[k]; } };
globalThis.location = { origin: 'https://taloric.frenchfries777.com', pathname: '/', hash: '' };
let opened = [], listeners = {};
globalThis.open = (u) => { opened.push(u); return {}; };
globalThis.addEventListener = (t, f) => { (listeners[t] = listeners[t] || []).push(f); };
globalThis.removeEventListener = (t, f) => { listeners[t] = (listeners[t] || []).filter((x) => x !== f); };
globalThis.close = () => {};
let signed = true, calls = [];
globalThis.TaloricAuth = { state: () => ({ signedIn: signed }), token: async () => (signed ? 'tok.aaaaaaaaaaaaaaaaaaaaaaaa' : ''), client: async () => ({}) };
globalThis.TALORIC_CONFIG = { knowledgeUrl: 'https://k.test/' };
let rpcs = {}, coachRes = { s: 200, j: { ok: true, nick: '프렌치' } };
globalThis.fetch = async (url, init) => {
  calls.push({ url: String(url), init });
  if (/\/rest\/v1\/rpc\//.test(url)) {
    const name = String(url).split('/rpc/')[1], r = rpcs[name];
    if (r && r.status) return new Response('{}', { status: r.status });
    return new Response(JSON.stringify(r === undefined ? null : r), { status: 200 });
  }
  if (/\/coach\/link$/.test(url)) return new Response(JSON.stringify(coachRes.j), { status: coachRes.s });
  if (/\/coach\/unlink$/.test(url)) return new Response('{"ok":true}', { status: 200 });
  return new Response('{}', { status: 404 });
};
let otp = { ok: true }, otpTypes = [];
globalThis.supabase = { createClient: (u, k, o) => ({ opts: o, auth: { verifyOtp: async (a) => { otpTypes.push(a.type); return otp.ok && (a.type === otp.type || !otp.type) ? { data: { session: { access_token: 'B.token.xxxxxxxxxxxxxxxxxxxx' } }, error: null } : { data: null, error: { message: 'bad' } }; } } }) };
require('../js/coach-calc.js');
require('../js/rank-calc.js');
const Co = require('../js/coach.js');
const gz = (o) => ({ v: 1, z: 1, d: zlib.gzipSync(Buffer.from(JSON.stringify(o))).toString('base64') });
const fresh = () => { Object.keys(mem).forEach((k) => delete mem[k]); calls = []; opened = []; signed = true; rpcs = {}; Co.status(true); };

(async () => {
  ok(Co.wants('실버까지 몇 판 남았어?') && Co.wants('이번 주 퀘스트 다 깨면?') && !Co.wants('스틱시움이 뭐야?') && !Co.wants(''), '질문 알아보기');

  // 로그아웃: 한 줄 + 로그인 단추
  signed = false;
  let r = await Co.answer('실버까지 몇 판 남았어?');
  ok(r.lead === '' + Co.LINES.link && r.action === 'login' && !r.card, '로그아웃: 연동 한 줄과 단추 하나, 일반 정보 없음: ' + JSON.stringify(r));
  ok(calls.length === 0, '로그아웃이면 서버를 부르지 않는다');
  ok((await Co.answer('스틱시움이 뭐야?')) === null, '코치 질문이 아니면 null(평소 답으로)');

  // 로그인했지만 연동 전
  signed = true; rpcs = { taloric_coach_status: { v: 1, login: true, linked: false } };
  Co.status(true).then(() => {});
  await new Promise((r2) => setTimeout(r2, 5));
  r = await Co.answer('실버까지 몇 판 남았어?');
  ok(r.action === 'link' && r.lead === Co.LINES.link, '연동 전: 연동 단추: ' + JSON.stringify(r));

  // 연동됨, 내 활동 꺼짐
  rpcs = { taloric_coach_status: { v: 1, login: true, linked: true, self: false, nick: '프렌치' }, taloric_coach_data: { v: 1, login: true, linked: true, off: true } };
  await Co.status(true);
  r = await Co.answer('실버까지 몇 판 남았어?');
  ok(r.action === 'activity' && r.lead === Co.LINES.on, '내 활동 꺼짐: 켜고 계산 단추: ' + JSON.stringify(r));

  // 연동됨 + 켜짐 + 기록 없음
  rpcs.taloric_coach_data = { v: 1, login: true, linked: true, ranked: null, stats: { rows: [], recent: [] }, save: null };
  r = await Co.answer('실버까지 몇 판 남았어?');
  ok(r.lead === Co.LINES.none && !r.card && !r.action, '기록 없음: 한 줄만: ' + JSON.stringify(r));

  // 연동됨 + 켜짐 + 기록 있음(계정 저장은 gzip)
  const save = { v: 1, rk: 2, winStreak: 0, charPts: { samurai: 214 }, season: { key: '1.1-r', xp: 4180 } };
  rpcs.taloric_coach_data = { v: 1, login: true, linked: true, ranked: { season: '2026-11', rating: 1012, wins: 3, losses: 1 }, stats: { rows: [{ mode: 'team', w: 'samurai', m: 12, wn: 8, k: 40, d: 20, a: 9, dm: 5000 }], recent: [{ mode: 'team', w: 'samurai', win: 1, k: 5, d: 1, a: 2, dm: 600, ts: 1 }, { mode: 'team', w: 'samurai', win: 1, k: 3, d: 2, a: 1, dm: 400, ts: 2 }, { mode: 'team', w: 'samurai', win: 0, k: 1, d: 3, a: 0, dm: 100, ts: 3 }] }, save: gz(save) };
  r = await Co.answer('실버까지 몇 판 남았어?');
  ok(r.card && /46점/.test(r.lead) && /사무라이/.test(r.lead) && /랭크전/.test(r.lead), '내 기록으로 계산: ' + r.lead);
  ok(!JSON.stringify(calls.map((c) => c.init && c.init.body)).includes('샘플'), '요청에는 질문 글이 실리지 않는다');
  const rp = calls.filter((c) => /rpc\/taloric_coach_data/.test(c.url)).pop();
  ok(rp.init.headers.authorization === 'Bearer tok.aaaaaaaaaaaaaaaaaaaaaaaa' && rp.init.body === '{}', '본인 토큰으로, 번호나 이름 없이 부른다');

  // 남의 기록
  r = await Co.answer('친구 기록 알려줘 실버까지 몇 판 남았어?');
  ok(r === null || r.lead === Co.LINES.other, '남의 기록 질문은 내 기록만 본다고 답하거나 코치가 아님');
  r = await Co.answer('철수님의 랭크 실버까지 몇 판이야');
  ok(r.lead === Co.LINES.other, '남의 기록: ' + JSON.stringify(r));

  // 서버가 안 되면 한 줄(지어내지 않는다)
  rpcs.taloric_coach_data = { status: 500 };
  r = await Co.answer('실버까지 몇 판 남았어?');
  ok(/불러오지 못했어요/.test(r.lead) && !r.card, '서버 오류: 지어내지 않고 안내');

  // 계정 저장 풀기
  ok((await Co.unpack(gz({ a: 1 }))).a === 1 && (await Co.unpack({ z: 0, d: '{"b":2}' })).b === 2, 'gzip 과 평문 저장 풀기');
  ok((await Co.unpack({ z: 1, d: 'zzzz' })) === null && (await Co.unpack(null)) === null && (await Co.unpack({ z: 1, d: 'a'.repeat(13000) })) === null, '이상한 저장은 null');

  // 연동 시작: st 저장과 주소
  fresh();
  ok(Co.startLink() === true && opened.length === 1, '새 탭 열기');
  const u = new URL(opened[0]);
  ok(u.origin === 'https://chat.frenchfries777.com' && u.pathname === '/auth/' && /^[0-9a-f]{24}$/.test(u.searchParams.get('st')) && u.searchParams.get('next') === 'https://taloric.frenchfries777.com/', '인증 화면 주소: ' + opened[0]);
  const st = u.searchParams.get('st');
  ok(!Co.claim('0'.repeat(24)) && Co.claim(st) && !Co.claim(st), 'st 는 맞아야 하고 한 번만 쓴다');
  mem['taloric.v1.coachSt'] = st + '|' + (Date.now() - 11 * 60 * 1000);
  ok(!Co.claim(st), '10분이 지난 st 는 거절');
  const opn = globalThis.open; globalThis.open = () => null;
  ok(Co.startLink() === false && !mem['taloric.v1.coachSt'], '팝업이 막히면 false 이고 st 를 남기지 않는다'); globalThis.open = opn;

  // 연동 마무리(돌아온 새 탭)
  fresh(); coachRes = { s: 200, j: { ok: true, nick: '프렌치' } }; otp = { ok: true };
  ok(await Co.finishLink('ticket_ABCDEFGH'), '연동 성공');
  const lc = calls.filter((c) => /\/coach\/link$/.test(c.url))[0];
  ok(lc.init.headers.authorization === 'Bearer tok.aaaaaaaaaaaaaaaaaaaaaaaa' && JSON.parse(lc.init.body).token === 'B.token.xxxxxxxxxxxxxxxxxxxx', '내 토큰(A)과 임시 세션 토큰(B)을 같이 보낸다');
  ok(otpTypes[0] === 'magiclink', 'magiclink 로 먼저 시도');
  const dn = JSON.parse(mem['taloric.v1.coachDone']);
  ok(dn.ok === true && dn.msg === '프렌치', '끝났다는 신호(다른 탭이 본다)');
  // 서버가 거절
  fresh(); coachRes = { s: 422, j: { error: 'no_profile' } };
  ok((await Co.finishLink('ticket_ABCDEFGH')) === false && JSON.parse(mem['taloric.v1.coachDone']).ok === false && /사이트 계정이 아니에요/.test(JSON.parse(mem['taloric.v1.coachDone']).msg), '프로필 없는 계정 거절 안내');
  // 표가 틀림
  fresh(); otp = { ok: false };
  ok((await Co.finishLink('ticket_ABCDEFGH')) === false && !calls.some((c) => /\/coach\/link$/.test(c.url)), '표를 못 쓰면 Worker 를 부르지 않는다');
  // 로그인 안 됨
  fresh(); otp = { ok: true }; signed = false;
  ok((await Co.finishLink('ticket_ABCDEFGH')) === false && !calls.some((c) => /\/coach\/link$/.test(c.url)), 'Taloric 로그인이 없으면 연동하지 않는다');


  // ---- 내 순위 비교 ----
  ok(Co.wants('내 판당 킬 상위 몇 %야?') && Co.wants('내 순위 알려줘') && !Co.wants('스틱세움 랭킹 알려줘'), '순위 질문 알아보기');
  fresh(); signed = false;
  r = await Co.answer('내 판당 킬 상위 몇 %야?');
  ok(r.action === 'login' && r.lead === Co.LINES.link && !calls.some((c) => /taloric_rank_many/.test(c.url)), '순위: 로그아웃이면 한 줄과 단추');
  signed = true; rpcs = { taloric_coach_status: { v: 1, login: true, linked: false } }; await Co.status(true);
  r = await Co.answer('내 판당 킬 상위 몇 %야?');
  ok(r.action === 'link', '순위: 연동 전이면 연동 단추');
  rpcs = { taloric_coach_status: { v: 1, login: true, linked: true, self: false, nick: 'x' }, taloric_rank_many: { v: 1, login: true, linked: true, off: true } }; await Co.status(true);
  r = await Co.answer('내 판당 킬 상위 몇 %야?');
  ok(r.action === 'activity' && r.lead === Co.LINES.on, '순위: 내 활동 꺼짐이면 켜고 계산');
  rpcs.taloric_rank_many = { v: 1, login: true, linked: true, items: [{ g: 'stickseum', m: 'kills_per_match', o: 'team', n: 3, above: 0, ties: 1, mine: 2.4, cnt: 42 }] };
  calls = [];
  r = await Co.answer('팀전에서 내 판당 킬 상위 몇 %야?');
  ok(/상위 33%/.test(r.lead) && r.card && r.card.est === '3명 기준', '순위: 2명 이상이면 정확한 퍼센트: ' + r.lead);
  const rq = calls.filter((c) => /rpc\/taloric_rank_many/.test(c.url)).pop();
  ok(rq && JSON.parse(rq.init.body).p[0].m === 'kills_per_match' && JSON.parse(rq.init.body).p[0].o === 'team' && !/상위|몇/.test(rq.init.body), '순위: 항목만 보내고 질문 글은 안 보낸다');
  rpcs.taloric_rank_many = { v: 1, login: true, linked: true, items: [{ g: 'stickseum', m: 'plays', n: 1, above: 0, ties: 1, mine: 9 }] };
  r = await Co.answer('내 순위 알려줘');
  ok(r.lead === '아직 비교할 사람이 없어요.' && !r.card, '순위: 혼자뿐이면 한 줄');
  calls = [];
  r = await Co.answer('내 레벨 상위 몇 %야?');
  ok(/아직 구할 수 없어요/.test(r.lead) && calls.length === 0, '순위: 지원하지 않는 지표는 서버를 부르지 않고 안내');

  // 다른 탭의 신호
  fresh(); let got = null; const off = Co.onDone((v) => { got = v; });
  (listeners.storage || []).forEach((f) => f({ key: 'taloric.v1.coachDone', newValue: JSON.stringify({ ok: true, msg: 'x' }) }));
  ok(got && got.ok === true, '다른 탭의 완료 신호를 받는다'); off();
  ok((await Co.unlink()) === true && calls.some((c) => /\/coach\/unlink$/.test(c.url)), '해제');
  console.log('coach: ' + n + ' ok');
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
