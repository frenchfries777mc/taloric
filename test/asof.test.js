'use strict';
// 실행: node test/asof.test.js   (바깥에 접속하지 않는다) 그때 기준으로 답하기(js/asof.js): 후보, 시점 읽기, 시점 뒤 연도 점검
const assert = require('assert');
const A = require('../js/asof.js');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
const NOW = new Date('2026-12-07T00:00:00Z');

ok(A.wanted('2015년 기준으로 롤 정글 알려 줘'), '기준');
ok(A.wanted('패치 전 상태로 설명해 줘') && A.wanted('그때는 어땠어?') && A.wanted('2012년에는 어땠어') && A.wanted('as of 2015'), '후보 말들');
ok(!A.wanted('안녕') && !A.wanted('2024년 월드컵 우승팀') && !A.wanted(''), '평소 말은 후보가 아님');

const p = (o, t) => A.parse(typeof o === 'string' ? o : JSON.stringify(o), t || '원문', NOW);
let a = p({ asof: true, until: '2015', question: '롤 정글' });
ok(a && a.y === 2015 && a.m === 0 && a.label === '2015년' && a.question === '롤 정글', '연도');
a = p('앞말 {"asof":true,"until":"2015-06","question":"x"} 뒷말');
ok(a && a.y === 2015 && a.m === 6 && a.label === '2015년 6월', '연월, 앞뒤 글 무시');
ok(p({ asof: true, until: '2015' }, '원문 질문').question === '원문 질문', '질문이 없으면 원문');
ok(p({ asof: false }) === null && p('거절') === null && p('{깨짐') === null && p({ asof: true, until: '언젠가' }) === null, '못 읽으면 null');
ok(p({ asof: true, until: '2026' }) === null && p({ asof: true, until: '2030' }) === null && p({ asof: true, until: '2026-12' }) === null, '올해·미래는 가릴 게 없음');
ok(p({ asof: true, until: '2026-03' }) !== null, '올해라도 지난 달이면 읽음');
ok(p({ asof: true, until: '2015-13' }) === null && p({ asof: true, until: '0500' }) === null, '말이 안 되는 시점');
ok(/2015년 기준/.test(A.block(a = p({ asof: true, until: '2015' }))) && /2016년 이후/.test(A.block(a)) && /지어내지/.test(A.block(a)), '붙이는 글');
ok(/오늘은 2026-12-07/.test(A.readPrompt('2015년 기준', [], NOW)), '오늘 날짜를 알려 줌');

a = p({ asof: true, until: '2015' });
ok(A.verify('2015년에는 이랬어요. 2014년 패치로 바뀌었죠.', a) === '', '시점 이하 연도는 통과');
ok(/2017년/.test(A.verify('2017년에 바뀌었어요.', a)), '뒤의 연도는 지적');
ok(A.verify('2016-03-01 개정', a) !== '' && A.verify('가격은 2500원', a) === '' && A.verify('1,2016개', a) === '', '날짜 모양과 숫자 구분');
const b = p({ asof: true, until: '2015-06' });
ok(A.verify('2015년 8월에 나왔어요', b) !== '' && A.verify('2015년 5월에 나왔어요', b) === '' && A.verify('2015년에 나왔어요', b) === '', '월까지 정한 경우');
ok(A.strip('좋은 시절이었어요. 2019년에 바뀌었어요. 그래서 이래요.', a) === '좋은 시절이었어요.\n그래서 이래요.', '문장 빼기');
ok(A.strip('2019년 이야기만 있어요.', a) === '', '다 빠지면 빈 글');
console.log('asof.test.js: ' + n + ' passed');
