'use strict';
// 실행: node test/convtools.test.js   (대화 검색 맞춤, 마크다운 내보내기, 파일 이름, 제목 정리. 서버와 AI 없음)
const assert = require('assert');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
globalThis.window = undefined;
const C = require('../js/convtools.js');

const conv = { title: '레드스톤 타이머', messages: [{ role: 'user', text: '비콘폴 지도에서   다이아 위치 알려줘', ts: 1 }, { role: 'bot', text: '북쪽 섬에 있어요. 자세한 좌표는 지도를 보세요.', ts: 2 }] };
ok(C.match(conv, '레드')?.snip === '', '제목이 맞으면 글 조각 없음');
ok(C.match(conv, '  RED ') === null && C.match({ title: 'Red Stone', messages: [] }, '  rEd ')?.snip === '', '대소문자와 앞뒤 공백 무시');
const m = C.match(conv, '다이아');
ok(m && m.snip.includes('다이아') && !m.snip.includes('  '), '대화 안 글 조각: ' + (m && m.snip));
ok(C.match(conv, '좌표').snip.includes('좌표'), '답 안의 글도 찾음');
ok(C.match(conv, '없는말') === null && C.match(conv, '') === null && C.match(conv, '   ') === null && C.match(null, 'a') === null, '안 맞음, 빈 검색어');
ok(C.match({ title: '', messages: [{ role: 'user', text: 'x'.repeat(100) + '찾기' + 'y'.repeat(100) }] }, '찾기').snip.length < 60, '조각은 짧게');

const md = C.toMarkdown({ title: '내 대화', messages: [{ role: 'user', text: '안녕', ts: Date.UTC(2026, 11, 12, 3, 0) }, { role: 'bot', text: '반가워요\n\n\n\n둘째 줄', ts: 2, sources: [{ title: '글 [A]', url: 'https://x.test/a' }, { title: '주소 없음' }] }, { role: 'user', text: '', files: [{ name: '사진.png', kind: 'image' }], ts: 3 }, { role: 'user', text: '', ts: 4 }] });
ok(md.startsWith('# 내 대화\n\n### 나'), '제목과 첫 말: ' + md.slice(0, 30));
ok(md.includes('### Taloric') && md.includes('반가워요\n\n둘째 줄') && !/\n{3,}/.test(md), '답, 빈 줄 정리');
ok(md.includes('- [글 A](https://x.test/a)') && md.includes('- 주소 없음'), '출처 줄');
ok(md.includes('(붙인 파일: 사진.png)') && md.split('### ').length === 4, '글 없는 말은 건너뜀, 파일 이름만');
ok(C.toMarkdown({ title: '', messages: [] }) === '# 대화\n', '빈 대화');

const t = Date.UTC(2026, 11, 12, 3, 0);
ok(/^taloric-레드스톤 타이머-2026121[12]\.md$/.test(C.fileName('레드스톤 타이머', t)), '파일 이름: ' + C.fileName('레드스톤 타이머', t));
ok(C.fileName('a/b:c*d?"e<f>g|h', t).startsWith('taloric-a b c d e f g h-') && !/[\\/:*?"<>|]/.test(C.fileName('a/b:c*d?"e<f>g|h', t).replace(/^taloric-/, '')), '못 쓰는 글자 바꿈');
ok(C.fileName('', t).startsWith('taloric-대화-') && C.fileName('가'.repeat(100), t).length < 70, '빈 제목, 긴 제목');
ok(C.cleanTitle('  새  \n이름<b>  ') === '새 이름b' && C.cleanTitle('가'.repeat(100)).length === 60 && C.cleanTitle('   ') === '', '제목 정리');

console.log('convtools.test.js OK', n);
