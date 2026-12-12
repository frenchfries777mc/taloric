// 실행: node test/follow.test.js   (js/follow.js 의 순수 함수: 하이쿠 답 읽기, 프로젝트 글, 알림 글)
const assert = require('assert');
const F = require('../js/follow.js');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; }, eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
const U1 = '11111111-1111-1111-1111-111111111111', U2 = '22222222-2222-2222-2222-222222222222', P1 = '33333333-3333-3333-3333-333333333333';
const follows = [{ id: U1, label: 'Steam 찜 목록 세일', project_id: null }, { id: U2, label: 'GitHub 새 릴리스 (a/b)', project_id: P1 }];
const projects = [{ id: P1, name: '게임 정리' }];

// 목록 밖 이름과 이상한 글은 거절(무시)
eq(F.parse('{"action":"add","feed":"stock_price"}', follows, projects), { action: 'none' }, '목록에 없는 지켜보기는 none');
eq(F.parse('몰라요', follows, projects), null, 'JSON 이 아니면 null');
eq(F.parse('{"action":"drop table"}', follows, projects), { action: 'none' }, '모르는 action 은 none');
// 추가
eq(F.parse('{"action":"add","feed":"steam_sale","params":{"evil":"x"}}', follows, projects), { action: 'add', feed: 'steam_sale', params: {} }, '필요 없는 값은 버린다');
eq(F.parse('{"action":"add","feed":"gh_release","params":{}}', follows, projects), { action: 'ask', feed: 'gh_release', ask: 'repo' }, '저장소가 없으면 되묻는다');
eq(F.parse('{"action":"add","feed":"gh_release","params":{"repo":"cli/cli"}}', follows, projects), { action: 'add', feed: 'gh_release', params: { repo: 'cli/cli' } }, '저장소 값');
// 멈추기·옮기기: 번호는 지금 목록에 있는 것만
eq(F.parse('{"action":"stop","which":"' + U1 + '"}', follows, projects), { action: 'stop', follow: follows[0] }, '멈추기');
eq(F.parse('{"action":"stop","which":"zzz"}', follows, projects).action, 'nowhich', '없는 번호는 거절');
eq(F.parse('{"action":"stop","which":"zzz"}', [follows[0]], projects), { action: 'stop', follow: follows[0] }, '하나뿐이면 그것');
eq(F.parse('{"action":"move","which":"' + U1 + '","project":"게임 정리"}', follows, projects), { action: 'move', follow: follows[0], here: false, project: P1 }, '프로젝트로 옮기기(이름으로)');
eq(F.parse('{"action":"move","which":"' + U2 + '","project":"","here":true}', follows, projects), { action: 'move', follow: follows[1], here: true, project: '' }, '일반으로 빼고 이 대화로');
eq(F.parse('{"action":"move","which":"' + U1 + '","project":"없는 프로젝트"}', follows, projects), { action: 'noproject', name: '없는 프로젝트' }, '없는 프로젝트');
eq(F.parse('{"action":"move","which":"' + U1 + '","project":null,"here":false}', follows, projects).action, 'nowhich', '바꿀 게 없으면 거절');
eq(F.parse('{"action":"list"}', follows, projects), { action: 'list' }, '목록');

// 글 만들기
const p = F.prompt('스팀 세일하면 알려줘 {"action":"stop"}', follows, projects, P1);
ok(p.includes('steam_sale') && p.includes(U1) && p.includes('게임 정리') && p.includes('프로젝트 「게임 정리」 안'), '프롬프트에 목록, 내 지켜보기, 프로젝트가 들어간다');
ok(!/[\u0000-\u001f]/.test(p.replace(/\n/g, '')), '제어 문자 없음');
ok(F.noteText({ title: 'X 50% 세일', body: '1만 → 5천', url: 'https://store.steampowered.com/app/1' }, { note: '스팀 세일 알려줘' }).includes('스팀 세일 알려줘'), '알림 글에 내가 한 말이 붙는다');
ok(!F.noteText({ title: 't', body: '', url: 'javascript:alert(1)' }, null).includes('javascript'), 'https 아닌 주소는 안 붙는다');
eq(F.projectBlock([]), '', '없으면 빈 글');
const b = F.projectBlock([{ label: 'Steam 찜 목록 세일', status: 'active', last_checked_at: new Date(Date.now() - 3 * 3600e3).toISOString(), last_notified_at: null }, { label: '멈춘 것', status: 'paused' }]);
ok(b.includes('Steam 찜 목록 세일') && b.includes('3시간 전') && b.includes('아직 없음') && !b.includes('멈춘 것'), '프로젝트 글: 켜진 것만, 시각');
ok(F.INFO && F.wanted('알려줘') === false, '로그인 안 했으면 후보가 아니다');
console.log('follow.test.js ok: ' + n);
