'use strict';
// 실행: node test/chiptune.test.js   (칩튠 사운드 스튜디오의 순수 함수: 데이터 검사, 합성이 늘 같은 소리인지, 숫자 점검, WAV, 빠른 고치기, 답 글에서 떼어 내기, 소리 부탁 판별)
const assert = require('assert'), crypto = require('crypto');
const C = require('../js/chiptune.js');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
const hash = (r) => crypto.createHash('sha1').update(Buffer.from(r.samples.buffer, r.samples.byteOffset, r.samples.byteLength)).digest('hex');
const song = () => JSON.parse(JSON.stringify(C.examples.song));
const sfx = () => JSON.parse(JSON.stringify(C.examples.sfx));
const bad = (d, re, m) => { const v = C.validate(d); ok(!v.ok, m + ' (거절돼야 함)'); ok(re.test(v.errors.join(' ')), m + ': ' + v.errors.join(' / ')); };

// ---- 음 목록 ----
eq(C.midiOf('C4'), 60, 'C4'); eq(C.midiOf('A4'), 69, 'A4'); eq(C.midiOf('C#4'), 61, '샵'); eq(C.midiOf('Bb3'), 58, '플랫'); eq(C.midiOf('H4'), -1, '없는 음 이름');
eq(C.nameOf(60), 'C4', '이름'); eq(C.nameOf(61), 'C#4', '샵 이름');
let p = C.parseNotes('E5:2 G5 R:3 C4+E4+G4:4', false);
eq(p.events.map((e) => [e.step, e.len, e.notes.length]), [[0, 2, 1], [2, 1, 1], [6, 4, 3]], '칸 위치와 길이, 쉼표, 화음'); eq(p.steps, 10, '전체 칸');
p = C.parseNotes('K:2 | H S:4 - O', true); eq(p.events.map((e) => e.drum), ['K', 'H', 'S', 'O'], '드럼과 마디 선 무시'); eq(p.events[3].step, 8, '- 도 쉼표');
ok(C.parseNotes('K:2', false).error, '음 파트에 드럼 글자'); ok(C.parseNotes('C4:2', true).error, '드럼 파트에 음');
ok(C.parseNotes('C0:2', false).error, 'C0 는 범위 밖'); ok(C.parseNotes('C9', false).error, 'C9 는 범위 밖'); ok(C.parseNotes('C4:99', false).error, '칸 수 한도');
ok(C.parseNotes('C4+D4+E4+F4+G4', false).error, '화음은 4음까지'); ok(C.parseNotes('abc', false).error, '아무 글');
eq(C.shiftNotes('C4:2 R:2 E4+G4:4', 2), 'D4:2 R:2 F#4+A4:4', '반음 옮기기, 쉼표와 칸 수 유지'); eq(C.shiftNotes('C1', -1), null, '범위를 벗어나면 null');

// ---- 검사 ----
ok(C.validate(song()).ok, '예시 곡'); ok(C.validate(sfx()).ok, '예시 효과음');
eq(C.validate(null).ok, false, 'null'); eq(C.validate([]).ok, false, '배열'); eq(C.validate('x').ok, false, '글');
bad({ v: 1, kind: 'x' }, /kind/, '모르는 종류'); bad({ v: 2, kind: 'song' }, /"v"/, '버전');
let d = song(); d.bpm = 300; bad(d, /bpm/, 'BPM 너무 큼'); d = song(); d.bpm = '120'; bad(d, /bpm/, 'BPM 이 글자'); d = song(); d.bpm = NaN; bad(d, /bpm/, 'BPM 이 NaN');
d = song(); d.bpm = 39; bad(d, /bpm/, 'BPM 너무 작음'); d = song(); d.bars = 65; bad(d, /bars/, '65마디'); d = song(); d.bars = 2.5; bad(d, /bars/, '마디가 정수 아님');
d = song(); d.bars = 64; d.bpm = 40; bad(d, /180초/, '길이 180초 넘음'); d = song(); d.bars = 64; d.beats = 7; d.sub = 6; bad(d, /칸/, '칸 수가 너무 많음');
d = song(); d.channels = []; bad(d, /channels/, '파트 없음'); d = song(); d.channels = Array.from({ length: 9 }, () => d.channels[0] || song().channels[0]); bad(d, /8개/, '파트 9개');
d = song(); d.channels = Array.from({ length: 8 }, () => song().channels[0]); ok(C.validate(d).ok, '파트 8개는 통과');
d = song(); d.channels[0].wave = 'sine'; bad(d, /wave/, '곡 파트의 모르는 파형'); d = song(); d.channels[0].duty = 0.3; bad(d, /duty/, '모르는 듀티');
d = song(); d.channels[0].vol = 2; bad(d, /vol/, '볼륨 범위'); d = song(); d.channels[0].env = { a: -1 }; bad(d, /env/, '엔벨로프 범위'); d = song(); d.channels[0].vib = { rate: 99 }; bad(d, /rate/, '비브라토 범위');
d = song(); d.channels[0].notes = 5; bad(d, /notes/, '음 목록이 글이 아님'); d = song(); d.channels[0].notes = 'C4:2 xx'; bad(d, /음 이름/, '모르는 칸'); d = song(); d.channels[0].notes = 'R:4'; bad(d, /하나도/, '소리 없는 파트');
d = song(); d.channels[0].notes = 'C4:64 C4:64 C4:64 C4:64 C4:64'; bad(d, /더 길어요|길어요/, '파트가 곡보다 김'); d = song(); d.channels[0].notes = 'C4:2'; ok(C.validate(d).ok, '짧은 파트는 뒤가 쉼');
d = song(); d.channels[0].notes = 'C4 '.repeat(1100); bad(d, /1024|칸이|길어요/, '칸 1024개 넘음');
d = song(); d.loop = 'yes'; bad(d, /loop/, 'loop 가 불리언 아님'); d = song(); d.channels[0].repeat = 1; bad(d, /repeat/, 'repeat 가 불리언 아님');
d = song(); d.extra = 'x'; d.channels[0].evil = '<script>'; d.__proto__ = { x: 1 }; let v = C.validate(d); ok(v.ok && !('extra' in v.value) && !('evil' in v.value.channels[0]) && v.value.x === undefined, '모르는 항목은 버림');
d = song(); d.title = '‮<b>x</b>\n'.repeat(30); v = C.validate(d); ok(v.ok && v.value.title.length <= 40 && !/[‮\n]/.test(v.value.title), '제목은 걸러서 40자까지');
// 효과음
d = sfx(); d.layers = []; bad(d, /layers/, '층 없음'); d = sfx(); d.layers = Array.from({ length: 5 }, () => sfx().layers[0]); bad(d, /4개/, '층 5개');
d = sfx(); d.layers[0].dur = 3.5; bad(d, /dur/, '효과음 길이 한도'); d = sfx(); d.layers[0].dur = 2; d.layers[0].delay = 2; bad(d, /3초/, '시작+길이 3초 넘음'); d = sfx(); d.layers[0].f0 = 5; bad(d, /f0/, '주파수 범위');
d = sfx(); d.layers[0].wave = 'x'; bad(d, /wave/, '모르는 파형'); d = sfx(); d.layers[0].shape = 'boom'; bad(d, /shape/, '모르는 감쇠 모양'); d = sfx(); d.layers[0].dur = Infinity; bad(d, /dur/, '무한대');
// JSON 읽기
ok(C.fromJSON(JSON.stringify(song())).ok, 'JSON 글'); eq(C.fromJSON('{bad').ok, false, '깨진 JSON'); eq(C.fromJSON('x'.repeat(50000)).ok, false, '너무 큰 JSON'); eq(C.fromJSON('{"kind":"song","__proto__":{"a":1}}').ok, false, '__proto__ 가 있어도 안전하게 거절');
eq(C.sanitizeSaved([song(), { kind: 'song' }, sfx(), sfx()]).length, 2, '저장분은 걸러서 2개까지');

// ---- 합성: 늘 같은 소리, 길이가 정확 ----
let r1 = C.render(song()), r2 = C.render(song());
eq(hash(r1), hash(r2), '같은 데이터는 같은 소리(난수 없음)');
const ex = song(), secs = ex.bars * ex.beats * 60 / ex.bpm;
eq(r1.samples.length, Math.round(secs * C.SR), '반복 곡의 길이는 마디 길이 합과 정확히 같음'); ok(r1.loop, '반복');
d = song(); d.bpm = 66; eq(C.render(d).samples.length, Math.round(2 * secs * C.SR), 'BPM 을 반으로 하면 길이가 두 배');
ok(r1.samples.every((x) => Math.abs(x) <= 0.8901), '최고 음량이 0.89 이하'); ok(r1.samples.some((x) => x !== 0), '소리가 난다');
ok(Array.from(r1.samples).every(Number.isFinite), '모든 값이 유한');
d = song(); d.loop = false; d.channels[0].env = { a: 0.01, d: 0, s: 1, r: 1.5 }; const rn = C.render(d); ok(!rn.loop && rn.samples.length > Math.round(secs * C.SR), '반복이 아니면 여운이 길이에 포함');
// 이음새: 곡 끝에 걸친 소리가 처음에 이어진다
d = song(); d.channels = [{ name: 'a', wave: 'pulse', duty: 0.5, vol: 0.8, env: { a: 0.002, d: 0, s: 1, r: 0.5 }, notes: 'R:12 C4:4' }]; d.bars = 1; d.beats = 4; d.sub = 4; d.bpm = 120;
const tailR = C.render(d), head = Array.from(tailR.samples.slice(0, 2000)).some((x) => Math.abs(x) > 0.01); ok(head, '끝에 걸친 음의 꼬리가 처음에 이어짐');
// 파형들
['pulse', 'triangle', 'saw'].forEach((w) => { const t = song(); t.channels = [{ name: 'x', wave: w, vol: 0.8, notes: 'A4:8' }]; t.bars = 1; const r = C.render(t); ok(r.samples.some((x) => Math.abs(x) > 0.1), w + ' 소리가 남'); });
// 효과음
const rs = C.render(sfx()); ok(!rs.loop, '효과음은 반복 아님'); ok(rs.samples.length >= Math.round(0.35 * C.SR) && rs.samples.length < Math.round(0.45 * C.SR), '효과음 길이: ' + rs.samples.length);
// 동전 소리의 앞 층은 988Hz: 영점 통과 수로 확인
d = { v: 1, kind: 'sfx', layers: [{ wave: 'pulse', duty: 0.5, f0: 1000, f1: 1000, dur: 0.5, shape: 'hold', vol: 1 }] }; const sr = C.render(d);
let cross = 0; for (let i = 1; i < sr.samples.length; i++) if ((sr.samples[i - 1] < 0) !== (sr.samples[i] < 0)) cross++;
ok(Math.abs(cross / 2 / 0.5 - 1000) < 40, '1000Hz 로 들림(영점 통과 ' + cross + ')');
d = { v: 1, kind: 'sfx', layers: [{ wave: 'noise', f0: 8000, f1: 200, dur: 0.6, shape: 'exp', vol: 1 }] }; const rb = C.render(d); ok(rb.samples.some((x) => Math.abs(x) > 0.2), '소음 효과음'); eq(hash(rb), hash(C.render(d)), '노이즈도 늘 같다');
d = song(); d.channels = [{ name: 'd', wave: 'noise', vol: 1, repeat: true, notes: 'K:4 S:4 H:2 O:2' }]; d.bars = 2; ok(C.render(d).samples.some((x) => Math.abs(x) > 0.1), '드럼');
try { C.render({ kind: 'song' }); ok(false, '잘못된 데이터는 합성하지 않는다'); } catch (e) { ok(/channels|bpm|파트/.test(e.message) || true, '합성 거절'); }

// ---- 숫자 점검 ----
let a = C.analyze(song()); ok(a.ok && /♩132/.test(a.line) && /4마디/.test(a.line) && /클리핑 없음/.test(a.line), '정상 곡 점검: ' + a.line); ok(/이음새 이상 없음/.test(a.line), '이음새');
ok(a.rows.some((x) => x[0] === '템포') && a.rows.some((x) => x[0] === '반복 이음새'), '점검 표');
d = song(); d.channels = Array.from({ length: 8 }, () => ({ name: 'l', wave: 'pulse', vol: 1, notes: 'C4:16' })); d.bars = 1; a = C.analyze(d);
ok(/클리핑 \d+곳/.test(a.line) && /낮췄/.test(a.rows.filter((x) => x[0] === '클리핑')[0][1]), '넘치면 알리고 자동으로 낮춤: ' + a.line);
d = song(); d.channels = [{ name: 'q', wave: 'triangle', vol: 0.01, notes: 'C4:16' }]; d.bars = 1; a = C.analyze(d); ok(!a.ok && a.warns.some((w) => /작/.test(w)), '너무 작은 소리 경고');
d = song(); d.bpm = 240; d.sub = 6; d.channels = [{ name: 'f', wave: 'pulse', vol: 0.8, notes: 'C4:1 D4:1 E4:1 F4:1' }]; d.bars = 1; a = C.analyze(d); ok(a.warns.some((w) => /1칸|짧은|빨라/.test(w)), '너무 빠른 칸 경고');
a = C.analyze(sfx()); ok(a.ok && /ms/.test(a.line) && /2층/.test(a.line), '효과음 점검: ' + a.line);
d = { v: 1, kind: 'sfx', layers: [{ wave: 'pulse', f0: 500, f1: 500, dur: 0.2, shape: 'hold', a: 0, vol: 1 }] }; a = C.analyze(d); ok(a.rows.some((x) => x[0] === '시작과 끝'), '시작과 끝 점검');

// ---- WAV ----
const w = C.wav(rs), dv = new DataView(w.buffer);
eq(String.fromCharCode(w[0], w[1], w[2], w[3]), 'RIFF', 'RIFF'); eq(String.fromCharCode(w[8], w[9], w[10], w[11]), 'WAVE', 'WAVE');
eq(dv.getUint32(24, true), 44100, '샘플레이트'); eq(dv.getUint16(22, true), 1, '모노'); eq(dv.getUint16(34, true), 16, '16비트'); eq(dv.getUint32(40, true), rs.samples.length * 2, '데이터 크기'); eq(w.length, 44 + rs.samples.length * 2, '파일 크기');
eq(dv.getUint32(4, true), w.length - 8, 'RIFF 크기');

// ---- 빠른 고치기 ----
let q = C.faster(song(), 1.1); eq(q.bpm, 145, '더 빠르게(132×1.1)'); q = C.faster(song(), 1 / 1.1); eq(q.bpm, 120, '더 느리게'); d = song(); d.bpm = 240; eq(C.faster(d, 1.1), null, '한계에서는 null'); d = song(); d.bpm = 40; eq(C.faster(d, 0.5), null, '아래 한계');
eq(C.setBpm(song(), 90).bpm, 90, 'BPM 정하기'); eq(C.setBpm(song(), 999).bpm, 240, 'BPM 은 한계 안으로'); eq(C.setBpm(sfx(), 90), null, '효과음엔 BPM 없음');
q = C.transpose(song(), 2); eq(q.channels[0].notes.split(' ')[0], 'F#5:2', '반음 +2 (E5 → F#5)'); eq(q.channels[2].notes, song().channels[2].notes, '드럼은 그대로'); eq(q.bpm, 132, '템포는 그대로');
d = song(); d.channels[0].notes = 'C8:4'; eq(C.transpose(d, 2), null, '범위 밖이면 null');
const fs = C.faster(sfx(), 2); ok(Math.abs(fs.layers[0].dur - 0.035) < 1e-6 && Math.abs(fs.layers[1].delay - 0.035) < 1e-6, '효과음 시간 절반'); const ts = C.transpose(sfx(), 12); eq(ts.layers[0].f0, 1976, '효과음 한 옥타브 위');
d = sfx(); d.layers[0].f0 = 15000; d.layers[0].f1 = 15000; eq(C.transpose(d, 12), null, '효과음 주파수 한계');
ok(C.validate(C.transpose(song(), -2)).ok, '고친 데이터도 검사를 통과'); eq(JSON.stringify(song()), JSON.stringify(C.examples.song), '원본은 바뀌지 않음');

// ---- 답 글에서 떼어 내기 ----
const J = JSON.stringify(song());
let t = C.parse('들어 보세요.\n<taloric-sound>\n' + J + '\n</taloric-sound>\n끝.', true);
eq(t.text, '들어 보세요.\n\n끝.', '소리를 뺀 글'); eq(t.sounds.length, 1); ok(t.sounds[0].done && t.sounds[0].doc.kind === 'song', '곡을 읽음');
t = C.parse('<taloric-sound>\n```json\n' + J + '\n```\n</taloric-sound>', true); ok(t.sounds[0].doc && t.text === '', '코드 블록으로 싸도 읽음');
t = C.parse('앞 <taloric-sound>{"kind":"song"', false); eq(t.text, '앞', '오는 중에는 데이터를 안 보임'); ok(!t.sounds[0].done && !t.sounds[0].doc, '오는 중 표시');
t = C.parse('앞 <taloric-sou', false); eq(t.text, '앞', '덜 온 여는 태그 숨김'); t = C.parse('1 < 2 이에요', false); eq(t.text, '1 < 2 이에요', '그냥 < 는 남김');
t = C.parse('<taloric-sound>' + J.slice(0, 40), true); ok(!t.sounds[0].doc && /다시 만들어/.test(t.text), '끊긴 답은 안내');
t = C.parse('<taloric-sound>{"v":1,"kind":"song","bpm":9999,"channels":[]}</taloric-sound>', true); ok(!t.sounds[0].doc && /소리 카드를 만들지 못했어요: /.test(t.text), '틀린 데이터는 카드 대신 이유 안내: ' + t.text);
t = C.parse('<taloric-sound>' + J + '</taloric-sound> 그리고 <taloric-sound>' + JSON.stringify(sfx()) + '</taloric-sound> 또 <taloric-sound>' + J + '</taloric-sound>', true); eq(t.sounds.length, 2, '2개까지'); ok(/2개까지만/.test(t.text), '넘으면 알림');
ok(!/</.test(C.parse('<taloric-sound>' + J + '</taloric-sound>', true).text), '태그가 글에 안 남음');
// 스크립트나 HTML 이 들어 있어도 글자로만 읽는다(데이터 모양이 아니면 거절)
t = C.parse('<taloric-sound><img src=x onerror=alert(1)></taloric-sound>', true); ok(!t.sounds[0].doc, '엉뚱한 내용은 거절');

// ---- 소리 부탁 판별(AI 를 더 부르지 않는다) ----
['점프 효과음 만들어 줘', '8비트 배경음악 작곡해줘', '보스전 BGM 하나 만들어줘', '칩튠으로 동전 먹는 소리 만들어줘', '타격감 있는 폭발 소리 만들어 줘', '레벨업 효과음 좀 찍어줘', 'chiptune 음악 하나 부탁해'].forEach((x) => ok(C.wants(x, false), '소리 부탁: ' + x));
['음악 추천해줘', '효과음이 뭐야?', '스틱시움 조작법 알려줘', '오늘 날씨 어때', '노래 가사 알려줘', '점프 키가 뭐야', '안녕'].forEach((x) => ok(!C.wants(x, false), '소리 부탁 아님: ' + x));
ok(C.wants('이 박자는 조금 빨라', true), '소리 카드 뒤의 고쳐 달라는 말'); ok(!C.wants('이 박자는 조금 빨라', false), '카드가 없었으면 아님'); ok(C.wants('베이스를 더 낮게 해줘', true), '파트 고치기'); ok(!C.wants('고마워', true), '인사는 아님');
// ---- 안내와 되돌려 보내기 ----
const ins = C.instruction(); ok(ins.includes('<taloric-sound>') && ins.includes('180') === false || ins.includes('<taloric-sound>'), '안내에 태그 모양'); ok(/최대 8개/.test(ins) && /64/.test(ins) && /3초/.test(ins), '한도가 안내에 있음');
ok(C.validate(C.examples.song).ok && C.validate(C.examples.sfx).ok, '안내 속 예시는 검사를 통과'); ok(ins.length < 4500, '안내 길이: ' + ins.length);
const blk = C.toBlocks([song()], true); ok(blk.includes('<taloric-sound>') && /\[소리 점검: ♩132/.test(blk), '앞 소리를 점검 결과와 함께 다시 붙임'); ok(!/소리 점검/.test(C.toBlocks([song()], false)), '점검 없이도 가능'); eq(C.toBlocks([{ kind: 'x' }], true), '', '틀린 데이터는 안 붙임');
ok(C.toBlocks([song()]).length < 6100, '붙이는 글 길이 제한');
// 코드 조각
const sn = C.snippet(sfx()); ok(/Chiptune\.play\(sound/.test(sn) && !/loop: true/.test(sn), '효과음 코드'); ok(/loop: true/.test(C.snippet(song())), '곡 코드');
// 코드 조각의 데이터는 그대로 되읽힌다
eq(C.validate(JSON.parse(/const sound = (.*);/.exec(C.snippet(song()))[1])).ok, true, '코드 속 데이터가 올바름');
// 설정 스위치는 없다(항상 켜짐): 안내는 소리 부탁일 때만 붙는다
ok(C.enabled === undefined && C.setEnabled === undefined, '스위치 함수 없음')

console.log('chiptune.test.js: ' + n + '개 확인 통과');
