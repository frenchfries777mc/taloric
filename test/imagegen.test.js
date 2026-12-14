'use strict';
// 실행: node test/imagegen.test.js   (바깥에 접속하지 않는다) 그림 만들기: 후보 말, 하이쿠 답 읽기, 영어 설명 거르기, 앞 그림 설명 찾기, 서버(한도·거르기·실패 시 돌려주기)
const assert = require('assert');
const I = require('../js/imagegen.js');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };

ok(I.wanted('고양이가 우주복 입은 그림 그려 줘') && I.wanted('로고 만들어 줘') && I.wanted('draw a cat'), '그림 말은 후보');
ok(!I.wanted('안녕') && !I.wanted('') && !I.wanted('x'.repeat(401) + ' 그림'), '평소 말과 너무 긴 말은 후보 아님');

const good = I.parse('앞글 {"ok":true,"prompt":"A cat in a space suit sitting on the moon, clean digital illustration","caption":"우주복 입은 고양이"} 뒷글');
ok(good && good.ok && /space suit/.test(good.prompt) && good.caption === '우주복 입은 고양이', '허용 답 읽기');
ok(I.parse('{"ok":false,"why":"실존 인물은 그리지 않아요."}').why === '실존 인물은 그리지 않아요.', '거절 답 읽기');
ok(I.parse('그냥 글') === null && I.parse('{"ok":true,"prompt":"short"}') === null && I.parse('{"ok":true}') === null, '깨진 답과 너무 짧은 설명은 null');
ok(I.cleanPrompt('cat 고양이 <b>\n\u0001 dog').indexOf('고양이') < 0 && !/[\u0000-\u001f]/.test(I.cleanPrompt('a\u0001b')), '영어·기호만 남김');

ok(I.prevPrompt([{ role: 'user', text: 'a' }, { role: 'bot', text: 'b', im: { p: 'a red cat' } }, { role: 'user', text: '더 밝게' }]) === 'a red cat', '앞 그림 설명 찾기');
ok(I.prevPrompt([{ role: 'bot', text: 'x' }]) === '' && I.prevPrompt(null) === '', '없으면 빈 글');
const wp = I.writePrompt('더 밝게', 'a red cat');
ok(/a red cat/.test(wp) && /더 밝게/.test(wp) && !/앞서 만든 그림/.test(I.writePrompt('고양이 그려 줘', '')), '앞 설명은 있을 때만 붙음');
// 그림은 blob: 주소로 보이므로 첫 화면 CSP img-src 에 blob: 이 있어야 한다(빠지면 그림 자리가 깨져 보임)
const csp = (require('fs').readFileSync(require('path').join(__dirname, '..', 'index.html'), 'utf8').match(/Content-Security-Policy" content="([^"]*)"/) || [])[1] || '';
ok(/img-src[^;]*\bblob:/.test(csp), 'index.html CSP img-src 에 blob: 필요');

ok(I.clean({ id: 'g1abc2def', p: 'A cat in a space suit', cap: '고양이' }).id === 'g1abc2def' && I.clean({ id: '../x', p: 'A cat in a space suit' }) === null && I.clean({ id: 'g1abc2def', p: 'a' }) === null, '저장된 그림 표 거르기');

(async () => {
  const { imageApi, blocked, toBase64, cleanPrompt } = await import('../worker/knowledge/imagegen.js');
  ok(blocked('a naked woman') && blocked('child in danger') && blocked('Gory battle') && !blocked('A cat in a space suit, clean digital illustration') && !blocked('A skilled chef cooking'), '서버 거르기(낱말 단위)');
  ok(cleanPrompt('  a\u0001  b  ') === 'a b', '설명 다듬기');
  ok(toBase64({ image: 'data:image/jpeg;base64,QUJD' }) === 'QUJD' && toBase64(new Uint8Array([65, 66, 67])) === 'QUJD' && toBase64(null) === '', '모델 값을 base64 로');

  const UID = '11111111-1111-4111-8111-111111111111';
  const mk = (over) => {
    const calls = { hit: 0, refund: 0, ai: 0 }, o = Object.assign({ hit: { ok: true, user_n: 1, total_n: 1 }, ai: { image: 'A'.repeat(400) }, uid: UID }, over || {});
    const env = { AI: { run: async () => { calls.ai++; if (o.ai instanceof Error) throw o.ai; return o.ai; } }, IMAGE_USER_DAY: '5' };
    const deps = { reply: (req, body, status) => ({ body, status: status || 200 }), authUser: async () => o.uid, isAdmin: async () => false,
      rest: async (e, path) => { if (/image_hit/.test(path)) { calls.hit++; return o.hit; } if (/image_refund/.test(path)) { calls.refund++; return null; } return null; } };
    return { env, deps, calls };
  };
  const req = (body, ip) => ({ method: 'POST', headers: { get: (k) => (k === 'cf-connecting-ip' ? ip || '9.9.9.' + Math.floor(Math.random() * 250) : k === 'content-length' ? '100' : '') }, json: async () => body });
  let t = mk(); let r = await imageApi(req({ prompt: 'A cat in a space suit' }), t.env, ['image'], t.deps);
  ok(r.status === 200 && r.body.ok && r.body.mime === 'image/jpeg' && r.body.image.length === 400 && r.body.left === 4 && t.calls.refund === 0, '성공: 그림과 남은 장수');
  t = mk({ uid: '' }); r = await imageApi(req({ prompt: 'A cat in a space suit' }), t.env, ['image'], t.deps);
  ok(r.status === 401 && t.calls.hit === 0 && t.calls.ai === 0, '로그인 없으면 한도도 모델도 안 씀');
  t = mk(); r = await imageApi(req({ prompt: 'a naked woman on a beach' }), t.env, ['image'], t.deps);
  ok(r.body.err === 'blocked' && t.calls.hit === 0 && t.calls.ai === 0, '거른 설명은 한도도 안 씀');
  t = mk({ hit: { ok: false, reason: 'total' } }); r = await imageApi(req({ prompt: 'A cat in a space suit' }), t.env, ['image'], t.deps);
  ok(r.status === 429 && r.body.reason === 'total' && t.calls.ai === 0, '한도가 차면 모델을 안 부름');
  t = mk({ ai: new Error('3040 daily limit') }); r = await imageApi(req({ prompt: 'A cat in a space suit' }), t.env, ['image'], t.deps);
  await new Promise((res) => setTimeout(res, 5));
  ok(r.status === 502 && r.body.err === 'fail' && t.calls.refund === 1, '모델이 실패하면 센 한 장을 돌려줌');
  t = mk({ ai: { image: 'x' } }); r = await imageApi(req({ prompt: 'A cat in a space suit' }), t.env, ['image'], t.deps);
  ok(r.status === 502 && t.calls.refund === 1, '비어 있는 그림도 실패로 보고 돌려줌');
  t = mk(); t.env.IMAGE = 'off'; r = await imageApi(req({ prompt: 'A cat in a space suit' }), t.env, ['image'], t.deps);
  ok(r.status === 503, 'IMAGE=off 로 끔');
  t = mk(); r = await imageApi(req({ prompt: 'ab' }), t.env, ['image'], t.deps);
  ok(r.status === 400, '너무 짧은 설명');
  console.log('imagegen.test.js: ' + n + ' passed');
})().catch((e) => { console.error(e); process.exit(1); });
