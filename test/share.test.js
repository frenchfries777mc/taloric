'use strict';
// 실행: node test/share.test.js   (대화 공유 링크의 순수 함수: 비밀 값 가리기(서버 규칙과 같은 시험 문장), 주소 조각, 미리보기 줄, 받은 글 거르기, 오류 문구)
const assert = require('assert');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
const eq = (a, b, m) => { assert.strictEqual(a, b, m); n++; };
const S = require('../js/share.js');
// 비밀 모양의 시험 문장은 조각을 이어서 만든다(저장소의 비밀 검사가 시험 문장을 진짜 키로 오해하지 않게)
const CODE = 'abcdefghijklmnopqrstuvwxyz' + '0123456789ABCD', AWS = 'AKI' + 'AABCDEFGHIJKLMNOP';

// ---- 가리기: supabase/tests/shares.test.sql 의 문장과 같은 결과여야 한다 ----
eq(S.redact('키는sk-ant-api03-abcdefghijklmnopqrstuvwx입니다 번호는010-1234-5678이고 합계 1234567890123 원, 날짜 2026-11-29, 코드 ' + CODE),
  '키는[비밀 값]입니다 번호는[번호]이고 합계 1234567890123 원, 날짜 2026-11-29, 코드 [비밀 값]', '한글에 붙은 키·번호, 긴 코드는 가리고 평범한 숫자는 둔다');
const a = S.redact('내 키 sk-ant-api03-abcdefghijklmnopqrstuvwx 로 연결해도 돼? 메일 a.b@example.com 전화 010-1234-5678');
ok(!/sk-ant|example\.com|1234-5678/.test(a) && a.includes('[비밀 값]') && a.includes('[이메일]') && a.includes('[번호]'), '키 이메일 전화: ' + a);
ok(/password: \[비밀 값\]/.test(S.redact('키는 붙여 넣지 마세요. password: hunter2hunter2')) && !/hunter2/.test(S.redact('password: hunter2hunter2')), '비밀번호 값');
ok(/비밀번호=\[비밀 값\]/.test(S.redact('비밀번호=가나다라123')), '한글 비밀번호 표시');
ok(!/ghp_/.test(S.redact('토큰 ghp_abcdefghijklmnopqrstuvwxyz0123456789 입니다')) && !/AKIA/.test(S.redact(AWS)), 'github 토큰과 AWS 키');
ok(S.redact('eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.abcdefghijklmno') === '[비밀 값]', 'JWT');
ok(S.redact('Authorization: Bearer abcdefghijklmnopqrstu12345') === 'Authorization: Bearer [비밀 값]', 'Bearer');
ok(S.redact('-----BEGIN PRIVATE KEY-----\nMIIEvQIBADANBgkq\n-----END PRIVATE KEY-----') === '[비밀 값]' || !/MIIE/.test(S.redact('-----BEGIN PRIVATE KEY-----\nMIIEvQIBADANBgkq\n-----END PRIVATE KEY-----')), '개인 키 블록');
ok(S.redact('주민번호 900101-1234567 카드 1234 5678 9012 3456') === '주민번호 [번호] 카드 [번호]', '주민번호와 카드');
const plain = '평범한 답 https://ko.wikipedia.org/wiki/Example 와 2026-11-29 12:00, 1700000000000 ms';
eq(S.redact(plain), plain, '평범한 글은 그대로');
eq(S.redact(null), '', 'null');

// ---- 주소 조각 ----
eq(S.parseHash('#/s/k3Vx9QmTz2LpWb7eRu4NaA'), 'k3Vx9QmTz2LpWb7eRu4NaA', '토큰');
ok(S.parseHash('#/s/짧음') === null && S.parseHash('#/s/k3Vx9QmTz2LpWb7eRu4NaAx') === null && S.parseHash('#ask=1') === null && S.parseHash('') === null && S.parseHash(undefined) === null, '모양이 틀리면 무시');
ok(S.parseHash('#ffsso=abc') === null, '로그인 조각과 섞이지 않는다');

// ---- 미리보기 줄 ----
const conv = { id: 'c1', messages: [
  { role: 'user', text: '내 키 sk-ant-api03-abcdefghijklmnopqrstuvwx', ts: 5 }, { role: 'bot', text: '답', ts: 6 },
  { role: 'user', text: '', ts: 7, files: [{ name: 'a.png', kind: 'image' }] }, { role: 'bot', text: '평범', ts: 0 }, null, { role: 'bot' }] };
const rows = S.rowsOf(conv);
eq(rows.length, 4, '글 있는 메시지만(null 과 text 없는 것은 제외)');
ok(rows[0].masked && !/sk-ant/.test(rows[0].text) && rows[0].key === 'user|5', '가려진 줄과 서버가 쓰는 빼기 키');
ok(rows[2].fixed && rows[1].masked === false && rows[3].key === 'bot|0', '사진만 있는 줄은 고정, 시각 없으면 0');
eq(S.keyOf({ role: 'weird', ts: 12.9 }), 'user|12', '키는 서버와 같은 모양');

// ---- 받은 글 거르기 ----
const d = S.cleanOpen({ title: '제목', expires_at: '2099-01-01T00:00:00Z', messages: [
  { role: 'user', text: '질문', ts: 1, evil: '<script>' }, { role: 'bot', text: '답', ts: 2, sources: [{ title: 't', url: 'u', license: 'CC', kind: 'site', x: 1 }, { title: 1 }], goalId: 'x' },
  { role: 'bot', text: '' }, { text: 5 }, null] });
eq(d.messages.length, 2, '빈 글과 잘못된 칸은 버림');
ok(!('evil' in d.messages[0]) && !('goalId' in d.messages[1]) && d.messages[1].sources.length === 1 && !('x' in d.messages[1].sources[0]), '모르는 칸은 버림');
ok(d.expires > Date.now(), '만료 시각');
ok(S.cleanOpen(null) === null && S.cleanOpen({ messages: [] }) === null && S.cleanOpen({ messages: 'x' }) === null && S.cleanOpen({ messages: [{ text: '' }] }) === null, '내용이 없으면 null');
eq(S.cleanOpen({ messages: [{ role: 'user', text: 'a' }] }).title, '공유된 대화', '제목이 없으면 기본 제목');
eq(S.daysLeft(0), null, '계속이면 남은 날 없음');
eq(S.daysLeft(Date.now() + 2.5 * 86400000), 3, '남은 날은 올림');

// ---- 내 기록 코치 답(co)은 공유 창에서 비공개로 빠져 있다 ----
{
  const cv = { id: 'c1', messages: [{ role: 'user', text: '실버까지 몇 판?', ts: 1 }, { role: 'bot', text: '골드까지 38점 남았어요', ts: 2, co: 1 }, { role: 'bot', text: '평범한 답', ts: 3 }] };
  const rr = S.rowsOf(cv);
  ok(rr[1].co === true && rr[1].fixed === true && rr[1].text === '' && !JSON.stringify(rr).includes('38점') && rr[2].text === '평범한 답', '코치 답은 공유 목록에서 내용 없이 비공개');
}
// ---- 오류 문구 ----
ok(/20개/.test(S.errText({ message: 'taloric_share_max' })) && /저장하는 중/.test(S.errText({ message: 'taloric_share_unsynced' })) && /로그인/.test(S.errText({ message: 'taloric_login' })), '오류 문구');
ok(/지금은/.test(S.errText({ message: 'weird' })) && /지금은/.test(S.errText(null)), '모르는 오류');
console.log('share.test.js OK (' + n + ')');
