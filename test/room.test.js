'use strict';
// 실행: node test/room.test.js   (같이 쓰기 방의 순수 함수: 이름표, 새로 보기 결과 거르기, 줄 자리, AI 에게 보낼 대화, 복사할 대화, 오류 문구)
const assert = require('assert');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
const R = require('../js/room.js');

eq(R.who(1), '방장', '1번은 방장'); eq(R.who(2), '손님 2', '그 밖은 손님 N'); eq(R.who('x'), '손님 0', '이상한 값도 죽지 않는다');
eq(R.mention(2, 2), '내', '내 질문'); eq(R.mention(3, 2), '손님 3 님', '남의 질문'); eq(R.mention(1, 2), '방장 님', '방장 질문');

// 새로 보기 결과 거르기
const p = R.parsePoll({ me: 2, kicked: false, owner: false, members: [1, 2, 'x', 500, 3], busy: 3, msgs: [
  { id: 5, member: 2, role: 'user', text: '안녕', ts: 10 },
  { id: 6, member: 2, role: 'bot', text: '답', ts: 11, sources: [{ title: '가이드', url: 'https://a.example/x', license: 'CC', kind: 'wiki', extra: 'z' }, { title: 1 }, null] },
  { id: 7, member: 2, role: 'user', text: '' }, { id: 0, role: 'user', text: '번호 없음' }, { member: 1, text: '번호 없음 2' }, null, { id: 8, member: 999, role: 'weird', text: 'x'.repeat(5000) }] });
eq(p.me, 2, '내 번호'); eq(p.members, [1, 2, 3], '번호가 아닌 것은 버린다'); eq(p.busy, 3, '답하는 중인 번호');
eq(p.msgs.map((m) => m.id), [5, 6, 8], '글 없는 줄과 번호 없는 줄은 버린다');
eq(p.msgs[1].sources, [{ title: '가이드', url: 'https://a.example/x', license: 'CC', kind: 'wiki' }], '출처는 알려진 칸만, 모양이 틀린 것은 버린다');
ok(p.msgs[2].text.length === 4000 && p.msgs[2].role === 'user' && p.msgs[2].member === 99, '긴 글은 자르고 이상한 역할·번호는 사용자와 범위로');
eq(R.parsePoll(null), null, '방이 없으면 null'); eq(R.parsePoll('x'), null, '이상한 값'); eq(R.parsePoll({}).msgs, [], '빈 결과'); eq(R.parsePoll({ me: 0, busy: 0 }).me, null, '0 번은 없는 것');
ok(R.parsePoll({ kicked: true }).kicked === true && R.parsePoll({ kicked: 'yes' }).kicked === false, '내보내짐은 true 일 때만');

// 줄 자리: 번호 순서를 지킨다
eq(R.slotOf([], 1), 0, '빈 목록'); eq(R.slotOf([1, 3, 5], 4), 2, '가운데'); eq(R.slotOf([1, 3, 5], 9), 3, '끝'); eq(R.slotOf([1, 3, 5], 0), 0, '처음');

// AI 에게 보낼 대화
const base = [{ role: 'user', text: '4명 팀 짜는 법', ts: 1 }, { role: 'bot', text: '역할을 나누세요', ts: 2 }];
const room = [{ id: 5, member: 2, role: 'user', text: '탱커가 필요해', ts: 3 }, { id: 6, member: 2, role: 'bot', text: '맞아요', ts: 4 }, { id: 7, member: 1, role: 'user', text: '힐러는?', ts: 5 }, { id: 8, member: 3, role: 'user', text: '나중에 온 말', ts: 6 }];
const m = R.aiMessages(base, room, 7);
eq(m.map((x) => x.role + ':' + x.text), ['user:4명 팀 짜는 법', 'bot:역할을 나누세요', 'user:[손님 2] 탱커가 필요해', 'bot:맞아요', 'user:[방장] 힐러는?'], '사본 + 방 글(질문한 글까지), 사람 말에는 이름표, AI 말은 그대로');
eq(R.aiMessages(null, null, 0), [], '비어 있어도 죽지 않는다');
ok(R.aiMessages(base, room, 0).length === 6, 'upToId 가 0 이면 전부');

// 복사할 대화: 남의 말에만 이름표
const cp = R.copyMessages(base, room.slice(0, 3), 1);
eq(cp.map((x) => x.text), ['4명 팀 짜는 법', '역할을 나누세요', '[손님 2] 탱커가 필요해', '맞아요', '힐러는?'], '내 말은 그대로, 남의 말은 이름표');
ok(!R.copyMessages([{ role: 'bot', text: 'a', sources: [{ title: 't', url: 'u' }] }], [], 1)[0].sources === false, '출처는 따라온다');

// 오류 문구
ok(/천천히/.test(R.errText({ message: 'taloric_room_rate' })) && /가득 찼어요/.test(R.errText({ message: 'taloric_room_msgs' })) && /나가졌어요/.test(R.errText({ message: 'taloric_room_kicked' })) && /끝났어요/.test(R.errText({ message: 'taloric_room_gone' })), '문구');
ok(/로그인/.test(R.errText({ message: 'taloric_login' })) && /잠시 뒤에/.test(R.errText(new Error('뭔가 이상함'))) && /잠시 뒤에/.test(R.errText(null)), '로그인과 알 수 없는 오류');
console.log('room.test.js OK (' + n + ')');
