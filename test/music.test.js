'use strict';
// 실행: node test/music.test.js   (바깥에 접속하지 않는다) 무료 배경 음악(js/music.js), 나무위키 열기와 위키백과 검색어(js/wikisearch.js), 곡 목록 읽기(tools/incompetech/list.mjs)
const assert = require('assert'), fs = require('fs'), path = require('path');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; }, eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
const M = require('../js/music.js'), W = require('../js/wikisearch.js');

// ── 말 알아보기 ──
ok(M.wanted('차분한 배경 음악 찾아 줘') && M.wanted('영상에 쓸 BGM 추천해줘') && M.wanted('저작권 없는 음악 알려줘') && M.wanted('royalty free music for a battle scene, find me some'), '음악 부탁');
ok(!M.wanted('Incompetech 라이선스가 뭐야') && !M.wanted('오늘 날씨 어때') && !M.wanted('음악 이론 알려줘'), '음악 목록과 상관없는 말은 평소 답으로');
ok(M.wanted('x'.repeat(10)) === false && M.wanted('') === false, '빈 말');
// 분위기·길이 읽기
let p = M.parse('차분하고 3분 이상인 배경 음악');
ok(p.words.indexOf('calm') >= 0 && p.min === 180 && p.max === 0, '차분 → calm, 3분 이상');
p = M.parse('짧은 전투 BGM 줘');
ok(p.words.indexOf('battle') >= 0 && p.max === 120, '짧은, 전투');

// ── 곡 고르기와 답 ──
const DATA = { tracks: [
  ['Quiet Lake', 'Ambient', 'Calming, Peaceful', 200, 'USUAN1100001'],
  ['Slow Dawn', 'Classical', 'Peaceful', 150, 'USUAN1100002'],
  ['Moonlit Walk', 'Ambient', 'Calming', 240, 'USUAN1100003'],
  ['Iron Charge', 'Cinematic', 'Driving, Intense', 130, 'USUAN1100004'],
  ['Boss Rush', 'Electronic', 'Action', 95, 'USUAN1100005'],
  ['Odd [Title] (x)', 'Jazz', 'Quirky', 100, 'bad id!'],
  ['', 'x', 'y', 1, 'USUAN1100006'], 'junk', null,
  ['Too Long', 'Ambient', 'Calming', 99999, 'USUAN1100007']
] };
const tracks = M.clean(DATA);
eq(tracks.length, 7, '이상한 줄은 버린다');
ok(!tracks.some((t) => /[\[\]()]/.test(t.t)) && tracks.find((t) => t.t === 'Odd Title x').i === '', '제목 속 괄호는 빼고, 모양이 틀린 ISRC 는 비운다');
ok(tracks.find((t) => t.t === 'Too Long').s === 0, '1시간 넘는 길이는 모르는 값');
const a = M.build(tracks, '차분한 배경 음악 찾아 줘');
ok(/^곡 3개를 골랐어요\./.test(a), '문장 한 줄');
ok((a.match(/^\d\. \[/gm) || []).length === 3, '곡 3개');
ok(/Quiet Lake|Moonlit Walk|Slow Dawn/.test(a) && !/Iron Charge|Boss Rush/.test(a), '차분한 곡만');
ok(/https:\/\/incompetech\.com\/music\/royalty-free\/index\.html\?isrc=USUAN1100\d{3}&Search=Search/.test(a), '곡 페이지 링크');
ok(/```\n[^\n]+ Kevin MacLeod \(incompetech\.com\)\nLicensed under Creative Commons: By Attribution 4\.0\nhttps:\/\/creativecommons\.org\/licenses\/by\/4\.0\//.test(a), '출처 세 줄');
const attrLines = a.split('Kevin MacLeod (incompetech.com)').length - 1;
eq(attrLines, 3, '곡마다 출처 글이 같이 나온다');
eq(M.build(tracks, '차분한 배경 음악 찾아 줘'), a, '같은 질문은 같은 답');
const b = M.build(tracks, '3분 이상인 차분한 배경 음악');
ok(!/Slow Dawn/.test(b) && /Quiet Lake/.test(b), '3분 이상: 150초 곡은 뺀다');
const c = M.build(tracks, '짧은 전투 BGM 추천해줘');
ok(/Boss Rush/.test(c) && !/Iron Charge/.test(c) && !/Quiet Lake/.test(c), '짧은 전투: 2분 이하 맞는 곡만');
eq(M.build(tracks, '우주 느낌 배경 음악 찾아 줘'), '', '맞는 곡이 없으면 지어내지 않고 빈 글(평소 답으로)');
ok(/^곡 \d개/.test(M.build(tracks, '배경 음악 추천해줘')), '분위기 말이 없으면 아무 곡이나');
// 목록이 비면 평소 답으로
globalThis.fetch = async () => ({ ok: true, json: async () => ({ tracks: [] }) });
M.direct('차분한 배경 음악 찾아 줘').then((r) => { eq(r, '', '빈 목록이면 빈 글'); });

// ── 나무위키 열기와 위키백과 검색어 ──
ok(W.namuWanted('나무위키에서 마인크래프트 찾아줘') && W.namuWanted('마인크래프트 나무위키 열어줘') && !W.namuWanted('나무위키가 뭐야') && !W.namuWanted('오늘 날씨'), '나무위키 부탁');
ok(!W.namuWanted('위키백과와 나무위키에서 서울 찾아줘'), '위키백과를 같이 말하면 위키백과로');
eq(W.namuLead('나무위키에서 마인크래프트 찾아줘'), '[나무위키에서 「마인크래프트」 열기](https://namu.wiki/Search?q=%EB%A7%88%EC%9D%B8%ED%81%AC%EB%9E%98%ED%94%84%ED%8A%B8)', '링크 한 줄');
ok(!/[()]/.test(W.namuLead('나무위키에서 C++ (언어) 열어줘').split('](')[1].slice(0, -1)), '주소 속 괄호는 인코딩');
eq(W.namuLead('나무위키 열어줘'), '[나무위키 열기](https://namu.wiki/)', '검색어가 없으면 첫 화면');
ok(W.wanted('위키백과에서 이순신 찾아 줘') && W.wanted('wikipedia에서 Seoul search') && !W.wanted('위키백과가 뭐야') && !W.wanted('이순신 알려줘'), '위키백과 부탁은 위키백과를 말했을 때만');
eq([W.term('위키백과에서 이순신 찾아 줘'), W.term('양자역학 위키백과에서 검색해줘'), W.term('이순신 위키백과에 대해 알려줘'), W.term('wikipedia에서 Seoul search')], ['이순신', '양자역학', '이순신', 'Seoul'], '찾을 말만 남긴다');
eq(W.term('위키백과에서 찾아줘'), '', '찾을 말이 없으면 빈 글');
// lookup: 가짜 서버. 못 찾거나 안 되면 null
{
  global.TaloricKnowledge = require('../js/knowledge.js');   // 화면에서는 window.TaloricKnowledge
  global.TALORIC_CONFIG = { knowledgeUrl: 'https://k.example' };
  const calls = [];
  const fake = (body) => async (u, o) => { calls.push([u, JSON.parse(o.body)]); return { ok: true, json: async () => body }; };
  const R = [{ title: '이순신', url: 'https://ko.wikipedia.org/wiki/%EC%9D%B4%EC%88%9C%EC%8B%A0', text: '이순신은 조선의 장군이다.', license: 'CC BY-SA 4.0' }, { title: '나쁜 주소', url: 'https://evil.example/x', text: 'x' }];
  global.fetch = fake({ status: 'ok', results: R });
  W.lookup('위키백과에서 이순신 찾아 줘').then((f) => {
    eq(calls[0], ['https://k.example/wiki', { q: '이순신' }], '/wiki 에 찾을 말만 보낸다');
    ok(f && f.live && /<doc n="1" title="이순신"/.test(f.block) && /license="CC BY-SA 4\.0"/.test(f.block), '[자료] 글');
    eq(f.sources.map((s) => s.title + '|' + s.kind + '|' + s.license), ['이순신|wp|CC BY-SA 4.0'], '출처 칩은 위키백과 주소만(제목·링크·라이선스)');
    ok(f.results === null && f.memories === 0 && !f.failed, '평소 답 길이 쓰는 모양');
    global.fetch = fake({ status: 'none' });
    return W.lookup('위키백과에서 이순신 찾아 줘');
  }).then((f) => {
    ok(f === null, '못 찾으면 null(평소 서고 검색으로)');
    global.fetch = async () => { throw new Error('net'); };
    return W.lookup('위키백과에서 이순신 찾아 줘');
  }).then((f) => { ok(f === null, '서버가 안 되면 null'); return W.lookup('위키백과에서 찾아줘'); })
    .then((f) => { ok(f === null, '찾을 말이 없으면 부르지 않는다'); finish(); }).catch((e) => { console.error(e); process.exit(1); });
}

// ── 곡 목록 읽기 도구 ──
let finished = false;
async function finish() {
  if (finished) return; finished = true;
  const T = await import('../tools/incompetech/list.mjs');
  eq([T.seconds('3:20'), T.seconds('00:05:07'), T.seconds('1:02:03'), T.seconds(95), T.seconds('x'), T.seconds(99999)], [200, 307, 3723, 95, 0, 0], '길이 읽기');
  eq(T.trackFromObject({ Title: 'A', Instruments: 'Piano, Drums', Genre: '22', Feel: ['Happy', 'Fun'], Length: '2:05', ISRC: 'usuan1100001' }), ['A', 'Piano, Drums', 'Happy, Fun', 125, 'USUAN1100001'], '객체 한 개');
  ok(T.trackFromObject({ x: 1 }) === null, '제목 없으면 건너뜀');
  const many = Array.from({ length: 60 }, (_, i) => ({ title: 'T' + i, genre: 'g', length: 100 + i }));
  eq(T.findTracks({ a: { b: [{ foo: 1 }] }, data: { tracks: many } }).length, 60, '깊은 곳의 곡 배열 찾기');
  eq(T.findTracks({ tracks: many.slice(0, 10) }).length, 0, '50개 미만은 곡 목록으로 보지 않는다');
  eq(T.trackFromCells(['Quiet Lake', 'Ambient', 'Calming', '3:20', ''], 'https://incompetech.com/music/royalty-free/index.html?isrc=USUAN1100001'), ['Quiet Lake', 'Ambient', 'Calming', 200, 'USUAN1100001'], '화면 줄에서 읽기');
  const dd = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'incompetech.json'), 'utf8'));
  ok(Array.isArray(dd.tracks) && M.clean(dd).length === dd.tracks.length, '데이터 파일은 읽을 수 있는 모양(비어 있어도 된다)');
  console.log('music: ' + n + ' 통과');
}
