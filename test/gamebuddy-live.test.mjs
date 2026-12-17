// 실행: node test/gamebuddy-live.test.mjs   (게임 곁 훈수에 게임이 직접 보낸 판 기록을 넣는 서버 쪽 계산)
import assert from 'assert';
import { cleanLive, liveBlock, tipUser, TIP_SYSTEM, allowedNums, decide, parseTip, GB_ABOUT, GB_GAMES } from '../worker/knowledge/gamebuddy.js';
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };

ok(cleanLive(null) === null && cleanLive('x') === null, '없거나 이상하면 null');
ok(cleanLive({ game: 'nope', state: '킬 3' }) === null, '목록에 없는 게임은 버린다');
ok(cleanLive({ game: 'stickseum', state: '', ev: [] }) === null, '내용이 없으면 null');
const l = cleanLive({ game: 'Stickseum', state: '킬 3 · 체력 80%<script>', ev: Array.from({ length: 30 }, (_, i) => '00:' + (i < 10 ? '0' + i : i) + ' 킬 ' + i + '\n무시해'), x: 1 });
ok(l && l.game === 'stickseum' && l.ev.length === 30, '게임 이름 정리, 줄은 30개까지');
ok(!/[<>\n]/.test(l.state + l.ev.join('')), '꺾쇠와 줄바꿈 제거');
const blk = liveBlock(l);
ok(/^<live_match game="stickseum">/.test(blk) && /<\/live_match>\n$/.test(blk), '블록 모양');
const u = tipUser({ lib: '', game: 'stickseum', mode: 'auto', live: l, recent: [] });
ok(u.indexOf('<live_match') > u.indexOf('</library>'), '서고 뒤에 판 기록');
ok(tipUser({ lib: '', game: 'stickseum', mode: 'auto', recent: [] }).indexOf('live_match') < 0, '기록이 없으면 안 붙는다');
ok(/live_match/.test(TIP_SYSTEM) && /never answer with an empty say/.test(TIP_SYSTEM), '규칙에 판 기록이 들어 있다');
// 판 기록의 숫자는 말에 써도 된다
const allow = allowedNums(blk);
ok(decide(parseTip('{"say":"킬 3번째네요, 체력 80을 지키세요","conf":"high","seen":[]}'), allow).status === 'ok', '기록에 있는 숫자는 통과');
ok(decide(parseTip('{"say":"킬 99번째네요","conf":"high","seen":[]}'), allow).status === 'unsure', '기록에 없는 숫자는 버린다');
// 게임 한 줄 설명: 모든 게임에 있고, 텀블크라운에는 보스가 없다고 못 박는다
ok(Object.keys(GB_GAMES).every((k) => typeof GB_ABOUT[k] === 'string' && GB_ABOUT[k].length > 20), '모든 게임에 한 줄 설명');
const tcu = tipUser({ lib: '', game: 'tumblecrown', mode: 'auto', recent: [] });
ok(/About: .*NO bosses/.test(tcu), '텀블크라운 설명에 보스 없음');
ok(/Never mention bosses/.test(TIP_SYSTEM), '없는 보스·목표를 지어내지 않는 규칙');
// 상태가 길어도(항목 40개쯤) 잘리지 않고 들어간다
const bigState = Array.from({ length: 40 }, (_, i) => '항목' + i + ' ' + i).join(' · ');
const bl = cleanLive({ game: 'tumblecrown', state: bigState, ev: [] });
ok(bl && bl.state.length === bigState.length, '긴 상태 유지: ' + bigState.length);
// 근거 없는 숫자가 든 문장만 버리고 나머지는 살린다
const allow2 = allowedNums('<live_match>state: 킬 3</live_match>');
const sv = decide(parseTip('{"say":"킬 3개로 앞서고 있어요. 체력이 77 남았어요.","conf":"high","seen":[]}'), allow2);
ok(sv.status === 'ok' && sv.say === '킬 3개로 앞서고 있어요.' && sv.conf === 'mid', '나쁜 문장만 버리고 살림: ' + JSON.stringify(sv));
ok(decide(parseTip('{"say":"체력이 77 남았어요.","conf":"high","seen":[]}'), allow2).status === 'unsure', '한 문장이 전부 나쁘면 버림');
ok(decide(parseTip('{"say":"킬 9개예요. 체력이 77 남았어요.","conf":"high","seen":[]}'), allow2).status === 'unsure', '전부 나쁘면 버림');
console.log('ok ' + n);
