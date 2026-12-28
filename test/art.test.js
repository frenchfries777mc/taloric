'use strict';
// 실행: node test/art.test.js   (게임 그림 답변: 게임 정하기, 이름 찾는 규칙(조사, "기사단", 두 게임 겹침), 그림 표 점검)
const assert = require('assert'), fs = require('fs'), path = require('path');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
globalThis.window = undefined;
const A = require('../js/art.js');

const IDX = { v: 1, g: {
  stickseum: [{ n: '기사', f: 'stickseum/characters/sword.webp' }, { n: '사무라이', f: 'stickseum/characters/samurai.webp' }, { n: '칸', f: 'stickseum/characters/khan.webp' }, { n: '빌헬름 텔', f: 'stickseum/characters/wilhelm.webp', a: ['빌헬름텔'] }],
  seumarena: [{ n: '사무라이', f: 'seumarena/characters/samurai.webp' }, { n: '네온', f: 'seumarena/characters/shade.webp' }],
  tumblecrown: [{ n: '기사', f: 'tumblecrown/classes/knight.webp' }, { n: '석궁병', f: 'tumblecrown/classes/crossbow.webp' }],
  beaconfall: [{ n: '가죽', f: 'beaconfall/items/gajuk.webp' }, { n: '가죽 각반', f: 'beaconfall/items/gajuk-gakban.webp' }, { n: '시작섬', f: 'beaconfall/scenes/sijak.webp', s: 1 }]
} };
const ev = (ids, extra) => ({ state: 'ok', items: ids.map((id) => Object.assign({ id, title: 't' }, extra || {})) });

// 게임 정하기
ok(JSON.stringify(A.gamesOf(ev(['wiki/stickseum/a', 'gamesrc/stickseum/b']))) === '["stickseum"]', '같은 게임 자료는 한 번');
ok(JSON.stringify(A.gamesOf(ev(['wiki/stickseum/a', 'gamesrc/seumarena/b']))) === '["stickseum","seumarena"]', '두 게임');
ok(A.gamesOf({ state: 'ok', items: [{ url: 'https://frenchfries777.com/games/tumblecrown/', title: 'x' }] })[0] === 'tumblecrown', '주소에서도 읽음');
ok(A.gamesOf(ev(['wp/기사', 'site/abc'])).length === 0, '게임 자료가 아니면 없음');
ok(A.gamesOf(ev(['wiki/stickseum/a'], { sent: false })).length === 0, 'AI 에게 전달 안 된 자료는 안 셈');
ok(A.gamesOf(ev(['wiki/hacker/a']), { stickseum: 1 }).length === 0 && A.gamesOf(null).length === 0 && A.gamesOf({}).length === 0, '표에 없는 게임, 이상한 값');

// 이름 표: 두 게임에 같은 이름이 있으면 뺀다
const t1 = A.termsFor(IDX, ['stickseum']);
ok(t1.some((k) => k.t === '기사') && t1[0].t.length >= t1[t1.length - 1].t.length, '한 게임이면 기사도 씀, 긴 이름이 먼저');
const t2 = A.termsFor(IDX, ['stickseum', 'seumarena']);
ok(!t2.some((k) => k.t === '사무라이') && t2.some((k) => k.t === '기사') && t2.some((k) => k.t === '네온'), '두 게임에 다 있는 사무라이는 뺌');
const t3 = A.termsFor(IDX, ['stickseum', 'tumblecrown']);
ok(!t3.some((k) => k.t === '기사') && t3.some((k) => k.t === '사무라이'), '스틱세움·텀블크라운: 기사는 뺌');

// 찾기 규칙
const P = (texts, terms, max) => A.plan(Array.isArray(texts) ? texts : [texts], terms || t1, max);
let h = P('기사는 빠르고 기사단은 느려요. 사무라이의 공격은 강해요.');
ok(h.length === 2 && h[0].e.f.endsWith('sword.webp') && h[0].at === 0 && h[1].e.f.endsWith('samurai.webp'), '기사(조사 는)와 사무라이(의)만, 기사단은 안 붙음: ' + JSON.stringify(h.map((x) => x.at)));
ok(P('기사단과 대기사와 기사들').length === 0, '앞뒤가 한글이면 안 붙음(기사단, 대기사, 기사들)');
ok(P('이 기사를 고르세요').length === 1 && P('기사에게는 좋아요').length === 1 && P('기사입니다').length === 1, '조사: 를, 에게+는, 입니다');
ok(P('기사가 강해요 기사가 또').length === 1, '같은 이름은 첫 번째만');
ok(P('Knight기사').length === 0 && P('2기사').length === 0, '앞이 영문·숫자면 안 붙음');
ok(P('기사, 기사. (기사)').length === 1, '문장부호 옆은 붙음');
ok(P('칸의 독침이 강해요').length === 1 && P('빈 칸에 넣어요').length === 0 && P('빈칸이 있어요').length === 0 && P('칸이 강해요')[0].g === 'stickseum', '한 글자 이름: 칸의, 칸이는 붙고 칸에, 빈칸은 안 붙음');
ok(P('빌헬름 텔은 석궁을 써요').length === 1 && P('빌헬름텔은 석궁을 써요').length === 1, '별칭도 붙음');
// 긴 이름 우선: 가죽 각반 안의 가죽은 따로 붙지 않음
const tb = A.termsFor(IDX, ['beaconfall']);
h = P('가죽 각반을 만들려면 가죽이 필요해요', tb);
ok(h.length === 2 && h[0].len === 5 && h[1].len === 2 && h[1].at > h[0].at, '가죽 각반이 먼저, 따로 나온 가죽도 붙음: ' + JSON.stringify(h.map((x) => [x.at, x.len])));
h = P('가죽 각반만 있어요', tb);
ok(h.length === 1 && h[0].len === 5, '가죽 각반만 있으면 하나');
// 글 조각이 여러 개: 문서 순서, 최대 개수
h = P(['첫 줄 사무라이는', '둘째 줄 기사가', '셋째 줄 칸이'], t1, 2);
ok(h.length === 2 && h[0].i === 0 && h[1].i === 1, '문서 순서로 최대 2개');
const many = A.termsFor({ g: { x: Array.from({ length: 9 }, (_, i) => ({ n: '이름' + '가나다라마바사아자'[i] + '타', f: 'x/y/a' + i + '.webp' })) } }, ['x']);
ok(P(many.map((k) => k.t + '는').join(' '), many).length === A.MAX && A.MAX === 6, '한 답에 최대 6개');
ok(P('').length === 0 && P('그림이 없는 글이에요').length === 0, '없으면 빈 목록');

// 중심 대상 고르기
const F = (t, terms) => A.focus(Array.isArray(t) ? t : [t], terms || t1);
let f = F(['스틱세움의 칸은 독침을 써요.', '칸의 독침은 빠르고 기사는 느려요. 칸이 강해요.']);
ok(f && f.e.f.endsWith('khan.webp') && f.n === 3 && f.i === 0, '가장 많이 나온 칸이 중심: ' + JSON.stringify(f));
ok(F('사무라이는 칼을 써요.') && F('사무라이는 칼을 써요.').e.f.endsWith('samurai.webp'), '첫 글 조각에 한 번만 나와도 중심');
ok(F(['사무라이 이야기예요.', '자세한 내용은 아래에 있어요. 기사단은 따로예요. 사무라이는 칼을 써요.']).n === 2, '여러 번 나오면 중심(기사단은 안 셈)');
ok(F(['설명이에요.', '그 아래 문단에서 사무라이는 칼을 써요.']) === null, '한 번뿐인데 첫 글 조각 밖이면 없음');
ok(F('칸, 기사, 사무라이, 빌헬름 텔은 모두 캐릭터예요.') === null, '서로 다른 대상이 4개 이상(목록·비교)이면 없음');
ok(F('칸과 기사와 사무라이를 비교해요.') === null && F('칸과 기사와 사무라이를 비교해요. 칸이 가장 강해요.').e.f.endsWith('khan.webp'), '비슷하게 나온 대상이 둘 이상이면 없음, 하나가 더 많이 나오면 그것');
ok(F('그림이 없는 글이에요.') === null && F('') === null, '없으면 null');
ok(F('가죽 각반을 만들려면 가죽 각반 재료와 가죽이 필요해요.', tb).e.f.endsWith('gajuk-gakban.webp'), '긴 이름이 차지한 자리의 가죽은 세지 않음');

// 그림 표 점검(저장소의 실제 파일)
const root = path.join(__dirname, '..', 'assets', 'art'), idx = JSON.parse(fs.readFileSync(path.join(root, 'index.json'), 'utf8'));
ok(idx.v === 1 && idx.g.seumarena && idx.g.stickseum && idx.g.tumblecrown && idx.g.beaconfall && idx.g.isleport && idx.g.boxtown, '표에 게임 6개');
let files = 0, bytes = 0; const names = {};
Object.keys(idx.g).forEach((g) => idx.g[g].forEach((e) => {
  ok(typeof e.n === 'string' && e.n.trim() === e.n && e.n.length >= 1 && e.n.length <= 30, '이름 모양: ' + e.n);
  ok(/^[a-z0-9]+\/[a-z]+\/[a-z0-9-]+\.webp$/.test(e.f) && e.f.split('/')[0] === g, '파일 이름 규칙(게임/종류/영문id.webp): ' + e.f);
  ok(fs.existsSync(path.join(root, e.f)), '파일이 있음: ' + e.f);
  const st = fs.statSync(path.join(root, e.f)); files++; bytes += st.size;
  ok(st.size < (e.s ? 80000 : 16000), '파일이 너무 큼: ' + e.f + ' ' + st.size);
  if (e.p) { ok(/^[a-z0-9]+\/[a-z]+\/[a-z0-9-]+\.webp$/.test(e.p) && e.p.split('/')[0] === g && fs.existsSync(path.join(root, e.p)), '사진 파일 규칙·있음: ' + e.p); const sp = fs.statSync(path.join(root, e.p)); files++; bytes += sp.size; ok(sp.size < 80000, '사진이 너무 큼: ' + e.p); }
  ok(!names[g + '/' + e.n] && !names[g + '/' + e.f], '같은 게임에 같은 이름·파일 없음: ' + e.n); names[g + '/' + e.n] = names[g + '/' + e.f] = 1;
  if (e.n.replace(/ /g, '').length < 2) ok(e.n === '칸' || e.n === '펠' || e.n === '봄', '한 글자 이름은 칸·펠·봄만: ' + e.n);
  (e.a || []).forEach((a) => ok(typeof a === 'string' && a.length >= 2, '별칭 모양'));
}));
ok(files >= 500 && bytes < 5 * 1024 * 1024, '그림 ' + files + '장, ' + Math.round(bytes / 1024) + 'KB: 저장소가 부풀지 않게 5MB 아래');
ok(idx.g.seumarena.length === 22 && idx.g.stickseum.length === 41 && idx.g.tumblecrown.length === 20, '캐릭터·직업 수(로고 한 장 포함)');
ok(idx.g.stickseum.some((e) => e.f === 'stickseum/characters/khan.webp' && e.n === '칸') && idx.g.seumarena.some((e) => e.f === 'seumarena/characters/samurai.webp'), '필요 목록의 id 로 맞춤');
ok(idx.g.boxtown.length === 9 && idx.g.boxtown.every((e) => e.s && /^boxtown\/scenes\//.test(e.f)), '박스타운 장소 9장(장면)');
const bfs = idx.g.beaconfall.filter((e) => e.s && /photos\//.test(e.f + (e.p || '')));
ok(bfs.length === 15 && idx.g.beaconfall.filter((e) => e.p).length === 10, '비콘폴 사진 15장: 섬·딥 보이드 10장은 지도 옆, 계절 4와 하늘 요새는 단독');
const tbb = A.termsFor(idx, ['beaconfall']), FB = (t) => A.focus([t], tbb);
ok(FB('하늘 요새는 하늘 수호자가 지키는 곳이에요.').e.f === 'beaconfall/photos/sky-fortress.webp', '하늘 요새 사진');
ok(FB('겨울에는 눈이 내려요. 겨울 동안 작물이 안 자라요.').e.f === 'beaconfall/photos/season-winter.webp', '겨울 사진');
ok(FB('봄철에는 꽃이 펴요.').e.f === 'beaconfall/photos/season-spring.webp', '봄철 별칭 사진');
ok(FB('봄에 씨앗을 심어요.').e.f === 'beaconfall/photos/season-spring.webp' && FB('봄이 오면 꽃이 펴요.').e.f.endsWith('season-spring.webp') && FB('봄에는 비가 와요.').e.f.endsWith('season-spring.webp'), '봄은 w 표시가 있어서 "봄에", "봄이", "봄에는"도 잡음');
ok(FB('봄바람이 불어요.') === null, '붙은 한글이 있으면("봄바람") 안 잡음');
ok(A.focus(['빈 칸에 넣어요.'], A.termsFor(IDX, ['stickseum'])) === null, 'w 표시가 없는 한 글자 이름(칸)은 그대로 "칸에"를 안 잡음');
ok(FB('봄, 여름, 가을, 겨울이 있어요.') === null, '계절 4개 나열은 그림 없음');
ok(FB('시작섬에서 출발해요. 시작섬은 평화로워요.').e.p === 'beaconfall/photos/sijagseom.webp', '섬은 지도와 사진을 함께');
const tbx = A.termsFor(idx, ['boxtown']);
ok(A.focus(['서쪽 농장에서 밀을 길러요. 농장은 마을 서쪽에 있어요.'], tbx).e.f === 'boxtown/scenes/farm.webp', '박스타운: 농장 별칭도 중심 대상');
ok(A.focus(['중심가와 항구 마을과 교도소와 투기장을 돌아요.'], tbx) === null, '박스타운: 장소 4개 이상 나열이면 그림 없음');
ok(!fs.readdirSync(root).some((f) => /[^a-z.-]/.test(f)), 'assets/art 아래 폴더·표 파일은 영문 소문자');

// ---- 자료 일치(필수), 질문이 말한 대상, 세상 그림, 게임별 표 ----
{
  const item = (id, extra) => Object.assign({ id, title: '자료', heading: '', snippet: '', sent: true }, extra || {});
  const W = A.termsFor(idx, ['beaconfall']);
  const winterText = ['비콘폴의 겨울에는 여러 가지 변화를 볼 수 있습니다. 오로라가 보이고 고래가 떠오릅니다. 계절마다 나무 색이 달라지며, 봄에는 꽃나무, 가을에는 단풍, 겨울에는 눈 덮인 나무가 된다. 마을 지붕에도 겨울 눈, 가을 낙엽, 봄 꽃잎이 생긴다.'];
  const evW = { state: 'ok', items: [item('gamesrc/beaconfall/seasons', { snippet: '계절마다 나무 색이 달라져요.', said: ['겨울에는 눈 덮인 나무가 된다.'] })] };
  ok(A.focus(winterText, W) === null, '답만 보면 겨울·봄·가을·지붕 4개라 중심이 없음(옛 동작)');
  let c = A.choose(winterText, W, '비콘폴 겨울에는 어떻게 변해?', evW);
  ok(c && c.e.f === 'beaconfall/photos/season-winter.webp' && c.at === 5, '질문이 겨울 하나만 말하면 답이 여러 계절을 말해도 겨울 사진, 처음 나온 자리: ' + JSON.stringify(c && c.e.f));
  ok(A.choose(winterText, W, '비콘폴 계절은 어떻게 변해?', evW) === null, '질문이 대상을 말하지 않으면 답만으로는 중심 없음');
  ok(A.choose(winterText, W, '봄이랑 겨울 비교해 줘', evW) === null, '질문이 두 대상을 말하면 질문 규칙을 안 씀');
  // 자료 일치 필수
  ok(A.choose(winterText, W, '비콘폴 겨울에는 어떻게 변해?', { state: 'ok', items: [item('gamesrc/beaconfall/x', { snippet: '채집 도구 목록', said: ['돌도끼를 만들어요.'] })] }) === null, '읽은 자료가 겨울을 안 다루면 그림 없음');
  ok(A.choose(winterText, W, '비콘폴 겨울에는 어떻게 변해?', { state: 'ok', items: [item('wiki/stickseum/x', { snippet: '겨울 눈' })] }) === null, '다른 게임 자료에 이름이 있어도 안 됨');
  ok(A.choose(winterText, W, '비콘폴 겨울에는 어떻게 변해?', { state: 'ok', items: [item('gamesrc/beaconfall/s', { snippet: '겨울', sent: false })] }) === null, 'AI 에게 전달 안 된 자료는 안 셈');
  ok(A.choose(winterText, W, '비콘폴 겨울에는 어떻게 변해?', { state: 'ok', items: [item('gamesrc/beaconfall/s', { snippet: '겨울철에는 눈이 와요' })] }), '본문 조각에 별칭(겨울철)이 있으면 통과');
  ok(!A.choose(winterText, W, '비콘폴 겨울에는 어떻게 변해?', { state: 'ok', items: [item('gamesrc/beaconfall/s', { snippet: '한겨울밤의 꿈' })] }), '붙은 한글(한겨울밤)은 일치로 안 침');
  // 세상 그림
  const WIDX = { v: 2, g: { world: [{ n: '에펠탑', f: 'world/에펠탑', t: '에펠탑', u: 'a/a8/Tour_Eiffel_Wikimedia_Commons.jpg', c: '작가, CC BY-SA 4.0' }, { n: '파리', f: 'world/파리', t: '파리', u: 'b/b1/Paris.jpg', c: 'x, CC0' }] } };
  const evE = { state: 'ok', items: [item('wp/1', { url: 'https://ko.wikipedia.org/wiki/%EC%97%90%ED%8E%A0%ED%83%91', title: '에펠탑' })] };
  ok(JSON.stringify(A.wpTitles(evE)) === '["에펠탑"]' && A.wpTitles({ items: [item('x', { url: 'https://example.com/wiki/에펠탑' })] }).length === 0, '위키백과 글 제목은 한국어 위키백과 주소에서만');
  const tw = A.termsFor(WIDX, ['world']);
  c = A.choose(['에펠탑은 파리에 있는 철탑이에요. 높이는 330미터예요.'], tw, '에펠탑이 뭐야?', evE);
  ok(c && c.g === 'world' && c.e.t === '에펠탑', '위키백과 에펠탑 글을 읽고 에펠탑을 말하면 그림');
  ok(A.choose(['파리는 프랑스의 수도예요. 에펠탑이 유명해요.'], tw, '파리가 어떤 곳이야?', evE) === null, '읽은 글은 에펠탑인데 중심은 파리면 파리 그림은 안 나옴(글 제목이 다름)');
  ok(A.choose(['에펠탑은 철탑이에요.'], tw, '에펠탑이 뭐야?', { state: 'ok', items: [item('wp/2', { url: 'https://ko.wikipedia.org/wiki/%ED%8C%8C%EB%A6%AC' })] }) === null, '다른 글을 읽었으면 에펠탑 그림 없음');
  ok(A.worldSrc('a/a8/Tour_Eiffel_Wikimedia_Commons.jpg') === 'https://upload.wikimedia.org/wikipedia/commons/thumb/a/a8/Tour_Eiffel_Wikimedia_Commons.jpg/500px-Tour_Eiffel_Wikimedia_Commons.jpg', '작은 그림 주소 만들기');
  ok(A.worldSrc('a/a8/x.svg') === '' && A.worldSrc('../x.jpg') === '' && A.worldSrc('a/a8/x"onerror=1.jpg') === '' && A.worldSrc('https://evil/x.jpg') === '', '모양이 다르면 그림 주소 안 만듦');
  ok(/^[0-9a-f]{2}$/.test(A.shardOf('에펠탑')) && A.shardOf('에펠탑') === A.shardOf('에펠탑'), '칸 계산');
}
// 게임별 표 파일이 원본(index.json)과 같고, 한 게임 표에는 그 게임 그림만 있다
{
  const split = require('../tools/art/split.js').render();
  Object.keys(split).forEach((f) => {
    ok(fs.existsSync(path.join(root, f)) && fs.readFileSync(path.join(root, f), 'utf8') === split[f], f + ' 이 원본과 같음(node tools/art/split.js)');
    const j = JSON.parse(split[f]); ok(j.e.every((e) => e.f.split('/')[0] === j.g), f + ': 다른 게임 그림이 섞이지 않음');
  });
}
// 세상 그림 표(있으면): 모든 대상이 글 제목·출처·허용된 라이선스를 가짐
{
  const wd = path.join(root, 'world'), seen = {};
  if (fs.existsSync(wd)) fs.readdirSync(wd).filter((f) => /\.json$/.test(f)).forEach((f) => {
    const j = JSON.parse(fs.readFileSync(path.join(wd, f), 'utf8'));
    ok(j.v === 1 && Array.isArray(j.e), f + ' 모양');
    j.e.forEach((e) => {
      ok(A.shardOf(e.t) + '.json' === f, '칸이 맞음: ' + e.t);
      ok(typeof e.t === 'string' && e.t && typeof e.n === 'string' && e.n && A.worldSrc(e.u), '제목·이름·그림 주소: ' + e.t);
      const lic = String(e.c).split(', ').pop();   // 크레딧은 "작가, 라이선스": 라이선스 쪽만 본다(작가 이름에 ND 가 들어 있을 수 있음)
      ok(typeof e.c === 'string' && /^(CC BY(-SA)? [0-9.]+( [A-Za-z-]{2,8})?|CC0|공개 도메인)$/.test(lic) && !/(^|[ -])N[CD]([ -]|$)/.test(lic), '출처·라이선스(NC·ND 제외): ' + e.t + ' / ' + e.c);
      ok(!seen[e.t], '같은 글 제목이 두 번 없음: ' + e.t); seen[e.t] = 1;
    });
  });
}

// 본문 사진 표(있으면): 글 안에 실린 사진. 글 하나에 여러 장, 같은 허용 라이선스 규칙
{
  const wb = path.join(root, 'wbody'), seen = {};
  if (fs.existsSync(wb)) fs.readdirSync(wb).filter((f) => /\.json$/.test(f)).forEach((f) => {
    const j = JSON.parse(fs.readFileSync(path.join(wb, f), 'utf8'));
    ok(j.v === 1 && Array.isArray(j.e) && Array.isArray(j.s), f + ' 본문 사진 칸 모양');
    j.e.forEach((e) => {
      ok(A.shardOf(e.t) + '.json' === f, '본문 사진 칸이 맞음: ' + e.t);
      ok(typeof e.t === 'string' && e.t && typeof e.n === 'string' && e.n.length >= 2 && A.worldSrc(e.u), '본문 사진 제목·이름·주소: ' + e.t);
      const lic = String(e.c).split(', ').pop();
      ok(/^(CC BY(-SA)? [0-9.]+( [A-Za-z-]{2,8})?|CC0|공개 도메인)$/.test(lic) && !/(^|[ -])N[CD]([ -]|$)/.test(lic), '본문 사진 라이선스(NC·ND 제외): ' + e.t + ' / ' + e.c);
      ok(!seen[e.t + '|' + e.u], '같은 글에 같은 사진이 두 번 없음: ' + e.t); seen[e.t + '|' + e.u] = 1;
    });
  });
  // 화면 쪽: 본문 사진은 읽은 글이 같을 때만, 사진 속 대상 이름이 답에 중심일 때만 붙는다
  const BIDX = { v: 2, g: { world: [{ n: '에베레스트 산', f: 'wbody/네팔/a/a1/E.jpg', t: '네팔', u: 'a/a1/E.jpg', c: 'x, CC BY 4.0' }, { n: '보드나트', f: 'wbody/네팔/b/b2/B.jpg', t: '네팔', u: 'b/b2/B.jpg', c: 'y, CC0' }, { n: '에베레스트 산', f: 'wbody/인도/c/c3/E2.jpg', t: '인도', u: 'c/c3/E2.jpg', c: 'z, CC0' }] } };
  const tb = A.termsFor(BIDX, ['world']);
  const evN = { items: [{ title: '네팔', url: 'https://ko.wikipedia.org/wiki/%EB%84%A4%ED%8C%94', sent: true }] };
  const hb = A.choose(['네팔에서 가장 높은 곳은 에베레스트 산이에요.'], tb, '네팔 최고봉', evN);
  ok(hb && hb.e.u === 'a/a1/E.jpg', '네팔 글을 읽고 에베레스트 산을 말하면 네팔 글에 실린 사진');
  ok(A.choose(['네팔의 수도는 카트만두예요.'], tb, '네팔 수도', evN) === null, '답이 사진 속 대상을 말하지 않으면 안 붙음');
  ok(A.choose(['에베레스트 산은 높아요.'], tb, '에베레스트 산', { items: [{ title: '히말라야', url: 'https://ko.wikipedia.org/wiki/%ED%9E%88%EB%A7%90%EB%9D%BC%EC%95%BC' }] }) === null, '그 사진이 실린 글을 읽지 않았으면 안 붙음');
}

// 로고: 게임 로고와 도구·교육 프로그램 로고도 다른 그림과 같은 규칙(자료 일치, 중심 대상)으로 붙는다
{
  const LG = JSON.parse(fs.readFileSync(path.join(root, 'index.json'), 'utf8')).g;
  ['beaconfall', 'seumarena', 'stickseum', 'tumblecrown', 'isleport', 'crownenvoy', 'dummyparty', 'gatecrash', 'vowkeep'].forEach((g) => ok((LG[g] || []).some((e) => e.f === g + '/logo/logo.webp'), g + ' 로고 항목'));
  ok((LG.programs || []).length === 16 && LG.programs.every((e) => /^programs\/logo\/[a-z-]+\.webp$/.test(e.f)), '프로그램 로고 16개');
  ok(A.gamesOf(ev(['facts/programs/fry-docs']))[0] === 'programs', '프로그램 소개 자료는 programs 표');
  const T = A.termsFor({ g: LG }, ['crownenvoy']);
  const e1 = { state: 'ok', items: [{ id: 'gamesrc/crownenvoy/guide', title: '크라운 엔보이 공략', snippet: '크라운 엔보이는 왕관을 지키는 게임이에요.' }] };
  const h = A.choose(['크라운 엔보이는 왕관을 지키는 게임이에요.'], T, '크라운 엔보이가 뭐야?', e1);
  ok(h && h.e.f === 'crownenvoy/logo/logo.webp', '게임을 설명하는 답에 로고');
  ok(A.choose(['보우킵은 다른 게임이에요.'], T, '크라운 엔보이가 뭐야?', e1) === null, '답이 그 게임을 안 말하면 없음');
  ok(A.choose(['크라운 엔보이는 왕관을 지키는 게임이에요.'], T, '크라운 엔보이가 뭐야?', { state: 'ok', items: [{ id: 'gamesrc/vowkeep/x', title: '보우킵 역할' }] }) === null, '다른 게임 자료만 읽었으면 없음');
  const BT = A.termsFor({ g: LG }, ['beaconfall']);
  ok(A.choose(['비콘폴에서 가죽 각반을 만들어요. 가죽 각반은 튼튼해요.'], BT, '비콘폴 가죽 각반 뭐야?', { state: 'ok', items: [{ id: 'gamesrc/beaconfall/x', title: '비콘폴 가죽 각반' }] }).e.f === 'beaconfall/items/gajug-gagban.webp', '로고가 아닌 대상을 말하면 그쪽이 우선(로고는 뒤)');
  ok(A.choose(['비콘폴은 생존 게임이에요. 비콘폴에는 섬이 많아요.'], BT, '비콘폴이 뭐야?', { state: 'ok', items: [{ id: 'gamesrc/beaconfall/x', title: '비콘폴 소개' }] }).e.l === 1, '게임 이름만 말하면 로고');
  const PT = A.termsFor({ g: LG }, ['programs']);
  const e2 = { state: 'ok', items: [{ id: 'facts/programs/fry-docs', title: '자료: Fry Docs', snippet: 'Fry Docs는 문서 도구예요.' }] };
  const h2 = A.choose(['Fry Docs는 글 문서를 쓰는 도구예요.'], PT, 'Fry Docs가 뭐야?', e2);
  ok(h2 && h2.e.f === 'programs/logo/fry-docs.webp' && h2.g === 'programs', '도구 설명에 로고');
  ok(A.choose(['Fry Sheet는 스프레드시트예요.'], PT, 'Fry Sheet가 뭐야?', e2) === null, '읽은 자료가 그 도구를 안 다루면 없음');
  const docs = fs.readFileSync(path.join(__dirname, '..', 'docs', 'facts', 'programs.md'), 'utf8');
  LG.programs.forEach((e) => ok(new RegExp('^## ' + e.n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '$', 'm').test(docs), '소개 자료에 있음: ' + e.n));
}
console.log('art: ' + n + ' checks ok (' + files + ' files, ' + Math.round(bytes / 1024) + 'KB)');
