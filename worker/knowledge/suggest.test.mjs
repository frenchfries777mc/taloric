// 실행: node worker/knowledge/suggest.test.mjs   (Supabase 는 가짜)
// 서고 자동완성(/suggest): 검색어 정리·최소 글자, 순서(앞 글자 일치, 묶음 하나씩), 끝말 다시 찾기, 안전, 한도
import assert from 'node:assert';
import w from './worker.js';
import * as S from './suggest.js';

let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };

eq(S.suggestTerm(' 비콘*폴),(x% \n'), '비콘 폴 x', '필터를 깨는 글자 제거');
ok(S.suggestTerm('가'.repeat(80)).length === 30, '30자까지');
ok(!S.longEnough('비') && S.longEnough('비콘') && !S.longEnough('ab') && S.longEnough('abc'), '한글 2자 영문 3자부터');
eq(S.splitTitle('비콘폴(Beaconfall) 자료: 6. 몬스터'), { group: '비콘폴(Beaconfall)', label: '6. 몬스터' }, '게임 자료 제목 나누기');
eq(S.splitTitle('이순신'), { group: '이순신', label: '' }, '그냥 제목');

const R = (id, title, category) => ({ id, title, category });
const rows = [
  R('1', '비콘폴(Beaconfall) 자료: 6. 몬스터', 'gamesrc'), R('2', '비콘폴(Beaconfall) 자료: 7. 보스', 'gamesrc'),
  R('3', '비콘스크립트(BeaconScript) 자료: 1. 한 장 요약', 'gamesrc'), R('4', '비콘 (위성)', 'wikipedia'),
  R('5', '비콘폴(Beaconfall) 자료: 6. 몬스터', 'gamesrc'), R('', '아이디 없음', 'wiki'), R('6', '', 'wiki')
];
const items = S.rankItems(rows, '비콘');
ok(items.length === 4 && new Set(items.map((i) => i.title)).size === 4, '중복·빈 글 제외, 4개까지');
eq(items.slice(0, 3).map((i) => i.group), ['비콘폴(Beaconfall)', '비콘스크립트(BeaconScript)', '비콘 (위성)'], '묶음마다 하나씩 먼저(게임 자료가 위키백과보다 앞)');
ok(items[3].group === '비콘폴(Beaconfall)', '남은 자리는 같은 묶음으로 채운다');

// ── 요청 길 ──
const reply = (req, body, status) => new Response(JSON.stringify(body), { status: status || 200, headers: { 'content-type': 'application/json' } });
const post = (q, extra) => new Request('https://k.test/suggest', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ q, ...(extra || {}) }) });
const calls = [];
const rest = async (env, path) => {
  calls.push(path);
  if (/ilike\.%EC%95%BD%EC%A0%90\*/.test(path) || /ilike\.\*%EC%95%BD%EC%A0%90\*/.test(path)) return [R('9', '약점 노출', 'wiki')];
  return /ilike\.\*?%EB%B9%84%EC%BD%98\*/.test(path) ? rows.slice(0, 3) : [];
};
let r = await S.suggestApi(post('비콘'), {}, { reply, rest });
let j = await r.json();
ok(j.items.length === 3 && calls.length === 2, '앞 글자와 가운데 두 번 한꺼번에 찾는다');
ok(calls.every((c) => /visibility=eq\.public/.test(c) && /lang=eq\.ko/.test(c)), '공개 한국어 글만');
ok(calls.some((c) => /category=in\.\(/.test(c) && !/category=in\.\([^)]*wikipedia/.test(c)), '가운데 일치는 위키백과를 빼고 찾는다');
calls.length = 0;
r = await S.suggestApi(post('비'), {}, { reply, rest }); eq((await r.json()).items, [], '한 글자는 찾지 않는다'); ok(calls.length === 0, '불러오지도 않음');
r = await S.suggestApi(post('비콘폴 몬스터 약점'), {}, { reply, rest }); j = await r.json();
ok(j.term === '약점' && j.items[0].title === '약점 노출', '긴 문장은 끝말로 다시 찾는다');
r = await S.suggestApi(post(''), {}, { reply, rest }); eq(r.status, 400, '빈 글');
r = await S.suggestApi(new Request('https://k.test/suggest'), {}, { reply, rest }); eq(r.status, 405, 'POST 만');
r = await S.suggestApi(post('비콘'), {}, { reply, rest: async () => { throw new Error('db'); } }); eq((await r.json()).items, [], 'DB 가 안 되면 빈 목록');

// ── Worker 길 ──
const env = { SUPABASE_URL: 'https://s.test', SUPABASE_SERVICE_KEY: 'k', SUGGEST_PER_MIN: '3' };
const origFetch = globalThis.fetch; let up = 0;
globalThis.fetch = async () => { up++; return { ok: true, text: async () => JSON.stringify(rows.slice(0, 2)) }; };
const wreq = (o) => new Request('https://k.test/suggest', { method: 'POST', headers: { origin: o, 'content-type': 'application/json', 'cf-connecting-ip': '9.9.9.9' }, body: '{"q":"비콘"}' });
try {
  r = await w.fetch(wreq('https://evil.example'), env, {}); ok(r.status === 403 && up === 0, '허용되지 않은 주소는 거절');
  r = await w.fetch(wreq('https://taloric.frenchfries777.com'), env, {}); j = await r.json();
  ok(r.status === 200 && j.items.length === 2 && j.items[0].label, 'AI 바인딩 없이도 된다');
  await w.fetch(wreq('https://taloric.frenchfries777.com'), env, {}); await w.fetch(wreq('https://taloric.frenchfries777.com'), env, {});
  r = await w.fetch(wreq('https://taloric.frenchfries777.com'), env, {}); ok(r.status === 429, '분당 한도');
} finally { globalThis.fetch = origFetch; }
console.log('suggest: ' + n + ' 통과');
