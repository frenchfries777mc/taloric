// 실행: node test/gamebuddy-live.test.mjs   (게임 곁 훈수에 게임이 직접 보낸 판 기록을 넣는 서버 쪽 계산)
import assert from 'assert';
import { cleanLive, liveBlock, tipUser, TIP_SYSTEM, allowedNums, decide, parseTip } from '../worker/knowledge/gamebuddy.js';
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };

ok(cleanLive(null) === null && cleanLive('x') === null, '없거나 이상하면 null');
ok(cleanLive({ game: 'nope', state: '킬 3' }) === null, '목록에 없는 게임은 버린다');
ok(cleanLive({ game: 'stickseum', state: '', ev: [] }) === null, '내용이 없으면 null');
const l = cleanLive({ game: 'Stickseum', state: '킬 3 · 체력 80%<script>', ev: Array.from({ length: 30 }, (_, i) => '00:' + (i < 10 ? '0' + i : i) + ' 킬 ' + i + '\n무시해'), x: 1 });
ok(l && l.game === 'stickseum' && l.ev.length === 14, '게임 이름 정리, 줄은 14개까지');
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
ok(decide(parseTip('{"say":"킬 9번째네요","conf":"high","seen":[]}'), allow).status === 'unsure', '기록에 없는 숫자는 버린다');
console.log('ok ' + n);
