'use strict';
// 실행: node test/ffplayer.test.js   (플레이어 조회: 질문 읽기 걸러내기, 숙련도·랭킹·게시물·챗 목록 카드, 비공개 표를 부르지 않는지)
const assert = require('assert');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };

const mem = {};
global.localStorage = { getItem: (k) => (k in mem ? mem[k] : null), setItem: (k, v) => { mem[k] = String(v); }, removeItem: (k) => { delete mem[k]; } };
const ME = 'me-1', DA = 'da-2', MIN = 'mi-3', OTHER = 'ot-4';
const SECRET = '비밀-쪽지-내용', SECRET2 = '남의-챗방-글', SECRET3 = '남의-코인-기록';
const TODAY = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);
const stats = { lv: 7, xp: 1234, matches: 40, wins: 24, kills: 100, assists: 30, damage: 54321, tp: [['pistol', '제임스', '입문', '#8890a4', 3, '', 19, 0, 90, '브론즈', '#c47a3d']], cp: { pistol: 19, sword: 8 } };
const T = {
  profiles: [{ id: ME, username: 'fry', display_name: '감자', created_at: '2026-01-02T00:00:00Z', stats: null }, { id: DA, username: 'dahye', display_name: '다혜', created_at: '2026-02-03T00:00:00Z', stats }, { id: MIN, username: 'minsu', display_name: '민수', created_at: '2026-03-04T00:00:00Z', stats: null }, { id: OTHER, username: 'dahyun', display_name: '다현', created_at: '2026-03-05T00:00:00Z', stats: null }],
  ranked_ratings: [{ user_id: DA, season: '2026-12', rating: 1500, wins: 10, losses: 4 }, { user_id: MIN, season: '2026-12', rating: 1700, wins: 20, losses: 5 }, { user_id: ME, season: '2026-11', rating: 9999, wins: 1, losses: 1 }],
  seumarena_rank: [{ user_id: DA, season: 'S2', rp: 300, peak: 400, games: 9, wins: 5, updated: '2026-12-20' }, { user_id: MIN, season: 'S1', rp: 999, peak: 999, games: 1, wins: 1, updated: '2026-10-01' }],
  ff_rank: [{ user_id: DA, game: 'crownenvoy', points: 50, wins: 3, games: 8 }, { user_id: MIN, game: 'crownenvoy', points: 70, wins: 4, games: 9 }],
  ff_played: [{ user_id: DA, game: 'stickseum', plays: 12, first_at: '2026-05-01T00:00:00Z', last_at: '2026-12-20T02:00:00Z', ach_done: 12, ach_total: 40 }, { user_id: DA, game: 'beaconfall', plays: 2, first_at: '2026-06-01T00:00:00Z', last_at: '2026-12-01T02:00:00Z', ach_done: 1, ach_total: 20 }],
  ff_playtime: [{ user_id: DA, game: 'stickseum', secs: 7300 }],
  ff_custom_title: [{ user_id: DA, title: '고수' }],
  ff_posts: [{ id: 1, user_id: DA, game: 'stickseum', title: '첫 글', body: '안녕\n하세요', created_at: '2026-12-10T01:00:00Z' }, { id: 2, user_id: MIN, game: 'free', title: '둘째', body: '', created_at: '2026-12-11T01:00:00Z' }],
  ff_chat: [{ id: 1, user_id: DA, body: '공개 채팅 하나', created_at: '2026-12-12T01:00:00Z' }, { id: 2, user_id: MIN, body: '공개 채팅 둘', created_at: '2026-12-13T01:00:00Z' }],
  ff_coins: [{ user_id: ME, coins: 120, streak: 3, last_day: TODAY }, { user_id: DA, coins: 5, streak: 9, last_day: '2026-12-23' }],
  ff_coin_log: [{ user_id: ME, reason: 'daily', created_at: '2026-12-24T01:00:00Z' }, { user_id: ME, reason: 'daily', created_at: '2026-12-23T01:00:00Z' }, { user_id: DA, reason: 'daily', created_at: '2026-12-22T01:00:00Z', note: SECRET3 }],
  ffc_members: [{ room_id: 'r1', user_id: ME, last_read_at: '2026-12-01T01:00:00Z', muted: false }, { room_id: 'r9', user_id: DA, last_read_at: null, muted: false }],
  ffc_rooms: [{ id: 'r1', kind: 'dm', name: null, dm_key: [ME, DA].sort().join('_'), last_at: '2026-12-02T05:00:00Z', last_text: '점심 먹자' }, { id: 'r9', kind: 'group', name: '다혜의 비밀방', dm_key: null, last_at: '2026-12-03T05:00:00Z', last_text: SECRET2 }],
  friend_messages: [{ from_id: DA, to_id: MIN, body: SECRET }]
};
const PRIVATE = ['friend_messages', 'ffc_msgs', 'ff_game_saves', 'ff_play_days', 'friendships', 'taloric_chats', 'taloric_attendance'];
const called = [], rpcCalled = [];
const RPC = {
  taloric_seumarena_mastery: () => ({ data: [{ uid: DA, name: '다혜', best: 22901, total: 25000, mp: { shotgun: 22901, chef: 100, tionis: 900 } }, { uid: MIN, name: '민수', best: 16359, total: 17000, mp: { magiccard: 16359, shotgun: 280 } }, { uid: ME, name: '감자', best: 700, total: 700, mp: { pistol: 700 } }], error: null }),
  taloric_player_public: (a) => (a.p_user ? { data: { streak: 5, lastDay: '2026-12-22', attend: { days: 12, streak: 3, last: '2026-12-23' }, daysTotal: 41, days: [{ game: 'stickseum', day: '2026-12-22' }, { game: 'stickseum', day: '2026-12-21' }, { game: 'beaconfall', day: '2026-12-20' }] }, error: null } : { data: { summary: [{ uid: DA, name: '다혜', days: 41, last: '2026-12-22', streak: 5 }, { uid: MIN, name: '민수', days: 3, last: '2026-12-01', streak: 0 }] }, error: null }),
  taloric_admin_player: () => (auth.admin ? { data: { coins: { coins: 5, earned: 50, streak: 9, last_day: '2026-12-23' }, log: [{ delta: 10, reason: 'daily', game: null, at: '2026-12-22T01:00:00Z' }], rooms: [{ kind: 'group', name: '다혜의 비밀방', last_at: '2026-12-03T05:00:00Z', last: '안녕', with: ['민수'] }] }, error: null } : { data: null, error: { message: 'admin only' } })
};
function client() {
  return {
    from(table) {
      called.push(table);
      const st = { f: [], one: false };
      let rows = () => {
        let rs = (T[table] || []).filter((r) => st.f.every((fn) => fn(r)));
        if (['ff_coins', 'ff_coin_log', 'ffc_members'].includes(table)) rs = rs.filter((r) => r.user_id === ME);   // 사이트의 RLS: 내 줄만
        if (table === 'ffc_rooms') { const mine = (T.ffc_members || []).filter((m) => m.user_id === ME).map((m) => m.room_id); rs = rs.filter((r) => mine.includes(r.id)); }
        return rs;
      };
      const q = {
        select() { return q; },
        eq(c, v) { st.f.push((r) => r[c] === v); return q; },
        in(c, a) { st.f.push((r) => a.includes(r[c])); return q; },
        ilike(c, v) { const pre = /%$/.test(v), b = v.replace(/%$/, '').replace(/\\([\\%_])/g, '$1').toLowerCase(); st.f.push((r) => { const x = String(r[c] || '').toLowerCase(); return pre ? x.startsWith(b) : x === b; }); return q; },
        order(c, o) { st.order = [c, o]; return q; }, limit(k) { st.lim = k; return q; },
        maybeSingle() { st.one = true; return q; },
        then(res, rej) {
          let rs = rows();
          if (st.order) { const [c, o] = st.order, asc = o && o.ascending === true; rs = rs.slice().sort((a, b) => (String(a[c]) < String(b[c]) ? -1 : 1) * (asc ? 1 : -1)); }
          if (st.lim) rs = rs.slice(0, st.lim);
          return Promise.resolve({ data: st.one ? rs[0] || null : rs, error: null }).then(res, rej);
        }
      };
      return q;
    },
    auth: { getSession: () => Promise.resolve({ data: { session: { user: { id: ME } } } }) },
    rpc: (name, args) => { rpcCalled.push(name); const f = RPC[name]; return Promise.resolve(f ? f(args || {}) : { data: null, error: { message: 'no function' } }); }
  };
}
const cl = client();
const auth = { signedIn: true, ff: true, name: '감자' };
global.TaloricAuth = { state: () => auth, client: () => Promise.resolve(cl), recheck() {}, token: () => Promise.resolve('tok') };
global.TALORIC_CONFIG = { knowledgeUrl: 'https://w.test' };
global.TaloricActions = { record() {}, register() {} };
require('../js/ff777.js');
const P = require('../js/ffplayer.js');

const J = (o) => JSON.stringify(o);
const plan = (o) => J(Object.assign({ kind: 'player', game: '', player: '', self: false, topic: 'all', n: 0 }, o));
const asker = (o) => (p) => { asker.last = p; return Promise.resolve(typeof o === 'string' ? o : J(o)); };
const text = (r) => J(r || {});

(async () => {
  // ---- 후보 규칙(넓게 모으고 판단은 Metis) ----
  ok(P.wanted('스틱세움 랭킹 1위 누구야?') && P.wanted('다혜 숙련도 어때') && P.wanted('최근 게시물 보여줘') && P.wanted('내 챗 목록') && P.wanted('다혜 출석일 알려줘'), '후보');
  ok(!P.wanted('오늘 날씨 어때') && !P.wanted(''), '무관한 말은 후보가 아니다');

  // ---- 계획 걸러내기: AI 가 만든 값이 그대로 질의에 들어가지 않는다 ----
  eq(P.parsePlan(plan({ kind: 'none' })), null, 'none');
  eq(P.parsePlan('몰라요'), null, 'JSON 아님');
  eq(P.parsePlan(J({ kind: 'drop table' })), null, '모르는 종류');
  const pp = P.parsePlan('결과: ' + plan({ kind: 'top', game: 'stickseum', n: 99, player: "x'; drop table--" }));
  eq([pp.kind, pp.game, pp.n, pp.player], ['top', 'stickseum', 10, ''], '게임 목록·n 상한·이름 글자 검사');
  eq(P.parsePlan(plan({ kind: 'top', game: 'friend_messages' })).game, '', '게임 목록에 없는 값은 버린다');
  eq(P.parsePlan(plan({ kind: 'posts', game: 'free' })).game, 'free', '게시판 free');
  eq(P.parsePlan(plan({ kind: 'player', game: 'free' })).game, '', 'player 는 게시판 값 안 받음');
  eq(P.parsePlan(plan({ player: '다혜님', topic: 'zzz' })).player, '다혜', '님 떼기');
  eq(P.parsePlan(plan({ topic: 'zzz' })).topic, 'all');

  // ---- 질문이 Metis 로 가고, 못 읽으면 null ----
  ok(/사용자 말: 스틱세움 랭킹/.test(P.planPrompt('스틱세움 랭킹 1위')), '프롬프트에 질문');
  eq(await P.answer('랭킹', null, () => Promise.resolve('')), null, 'Metis 가 빈 글(서비스가 답을 안 줌)이면 평소 대화');
  let rr = await P.answer('랭킹', null, () => Promise.resolve('죄송하지만 무슨 말인지 모르겠어요')); ok(rr && !rr.card && /읽지 못했어요/.test(rr.lead), '답은 왔는데 읽을 수 없으면 서고 「자료 없음」으로 가지 않고 읽지 못했다고 말한다');
  eq(await P.answer('랭킹', null, () => Promise.reject(new Error('x'))), null, 'Metis 오류는 평소 대화');
  { let calls = 0; rr = await P.answer('랭킹', null, (pp) => { calls++; return Promise.resolve(calls === 1 ? '' : J({ kind: 'top', game: 'stickseum' })); }); ok(calls === 2 && rr && rr.rows, '한 번 못 읽으면 짧은 글로 다시 읽는다'); }
  { const notes = []; await P.answer('랭킹', null, asker({ kind: 'top', game: 'stickseum' }), (m) => notes.push(m)); ok(notes.length === 1 && /질문 읽기/.test(notes[0]), '읽은 결과를 알려 준다(실시간 보기 줄)'); }
  eq(await P.answer('랭킹', null, asker({ kind: 'none' })), null, 'none 이면 평소 대화');
  eq(await P.answer('랭킹', null, null), null, 'ask 없으면 null');

  // ---- 랭킹 ----
  called.length = 0;
  let r = await P.answer('스틱세움 랭킹 1위', null, asker({ kind: 'top', game: 'stickseum', n: 1 }));
  ok(/민수 님이 Stickseum 1위/.test(r.lead) && /1700점/.test(text(r)), '스틱세움 1위(이번 달 시즌만: 지난달 9999 는 빠짐) ' + text(r));
  ok(!/9999/.test(text(r)), '지난 시즌 점수 안 섞임');
  r = await P.answer('랭킹', null, asker({ kind: 'top', game: 'seumarena', n: 5 }));
  ok(/다혜/.test(text(r)) && !/999/.test(text(r)), '세움아레나는 최근 시즌만 ' + text(r));
  r = await P.answer('랭킹', null, asker({ kind: 'top' }));
  ok(r.rows.some((x) => /Crown Envoy 1위/.test(x[0]) && /민수/.test(x[1])), '게임 안 정하면 게임별 상위');
  r = await P.answer('랭킹', null, asker({ kind: 'top', game: 'vowkeep' }));
  ok(/아직 없어요/.test(r.lead), '기록 없는 게임');

  // ---- 한 사람(숙련도 등) ----
  r = await P.answer('다혜 숙련도', null, asker({ kind: 'player', player: '다혜', topic: 'mastery' }));
  let rows = r.rows; const flat = text(r);
  ok(/다혜 \(@dahye\)/.test(rows[0][1]), '이름'); ok(rows.some((x) => x[0] === '레벨' && /Lv 7/.test(x[1])), '레벨');
  ok(rows.some((x) => x[0] === '숙련 단계' && /입문 · 19점 \(브론즈까지 71점\)/.test(x[1])), '숙련 단계 ' + flat);
  ok(rows.some((x) => x[0] === '캐릭터별 숙련 점수' && /제임스 19/.test(x[1]) && /sword 8/.test(x[1])), '캐릭터별');
  ok(rows.some((x) => x[0] === '전적' && /40판 · 24승 · 승률 60%/.test(x[1])), '전적');
  ok(!rows.some((x) => x[0] === '랭킹' || /순위/.test(x[0])), 'topic 이 mastery 면 랭킹은 안 보임');
  r = await P.answer('내 세움아레나 제임스 마스터리', null, asker({ kind: 'player', game: 'seumarena', player: 'self', topic: 'mastery', char: '제임스' }));
  ok(/^내 제임스 마스터리는 700점\(/.test(r.lead) && !r.card && r.rows.some((x) => /제임스 \(SeumArena\)/.test(x[0])), '내 캐릭터 마스터리를 내 기록에서(이름 칸에 self 를 적어도) ' + text(r));
  r = await P.answer('내 마술사 마스터리', null, asker({ kind: 'player', player: '내', self: true, topic: 'mastery', char: '마술사' }));
  ok(/기록은 아직 없어요/.test(r.lead) && !/민수/.test(r.lead), '내가 없는 캐릭터는 없다고(남의 기록을 내 것으로 말하지 않는다) ' + r.lead);
  r = await P.answer('내 스틱세움 탐정 숙련도', null, asker({ kind: 'player', game: 'stickseum', player: '탐정', self: true, topic: 'mastery' }));
  ok(r && r.rows && r.rows.some((x) => /탐정/.test(x[0])), '이름 칸에 캐릭터를 적어도 본인 말이면 캐릭터로 읽는다 ' + text(r));
  r = await P.answer('세움아레나 마술사', null, asker({ kind: 'player', game: 'seumarena', player: '', self: true, topic: 'mastery', char: '마술사' }));
  ok(r === null, '기록 말도 내 이야기도 없는 이름만의 말은 조회가 아니다(평소 대화) ' + JSON.stringify(r));
  r = await P.answer('Frenchfries777에서 제일 못하는 사람', null, asker({ kind: 'player', game: 'stickseum', player: 'Frenchfries777', topic: 'all' }));
  ok(r && /맨 끝|가장 낮|끝에서/.test(r.lead + JSON.stringify(r.rows)) && !/찾지 못|없어요/.test(r.lead), '모델이 사이트 이름을 사람 이름으로 읽어도 순위 끝부터 ' + text(r));
  r = await P.answer('Frenchfries777에서 제일 못하는 사람', null, asker({ kind: 'mastery', game: 'seumarena', order: 'low', n: 1 }));
  ok(P.wanted('Frenchfries777에서 제일 못하는 사람') && P.wanted('꼴찌가 누구야') && /감자 님이 (SeumArena )?마스터리가 가장 낮아요/.test(r.lead) && r.rows[0][0].indexOf('끝에서 1번째') >= 0 && !/다혜/.test(r.rows[0][1]), '제일 못하는 사람은 낮은 쪽 끝부터 ' + text(r));
  r = await P.answer('스틱세움 꼴찌', null, asker({ kind: 'top', game: 'stickseum', order: 'low', n: 1 }));
  ok(r && r.rows && /끝에서 1번째/.test(r.rows[0][0]) && /맨 끝/.test(r.lead), '랭킹도 낮은 쪽 끝부터 ' + text(r));
  r = await P.answer('다혜가 가장 많이 플레이한 게임은?', null, asker({ kind: 'player', player: '다혜', topic: 'played' }));
  ok(/다혜 님이 가장 많이 한 게임은 Stickseum예요 \(12번\)/.test(r.lead) && !r.card && P.wanted('의문의기부천사가 가장 많이 플레이한 게임은?') && P.wanted('다혜 최근에 한 게임'), '가장 많이 한 게임을 글로 ' + text(r));
  ok(/^- /m.test(r.lead), '읽은 값은 답 글 안 목록으로');
  r = await P.answer('다혜 전부', null, asker({ kind: 'player', player: '다혜' }));
  rows = r.rows;
  ok(rows.some((x) => x[0] === 'Stickseum 순위' && /2위 \/ 2명/.test(x[1])) && rows.some((x) => x[0] === 'Crown Envoy 순위' && /2위 \/ 2명/.test(x[1])), '순위 위치 ' + text(r));
  ok(rows.some((x) => x[0] === '도전과제' && /Stickseum 12\/40/.test(x[1])) && rows.some((x) => x[0] === '플레이 시간' && /2시간 2분/.test(x[1])) && rows.some((x) => x[0] === '칭호' && x[1] === '고수'), '도전과제·시간·칭호');
  ok(rows.some((x) => x[0] === '최근 게시물' && /첫 글/.test(x[1])), '게시물');
  r = await P.answer('다현 숙련도', null, asker({ kind: 'player', player: '다현', topic: 'mastery' }));
  ok(r.rows.some((x) => x[0] === '숙련도' && /아직 올라온 기록이 없어요/.test(x[1])), '기록 없는 사람');
  r = await P.answer('내 숙련도', null, asker({ kind: 'player', self: true, topic: 'rank' }));
  ok(/^내 /.test(r.title) && /내 랭킹/.test(r.lead), '내 것');
  r = await P.answer('다현?', null, asker({ kind: 'player', player: '다' }));
  ok(/어느 분인가요/.test(r.lead) && /dahye/.test(r.lead) && /dahyun/.test(r.lead) && !r.card, '이름이 겹치면 되묻는다(다혜·다현)');
  r = await P.answer('누구?', null, asker({ kind: 'player', player: '없는사람' }));
  ok(/찾지 못했어요/.test(r.lead), '없는 사람');
  r = await P.answer('누구?', null, asker({ kind: 'player' }));
  ok(/이름을 말해 주세요/.test(r.lead), '이름 빠짐');

  // ---- 게시물·공개 채팅 ----
  r = await P.answer('최근 게시물', null, asker({ kind: 'posts', n: 5 }));
  ok(r.rows.length === 2 && /둘째/.test(r.rows[0][1]) && /안녕 하세요/.test(r.rows[1][1]), '최근 순, 줄바꿈 한 줄로 ' + text(r));
  r = await P.answer('다혜 게시물', null, asker({ kind: 'posts', player: '다혜' }));
  ok(r.rows.length === 1 && /다혜/.test(r.rows[0][0]), '작성자 거르기');
  r = await P.answer('자유 게시판', null, asker({ kind: 'posts', game: 'free' }));
  ok(r.rows.length === 1 && /둘째/.test(r.rows[0][1]), '게시판 거르기');
  r = await P.answer('공개 채팅', null, asker({ kind: 'chat' }));
  ok(r.rows.length === 2 && /공개 채팅 하나/.test(r.rows[0][1]), '채팅은 오래된 것부터');

  // ---- 내 챗 목록(읽기만) / 내 출석 / 남의 출석 ----
  r = await P.answer('내 챗 목록', null, asker({ kind: 'rooms' }));
  ok(r.rows.length === 1 && r.rows[0][0] === '다혜' && /점심 먹자 · 안 읽음/.test(r.rows[0][1]), '내 방만, 내 방 이름 ' + text(r));
  ok(!/비밀방/.test(text(r)) && !text(r).includes(SECRET2), '남의 챗방은 없다');
  r = await P.answer('내 출석', null, asker({ kind: 'attend', self: true }));
  ok(r.rows.some((x) => x[0] === '연속 출석' && /3일 \(오늘 받음\)/.test(x[1])) && r.rows.some((x) => x[0] === '최근 출석일' && /12-24, 12-23/.test(x[1])), '내 출석일 ' + text(r));
  called.length = 0;
  r = await P.answer('다혜 출석일', null, asker({ kind: 'attend', player: '다혜' }));
  ok(/41일/.test(text(r)), '남의 출석은 공개 함수로 읽는다');
  ok(!called.includes('ff_coins') && !called.includes('ff_coin_log') && !text(r).includes(SECRET3), '남의 코인 표는 직접 부르지 않는다');


  // ---- 마스터리 순위 (세움아레나는 서버 함수, 스틱세움은 profiles.stats.cp) ----
  eq(P.parsePlan(plan({ kind: 'mastery', game: 'seumarena', char: '탐정' })).char, '탐정', '캐릭터 이름');
  r = await P.answer('세움아레나에서 마스터리가 가장 높은 캐릭터 보유 플레이어는 누구야?', null, asker({ kind: 'mastery', game: 'seumarena', n: 1 }));
  ok(r && /다혜/.test(r.lead) && /마스터리 1위/.test(r.lead) && /보안관 22,901점/.test(text(r)) && /아메시스트|챔피언|그랜드마스터|마스터/.test(text(r)), '세움아레나 마스터리 1위: ' + text(r));
  eq(P.arenaTier(0), '브론즈 I', '단계 0'); eq(P.arenaTier(800 * 3), '실버 I', '단계 3'); eq(P.arenaTier(800 * 18), '마스터 I', '단계 18'); eq(P.arenaTier(800 * 28), '챔피언', '챔피언'); eq(P.arenaTier(22901), P.arenaTier(22901), '같은 값');
  r = await P.answer('마스터리 제일 높은 사람', null, asker({ kind: 'mastery', game: '', n: 2 }));
  ok(r && r.rows && r.rows.some((x) => /SeumArena/.test(x[0])) && r.rows.some((x) => /Stickseum/.test(x[0])), '게임을 안 말하면 둘 다');
  r = await P.answer('마술사 마스터리 1등', null, asker({ kind: 'mastery', game: 'seumarena', char: '마술사', n: 1 }));
  ok(r && /민수/.test(r.lead) && /마술사/.test(r.lead), '캐릭터 이름(한글)으로 거른다: ' + text(r));
  r = await P.answer('탐정 마스터리 1등', null, asker({ kind: 'mastery', game: 'seumarena', char: '탐정', n: 1 }));
  ok(r && !r.card && /찾지 못했어요/.test(r.lead), '모르는 캐릭터는 지어내지 않고 못 찾았다고 한다');
  r = await P.answer('핀 마스터리', null, asker({ kind: 'mastery', game: 'stickseum', n: 1 }));
  ok(r && /다혜/.test(r.lead) && /제임스/.test(text(r)), '스틱세움 마스터리(cp)');
  // 서버 함수가 아직 없으면 정직하게 말한다
  const keep = RPC.taloric_seumarena_mastery; delete RPC.taloric_seumarena_mastery;
  r = await P.answer('세움아레나 마스터리 1등', null, asker({ kind: 'mastery', game: 'seumarena' }));
  ok(r && /아직 (못 읽었어요|준비되지 않았어요)/.test(r.lead), 'SQL 이 없으면 못 읽었다고 말한다: ' + text(r)); RPC.taloric_seumarena_mastery = keep;
  // 한 사람 카드에 세움아레나 숙련
  r = await P.answer('다혜 숙련도', null, asker({ kind: 'player', player: '다혜', topic: 'mastery' }));
  ok(/SeumArena 숙련/.test(text(r)) && /보안관/.test(text(r)), '한 사람 카드에 세움아레나 숙련');
  // ---- 다른 사람 출석·플레이 일수 (공개 함수) ----
  r = await P.answer('다혜 출석일', null, asker({ kind: 'attend', player: '다혜' }));
  ok(/41일/.test(text(r)) && /12일/.test(text(r)) && !/ff_coins/.test(text(r)), '남의 출석: ' + text(r));
  r = await P.answer('누가 제일 많이 놀았어', null, asker({ kind: 'attend' }));
  ok(r && /다혜/.test(r.lead) && /41일/.test(text(r)), '플레이한 날 순위');
  // ---- 관리자만 읽는 코인·챗방 목록 ----
  r = await P.answer('다혜 코인', null, asker({ kind: 'admin', player: '다혜' }));
  ok(r && !r.card && /관리자 계정에서만/.test(r.lead), '일반 사용자는 못 읽는다');
  auth.admin = true;
  r = await P.answer('다혜 코인', null, asker({ kind: 'admin', player: '다혜' }));
  ok(r && r.rows && /다혜의 비밀방/.test(text(r)) && /안녕/.test(text(r)), '관리자는 읽는다'); auth.admin = false;
  ok(rpcCalled.every((n) => P.RPCS.includes(n)), '허용 목록 밖의 함수를 불렀다: ' + rpcCalled.join(','));

  // ---- 로그인 안 했을 때 ----
  auth.signedIn = false;
  r = await P.answer('랭킹', null, asker({ kind: 'top', game: 'stickseum' }));
  eq(r.action, 'login', '로그인 요청'); auth.signedIn = true;

  // ---- 부른 표는 모두 허용 목록 안, 비공개 표는 한 번도 안 부름 ----
  called.length = 0;
  const kinds = [{ kind: 'top' }, { kind: 'top', game: 'stickseum' }, { kind: 'player', player: '다혜' }, { kind: 'player', self: true }, { kind: 'posts' }, { kind: 'chat' }, { kind: 'rooms' }, { kind: 'attend', self: true }, { kind: 'attend', player: '다혜' }];
  let dump = '';
  for (const k of kinds) dump += text(await P.answer('x', null, asker(k)));
  const allowed = P.PUBLIC.concat(P.OWN);
  ok(called.length > 20, '여러 번 불렀다');
  ok(called.every((t) => allowed.includes(t)), '허용 목록 밖의 표를 불렀다: ' + Array.from(new Set(called.filter((t) => !allowed.includes(t)))).join(','));
  ok(PRIVATE.every((t) => !called.includes(t)), '비공개 표를 불렀다');
  ok(![SECRET, SECRET2, SECRET3].some((s) => dump.includes(s)), '비공개 글이 카드에 새어 나왔다');
  ok(!/"(email|password|token)/i.test(dump), '민감한 이름이 없다');
  console.log('ffplayer.test.js ' + n + '개 통과');
})().catch((e) => { console.error(e); process.exit(1); });
