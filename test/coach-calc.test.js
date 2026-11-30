/* 내 기록 코치 계산 시험: 게임 코드(빌드 885)의 식과 같은 값이 나오는지, 질문 판별, 기록 없음·가정 처리를 본다.  node test/coach-calc.test.js */
'use strict';
const assert = require('assert');
const C = require('../js/coach-calc.js');
let n = 0;
function t(name, fn) { fn(); n++; console.log('ok', name); }

t('엘로 변화량(비슷 +16, 100 높음 +20, 100 낮음 +12)', () => {
  assert.strictEqual(C.eloDelta(1012, 1012), 16);
  assert.strictEqual(C.eloDelta(1012, 1112), 20);
  assert.strictEqual(C.eloDelta(1012, 912), 12);
  assert.ok(C.eloDelta(2000, 500) >= 1);
});
t('실버·골드 경계와 승수(1012→1050: 최소2/평균3/최대4)', () => {
  assert.strictEqual(C.rankedTier(949).name, '브론즈');
  assert.strictEqual(C.rankedTier(950).name, '실버');
  assert.strictEqual(C.rankedTier(1050).name, '골드');
  assert.strictEqual(C.rankedNext(1012).name, '골드');
  assert.strictEqual(C.winsToReach(1012, 1050, 100), 2);
  assert.strictEqual(C.winsToReach(1012, 1050, 0), 3);
  assert.strictEqual(C.winsToReach(1012, 1050, -100), 4);
});
t('캐릭터 계급 표: 실버 260, II·III 중간 단계, 그랜드 마스터 I~X', () => {
  assert.strictEqual(C.charRank(260).name, '실버');
  assert.strictEqual(C.charRank(89).name, '입문');
  assert.strictEqual(C.charRank(90).name, '브론즈');
  const names = C.CHAR_RANKS.map(r => r.name);
  assert.ok(names.includes('브론즈 II') && names.includes('브론즈 III') && names.includes('그랜드 마스터 X'));
  assert.strictEqual(C.charRankNext(260).name, '실버 II');
  assert.strictEqual(C.CHAR_RANKS.find(r => r.name === '그랜드 마스터 II').min, 10000);
  // 점수는 오름차순
  for (let i = 1; i < C.CHAR_RANKS.length; i++) assert.ok(C.CHAR_RANKS[i].min > C.CHAR_RANKS[i - 1].min, C.CHAR_RANKS[i].name);
});
t('한 판 마스터리 점수(모드 배율 ×1.5, 올림, 연승 보너스)', () => {
  // 팀전 배율 1×1.5, 3킬 1어시 승: (9+1+3+1)=14 ×1.5 = 21
  assert.strictEqual(C.matchPoints({ mode: 'team', k: 3, a: 1, win: 1 }), 21);
  // 듀얼은 어시 0, 배율 1.25×1.5=1.875: 킬 2 패배 (6+1)=7 → 13.125 → 14
  assert.strictEqual(C.matchPoints({ mode: 'duel', k: 2, a: 5, win: 0 }), 14);
  // 데스매치 0.75×1.5=1.125, 킬 0 패배: 1×1.125 → 2
  assert.strictEqual(C.matchPoints({ mode: 'ffa', k: 0, a: 0, win: 0 }), 2);
  // 이기면 연승 보너스(3연승 +2)
  assert.strictEqual(C.matchPoints({ mode: 'team', k: 3, a: 1, win: 1, streak: 3 }), 23);
  // 연승은 지면 붙지 않는다
  assert.strictEqual(C.matchPoints({ mode: 'team', k: 3, a: 1, win: 0, streak: 3 }), 17);
  // 점수가 없는 모드
  assert.strictEqual(C.matchPoints({ mode: 'none', k: 3, win: 1 }), null);
  assert.strictEqual(C.matchPoints({ mode: 'defend', k: 3, win: 1 }), null);
  assert.strictEqual(C.streakBonus(0), 0); assert.strictEqual(C.streakBonus(1), 1); assert.strictEqual(C.streakBonus(4), 2); assert.strictEqual(C.streakBonus(10), 5);
});
t('시즌 패스 경험치: 30단계까지 300, 이후 450, 61단계가 끝', () => {
  assert.strictEqual(C.seasonXpForTier(1), 300);
  assert.strictEqual(C.seasonXpForTier(30), 9000);
  assert.strictEqual(C.seasonXpForTier(31), 9450);
  assert.strictEqual(C.seasonXpForTier(61), 9000 + 31 * 450);
  assert.strictEqual(C.seasonTier(4180 + 360), 15);
  assert.strictEqual(C.seasonTier(0), 0);
  assert.strictEqual(C.seasonMatchXp(3, true), 20 + 20 + 15);
  assert.strictEqual(C.seasonMatchXp(99, false), 20 + 75);
});
t('윌슨 95% 구간(4/6 → 30~90, 1/4 → 5~70)', () => {
  const a = C.wilson(4, 6), b = C.wilson(1, 4);
  assert.strictEqual(Math.round(a.lo * 100), 30); assert.strictEqual(Math.round(a.hi * 100), 90);
  assert.strictEqual(Math.round(b.lo * 100), 5); assert.strictEqual(Math.round(b.hi * 100), 70);
  assert.deepStrictEqual([C.wilson(0, 0).lo, C.wilson(0, 0).hi], [0, 1]);
});
t('한국 시간 월말 남은 날', () => {
  assert.strictEqual(C.kstDaysLeft(new Date('2026-11-30T03:00:00Z')), 1);
  assert.strictEqual(C.kstDaysLeft(new Date('2026-11-15T00:00:00Z')), 16);
  assert.strictEqual(C.kstMonthKey(new Date('2026-11-30T16:00:00Z')), '2026-12'); // KST 12-01
});
t('질문 판별: 코치 질문만 잡고 평범한 질문은 놓아준다', () => {
  assert.strictEqual(C.classify('실버까지 몇 판 남았어?').kind, 'tier');
  assert.strictEqual(C.classify('실버까지 몇 판 남았어?').target, '실버');
  assert.strictEqual(C.classify('사무라이 마스터리 골드 되려면 몇 판이야').kind, 'tier');
  assert.deepStrictEqual(C.classify('사무라이 마스터리 골드 되려면 몇 판이야').chars, ['samurai']);
  const cmp = C.classify('사무라이랑 보안관 중 뭐가 이득이야?');
  assert.strictEqual(cmp.kind, 'compare'); assert.deepStrictEqual(cmp.chars, ['samurai', 'shotgun']);
  assert.strictEqual(C.classify('이번 주 퀘스트 다 깨면?').kind, 'weekly');
  assert.strictEqual(C.classify('팀전이랑 듀얼 중 뭐가 더 유리해?').kind, 'compare');
  assert.strictEqual(C.classify('다이아몬드 반지 가격이 얼마야?'), null);
  assert.strictEqual(C.classify('오늘 날씨 어때'), null);
  assert.strictEqual(C.classify('골드 얼마나 벌어야 해?'), null);
  assert.strictEqual(C.classify('롤에서 다이아까지 몇 판 해야 돼?'), null);
  assert.strictEqual(C.classify('이번 주 날씨 어때'), null);
  assert.strictEqual(C.classify('사무라이는 어떤 캐릭터야?'), null);
  assert.strictEqual(C.classify(''), null);
  assert.strictEqual(C.classify('가'.repeat(300)), null);
});

const NOW = new Date('2026-11-30T03:00:00Z'); // 월요일(한국 12시)
function recent(list) { return list.map((r, i) => Object.assign({ w: 'samurai', mode: 'team', d: 1, a: 0, dm: 400, ts: 1 + i }, r)); }
const save = (extra) => C.cleanSave(Object.assign({ rk: 2, winStreak: 0, charPts: { samurai: 214 }, missions: null, season: { key: '1.1-r', xp: 4180 } }, extra));

t('계급 답: 랭크전과 캐릭터 둘 다, 최소≤평균≤최대', () => {
  const st = C.cleanStats({ rows: [], recent: recent([{ k: 5, a: 2, win: 1 }, { k: 3, a: 1, win: 1 }, { k: 1, a: 0, win: 0 }, { k: 2, a: 1, win: 0 }]) });
  const r = C.answer(C.classify('실버까지 몇 판 남았어?'), { now: NOW, ranked: { rating: 1012, wins: 3, losses: 1 }, stats: st, save: save() });
  assert.strictEqual(r.kind, 'ok');
  assert.ok(/랭크전/.test(r.lead) && /사무라이/.test(r.lead), r.lead);
  // 랭크전은 이미 실버(1012 ≥ 950): 대상을 지정했으므로 "이미"
  assert.ok(/이미 실버/.test(r.lead), r.lead);
  // 캐릭터 214점 → 실버 260: 46점
  assert.ok(/46점/.test(r.lead), r.lead);
  const m = /최소 (\d+)판 · 평균 (\d+)판 · 최대 (\d+)판/.exec(r.lead);
  assert.ok(m && +m[1] <= +m[2] && +m[2] <= +m[3], r.lead);
  // 계산값: 최고 판 = (15+2+3+1)*1.5=31.5→32, 46/32 → 2
  assert.strictEqual(+m[1], 2);
  assert.ok(r.card && r.card.steps.length >= 2 && r.card.table.rows.length >= 4);
  assert.ok(/◕|◑|◔/.test(r.card.est));
});
t('계급 답: 기록 3판 미만이면 가정이고 확신 낮음', () => {
  const st = C.cleanStats({ rows: [], recent: recent([{ k: 1, win: 0 }]) });
  const r = C.answer(C.classify('사무라이 실버까지 몇 판 남았어'), { now: NOW, ranked: null, stats: st, save: save() });
  assert.strictEqual(r.level, 'low');
  assert.ok(r.card.steps.some(s => /가정/.test(s.f)));
});
t('계급 답: 랭크전 기록 없으면 1,000점 시작으로 계산하고 낮음', () => {
  const r = C.answer(C.classify('골드까지 몇 판 남았어'), { now: NOW, ranked: { rating: NaN }, stats: C.cleanStats(null), save: null });
  assert.ok(/시작 점수 1,000/.test(JSON.stringify(r.card.steps)));
  assert.strictEqual(r.level, 'low');
  assert.ok(/50점/.test(r.lead));
});
t('계급 답: 저장 점수 체계가 다르면 캐릭터 계급은 모른다고 한다', () => {
  const r = C.answer(C.classify('실버까지 몇 판 남았어'), { now: NOW, ranked: null, stats: C.cleanStats(null), save: save({ rk: 1 }) });
  assert.ok(r.card.steps.some(s => s.r === '모름'));
  assert.strictEqual(r.level, 'low');
});
t('비교 답: 판이 적으면 낮음, 범위가 겹치면 단정하지 않는다', () => {
  const st = C.cleanStats({ rows: [
    { mode: 'team', w: 'samurai', m: 6, wn: 4, k: 24, d: 14, a: 6, dm: 3000 },
    { mode: 'team', w: 'shotgun', m: 4, wn: 1, k: 10, d: 12, a: 2, dm: 1800 }], recent: [] });
  const r = C.answer(C.classify('사무라이랑 보안관 중 뭐가 이득이야?'), { now: NOW, stats: st, save: save() });
  assert.strictEqual(r.kind, 'ok');
  assert.ok(/단정할 수 없/.test(r.lead), r.lead);
  assert.strictEqual(r.level, 'low');
  const rows = r.card.table.rows.map(x => x.c.join('|')).join('\n');
  assert.ok(/30~90%/.test(rows) && /5~70%/.test(rows), rows);
});
t('비교 답: 판이 충분하고 범위가 안 겹치면 확실하다고 말한다', () => {
  const st = C.cleanStats({ rows: [
    { mode: 'team', w: 'samurai', m: 40, wn: 32, k: 120, d: 40, a: 20, dm: 16000 },
    { mode: 'team', w: 'shotgun', m: 40, wn: 8, k: 60, d: 90, a: 10, dm: 9000 }], recent: [] });
  const r = C.answer(C.classify('사무라이랑 보안관 중 뭐가 이득이야?'), { now: NOW, stats: st, save: null });
  assert.ok(/확실히 높아요/.test(r.lead) && /사무라이/.test(r.lead), r.lead);
  assert.strictEqual(r.level, 'high');
});
t('비교 답: 기록 없는 쪽이 있으면 지어내지 않는다', () => {
  const st = C.cleanStats({ rows: [{ mode: 'team', w: 'samurai', m: 6, wn: 4, k: 24, d: 14, a: 6, dm: 3000 }], recent: [] });
  const r = C.answer(C.classify('사무라이랑 보안관 중 뭐가 이득이야?'), { now: NOW, stats: st, save: null });
  assert.strictEqual(r.kind, 'unknown'); assert.strictEqual(r.card, null);
  assert.ok(/보안관/.test(r.lead));
});
t('주간 퀘스트 답: 남은 것, 보상 합계, 시즌 단계, 최소≤평균≤최대', () => {
  const sv = save({ missions: { wk: '2026-11-30', weekly: [{ t: 'wins', n: 4, p: 2, c: false }, { t: 'matches', n: 12, p: 9, c: false }, { t: 'kills', n: 25, p: 25, c: false }] } });
  const st = C.cleanStats({ rows: [], recent: recent([{ k: 5, win: 1 }, { k: 3, win: 1 }, { k: 2, win: 0 }, { k: 4, win: 1 }, { k: 1, win: 0 }, { k: 3, win: 1 }]) });
  const r = C.answer(C.classify('이번 주 퀘스트 다 깨면?'), { now: NOW, stats: st, save: sv });
  assert.strictEqual(r.kind, 'ok');
  // 남은 3개(완료 대기 1 + 진행 2) → 골드 150, 영혼석 15, 시즌 XP 360
  assert.ok(/골드 150/.test(r.lead) && /영혼석 15/.test(r.lead) && /시즌 XP 360/.test(r.lead), r.lead);
  const m = /최소 (\d+)판 · 평균 (\d+)판 · 최대 (\d+)판/.exec(r.lead);
  assert.ok(m && +m[1] <= +m[2] && +m[2] <= +m[3], r.lead);
  // 승 2, 경기 3 남음: 최소는 매판 이김 → 3판
  assert.strictEqual(+m[1], 3);
  // 4,180 + 360 = 4,540 → 15단계
  assert.ok(r.card.steps.some(s => /15단계/.test(s.f)), JSON.stringify(r.card.steps));
});
t('주간 퀘스트 답: 지난주 저장이면 모른다고 한다, 저장 없음도 마찬가지', () => {
  const old = save({ missions: { wk: '2026-11-16', weekly: [{ t: 'wins', n: 4, p: 2, c: false }] } });
  assert.strictEqual(C.answer(C.classify('이번 주 퀘스트 다 깨면?'), { now: NOW, stats: C.cleanStats(null), save: old }).kind, 'unknown');
  assert.strictEqual(C.answer(C.classify('이번 주 퀘스트 다 깨면?'), { now: NOW, stats: C.cleanStats(null), save: null }).kind, 'unknown');
});
t('주간 퀘스트 답: 모드 퀘스트는 따로 알리고, 시즌이 다르면 경험치 0', () => {
  const sv = save({ season: { key: '1.0-r', xp: 9999 }, missions: { wk: '2026-11-30', weekly: [{ t: 'mode', m: 'ctf', n: 2, p: 0, c: false }, { t: 'wins', n: 4, p: 0, c: false }] } });
  const st = C.cleanStats({ rows: [], recent: recent([{ k: 3, win: 1 }, { k: 2, win: 0 }, { k: 4, win: 1 }]) });
  const r = C.answer(C.classify('이번 주 퀘스트 다 하면 어떻게 돼'), { now: NOW, stats: st, save: sv });
  assert.ok(r.card.steps.some(s => /깃발 뺏기/.test(s.f) && s.warn));
  assert.ok(r.card.steps.some(s => /시즌이 달라요/.test(s.r)));
  assert.notStrictEqual(r.level, 'high');
});
t('입력 거르기: 이상한 id·모드·글자는 버린다', () => {
  const s = C.cleanStats({ rows: [{ mode: 'team', w: '<script>', m: 5, wn: 1 }, { mode: 'te am', w: 'ninja', m: 5 }, { mode: 'team', w: 'samurai', m: 5, wn: 99, k: -3, d: 'x' }], recent: [{ mode: 'team', w: 'bad id', win: 1 }] });
  assert.strictEqual(s.rows.length, 1); assert.strictEqual(s.rows[0].wn, 5); assert.strictEqual(s.rows[0].k, 0); assert.strictEqual(s.recent.length, 0);
  const sv = C.cleanSave({ charPts: { 'a b': 5, samurai: 'x' }, missions: { wk: 'zzz', weekly: [{ t: 'wins' }] }, season: { key: 'bad' } });
  assert.deepStrictEqual(sv.charPts, { samurai: 0 }); assert.strictEqual(sv.missions, null); assert.strictEqual(sv.season, null);
  assert.strictEqual(C.cleanSave('x'), null);
});
t('카드는 계산 카드 형식에 맞고 길이 제한을 넘지 않는다', () => {
  const Calc = require('../js/calc.js');
  const st = C.cleanStats({ rows: [], recent: recent([{ k: 5, a: 2, win: 1 }, { k: 3, a: 1, win: 1 }, { k: 1, win: 0 }]) });
  const r = C.answer(C.classify('실버까지 몇 판 남았어?'), { now: NOW, ranked: { rating: 900 }, stats: st, save: save() });
  const cleaned = Calc.clean(r.card);
  assert.ok(cleaned && cleaned.steps.length === r.card.steps.length, 'clean 이 카드를 버리거나 줄임');
  r.card.steps.forEach(s => { assert.ok(s.f.length <= 200 && s.r.length <= 60, s.f + ' / ' + s.r); if (s.note) assert.ok(s.note.length <= 240, s.note); });
});
console.log(n + '개 통과');
