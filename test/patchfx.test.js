'use strict';
// 실행: node test/patchfx.test.js   (패치 영향 카드: 질문 알아보기, 기간 읽기, 숫자 쌍, 내 캐릭터 표시, 안 하는 게임 거르기, 읽는 흐름. 서버와 패치노트는 가짜)
const assert = require('assert');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
const mem = {};
globalThis.localStorage = { getItem: (k) => (k in mem ? mem[k] : null), setItem: (k, v) => { mem[k] = String(v); }, removeItem: (k) => { delete mem[k]; } };
globalThis.TALORIC_CONFIG = { knowledgeUrl: 'https://k.test/' };
let signed = true, today = null, coachChars = null, notesBy = {}, fetched = [];
globalThis.TaloricAuth = { state: () => ({ signedIn: signed }), token: async () => (signed ? 'tok.aaaaaaaaaaaaaaaaaaaaaaaa' : '') };
globalThis.fetch = async (url) => {
  url = String(url); fetched.push(url);
  if (/\/connections\/siteread$/.test(url)) return today ? new Response(JSON.stringify({ kind: 'today', data: today }), { status: 200 }) : new Response('{}', { status: 502 });
  const m = url.match(/\/games\/(.+)\/patchnotes\.json$/) || url.match(/\/games\/(patchnotes)\.json$/);
  if (m) { const k = m[1] === 'patchnotes' ? 'hub' : m[1].split('/')[0] === 'prototypes' ? 'tumblecrown' : m[1].split('/')[0]; return notesBy[k] ? new Response(JSON.stringify({ notes: notesBy[k] }), { status: 200 }) : new Response('{}', { status: 404 }); }
  return new Response('{}', { status: 404 });
};
require('../js/coach-calc.js');
globalThis.TaloricCoach = { myChars: async () => coachChars };
const P = require('../js/patchfx.js');

(async () => {
  // 질문 알아보기: 패치 말 + 나/그사이 말이 같이 있어야 후보
  ok(P.wants('그사이 패치 뭐 바뀌었어?') && P.wants('내 캐릭터 패치 있어?') && P.wants('마지막 접속 이후 업데이트 알려줘') && P.wants('나한테 영향 있는 패치만'), '패치 후보');
  ok(!P.wants('실버까지 몇 판 남았어?') && !P.wants('패치노트 알려줘') && !P.wants('안녕') && !P.wants(''), '다른 질문은 후보가 아니다');
  // 기간
  ok(P.period('최근 3일 패치') === 3 && P.period('2주 동안 패치') === 14 && P.period('한 달 패치') === 30 && P.period('그사이 패치') === null && P.period('1000일') === 365, '기간 읽기');
  // 숫자 쌍
  let pr = P.pair('대시 재사용 대기 8초 → 7초로 줄였어요'); ok(pr && pr.a === '8' && pr.b === '7' && pr.unit === '초' && !pr.up && pr.i > 0 && pr.len > 3, '줄어든 쌍');
  pr = P.pair('피해량 20% -> 25%'); ok(pr && pr.up && pr.unit === '%', '늘어난 쌍');
  ok(P.pair('버그를 고쳤어요') === null && P.pair('3 → 3') === null, '쌍이 없으면 null');
  // 게임 이름
  ok(P.namedGames('스틱시움 패치').map((g) => g.id).join() === 'stickseum' && P.namedGames('그사이 패치').length === 0, '게임 이름 찾기');
  // 패치노트 파일 모양: 날짜 없는 것은 버리고 최신순
  const parsed = P.parseNotes({ notes: [{ date: '2026-11-01', title: 'a', items: ['x'] }, { title: '날짜없음', items: ['y'] }, { date: '2026-11-20', title: 'b', items: [] }, null] });
  ok(parsed.length === 2 && parsed[0].date === '2026-11-20', '날짜 없는 것은 거르고 최신순');
  ok(P.parseNotes(null).length === 0 && P.parseNotes({ notes: 'x' }).length === 0, '모양이 틀리면 빈 목록');

  // build: 내 게임·내 캐릭터
  const all = [
    { g: { id: 'stickseum', name: 'Stickseum' }, notes: [{ date: '2026-11-28', build: 'v884', title: '밸런스', items: ['사무라이 대시 재사용 대기 8초 → 7초', '기사 방패 막기 시간 조정', '효과음 정리'] }, { date: '2026-11-01', build: 'v880', title: '옛것', items: ['아무거나'] }] },
    { g: { id: 'beaconfall', name: 'Beaconfall' }, notes: [{ date: '2026-11-29', build: 'v1', title: '비콘', items: ['탑 하나 추가'] }] },
    { g: { id: 'hub', name: '허브' }, notes: [{ date: '2026-11-30', build: '', title: '친구 목록 정리', items: ['정리'] }] }
  ];
  let d = P.build(all, { since: '2026-11-15', mine: { games: { stickseum: true }, chars: { 사무라이: 19 } } });
  ok(d.total === 2 && d.other === 1 && d.hits === 1 && d.personal, '내가 안 하는 게임은 빼고(1건), 내 캐릭터에 닿는 건 1건');
  ok(d.entries[0].game === 'stickseum' && d.entries[0].hit === 1, '내 캐릭터에 닿는 패치가 맨 위');
  const it = d.entries[0].items; ok(it[0].mine && it[0].mine.name === '사무라이' && it[0].mine.m === 19 && it[0].pair && !it[1].mine, '항목별 표시');
  ok(P.leadOf(d, null).includes('2건') && P.leadOf(d, null).includes('1건이에요'), '요약 한 줄');
  d = P.build(all, { since: '2026-11-15', mine: { games: null, chars: {} } });
  ok(d.total === 3 && !d.personal && d.other === 0, '내 정보가 없으면 모두 보여 주고 표시만 뺀다');
  d = P.build(all, { since: '2026-12-31', mine: {} }); ok(d.total === 0 && P.leadOf(d, null).includes('새 패치가 없어요'), '새 패치 없음');
  const many = [{ g: { id: 'stickseum', name: 'S' }, notes: Array.from({ length: 9 }, (_, i) => ({ date: '2026-11-2' + i, build: '', title: 't' + i, items: Array.from({ length: 9 }, (_, j) => 'i' + j) })) }];
  d = P.build(many, { since: '2026-11-01', mine: {} }); ok(d.entries.length === 6 && d.hidden === 3 && d.entries[0].items.length === 6 && d.entries[0].more === 3, '한도: 6건, 항목 6개');

  // answer 전체 흐름
  Object.keys(mem).forEach((k) => delete mem[k]);
  const now = Date.now(), day = (o) => new Date(now + 9 * 3600e3 - o * 86400e3).toISOString().slice(0, 10);
  notesBy = { stickseum: [{ date: day(2), build: 'v9', title: '밸런스', items: ['사무라이 쿨다운 8초 → 7초'] }], hub: [{ date: day(1), title: '허브', items: ['정리'] }] };
  today = { playtime: { stickseum: 100 }, play_days: {} }; coachChars = { chars: { samurai: 12, sword: 0 } };
  let r = await P.answer('그사이 패치 뭐 바뀌었어?', undefined);
  ok(r.extra && r.extra.kind === 'patch' && r.extra.data.entries.some((e) => e.hit === 1), '내 캐릭터 표시가 붙은 카드');
  ok(!fetched.some((u) => /beaconfall/.test(u)), '내가 안 하는 게임의 패치노트는 읽지도 않는다');
  ok(mem[P.SEEN_KEY] === day(0), '본 날을 기억한다');
  r = await P.answer('그사이 패치 뭐 바뀌었어?', undefined);
  ok(r.extra && r.extra.data.recent && r.extra.data.entries.length <= 2 && /새 패치가 없어요/.test(r.lead) && /가장 최근/.test(r.lead), '이미 본 뒤에는 새 패치 없음 + 가장 최근 것');
  // 내 정보를 못 얻어도 카드는 나온다
  mem[P.SEEN_KEY] = day(30); today = null; coachChars = null;
  r = await P.answer('내 캐릭터 패치 있어?', undefined);
  ok(r.extra && r.extra.data.total >= 2 && !r.extra.data.personal, '내 정보 없이도 카드');
  // 이름을 말하면 그 게임만
  fetched = []; mem[P.SEEN_KEY] = day(30);
  r = await P.answer('스틱시움 그사이 패치', undefined);
  ok(fetched.filter((u) => /patchnotes/.test(u)).length === 1 && r.extra.data.entries.every((e) => e.game === 'stickseum'), '이름 말한 게임만 읽는다');
  // 패치노트를 하나도 못 읽으면 한 줄
  notesBy = {}; r = await P.answer('그사이 패치 뭐 바뀌었어?', undefined);
  ok(!r.extra && /읽지 못했어요/.test(r.lead), '읽기 실패는 한 줄');
  console.log('patchfx.test.js OK (' + n + ')');
})().catch((e) => { console.error(e); process.exit(1); });
