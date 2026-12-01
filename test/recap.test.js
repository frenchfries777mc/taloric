'use strict';
// 실행: node test/recap.test.js   (내 기록 포스터: 질문 알아보기, 기간 읽기(요일·주 상관없이), 자료 만들기, 그림 그리기 호출, 서버 응답별 안내. 서버는 가짜)
const assert = require('assert');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
globalThis.TALORIC_CONFIG = { knowledgeUrl: 'https://k.test/' };
let signed = true, reply = { s: 200, j: {} }, sent = [];
globalThis.TaloricAuth = { state: () => ({ signedIn: signed }), token: async () => (signed ? 'tok.aaaaaaaaaaaaaaaaaaaaaaaa' : '') };
globalThis.fetch = async (url, init) => { sent.push({ url: String(url), body: JSON.parse(init.body), auth: init.headers.authorization }); return new Response(JSON.stringify(reply.j), { status: reply.s }); };
const R = require('../js/recap.js');

(async () => {
  // 질문 알아보기: 주·요일과 무관하게 후보가 된다
  ok(R.wants('내 기록 포스터 만들어 줘') && R.wants('요즘 얼마나 놀았어?') && R.wants('이번 달 내 활동 정리해 줘') && R.wants('최근 10일 어땠어?') && R.wants('올해 기록 보여줘') && R.wants('한 달 활동 요약'), '포스터 후보');
  ok(!R.wants('실버까지 몇 판 남았어?') && !R.wants('안녕') && !R.wants(''), '다른 질문은 후보가 아니다');
  // 기간: 일요일이 아니어도, 어떤 날이어도
  const wed = Date.parse('2026-12-02T03:00:00Z');   // 수요일 정오(한국)
  ok(R.period('내 기록 포스터') === 30 && R.period('최근 10일 기록', wed) === 10 && R.period('3주 활동', wed) === 21 && R.period('2개월 동안', wed) === 60 && R.period('올해 기록', wed) === 365, '기본 30일, 말한 기간');
  ok(R.period('전체 기록 포스터') === 0 && R.period('처음부터 지금까지 활동') === 0, '전체는 0');
  ok(R.period('이번 주 활동', wed) === 3 && R.period('이번 달 활동', wed) === 2 && R.period('오늘 활동', wed) === 1, '이번 주(월요일부터)·이번 달(1일부터)·오늘');
  ok(R.period('99999일 기록') === 365, '최대 365일');
  ok(R.longest(['2026-11-01', '2026-11-02', '2026-11-03', '2026-11-10', '2026-11-11']) === 3 && R.longest([]) === 0, '가장 길게 이어서 논 날');

  // 서버 묶음 → 자료
  const d30 = { since: '2026-11-02', today: '2026-12-01', play_days: ['2026-11-02', '2026-11-03', '2026-11-20', '2026-12-01'], by_game: { stickseum: 3, beaconfall: 1 }, matches: { stickseum: 12 }, coins_in: 90, coins_out: 20, quests: 5, streak: 4, rank: {} };
  let m = R.model(d30);
  ok(m.span === 30 && m.played === 4 && m.ratio === 13 && m.best === 2 && m.top.id === 'stickseum' && m.top.matches === 12 && m.matches === 12, '자료: 논 날, 비율, 가장 긴 연속, 많이 한 게임');
  ok(!m.weekly && m.cells.length === 30 && m.cells[0].l === 3 && m.cells[2].l === 0 && m.cells[18].l === 3, '30일은 하루 한 칸');
  const wk = R.model(Object.assign({}, d30, { since: '2026-09-02', play_days: ['2026-09-02', '2026-09-03', '2026-09-04', '2026-09-05', '2026-09-06'] }));
  ok(wk.weekly && wk.cells.length === Math.ceil(wk.span / 7) && wk.cells[0].l === 3 && wk.cells[1].l === 0, '42일이 넘으면 한 주 한 칸(농도)');
  ok(R.model(null) === null && R.model({ since: 'x', today: 'y' }) === null, '모양이 틀리면 null');
  const bad = R.model(Object.assign({}, d30, { by_game: { 'bad game!': 5, stickseum: -3 }, play_days: ['2026-11-05', '<b>', 5] }));
  ok(bad.games.length === 0 && bad.played === 1, '이상한 값은 버린다');
  ok(R.leadOf(m, 30).includes('4일 놀았어요') && R.leadOf(m, 30).includes('Stickseum(3일, 12판)'), '요약 한 줄');
  ok(R.leadOf(R.model(Object.assign({}, d30, { play_days: [] })), 0).includes('기록이 없어요'), '기록이 없으면 한 줄');

  // 그림: 가짜 캔버스로 그리는 호출만 확인(칸 수에 따라 높이가 바뀐다)
  const calls = [];
  const ctx = new Proxy({}, { get: (t, k) => (k === 'measureText' ? (s) => ({ width: String(s).length * 12 }) : k === 'createLinearGradient' ? () => ({ addColorStop() {} }) : typeof t[k] !== 'undefined' ? t[k] : (...a) => { calls.push(k); }), set: (t, k, v) => { t[k] = v; return true; } });
  const cv = { width: 0, height: 0, getContext: () => ctx };
  R.draw(cv, m, 30, null);
  ok(cv.width === 1080 && cv.height > 1000 && calls.includes('fillText') && calls.includes('stroke'), '그림이 그려진다');
  const h30 = cv.height; R.draw(cv, wk, 0, null); ok(cv.height !== h30 || wk.cells.length !== m.cells.length, '칸 수가 다르면 높이도 다르다');
  ok(R.fileName(m) === 'taloric-기록-20261201.png', '파일 이름은 날짜만(닉네임 없음)');

  // answer: 서버 응답별
  reply = { s: 200, j: { kind: 'recap', data: d30 } };
  let r = await R.answer('최근 30일 내 기록 포스터', undefined);
  ok(r.extra.kind === 'recap' && r.extra.data.m.played === 4 && sent[0].body.kind === 'recap' && sent[0].body.days === 30 && sent[0].url === 'https://k.test/connections/siteread' && /^Bearer tok/.test(sent[0].auth), '기간을 담아 서버를 부른다');
  r = await R.answer('전체 기록 포스터', undefined); ok(sent[1].body.days === 0, '전체는 days 0');
  reply = { s: 200, j: { error: 'unlinked' } }; r = await R.answer('내 기록 포스터', undefined);
  ok(r.extra.kind === 'action' && r.extra.action === 'link', '사이트 계정이 아니면 계정 연결 단추');
  signed = false; const c0 = sent.length; r = await R.answer('내 기록 포스터', undefined);
  ok(r.extra.action === 'login' && sent.length === c0, '로그인 전에는 서버를 안 부르고 로그인 단추'); signed = true;
  reply = { s: 429, j: {} }; r = await R.answer('내 기록 포스터', undefined); ok(!r.extra && /너무 빨라요/.test(r.lead), '한도');
  reply = { s: 502, j: { error: 'upstream' } }; r = await R.answer('내 기록 포스터', undefined); ok(!r.extra && /불러오지 못했어요/.test(r.lead), '서버 오류는 한 줄');
  reply = { s: 200, j: { kind: 'recap', data: Object.assign({}, d30, { play_days: [], by_game: {} }) } }; r = await R.answer('내 기록 포스터', undefined);
  ok(!r.extra && /기록이 없어요/.test(r.lead), '기록이 없으면 그림 없이 한 줄');
  r = await R.answer('친구 기록 포스터 만들어 줘', undefined); ok(/내 기록만/.test(r.lead) && !r.extra, '남의 기록은 거절');
  console.log('recap.test.js OK (' + n + ')');
})().catch((e) => { console.error(e); process.exit(1); });
