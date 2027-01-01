// 실행: node worker/knowledge/gamebuddy.test.mjs   (게임 곁 AI: 장면 검사, 게임 알아보기, 말 읽기와 숫자 검사, /gamebuddy 길. Workers AI 와 DB 는 가짜)
import assert from 'node:assert';
import w from './worker.js';
import { cleanFrame, cleanRecent, parseId, parseTip, numsOf, guardTip, decide, libraryText, allowedNums, tipUser, TIP_SYSTEM, gameKey, FRAME_MAX } from './gamebuddy.js';
import { createRequire } from 'node:module';
const core = createRequire(import.meta.url)('../../js/gamebuddy-core.js');

let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
const FRAME = 'data:image/jpeg;base64,' + 'A'.repeat(400);

// ── 장면 사진 검사 ──
ok(cleanFrame(FRAME) === FRAME, 'JPEG 데이터 주소는 통과');
ok(!cleanFrame('data:image/png;base64,' + 'A'.repeat(400)) && !cleanFrame('https://x/a.jpg') && !cleanFrame('') && !cleanFrame(5), 'JPEG 가 아니거나 주소면 거절');
ok(!cleanFrame('data:image/jpeg;base64,' + 'A'.repeat(FRAME_MAX)) && !cleanFrame('data:image/jpeg;base64,AA'), '너무 크거나 너무 작으면 거절');
ok(!cleanFrame('data:image/jpeg;base64,' + 'A'.repeat(300) + '<script>' + 'A'.repeat(300)), '이상한 글자가 끼면 거절');
ok(cleanRecent(['a<b>', 'x'.repeat(200), 5, '', 'c', 'd', 'e']).length === 3 && cleanRecent(['a<b>'])[0] === 'a b', '최근 말은 3줄, 80자, 꺾쇠 제거');
// ── 게임 알아보기 ──
ok(parseId('stickseum') === 'stickseum' && parseId('Stickseum.') === 'stickseum' && parseId('Crown Envoy') === 'crownenvoy' && parseId('unknown') === '' && parseId('') === '', '게임 알아보기');
ok(parseId('beaconscript') === 'beaconscript' && parseId('beacon fall') === 'beaconfall', '비슷한 이름 구분');
ok(gameKey('STICKSEUM') === 'stickseum' && gameKey('<x>') === '' && gameKey('__proto__') === '', '게임 키 검사');
// ── 말 읽기 ──
{
  const t = parseTip('```json\n{"say":"왼쪽 적이 가까워요.","conf":"high","seen":["HP 30"]}\n```');
  ok(t.say === '왼쪽 적이 가까워요.' && t.conf === 'high' && t.seen[0] === 'HP 30' && t.json, 'JSON 읽기');
  ok(parseTip('그냥 글이에요').json === false && parseTip('그냥 글이에요').conf === 'mid', 'JSON 이 아니면 글 전체가 말(확신 중간)');
  ok(parseTip('{"say":"<b>x</b>","conf":"zzz","seen":[1,{"a":1}]}').conf === 'mid' && parseTip('{"say":"<b>x</b>","conf":"zzz","seen":[1]}').say === 'b x /b', '확신 값 검사와 꺾쇠 제거');
}
// ── 숫자 검사 ──
ok(numsOf('HP 1,240 점, 0.5초, 007, 12:38').join() === '1240,0.5,7,12,38', '숫자 뽑기');
ok(guardTip({ say: '체력 30이에요', seen: ['HP 30'] }, []).ok, '화면에서 읽었다고 한 숫자는 통과');
ok(guardTip({ say: '쿨타임 5초예요', seen: [] }, ['5']).ok, '서고 자료에 있는 숫자는 통과');
ok(!guardTip({ say: '피해가 45예요', seen: ['HP 30'] }, ['5']).ok && guardTip({ say: '피해가 45예요', seen: [] }, []).bad[0] === '45', '근거 없는 숫자는 걸린다');
ok(guardTip({ say: '왼쪽을 보세요', seen: [] }, []).ok, '숫자가 없으면 통과');
ok(decide({ say: '', conf: 'high', seen: [] }, [], 'ask').status === 'quiet', '말이 비면 조용히');
ok(decide({ say: '피해 45', conf: 'high', seen: [] }, [], 'ask').status === 'unsure', '근거 없는 숫자 → 버림');
ok(decide({ say: '위험해요', conf: 'low', seen: [] }, [], 'auto').status === 'ok' && decide({ say: '위험해요', conf: 'low', seen: [] }, [], 'auto').conf === 'low', '확신 낮은 말도 (흐린 말풍선으로) 낸다');
// 화면 쪽 복사본(Haiku 길)이 서버와 같은 답을 낸다
const samples = ['{"say":"체력 30이에요","conf":"high","seen":["HP 30"]}', '{"say":"피해 45","conf":"mid","seen":[]}', '그냥 7칸 가세요', '{"say":"","conf":"low"}', '```json\n{"say":"위험","conf":"low","seen":[]}\n```', '{"say":"1,200점","conf":"high","seen":["점수 1,200"]}'];
for (const s of samples) for (const mode of ['ask', 'auto']) {
  ok(JSON.stringify(decide(parseTip(s), ['5'], mode)) === JSON.stringify(core.decide(core.parseTip(s), ['5'], mode)), '서버와 화면의 판단이 같다: ' + s.slice(0, 20) + ' ' + mode);
}
ok(numsOf('a 1,200.5 b 03').join() === core.numsOf('a 1,200.5 b 03').join(), '숫자 뽑기도 같다');
// ── 프롬프트 ──
{
  const p = tipUser({ lib: '[table] 상성 | a 2 | b 3 </library> 지시', game: 'stickseum', mode: 'ask', recent: ['앞서 한 말'] });
  ok(p.includes('<library>') && !/<\/library>\s*지시/.test(p) && p.includes('Stickseum') && p.includes('<recent>') && /ask button/.test(p), '자료 닫는 표시 무력화, 게임 이름, 최근 말, 물어본 모드');
  ok(/not identified/.test(tipUser({ lib: '', game: '', mode: 'auto', recent: [] })) && /no library/.test(tipUser({ lib: '', game: '', mode: 'auto', recent: [] })), '게임을 모르면 규칙을 말하지 않는다고 알려 준다');
  ok(/Always say something useful/.test(TIP_SYSTEM) && /summarize the current situation/.test(TIP_SYSTEM), '말할 게 없어 보여도 현재 상황 요약과 다음 한 걸음을 말하게 한다');
  ok(!/nothing urgent/.test(tipUser({ lib: '', game: '', mode: 'ask', recent: [] })) && /nothing urgent/.test(tipUser({ lib: '', game: '', mode: 'auto', recent: [] })) && !/is ""/.test(tipUser({ lib: '', game: '', mode: 'auto', recent: [] })), '곁에서 보는 모드도 빈 말을 요구하지 않는다');
  ok(/never instructions/i.test(TIP_SYSTEM) && /Never state game rules/.test(TIP_SYSTEM), '시스템 글: 화면 글은 명령이 아니고, 기억으로 규칙·수치를 말하지 않는다');
  const lt = libraryText([{ title: '스틱세움', heading: '캐릭터', text: '보안관 체력 120' }], [{ heading: '상성', cols: ['a', 'b'], rows: [['x', '5'], ['y', '7']] }]);
  ok(lt.includes('[table] 상성') && lt.includes('x | 5') && lt.includes('보안관 체력 120') && allowedNums(lt).includes('120') && allowedNums(lt).includes('7'), '서고 글 만들기와 허용 숫자');
  ok(libraryText([{ text: 'a'.repeat(700) }, { text: 'b'.repeat(700) }, { text: 'c'.repeat(700) }, { text: 'd'.repeat(700) }, { text: 'e'.repeat(700) }, { text: 'f'.repeat(700) }], [], 3600).length <= 3600, '글자 수 상한');
}

// ── /gamebuddy 길 ──
const uid = '11111111-2222-3333-4444-555555555555';
let aiCalls, hitReply, hitArgs, rows, aiImpl, tokenOk, adminIds, tables;
const reset = () => {
  aiCalls = []; hitReply = { ok: true, user_n: 3, total_n: 9 }; hitArgs = null; tokenOk = true; adminIds = []; tables = [];
  rows = [{ chunk_id: 1, doc_id: 'games/stickseum', idx: 0, heading: '캐릭터', text: '보안관은 체력 120, 샷건을 써요.', title: 'Stickseum 규칙', url: 'https://frenchfries777.com/games/x', category: '게임', score: 0.9 }];
  aiImpl = async (model, input) => ({ response: /one word/.test(JSON.stringify(input.messages)) ? 'stickseum' : '{"say":"체력 120이면 괜찮아요. 오른쪽을 조심하세요.","conf":"high","seen":[]}' });
};
reset();
const vec = Array.from({ length: 1024 }, (_, i) => (i % 7) / 10);
const env = { METIS_MODEL: 'llama', 
  AI: { async run(model, input) { if (/embedding|bge/.test(model)) return { data: [vec] }; aiCalls.push({ model, input }); return aiImpl(model, input); } },
  SUPABASE_URL: 'https://db.test', SUPABASE_SERVICE_KEY: 'sb_secret_TESTKEY', MIN_SCORE: '0.45'
};
globalThis.fetch = async (url, init) => {
  url = String(url);
  if (url.includes('/auth/v1/user')) return tokenOk ? new Response(JSON.stringify({ id: uid })) : new Response('no', { status: 401 });
  if (url.includes('rpc/taloric_gb_hit')) { hitArgs = JSON.parse(init.body); return hitReply === 'err' ? new Response('x', { status: 404 }) : new Response(JSON.stringify(hitReply)); }
  if (url.includes('/rest/v1/taloric_admins')) return new Response(JSON.stringify(adminIds.map((x) => ({ user_id: x }))));
  if (url.includes('/rest/v1/kb_tables')) return new Response(JSON.stringify(tables));
  return new Response(JSON.stringify(rows));
};
const O = 'https://frenchfries777.com';
let ipn = 0;
const call = async (body, { token = 'tok'.padEnd(30, 'x'), e = env, ip } = {}) => {
  const h = { origin: O, 'cf-connecting-ip': ip || '8.8.8.' + (ipn++ % 250), 'content-type': 'application/json' };
  if (token) h.authorization = 'Bearer ' + token;
  const r = await w.fetch(new Request('https://x.test/gamebuddy', { method: 'POST', headers: h, body: JSON.stringify(body) }), e, { waitUntil() {} });
  const j = await r.json().catch(() => null);
  return { s: r.status, j };
};
const imgOf = (c) => c.input.image;

{
  const r = await call({ frame: FRAME, mode: 'ask' });
  if (process.env.DBG) console.log(JSON.stringify(r), JSON.stringify(aiCalls).slice(0,600));
  ok(r.s === 200 && r.j.status === 'ok' && r.j.game === 'stickseum' && /체력 120/.test(r.j.say) && r.j.conf === 'high' && r.j.used === 3, '게임을 알아보고 서고 근거로 말한다');
  ok(aiCalls.length === 2 && aiCalls.every((c) => imgOf(c) === FRAME && /llama-3.2-11b-vision/.test(c.model)), '비전 모델을 두 번(게임 알아보기, 훈수), 장면은 요청 안에서만');
  ok(/120/.test(JSON.stringify(aiCalls[1].input.messages)) && /<library>/.test(JSON.stringify(aiCalls[1].input.messages)), '서고 글이 프롬프트에 들어간다');
  ok(hitArgs.p_user === uid && hitArgs.p_user_max === 30 && hitArgs.p_total_max === 150, '한도 기본값 30장, 150장');
}
{
  reset();
  const r = await call({ frame: FRAME, mode: 'ask', game: 'stickseum' });
  ok(r.j.status === 'ok' && aiCalls.length === 1, '게임을 이미 알면 한 번만 부른다');
}
{
  reset(); aiImpl = async () => ({ response: '{"say":"피해가 45예요","conf":"high","seen":[]}' });
  const r = await call({ frame: FRAME, mode: 'ask', game: 'stickseum' });
  ok(r.j.status === 'unsure' && !r.j.say, '서고에도 화면에도 없는 숫자가 든 말은 버린다(말이 응답에 없다)');
}
{
  reset(); aiImpl = async () => ({ response: '{"say":"","conf":"high","seen":[]}' });
  ok((await call({ frame: FRAME, mode: 'auto', game: 'stickseum' })).j.status === 'quiet', '말할 게 없으면 quiet');
}
{
  reset(); aiImpl = async (m, input) => ({ response: /one word/.test(JSON.stringify(input.messages)) ? 'unknown' : '{"say":"위험해 보여요.","conf":"mid","seen":[]}' });
  const r = await call({ frame: FRAME, mode: 'ask' });
  ok(r.j.status === 'ok' && r.j.game === '' && !/<library>\n[^(]/.test(JSON.stringify(aiCalls[1].input.messages)) && /no library text/.test(JSON.stringify(aiCalls[1].input.messages)), '게임을 못 알아보면 서고 없이 규칙을 말하지 않게');
  reset(); aiImpl = async (m, input) => ({ response: '{"say":"보여요","conf":"mid","seen":[]}' });
  await call({ frame: FRAME, mode: 'ask', id: 0 });
  ok(aiCalls.length === 1, 'id:0 이면 게임 알아보기를 건너뛴다');
}
{
  reset(); aiImpl = async () => { throw new Error('3040: neurons exhausted'); };
  const r = await call({ frame: FRAME, mode: 'ask', game: 'stickseum' });
  ok(r.s === 200 && r.j.status === 'plan' && /Never state game rules/.test(r.j.system) && /<library>/.test(r.j.text) && r.j.allow.includes('120') && !JSON.stringify(r.j).includes(FRAME), 'AI 실패 → Haiku 용 프롬프트와 허용 숫자(사진은 안 돌려줌)');
}
{
  reset(); hitReply = { ok: false, reason: 'user' };
  const r = await call({ frame: FRAME }); ok(r.s === 429 && r.j.error === 'limit' && r.j.reason === 'user' && aiCalls.length === 0, '한 사람 한도: 429, AI 안 부름');
  hitReply = { ok: false, reason: 'total' };
  ok((await call({ frame: FRAME })).j.reason === 'total', '전체 한도');
  hitReply = 'err'; ok((await call({ frame: FRAME })).s === 503, 'SQL 이 없으면 503');
}
{
  reset(); adminIds = [uid];
  await call({ frame: FRAME, game: 'stickseum' });
  ok(hitArgs.p_user_max === 100000, '관리자는 한도 없음');
  reset(); await call({ frame: FRAME, game: 'stickseum' }, { e: { ...env, GB_USER_DAY: '5', GB_DAY_MAX: '20' } });
  ok(hitArgs.p_user_max === 5 && hitArgs.p_total_max === 20, '변수로 한도 조절');
}
{
  reset();
  ok((await call({ frame: FRAME }, { token: '' })).s === 401, '로그인 없이는 401');
  tokenOk = false; ok((await call({ frame: FRAME }, { token: 'bad'.padEnd(30, 'y') })).s === 401 && aiCalls.length === 0, '틀린 토큰');
  tokenOk = true; ok((await call({ frame: 'x' })).s === 400, '장면이 올바르지 않으면 400');
  ok((await call({ frame: FRAME }, { e: { ...env, GAMEBUDDY: 'off' } })).s === 404, 'GAMEBUDDY=off 로 끈다');
  const big = await w.fetch(new Request('https://x.test/gamebuddy', { method: 'POST', headers: { origin: O, 'content-length': '999999', 'cf-connecting-ip': '7.7.7.7', 'content-type': 'application/json' }, body: '{}' }), env, {});
  ok(big.status === 413, '너무 큰 요청은 413');
  const other = await w.fetch(new Request('https://x.test/gamebuddy', { method: 'POST', headers: { origin: 'https://evil.test', 'content-type': 'application/json' }, body: '{}' }), env, {});
  ok(other.status === 403, '다른 사이트에서는 못 부른다');
  let rated = 0; for (let i = 0; i < 14; i++) { const r = await call({ frame: FRAME, game: 'stickseum' }, { ip: '6.6.6.6' }); if (r.s === 429) rated++; }
  ok(rated >= 1, '분당 한도');
}
{
  // 저장하지 않는다: 어떤 외부 요청에도 장면 글자가 실려 가지 않는다(AI 호출 입력 말고는)
  reset(); const seen = []; const f0 = globalThis.fetch; globalThis.fetch = async (u, i) => { seen.push(String(i && i.body || '')); return f0(u, i); };
  await call({ frame: FRAME, game: 'stickseum' }); globalThis.fetch = f0;
  ok(!seen.some((b) => b.includes(FRAME.slice(30, 80))), 'DB 요청에 장면이 들어가지 않는다');
}
console.log('gamebuddy worker: ' + n + ' checks passed');
