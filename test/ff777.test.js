'use strict';
// 실행: node test/ff777.test.js   (FF777 연결: 말 알아보기, 슬롯, 코인 계산, 하루 한도, 그리고 가짜 Supabase 로 읽기·쓰기 카드·관리자 흐름)
const assert = require('assert');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };

// ---- 가짜 환경 ----
const mem = {};
global.localStorage = { getItem: (k) => (k in mem ? mem[k] : null), setItem: (k, v) => { mem[k] = String(v); }, removeItem: (k) => { delete mem[k]; } };
const ME = 'me-0001', DA = 'da-0002', MIN = 'mi-0003', DA2 = 'da-0004';
const T = {
  profiles: [{ id: ME, username: 'fry', display_name: '감자' }, { id: DA, username: 'dahye', display_name: '다혜' }, { id: MIN, username: 'minsu', display_name: '민수' }, { id: DA2, username: 'dahye2', display_name: '다혜' }],
  friendships: [{ id: 'f1', requester_id: ME, addressee_id: DA, status: 'accepted' }, { id: 'f2', requester_id: MIN, addressee_id: ME, status: 'pending' }],
  ffc_rooms: [{ id: 'r1', kind: 'dm', name: null, dm_key: [ME, DA].sort().join('_'), last_at: '2026-12-01T05:00:00Z', last_text: 'hi' }, { id: 'r2', kind: 'group', name: '길드방', dm_key: null, last_at: '2026-12-01T04:00:00Z', last_text: 'yo' }],
  ffc_members: [{ room_id: 'r1', user_id: ME, last_read_at: '2026-12-01T01:00:00Z', muted: false }, { room_id: 'r2', user_id: ME, last_read_at: '2026-12-01T06:00:00Z', muted: false }],
  ffc_msgs: [{ id: 1, room_id: 'r1', user_id: DA, body: '안녕', kind: 'text', created_at: '2026-12-01T02:00:00Z' }, { id: 2, room_id: 'r1', user_id: ME, body: '응', kind: 'text', created_at: '2026-12-01T03:00:00Z' }, { id: 3, room_id: 'r1', user_id: DA, body: '[이미지]', kind: 'image', created_at: '2026-12-01T05:00:00Z' }],
  ff_coins: [{ user_id: ME, coins: 120, earned: 300, streak: 6, last_day: '2026-11-30' }],
  ff_coin_rates: [{ game: 'stickseum', unit: 'gold', per_coin: 5, active: true }, { game: 'crownenvoy', unit: 'cC', per_coin: 20, active: true }],
  ff_posts: []
};
const flags = { admin: false }, rpcLog = [];
const client = require('./fake-ff-db.js')(T, ME, flags, rpcLog);
const auth = { signedIn: true, ff: true, name: '감자' };
global.TaloricAuth = { state: () => auth, client: () => Promise.resolve(client), recheck() {}, token: () => Promise.resolve('tok-' + 'x'.repeat(30)) };
global.TALORIC_CONFIG = { knowledgeUrl: 'https://w.test' };
const siteCalls = []; let siteOut = {}, siteStatus = 200;
global.fetch = async (url, init) => { siteCalls.push({ url, auth: init.headers.authorization, body: JSON.parse(init.body) }); const o = siteOut[JSON.parse(init.body).kind] || {}; return { status: siteStatus, json: async () => o }; };
const recs = []; global.TaloricActions = { record: (r) => recs.push(r), register() {} };
const X = require('../js/ff777.js');
const A = async (...args) => { const r = await X.answer(...args); return r && !r.card && r.rows ? Object.assign({}, r, { card: { type: 'info', title: r.title, rows: r.rows } }) : r; };   // 읽기 결과는 이제 글로만 나온다(rows 를 예전 카드 모양으로 되돌려 같은 값을 검사)

(async () => {
  // ---- 말 알아보기 ----
  const k = (q) => { const c = X.classify(q); return c && c.kind; };
  eq(k('FF777 안 읽은 채팅 있어?'), 'unread', '안 읽은 채팅');
  eq(k('FF777 친구 목록 보여줘'), 'friends');
  eq(k('FF777 다혜와 채팅 읽어줘'), 'chat');
  eq(k('FF777에서 다혜한테 내일 7시에 보자고 보내줘'), 'send');
  eq(k('FF777 내 게시물 보여줘'), 'posts');
  eq(k('FF777 스틱세움 골드 1000이면 몇 코인?'), 'calc');
  eq(k('FF777 7일 출석하면 몇 코인이야?'), 'calc');
  eq(k('FF777 내 코인 얼마야?'), 'me');
  eq(k('FF777 민수한테 친구 신청 보내줘'), 'friendreq');
  eq(k('FF777 친구 신청 수락해줘'), 'accept');
  eq(k('FF777 닉네임을 "감자왕"으로 바꿔줘'), 'nick');
  eq(k('FF777 "자유" 게시판에 글 올려줘 "안녕하세요"'), 'post');
  eq(k('FF777 길드방 알림 꺼줘'), 'mute');
  eq(k('FF777 다혜한테 코인 30개 선물해줘'), 'gift');
  eq(k('FF777 관리자로 다혜에게 코인 500개 지급해줘'), 'a_coin');
  eq(k('FF777 다혜에게 칭호 "고수" 줘'), 'a_title');
  eq(k('FF777 소식으로 "점검 안내" 올려줘'), 'a_news');
  eq(k('친구한테 뭐라고 보내지?'), null, 'FF777 말이 없으면 안 부른다');
  eq(k('허브 코인 몇 개 모으면 돼?'), 'calc', '허브 코인은 FF777 말');
  eq(k('FF777 채팅 보내는 방법 알려줘'), null, '방법 질문은 평소 답으로');
  eq(k('FF777이 뭐야?'), null);
  eq(k('내 챗에서 \'그룹채팅\'에 "명령어 다 짬"이라고 보내줘'), 'send', 'FF777 말이 없어도 「내 챗에서 … 보내줘」는 챗 보내기');
  eq(k('내 채팅방 길드방에 "모이자" 전해줘'), 'send');
  ok(k('내 챗 안 읽은 거 보여줘') !== 'send', '읽기 말은 보내기로 안 감');
  eq(k('내 챗에 보내는 방법 알려줘'), null, '방법 질문은 평소 답으로');
  eq(k('내 챗 요약해줘'), null);

  // ---- 슬롯 ----
  eq(X.sendSlots('FF777에서 다혜한테 내일 7시에 보자고 보내줘', []), { target: '다혜', body: '내일 7시에 보자' }, '따옴표 없이도 본문');
  eq(X.sendSlots('FF777 다혜한테 "점심 먹자" 보내줘', X.quotes('FF777 다혜한테 "점심 먹자" 보내줘')), { target: '다혜', body: '점심 먹자' }, '따옴표가 있으면 그 글');
  eq(X.sendSlots('FF777 길드방에 모이자고 보내줘', []).target, '길드방', '방 이름');
  eq(X.sendSlots('내 챗에서 \'그룹채팅\'에 "명령어 다 짬"이라고 보내줘', null), { target: '그룹채팅', body: '명령어 다 짬' }, '따옴표 둘: 앞은 받는 곳, 뒤는 글');
  eq(X.postSlots('FF777 스틱세움 게시판에 "팁" "첫 판은 천천히" 올려줘').game, 'stickseum');
  const ps = X.postSlots('FF777 글 올려줘 "점심 뭐 먹지. 같이 먹어요"');
  ok(ps.game === 'free' && ps.title === '점심 뭐 먹지' && ps.body.startsWith('점심'), '게시판 기본 자유, 제목은 앞부분');
  eq(X.nickSlot('닉네임을 "감자왕"으로 바꿔줘', ['감자왕']), '감자왕');
  eq(X.matchName(T.profiles, '다혜').many.length, 2, '같은 이름 둘이면 되묻는다');
  eq(X.matchName(T.profiles, 'dahye').one.id, DA, '아이디로 정확히');
  eq(X.matchName(T.profiles, '없는사람').none, true);

  // ---- 코인 계산 ----
  const rates = T.ff_coin_rates;
  let r = X.calc('스틱세움 골드 1000이면 몇 코인?', rates, T.ff_coins[0], Date.parse('2026-12-01T03:00:00Z'));
  ok(r.kind === 'ex' && /200코인/.test(r.lead), '골드 1000 → 200코인: ' + r.lead);
  r = X.calc('스틱세움 골드 1003이면 몇 코인?', rates, {}, 0);
  ok(/200코인/.test(r.lead) && /3 gold 남아요/.test(r.lead), '남는 것 알려 줌');
  r = X.calc('코인 10개면 크라운엔보이 얼마?', rates, {}, 0);
  ok(/200 cC/.test(r.lead), '코인 → 게임 재화');
  r = X.calc('코인 3개면 얼마나 바꿔?', rates, {}, 0);
  ok(r.rows.length === 2 && r.rows[0][1] === '15 gold', '게임을 안 말하면 모두 보여 줌');
  eq(X.dailyTotal(7, 1), 90, '1일째부터 7일: 70 + 연속 7일째 20');
  eq(X.dailyTotal(1, 7), 30, '7일째 하루');
  eq(X.nextStreak({ last_day: '2026-11-30', streak: 6 }, Date.parse('2026-12-01T03:00:00Z')), 7, '어제 받았으면 오늘이 7일째');
  eq(X.nextStreak({ last_day: '2026-12-01', streak: 6 }, Date.parse('2026-12-01T03:00:00Z')), 7, '오늘 받았으면 내일이 7일째');
  eq(X.nextStreak({ last_day: '2026-11-20', streak: 6 }, Date.parse('2026-12-01T03:00:00Z')), 1, '끊겼으면 1일째');
  r = X.calc('FF777 일주일 출석하면 몇 코인', rates, { last_day: '2026-11-30', streak: 6 }, Date.parse('2026-12-01T03:00:00Z'));
  ok(r.kind === 'daily' && /(\d+)코인/.exec(r.lead)[1] === String(X.dailyTotal(7, 7)), '출석 계산: ' + r.lead);

  // ---- 로그인 상태 ----
  auth.signedIn = false; eq((await A('FF777 친구 목록 보여줘')).action, 'login', '로그인 안 하면 로그인 단추');
  auth.signedIn = true; auth.ff = false; eq((await A('FF777 친구 목록 보여줘')).action, 'link', 'FF777 계정이 아니면 연결 단추');
  auth.ff = true;
  eq(await A('날씨 알려줘'), null);

  // ---- 읽기 ----
  let a = await A('FF777 친구 목록 보여줘');
  ok(a.card.rows.some((x) => x[0] === '다혜') && /받은 친구 신청/.test(JSON.stringify(a.card.rows)), '친구와 받은 신청');
  a = await A('FF777 안 읽은 채팅 있어?');
  ok(/2개/.test(a.lead) && a.card.rows[0][0] === '다혜', '안 읽은 2개(내 글은 뺌), 읽은 방은 안 나옴: ' + a.lead);
  a = await A('FF777 다혜와 채팅 읽어줘');
  ok(/다혜/.test(a.card.title) || a.card.rows.length >= 3, '채팅 읽기'); // '다혜'가 둘이라 되묻거나 읽는다
  a = await A('FF777 내 코인 얼마야?');
  ok(/120코인/.test(a.lead) && !a.card.rows.some((x) => x[0] === '관리자'), '내 코인, 관리자 줄 없음');
  a = await A('FF777 스틱세움 골드 5000은 몇 코인?'); ok(/1000코인/.test(a.lead), '서버 비율로 계산');
  eq(rpcLog.filter((x) => /give|gift|news|title/.test(x[0])).length, 0, '읽기는 쓰는 함수를 안 부른다');

  // ---- 쓰기 카드 ----
  a = await A('FF777에서 dahye한테 내일 7시에 보자고 보내줘');
  ok(a.card && a.card.type === 'act' && a.card.rows.some((x) => x[1] === '내일 7시에 보자') && !a.card.danger, '보내기 카드(보여 주기만, 아직 안 보냄)');
  eq(T.ffc_msgs.length, 3, '카드 단계에서는 아무것도 안 보냄');
  let res = await a.card.run();
  eq(T.ffc_msgs.length, 4, '누르면 보냄'); eq(T.ffc_msgs[3].user_id, ME, '내 이름으로만'); eq(T.ffc_msgs[3].kind, 'text');
  ok(res.record.kind === 'ffsite.chat_send' && res.record.after.mid, '되돌릴 id 기록');
  a = await A('FF777 다혜한테 "안녕" 보내줘');
  ok(a.card && /1:1/.test(a.card.rows[0][1]), '이름이 같은 사람이 둘이어도 보내는 건 친구 중에서만 찾는다');
  T.friendships.push({ id: 'f9', requester_id: ME, addressee_id: DA2, status: 'accepted' });
  a = await A('FF777 다혜한테 "안녕" 보내줘'); ok(/어느 친구/.test(a.lead) && !a.card, '친구 중에 같은 이름이 둘이면 되묻는다');
  T.friendships.pop();
  a = await A('FF777 길드방에 "모이자" 보내줘');
  ok(a.card && /단체방/.test(a.card.rows[0][1]), '단체방으로');
  a = await A('내 챗에서 \'길드방\'에 "명령어 다 짬"이라고 보내줘');
  ok(a.card && a.card.type === 'act' && /단체방/.test(a.card.rows[0][1]) && a.card.rows.some((x) => x[1] === '명령어 다 짬'), 'FF777 말 없이도 내 챗방으로 보내는 카드(글은 뒤 따옴표)');
  eq(T.ffc_msgs.length, 4, '카드만 만들고 아직 안 보냄');
  a = await A('FF777 민수한테 친구 신청 보내줘');
  ok(a.card && a.card.title === '친구 신청' || /보낸 신청/.test(a.lead), '민수는 이미 신청을 보낸 상태');
  a = await A('FF777 친구 신청 수락해줘');
  ok(a.card && a.card.rows[0][1].startsWith('민수'), '받은 신청 수락 카드');
  res = await a.card.run(); eq(T.friendships.find((f) => f.id === 'f2').status, 'accepted', '수락');
  a = await A('FF777 닉네임을 "감자왕"으로 바꿔줘');
  eq(a.card.rows, [['지금', '감자'], ['바꿀 것', '감자왕']], '닉네임 카드'); await a.card.run(); eq(T.profiles[0].display_name, '감자왕');
  a = await A('FF777 닉네임을 "열여섯글자열여섯글자열여섯글자열여섯"으로 바꿔줘'); ok(/15자/.test(a.lead), '15자 제한');
  a = await A('FF777 글 올려줘 "첫 글. 안녕하세요"');
  ok(a.card.rows[0][1] === '자유' && a.card.rows[1][1] === '첫 글'); res = await a.card.run(); eq(T.ff_posts.length, 1); eq(T.ff_posts[0].user_id, ME);
  a = await A('FF777 길드방 알림 꺼줘'); await a.card.run(); eq(T.ffc_members[1].muted, true, '알림 끄기');
  a = await A('FF777 dahye한테 코인 30개 선물해줘'); ok(a.card.focusCancel && a.card.tag === '되돌릴 수 없어요', '선물은 되돌릴 수 없음 표시');
  res = await a.card.run(); ok(/90코인/.test(res.msg)); eq(rpcLog.slice(-1)[0], ['ff_coin_gift', { p_to: DA, p_coins: 30 }]);
  a = await A('FF777 dahye한테 코인 500개 선물해줘'); ok(/1~100/.test(a.lead), '선물 한도');

  // ---- 관리자 ----
  flags.admin = false; adminCacheReset();
  a = await A('FF777 관리자로 dahye에게 코인 500개 지급해줘'); ok(/관리자 계정에서만/.test(a.lead) && !a.card, '관리자가 아니면 카드가 없다');
  a = await A('FF777 소식으로 "점검 안내" 올려줘'); ok(/관리자 계정에서만/.test(a.lead));
  flags.admin = true; adminCacheReset();
  a = await A('FF777 관리자로 dahye에게 코인 500개 지급해줘');
  ok(a.card.danger && a.card.focusCancel !== false && a.card.rows[0][1].includes('@dahye'), '관리자는 빨강 카드');
  res = await a.card.run(); ok(/77코인/.test(res.msg) && rpcLog.slice(-1)[0][0] === 'ff_coin_give', '서버 함수로 줌');
  a = await A('FF777 dahye에게 칭호 "고수" 줘'); ok(a.card.danger && a.card.rows[1][1] === '고수');
  a = await A('FF777 소식으로 "점검 안내" 올려줘'); ok(a.card.danger && /모든/.test(a.card.rows[1][1]));
  a = await A('FF777 관리자로 dahye에게 코인 500000개 지급해줘'); ok(/1~100000/.test(a.lead));
  flags.admin = false; adminCacheReset();
  // 서버가 거절하면(관리자 표시가 낡았어도) 카드 결과가 거절 글이다
  flags.admin = true; adminCacheReset(); a = await A('FF777 관리자로 dahye에게 코인 5개 지급해줘'); flags.admin = false;
  try { await a.card.run(); ok(false, '거절돼야 한다'); } catch (e) { ok(/권한/.test(X.errText(e)), '서버가 거절하면 권한 글'); }
  eq(X.status().constructor, Promise);


  // ---- Taloric 전용 통로(/connections/siteread): 오늘 할 일, 코인 내역, 지금 사이트, 출석·퀘스트 받기 ----
  flags.admin = false; adminCacheReset();
  eq(k('FF777 오늘 할 일 뭐 있어?'), 'todo'); eq(k('FF777 퀘스트 뭐 있어'), 'todo'); eq(k('FF777 출석했어?'), 'todo'); eq(k('FF777 이번 주 요약해줘'), 'todo');
  eq(k('FF777 코인 어디서 벌었어?'), 'coinlog'); eq(k('FF777 코인 내역 보여줘'), 'coinlog'); eq(k('FF777 내 앱 심사 어떻게 됐어'), 'apps');
  eq(k('FF777 지금 접속자 몇 명이야'), 'live'); eq(k('FF777 랭킹 보여줘'), 'live');
  eq(k('FF777 출석 체크해줘'), 'daily'); eq(k('FF777 퀘스트 보상 받아줘'), 'quest');
  eq(k('FF777 7일 출석하면 몇 코인이야?'), 'calc', '출석 계산은 그대로'); eq(k('FF777 내 코인 얼마야?'), 'me', '내 코인은 그대로'); eq(k('FF777 안 읽은 채팅 요약'), 'unread', '채팅 요약은 가로채지 않는다');
  eq(k('FF777 소식 "점검" 올려줘'), 'a_news', '운영 소식은 관리자 쪽');
  siteOut.today = { kind: 'today', data: { coins: 120, streak: 6, claimed: false, daily_next: 30, quests: [{ qid: 'play', done: true, claimed: false, reward: 5 }, { qid: 'vote', done: false, claimed: false, reward: 2 }], notes: { chat: 2 }, friend_requests: 1, grants: 0, coin_out: {}, play_days: { beaconfall: 5 }, playtime: { beaconfall: 3600 }, ach: { stickseum: [22, 54], hub: [15, 15] }, rank: {} } };
  a = await A('FF777 오늘 할 일 뭐 있어?');
  ok(siteCalls.length === 1 && siteCalls[0].url === 'https://w.test/connections/siteread' && siteCalls[0].body.kind === 'today' && siteCalls[0].auth.startsWith('Bearer tok-'), '로그인 토큰으로 Worker 통로를 부른다');
  ok(a.card && a.card.type === 'info' && /출석, 퀘스트 보상 1개/.test(a.lead) && a.card.rows.some((r) => r[0] === '출석' && /\+30코인/.test(r[1])) && a.card.rows.some((r) => r[0] === '안 읽은 알림'), '오늘 할 일 카드(받을 것만 앞에)');
  ok(a.card.rows.some((r) => /Stickseum 22\/54/.test(r[1])) && !a.card.rows.some((r) => /허브 15\/15/.test(r[1])), '도전과제는 아직 안 끝난 것만');
  siteOut.today = { error: 'unlinked' }; a = await A('FF777 오늘 할 일 뭐 있어?'); eq(a.action, 'link', '사이트 계정이 아니면 연결 단추');
  siteOut.today = {}; siteStatus = 502; a = await A('FF777 오늘 할 일 뭐 있어?'); ok(/닿지 못했어요/.test(a.lead), '통로가 막히면 안내');
  siteStatus = 429; a = await A('FF777 오늘 할 일 뭐 있어?'); ok(/너무 빨라요/.test(a.lead), '한도'); siteStatus = 200;
  siteOut.coins = { kind: 'coins', data: { coins: 120, earned: 500, by_reason: [{ reason: 'exchange', n: 3, sum: -300, sum7: -100 }, { reason: 'daily', n: 20, sum: 200, sum7: 60 }], in30: 200, out30: -300 } };
  a = await A('FF777 코인 어디서 벌었어?'); ok(a.card.rows[0][0] === '게임 재화로 바꿈' && /-300코인/.test(a.card.rows[0][1]) && /200코인이 들어오고 300코인이 나갔어요/.test(a.lead), '코인 내역');
  siteOut.live = { kind: 'live', data: { online: { all: 3, hub: 2, beaconfall: 1 }, announce: [{ body: '새 게임', kind: 'notice' }], polls: [], top: { crownenvoy: [{ name: '프라이', points: 124 }] } } };
  a = await A('FF777 지금 접속자 몇 명이야'); ok(/3명/.test(a.lead) && a.card.rows.some((r) => /1\. 프라이 124/.test(r[1])), '지금 사이트');
  siteOut.apps = { kind: 'apps', data: { apps: [] } }; a = await A('FF777 내 앱 심사 어떻게 됐어'); ok(/올린 앱이 없어요/.test(a.lead), '앱 없음');
  // 출석 받기: 카드를 눌러야 받는다
  T.ff_coins[0].last_day = X.today(Date.now() - 86400000); T.ff_coins[0].streak = 6; rpcLog.length = 0;
  a = await A('FF777 출석 체크해줘'); ok(a.card && a.card.title === '출석 받기' && a.card.rows[0][1] === '30코인' && !rpcLog.some((r) => r[0] === 'ff_coin_daily'), '출석 카드: 누르기 전엔 받지 않는다(7일째 보너스 30코인)');
  res = await a.card.run(); ok(/30코인을 받았어요/.test(res.msg) && rpcLog.slice(-1)[0][0] === 'ff_coin_daily' && res.record.kind === 'ffsite.daily', '서버 함수로 출석');
  T.ff_coins[0].last_day = X.today(); a = await A('FF777 출석 체크해줘'); ok(/이미 받았어요/.test(a.lead) && !a.card, '이미 받았으면 카드 없음');
  // 퀘스트 보상 받기: 끝난 것만
  siteOut.today = { kind: 'today', data: { quests: [{ qid: 'play', done: true, claimed: false, reward: 5 }, { qid: 'vote', done: true, claimed: false, reward: 2 }, { qid: 'post', done: false, claimed: false, reward: 3 }] } };
  a = await A('FF777 퀘스트 보상 받아줘'); ok(a.card.title === '퀘스트 보상 받기' && a.card.rows.length === 3 && a.card.rows[2][1] === '7코인', '끝난 퀘스트만 카드에');
  rpcLog.length = 0; res = await a.card.run(); ok(/7코인을 받았어요/.test(res.msg) && rpcLog.filter((r) => r[0] === 'ff_quest_claim').length === 2, '퀘스트마다 서버 함수');
  siteOut.today = { kind: 'today', data: { quests: [{ qid: 'play', done: false, claimed: false, reward: 5 }] } }; a = await A('FF777 퀘스트 보상 받아줘'); ok(/받을 퀘스트 보상이 없어요/.test(a.lead), '받을 게 없으면 카드 없음');
  ok(!JSON.stringify(siteCalls).includes('sb_secret'), '서비스 키는 브라우저에 없다');

  // ---- 코인 최적 사용: 이름 없이 "내 코인으로 뭐가 이득이야?" ----
  eq(k('내 코인으로 뭐가 이득이야?'), 'best', '이름 없이도 내 코인이면 알아본다');
  eq(k('FF777 코인 어디에 쓰는 게 좋아?'), 'best'); eq(k('내 코인 뭐 살까'), 'best'); eq(k('허브 코인 최적으로 쓰는 법'), 'best');
  eq(k('비트코인으로 뭐가 이득이야?'), null, '남의 코인 얘기는 건드리지 않는다');
  eq(k('코인 뭐 사면 이득이야?'), null, '"내"도 FF777도 없으면 가로채지 않는다');
  eq(k('FF777 코인 어디서 벌었어?'), 'coinlog', '내역 질문은 그대로'); eq(k('FF777 내 코인 얼마야?'), 'me');
  const NOW = Date.parse('2026-12-01T03:00:00Z');   // 한국 12월 1일
  eq(X.daysToReach(0, { last_day: '2026-11-30', streak: 6 }, NOW, 0, false), 0, '이미 있으면 0일');
  eq(X.daysToReach(30, { last_day: '2026-11-30', streak: 6 }, NOW, 0, false), 0, '오늘 7일째 출석이 30코인');
  eq(X.daysToReach(31, { last_day: '2026-11-30', streak: 6 }, NOW, 0, false), 1, '다음 날 10코인이 더 붙는다');
  eq(X.daysToReach(10, { last_day: '2026-12-01', streak: 3 }, NOW, 0, false), 1, '오늘 출석을 이미 받았으면 내일부터');
  ok(X.daysToReach(100, { last_day: '2026-12-01', streak: 3 }, NOW, 5, true) < X.daysToReach(100, { last_day: '2026-12-01', streak: 3 }, NOW, 5, false), '퀘스트까지 하면 더 빠르다');
  const plan = X.bestPlan([{ kind: '이모티콘', name: '웃음', price: 8 }, { kind: '꾸러미', name: '큰 꾸러미', price: 400 }, { kind: '이모티콘', name: '공짜', price: 0 }], T.ff_coin_rates, { coins: 120, streak: 6, last_day: '2026-11-30' }, [{ qid: 'play', done: true, claimed: false, reward: 5 }, { qid: 'vote', done: false, claimed: false, reward: 2 }], NOW);
  eq(plan.rows[0], ['오늘 출석', '+30코인 · 바로 받아요'], '받을 것부터 앞에');
  ok(plan.rows.some((r) => r[0] === '끝난 퀘스트' && /\+5코인/.test(r[1])) && plan.rows.some((r) => r[0] === '남은 퀘스트' && /\+2코인/.test(r[1])), '끝난 퀘스트와 남은 퀘스트');
  ok(plan.rows.some((r) => r[0] === '이모티콘 · 웃음' && /지금 살 수 있어요 · 본전 1일/.test(r[1])), '살 수 있는 것');
  ok(plan.rows.some((r) => r[0] === '꾸러미 · 큰 꾸러미' && /출석만 \d+일 뒤, 퀘스트까지 \d+일 뒤/.test(r[1])), '모자라면 며칠 뒤');
  ok(!JSON.stringify(plan.rows).includes('공짜'), '공짜는 비교에서 뺀다');
  ok(plan.rows[plan.rows.length - 1][0] === '게임 재화로' && /gold 5/.test(plan.rows[plan.rows.length - 1][1]), '게임 재화 비율 한 줄');
  ok(/먼저 오늘 받을 35코인/.test(plan.lead) && /155코인/.test(plan.lead), '리드: ' + plan.lead);
  const none = X.bestPlan([], [], { coins: 7, last_day: '2026-12-01', streak: 2 }, [], NOW);
  ok(/살 만한 상점 물건은 없어요/.test(none.lead) && none.rows.length === 0, '살 게 없으면 솔직히');
  T.ffc_emotes = [{ id: 'e1', name: '웃음', price: 8, owner: DA, listed: true, deleted: false }, { id: 'e2', name: '내 것', price: 5, owner: ME, listed: true, deleted: false }, { id: 'e3', name: '샀음', price: 6, owner: DA, listed: true, deleted: false }, { id: 'e4', name: '지움', price: 4, owner: DA, listed: true, deleted: true }];
  T.ffc_emote_own = [{ user_id: ME, emote_id: 'e3' }];
  T.ffc_emote_packs = [{ id: 'p1', name: '비싼 꾸러미', price: 400, owner: DA, listed: true }];
  T.ffc_pack_own = []; T.ff_avatar_items = []; T.ff_avatar_own = [];
  flags.quests = [{ qid: 'play', done: false, claimed: false, reward: 5 }];
  a = await A('내 코인으로 뭐가 이득이야?');
  ok(a.card && a.card.title === '코인 쓰는 법', '카드 한 장');
  const names = a.card.rows.map((r) => r[0]);
  ok(names.includes('이모티콘 · 웃음') && names.includes('꾸러미 · 비싼 꾸러미') && !names.includes('이모티콘 · 내 것') && !names.includes('이모티콘 · 샀음') && !names.includes('이모티콘 · 지움'), '내가 만든 것, 이미 산 것, 지운 것은 뺀다: ' + names);
  ok(rpcLog.some((r) => r[0] === 'ff_quest_status') && !rpcLog.some((r) => /buy|exchange|daily|claim/.test(r[0]) && r[0] !== 'ff_quest_claim'), '읽기만 한다(사지도 바꾸지도 않는다)');
  auth.ff = false; eq((await A('내 코인으로 뭐가 이득이야?')).action, 'link', 'FF777 계정이 아니면 연결 단추'); auth.ff = true;

  // ---- 하루 한도 ----
  adminCacheReset();
  const key = Object.keys(mem).filter((k2) => /taloric\.v1\.ffW\./.test(k2));
  mem['taloric.v1.ffW.' + ME + '.' + X.today()] = String(X.DAY_LIMIT);
  a = await A('FF777 다혜한테 "또" 보내줘'); ok(/다 썼어요/.test(a.lead), '하루 20회 쓰기 한도');
  a = await A('FF777 친구 목록 보여줘'); ok(a.card, '읽기는 한도 밖');
  flags.admin = true; adminCacheReset(); a = await A('FF777 dahye한테 "또" 보내줘'); ok(a.card, '관리자는 한도 제외');

  // ---- 한 번 더 묻기 ----
  flags.admin = false; adminCacheReset(); delete mem['taloric.v1.ffW.' + ME + '.' + X.today()];
  a = await A('FF777 메시지 보내줘'); ok(/누구/.test(a.lead), '받는 사람을 되묻는다');
  ok(X.wants('dahye'), '되물은 뒤 짧은 대답은 이어 받는다');

  console.log('ff777.test.js: ' + n + ' 통과');
  function adminCacheReset() { /* 5분 캐시를 비우려고 모듈을 다시 읽는다 */ delete require.cache[require.resolve('../js/ff777.js')]; Object.assign(X, require('../js/ff777.js')); }
})().catch((e) => { console.error(e); process.exit(1); });
