'use strict';
// 실행: node test/intent.test.js   (큰 작업 확인: 어떤 말에 카드를 띄우고 어떤 말에는 안 띄우는지, 따온 글, 설정 기본값)
const assert = require('assert');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
const mem = {}; globalThis.localStorage = { getItem: (k) => (k in mem ? mem[k] : null), setItem: (k, v) => { mem[k] = String(v); } };
const I = require('../js/intent.js');
const F = { folder: true, watch: true }, NF = { folder: false, watch: true };
const kind = (t, c) => { const r = I.check(t, c); return r ? r.kind : null; };

// 설정: 기본은 켜짐
ok(I.enabled() === true, '기본은 켜짐'); I.setEnabled(false); ok(I.enabled() === false && mem['taloric.v1.intent'] === '0', '끄면 저장'); I.setEnabled(true); ok(I.enabled() === true, '다시 켜짐');

// 보통 대화와 질문에는 묻지 않는다
const quiet = [
  '안녕', '스틱시움은 어떻게 하는 게임이야?', '오늘 날씨 어때?', '아재개그 하나 해줘', '게임에서 랭크 올리는 방법 좀 알려줘',
  '스틱시움에서 보스를 잡으려면 어떤 순서로 스킬을 쓰는 게 좋은지 자세히 설명해 줘', '내 닉네임 바꿔도 되나요?', '내 목표가 뭐였지 기억나?',
  '이 파일은 어떻게 고쳐?', 'a.txt 를 지우면 되돌릴 수 있어?', '표는 어떻게 만들어요?', '목표 표시줄이 어디 있는지 알려줘'
];
quiet.forEach((t) => { ok(kind(t, F) === null, '묻지 않음(폴더 연결): ' + t); ok(kind(t, NF) === null, '묻지 않음: ' + t); });
ok(I.check('', F) === null && I.check(null, F) === null && I.check(undefined) === null, '빈 말');
ok(kind('고쳐줘', F) === null, '너무 짧은 말은 묻지 않는다');

// 폴더를 고치는 부탁
ok(kind('a.txt 파일에서 둘째 줄을 다로 고쳐줘', F) === 'edit', '폴더 고치기');
ok(kind('a.txt 파일에서 둘째 줄을 다로 고쳐줘', NF) === null, '폴더가 없으면 고치기 카드는 없다');
ok(kind('sub 폴더 안의 csv 파일 이름을 전부 바꿔 줘', F) === 'edit', '이름 바꾸기');
ok(kind('memo.md 에서 필요 없는 줄을 지워 주세요', F) === 'edit', '지우기');

// 파일 만들기
ok(kind('회의 내용을 정리해서 README.md 파일로 만들어줘', NF) === 'make', '파일 만들기(폴더 없음)');
ok(kind('오늘 배운 것을 표로 만들어 줘', NF) === 'make', '표로 만들기');
ok(kind('이번 주 할 일 목록 문서를 작성해 줘', NF) === 'make', '문서 작성');
ok(kind('목표 세우는 법을 알려 줄 수 있어?', NF) === null && kind('표현을 부드럽게 바꿔 주세요', NF) === null, '"목표"나 "표현"의 표는 파일이 아니다');
ok(kind('요약.md 를 새로 만들어 줘', F) === 'make', '폴더에 새 파일');

// 감시: 주소가 있고 감시를 만들 수 있을 때만
const W = 'https://shop.example.com/item/1 페이지 가격이 5만원 아래로 내려가면 알려줘';
const w = I.check(W, NF);
ok(w && w.kind === 'watch' && w.url === 'https://shop.example.com/item/1', '감시: 주소를 뽑는다: ' + JSON.stringify(w));
ok(kind(W, { folder: false, watch: false }) === null, '감시를 못 만들면 묻지 않는다');
ok(kind('가격이 내려가면 알려줘 제발 꼭 부탁해요 알려주세요', NF) === null, '주소가 없으면 감시가 아니다');
ok(I.check('https://a.com/x 이 페이지를 지켜봐 줘, 새 글이 올라오면.', NF).url === 'https://a.com/x', '문장부호가 주소에 붙지 않는다');

// 여러 단계 일
const multi = '1. a.txt 를 만들고\n2. b.txt 를 고치고\n3. 둘을 합쳐서 정리해 줘';
ok(kind(multi, NF) === 'long', '번호 목록 세 개는 긴 일: ' + kind(multi, NF));
ok(I.partsOf(multi) >= 3, 'parts');
ok(kind('이 문서를 전부 단계별로 하나씩 차례로 정리해서 새 파일에 모두 옮겨 주세요 그리고 요약도 만들어 줘', NF) === 'long' || kind('이 문서를 전부 단계별로 하나씩 차례로 정리해서 새 파일에 모두 옮겨 주세요 그리고 요약도 만들어 줘', NF) === 'make', '길고 여러 일이면 묻는다');

// 따온 글과 설명
const r = I.check('a.txt 파일에서 둘째 줄을 다로 고쳐줘. 그리고 끝에 한 줄 더 넣어 주고 b.txt 는 지워 줘', F);
ok(r.quote === 'a.txt 파일에서 둘째 줄을 다로 고쳐줘.', '첫 문장을 그대로 따온다: ' + r.quote);
ok(/폴더/.test(r.desc) && /먼저 보여 드려요/.test(r.desc), '설명에 승인 안내');
ok(r.parts >= 3 && /가지쯤/.test(r.desc), '일이 셋 넘게 섞이면 알린다: ' + r.desc);
ok(!/가지쯤/.test(I.check('회의 내용을 정리해서 README.md 파일로 만들어줘', NF).desc), '"정리해서 만들어" 같은 한 흐름은 여러 일로 세지 않는다');
const long = I.check('가'.repeat(150) + ' 파일을 고쳐줘', F);
ok(long.quote.length <= 70 && long.quote.endsWith('…'), '따온 글은 70자까지');
ok(I.quoteOf('\n\n  첫 줄  \n둘째 줄') === '첫 줄', '빈 줄은 건너뛴다');
ok(!/[<>]/.test(I.check('a.txt 파일을 <b>고쳐</b> 줘 제발', F).desc), '설명에는 사용자 글이 안 들어간다');

// 앞 말을 가리키는 짧은 말: 앞 말이 큰 작업이었을 때만 앞 말과 이어서 묻는다
const PV = 'README.md 파일로 회의 내용을 정리해서 만들어줘';
const fu = I.check('그거 다시 해 줘', { folder: false, watch: true, prev: PV });
ok(fu && fu.kind === 'make' && fu.quote === '그거 다시 해 줘' && /앞서 하신 말씀 「README\.md/.test(fu.desc), '앞 말을 이어서 묻는다: ' + JSON.stringify(fu));
ok(I.check('그거 다시 해 줘', { folder: false, watch: true, prev: '스틱시움은 어떤 게임이야 알려줘' }) === null, '앞 말이 큰 작업이 아니면 묻지 않는다');
ok(I.check('고마워 잘 했어', { folder: false, watch: true, prev: PV }) === null, '앞 말을 가리키지 않는 짧은 말은 묻지 않는다');
ok(I.check('그거 다시 해 줘', { folder: false, watch: true }) === null && I.check('그거 다시 해 줘', NF) === null, '앞 말이 없으면 묻지 않는다');
ok(I.check('그거 다시 해 줘', { folder: false, watch: true, prev: 'https://shop.example.com/item/1 페이지 가격이 5만원 아래로 내려가면 알려줘' }) === null, '감시는 앞 말로 이어 가지 않는다');
console.log('intent.test.js: ' + n + ' 통과');
