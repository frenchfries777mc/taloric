'use strict';
// 실행: node test/sprite.test.js  (캐릭터 표정: 원본 그림에서 눈과 가운데 화면만 바뀌는지)
const assert = require('assert');
const S = require('../js/sprite.js');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };

ok(S.STATES.join() === 'idle,wait,think,unknown,happy,tilt,shy,search,code,bg,web,sound,morning,night,ding,guide,quiz,sum,celebrate', '표정 7종(기본 4 + 신뢰도 3) + 일하는 상태 5종(검색·코드·맡긴 일·웹 검색·소리, 앞의 셋은 오너가 그린 큰 그림) + 시간대 인사 2종 + 알림 띵 + 스킬 의상 3벌');
ok(S.BASE.length === 16 && S.BASE.every((r) => r.length === 16), '16x16');
const diff = (a, b) => { let d = 0; for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) if (a[y][x] !== b[y][x]) d++; return d; };
const idle = S.grid('idle', 'o');
ok(diff(idle, S.BASE) === 0, '기본은 원본 그대로');
ok(diff(S.grid('idle', 'b'), S.BASE) === 4 && S.grid('idle', 'b')[2].slice(2, 4) === '..' && S.grid('idle', 'b')[2].slice(12, 14) === '..', '깜빡임은 눈 윗줄만 지움');
const wait = S.grid('wait', 'oc');
ok(diff(wait, S.BASE) === 4 && wait[7][7] === 'B' && wait[8][8] === 'B' && diff(S.grid('wait', 'o-'), S.BASE) === 0, '대기: 가운데 커서가 깜빡');
// 일하는 상태 4가지(search, think, code, sound): 각각 서로 다른 4프레임이고, 16x16에 들어가는 글자만 쓴다
const work = ['search', 'think', 'sound', 'morning', 'night', 'ding', 'guide', 'quiz', 'sum', 'celebrate'];
work.forEach((st) => {
  const N = st === 'celebrate' ? 3 : ['morning', 'night', 'ding', 'guide', 'quiz', 'sum'].includes(st) ? 2 : 4;
  const fr = Array.from({ length: N }, (_, i) => S.grid(st, String(i)));
  ok(new Set(fr.map((g) => g.join(''))).size === N, st + ': 프레임이 모두 다름');
  ok(fr.every((g) => g.length === 16 && g.every((r) => r.length === 16 && /^[.A-Za-z]+$/.test(r))), st + ': 16x16');
  ok(fr.every((g) => g.join('').split('').every((c) => c === '.' || S.COL[c])), st + ': 쓰는 글자마다 색이 있음');
  ok(fr.every((g) => g.join('') !== S.BASE.join('')), st + ': 기본 모습과 다름');
  ok(S.svgInner(st, '2').includes('<rect') && !S.svgInner(st, '2').includes('undefined'), st + ': 그림 만들기');
  // 프레임 번호: 틱이 지나면 다음 프레임, 한 바퀴 돌면 처음으로, 모션 줄이기면 정해 둔 한 장에서 안 움직임
  const seq = []; for (let f = 0; f < 40; f++) seq.push(S.variant(st, f, false));
  ok(new Set(seq).size === N && seq[0] === '0' && seq.every((v, i) => i === 0 || v === seq[i - 1] || Number(v) === (Number(seq[i - 1]) + 1) % N), st + ': 프레임 순서대로 반복');
  const still = new Set(); for (let f = 0; f < 40; f++) still.add(S.variant(st, f, true));
  ok(still.size === 1, st + ': 모션 줄이기면 한 장');
});
ok(S.grid('think', '1').join('') !== S.grid('think', '0').join('') && S.grid('think', '0')[7][6] === 'B', '생각 중: 화면에서 - \\ | / 가 도는 것은 그대로');
// 오너가 그린 32x32 그림(코드 실행=노트북, 맡긴 일=폴더, 웹 검색=화면 속 지구): 줄 수가 32이고, 쓰는 글자마다 색이 있고, 16칸 화면에 줄여서 그린다
const big = { code: 3, bg: 4, web: 4 };
Object.keys(big).forEach((st) => {
  const fr = Array.from({ length: big[st] }, (_, i) => S.grid(st, String(i)));
  ok(fr.every((g) => g.length === 32 && g.every((r) => r.length === 32)), st + ': 32x32');
  ok(fr.every((g) => g.join('').split('').every((c) => c === '.' || S.COL[c])), st + ': 쓰는 글자마다 색이 있음');
  ok(new Set(fr.map((g) => g.join(''))).size === (st === 'bg' ? 2 : big[st]), st + ': 프레임이 다름(맡긴 일은 눈 뜬 모습 3장 + 깜빡 1장)');
  const seq = []; for (let f = 0; f < 60; f++) seq.push(S.variant(st, f, false));
  ok(new Set(seq).size === big[st], st + ': 프레임 순서대로 반복');
  const svg = S.svgInner(st, '1', true);
  ok(svg.includes('<rect') && !svg.includes('undefined') && rects16(svg).every(([x, y]) => x < 16 && y < 16), st + ': 16칸 화면 안에 줄여 그림');
});
function rects16(svg) { return (svg.match(/<rect x="([\d.]+)" y="([\d.]+)"/g) || []).map((m) => m.match(/[\d.]+/g).map(Number)); }
// 코드 실행: 노트북 뚜껑 뒷면이 캐릭터 왼쪽, 화면은 캐릭터를 향함. 글자는 두 배 크기로 화면 자리(15,12)에서 돈다.
ok(S.grid('code', '0')[10].slice(2, 5) === 'LLL' && S.grid('code', '0')[17][9] === '9', '코드 실행 중: 왼쪽에 노트북(회색 자판 칸)');
ok(!S.glyphSvg('code', '0', '-').includes('undefined') && rects16(S.glyphSvg('code', '0', '|')).every(([x, y]) => x >= 7.4 && x <= 10.1 && y >= 5.9 && y <= 9.1), '코드 실행 중: 글자가 화면 자리에서 돎');
// 맡긴 일(폴더): 글자는 폴더 밖으로 나온 입 자리 위에서만, 앞면(노랑)에 가려지는 칸은 그리지 않는다
ok(new Set(['-', '\\', '|', '/'].map((f) => S.glyphSvg('bg', '0', f))).size === 4 && ['-', '\\', '|', '/'].every((f) => rects16(S.glyphSvg('bg', '0', f)).every(([x, y]) => S.grid('bg', '0')[Math.round(y * 2)][Math.round(x * 2)] === '2')), '맡긴 일: 글자는 입 자리(주황)에서만 보임');
ok(S.grid('bg', '3')[15].slice(2, 4) === 'GG' && S.grid('bg', '0')[15].slice(2, 4) === 'LL', '맡긴 일: 가끔 눈을 깜빡');
// 웹 검색: 화면을 지구가 차지해서 글자는 없고, 땅이 2칸씩 돌아 네 장이 모두 다름
ok(S.glyphSvg('web', '0', '|') === '' && S.SPIN.web === undefined, '웹 검색: 글자 없음');
ok(S.fmtSec(0) === '0초' && S.fmtSec(12999) === '12초' && S.fmtSec(60000) === '1분 00초' && S.fmtSec(125000) === '2분 05초' && S.fmtSec(-5) === '0초' && S.fmtSec('x') === '0초', '걸린 시간 글: 12초, 1분 05초');
const at = (h) => S.greeting(new Date(2026, 10, 29, h));
ok(at(4) === 'night' && at(5) === 'morning' && at(10) === 'morning' && at(11) === 'idle' && at(20) === 'idle' && at(21) === 'night' && at(0) === 'night', '시간대 인사: 5~10시 아침, 21~4시 밤, 그 밖은 기본');
ok(S.costumeOf('b:guide') === 'guide' && S.costumeOf('b:quiz') === 'quiz' && S.costumeOf('b:sum') === 'sum' && S.costumeOf('b:idea') === null && S.costumeOf('abc') === null, '스킬 의상: 공략·퀴즈·요약만, 그 밖의 스킬은 의상 없음');
['guide', 'quiz', 'sum'].forEach((st) => ok(new Set(['guide', 'quiz', 'sum'].map((k) => S.grid(k, '0').join(''))).size === 3, '세 의상은 서로 다름'));
// AI 회의 자리 4명: 서로 다른 몸 색과 모자, 말하는 모습은 입이 열림
const seatsArt = ['haiku', 'gemini', 'gemma', 'taloric'];
ok(new Set(seatsArt.map((k) => S.grid('m-' + k, '0').join(''))).size === 4, '회의 자리 4명은 모두 다른 모습');
seatsArt.forEach((k) => {
  const a = S.grid('m-' + k, '0'), b = S.grid('m-' + k + '-t', '1');
  ok(a.join('') !== b.join(''), k + ': 말하는 모습이 다름');
  ok(a.every((r) => r.length === 16) && a.join('').split('').every((c) => c === '.' || S.COL[c]), k + ': 16x16, 색 있음');
  ok(S.variant('m-' + k, 9, false) === '0' && S.variant('m-' + k + '-t', 0, false) === '0' && new Set([0, 3, 6].map((f) => S.variant('m-' + k + '-t', f, false))).size === 2, k + ': 가만히는 한 장, 말할 때만 두 장이 번갈아');
});
const unk = S.grid('unknown', 'u');
ok(unk[2].slice(2, 4) === 'LL' && unk[2].slice(12, 14) === '..' && unk[8][6] === 'B' && unk[9][7] === 'B', '모르겠어요: 눈이 짝짝이, 가운데는 물결');
// 눈과 가운데 화면 밖은 어떤 표정에서도 원본과 같다
const inside = (x, y) => (y <= 3 && (x <= 4 || x >= 11)) || (x >= 6 && x <= 9 && y >= 6 && y <= 9) || (y === 5 && (x === 1 || x === 2 || x === 13 || x === 14));
['idle', 'wait', 'unknown', 'happy', 'tilt', 'shy'].forEach((st) => ['o', 'b', 'oc', 'bc', '0', '2', 'u', 'f'].forEach((v) => {
  const g = S.grid(st, v);
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) if (!inside(x, y)) assert.strictEqual(g[y][x], S.BASE[y][x]);
}));
n++;
ok(S.variant('idle', 23, false) === 'b' && S.variant('idle', 22, false) === 'o' && S.variant('idle', 23, true) === 'o', '깜빡임은 24틱에 한 번, 모션 줄이기면 없음');
ok(S.variant('think', 5, false) === '1' && S.variant('think', 5, true) === '1', '생각 중 모양 번호(3틱마다), 모션 줄이기면 정해 둔 한 장');
ok(S.svgInner('idle', 'o').includes('<rect') && !S.svgInner('idle', 'o').includes('undefined'), '그림 만들기');
ok(S.variant('nope', 0, false) === S.variant('idle', 0, false), '모르는 표정은 기본으로');
// 신뢰도 표정: 세 가지가 서로 다르고, 신뢰도 수준과 1:1로 이어진다
const faces = ['happy', 'tilt', 'shy'].map((st) => S.grid(st, S.variant(st, 7, false)).join('/'));
ok(new Set(faces.concat([S.BASE.join('/'), S.grid('unknown', 'u').join('/')])).size === 5, '신뢰도 표정 셋은 서로, 기본, 모르겠어요 표정과 모두 다름');
ok(S.FACE_OF.high === 'happy' && S.FACE_OF.part === 'tilt' && S.FACE_OF.none === 'shy' && Object.keys(S.FACE_LABEL).join() === 'happy,tilt,shy', '근거 충분/일부 추측/모름 = 웃음/갸웃/머쓱');
['happy', 'tilt', 'shy'].forEach((st) => ok(S.variant(st, 0, false) === S.variant(st, 99, false) && S.variant(st, 5, true) === S.variant(st, 0, false), st + ': 움직이지 않으니 모션 줄이기에도 그대로'));
ok(S.grid('happy', 'f')[2][3] === 'L' && S.grid('happy', 'f')[3][2] === 'L' && S.grid('happy', 'f')[3][4] === 'L' && S.grid('happy', 'f')[3][3] === 'G', '웃음: 눈이 ^ 모양');
ok(S.grid('tilt', 'f')[2].slice(2, 4) === '..' && S.grid('tilt', 'f')[2].slice(12, 14) === 'LL', '갸웃: 왼쪽 눈만 내려 뜸');
ok(S.grid('shy', 'f')[5][1] === 'R' && S.grid('shy', 'f')[2].slice(2, 4) === '..' && S.grid('shy', 'f')[2].slice(12, 14) === '..', '머쓱: 눈을 내리깔고 볼이 붉음');
// assets/character-{happy,tilt,shy}-{16,512}.png 가 위 그림과 한 칸도 다르지 않은지(PNG 를 직접 풀어서 비교)
const fs = require('fs'), zlib = require('zlib'), path = require('path');
function png(file) {
  const b = fs.readFileSync(path.join(__dirname, '..', 'assets', file)); let o = 8, w = 0, h = 0; const idat = [];
  while (o < b.length) { const len = b.readUInt32BE(o), type = b.toString('latin1', o + 4, o + 8); if (type === 'IHDR') { w = b.readUInt32BE(o + 8); h = b.readUInt32BE(o + 12); } if (type === 'IDAT') idat.push(b.subarray(o + 8, o + 8 + len)); o += 12 + len; }
  const raw = zlib.inflateSync(Buffer.concat(idat)), bpp = 4, stride = w * bpp, px = Buffer.alloc(h * stride);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)];
    for (let i = 0; i < stride; i++) {
      const v = raw[y * (stride + 1) + 1 + i], a = i >= bpp ? px[y * stride + i - bpp] : 0, u = y ? px[(y - 1) * stride + i] : 0, c = y && i >= bpp ? px[(y - 1) * stride + i - bpp] : 0;
      const p = a + u - c, pa = Math.abs(p - a), pb = Math.abs(p - u), pc = Math.abs(p - c);
      px[y * stride + i] = (v + (f === 0 ? 0 : f === 1 ? a : f === 2 ? u : f === 3 ? ((a + u) >> 1) : (pa <= pb && pa <= pc ? a : pb <= pc ? u : c))) & 255;
    }
  }
  return { w, h, px };
}
['happy', 'tilt', 'shy'].forEach((st) => [16, 512].forEach((size) => {
  const im = png('character-' + st + '-' + size + '.png'), g = S.grid(st, 'f'), k = size / 16;
  ok(im.w === size && im.h === size, st + ' ' + size + ' 크기');
  let bad = 0;
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
    const o = ((y * k) * im.w + x * k) * 4, c = g[y][x], want = c === '.' ? [0, 0, 0, 0] : [1, 3, 5].map((i) => parseInt(S.COL[c].slice(i, i + 2), 16)).concat(255);
    for (let j = 0; j < 4; j++) if (im.px[o + j] !== want[j]) bad++;
  }
  ok(bad === 0, st + ' ' + size + ' PNG 가 도트 그림과 같음');
}));

// 기다림 글자(- \ | /)를 캐릭터 안에 그린다: 생각 중과 스킬 의상은 가운데 화면, 검색 중은 입 자리(가운데 화면)
const F4 = ['-', '\\', '|', '/'];
const rects = (svg) => (svg.match(/<rect x="(\d+)" y="(\d+)"/g) || []).map((m) => m.match(/\d+/g).map(Number));
['think', 'guide', 'quiz', 'sum', 'search'].forEach((st) => {
  ok(S.SPIN[st] === 'screen', st + ': 화면에 글자');
  const hole = S.svgInner(st, '0', true);
  ok(rects(hole).every(([x, y]) => !(x >= 6 && x <= 9 && y >= 6 && y <= 9)), st + ': 글자 자리의 스마일과 옛 글자는 비움');
  F4.forEach((f) => { const r = rects(S.glyphSvg(st, '0', f)); ok(r.length >= 7 && r.every(([x, y]) => x >= 6 && x <= 9 && y >= 6 && y <= 9), st + ': ' + f + ' 는 화면 안'); });
});
ok(new Set(F4.map((f) => S.glyphSvg('think', '0', f))).size === 4, '글자 4개는 서로 다른 모양');
for (let v = 0; v < 4; v++) ok(!/[HJabcde]/.test(S.grid('search', String(v)).join('')), '검색 중 ' + v + ': 돋보기 색 없음');
ok(new Set([0, 1, 2, 3].map((v) => S.grid('search', String(v)).slice(6, 10).join())).size >= 3, '검색 중: 입 모양이 바뀜');
ok(S.glyphSvg('idle', '0', '-') === '' && S.glyphSvg('think', '0', 'x') === '', '자리가 없는 상태나 모르는 글자는 그리지 않음');
console.log('sprite: ' + n + ' ok');
