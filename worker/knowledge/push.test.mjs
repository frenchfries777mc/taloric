// 실행: node worker/knowledge/push.test.mjs   (바깥에는 접속하지 않는다: Supabase 와 푸시 서버는 모두 가짜)
// 푸시(push.js): RFC 8291 부록 A 의 값으로 암호화 확인, 받는 쪽처럼 풀어 보기, VAPID 서명 확인, 등록 검사·한도·기기 주인 바뀜, 크론(안 읽은 것만, 두 번 안 보냄, 묶기, 죽은 기기 지우기).
import assert from 'node:assert';
import { webcrypto as crypto } from 'node:crypto';
import { call, install, json, db, env, uid } from './connfake.mjs';
import * as P from './push.js';
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; }, eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };

// ── RFC 8291 부록 A ──
const uaPub = 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4', asPub = 'BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8', asPriv = 'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw';
const a = P.unb64u(asPub);
const out = await P.encryptPayload({ p256dh: uaPub, auth: 'BTBZMqHH6r4Tts7J_aSIgg' }, 'When I grow up, I want to be a watermelon', { eph: { jwk: { kty: 'EC', crv: 'P-256', x: P.b64u(a.slice(1, 33)), y: P.b64u(a.slice(33, 65)), d: asPriv, ext: true }, pub: asPub }, salt: 'DGv6ra1nlYgDCS1FRnbzlw' });
eq(P.b64u(out), 'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN', 'RFC 8291 부록 A 의 암호문과 같다');

// ── 받는 쪽(브라우저)처럼 풀어 보기: 우리 암호화가 RFC 순서대로 만들어졌는지 한 번 더 ──
async function recv(body, rcv) {
  const salt = body.slice(0, 16), idlen = body[20], asp = body.slice(21, 21 + idlen), ct = body.slice(21 + idlen);
  const hk = async (s, ikm, info, bits) => new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt: s, info }, await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']), bits));
  const sec = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: await crypto.subtle.importKey('raw', asp, { name: 'ECDH', namedCurve: 'P-256' }, false, []) }, rcv.priv, 256));
  const T = (s) => new TextEncoder().encode(s), cat = (...x) => Uint8Array.from(x.flatMap((y) => [...y]));
  const ikm = await hk(rcv.auth, sec, cat(T('WebPush: info\0'), rcv.pub, asp), 256);
  const pt = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: await hk(salt, ikm, T('Content-Encoding: nonce\0'), 96) }, await crypto.subtle.importKey('raw', await hk(salt, ikm, T('Content-Encoding: aes128gcm\0'), 128), 'AES-GCM', false, ['decrypt']), ct));
  assert.strictEqual(pt[pt.length - 1], 2); return new TextDecoder().decode(pt.slice(0, -1));
}
async function newDevice(host) {
  const kp = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const pub = new Uint8Array(await crypto.subtle.exportKey('raw', kp.publicKey)), auth = crypto.getRandomValues(new Uint8Array(16));
  return { priv: kp.privateKey, pub, auth, sub: { endpoint: 'https://' + host + '/push/' + P.b64u(crypto.getRandomValues(new Uint8Array(8))), keys: { p256dh: P.b64u(pub), auth: P.b64u(auth) } } };
}
const dev0 = await newDevice('fcm.googleapis.com');
const enc0 = await P.encryptPayload(P.cleanSub(dev0.sub), JSON.stringify({ t: '한글 제목', b: '내용 😀' }));
eq(await recv(enc0, dev0), '{"t":"한글 제목","b":"내용 😀"}', '받는 쪽이 풀 수 있고 한글·이모지가 그대로다');
let big = false; try { await P.encryptPayload(P.cleanSub(dev0.sub), 'x'.repeat(4000)); } catch (e) { big = true; } ok(big, '한 조각을 넘으면 거절');

// ── 검사 ──
ok(P.allowedEndpoint('https://fcm.googleapis.com/fcm/send/abc') && P.allowedEndpoint('https://updates.push.services.mozilla.com/wpush/v2/x') && P.allowedEndpoint('https://web.push.apple.com/Q1') && P.allowedEndpoint('https://wns2-par02p.notify.windows.com/w/?token=x'), '알려진 푸시 서비스는 받는다');
ok(!P.allowedEndpoint('http://fcm.googleapis.com/x') && !P.allowedEndpoint('https://evil.example/x') && !P.allowedEndpoint('https://fcm.googleapis.com.evil.example/x') && !P.allowedEndpoint('https://127.0.0.1/x') && !P.allowedEndpoint('https://fcm.googleapis.com:8443/x') && !P.allowedEndpoint('https://user@fcm.googleapis.com/x') && !P.allowedEndpoint(null), '다른 주소·http·포트·속임수 주소는 거절');
ok(P.cleanSub(dev0.sub) && !P.cleanSub({ endpoint: dev0.sub.endpoint, keys: { p256dh: 'AAAA', auth: dev0.sub.keys.auth } }) && !P.cleanSub({ endpoint: dev0.sub.endpoint, keys: { p256dh: dev0.sub.keys.p256dh, auth: 'AA' } }) && !P.cleanSub({ endpoint: dev0.sub.endpoint }), '열쇠 모양 검사');
eq(P.payloadFor([{ id: 'a', title: 'T', body: 'B' }]), { t: 'T', b: 'B', u: 'inbox', g: 'a' }, '한 개');
eq(P.payloadFor([{ id: 'a', title: 'T1' }, { id: 'b', title: 'T2' }, { id: 'c', title: 'T3' }, { id: 'd', title: 'T4' }]), { t: 'Taloric 알림 4개', b: 'T4', u: 'inbox', g: 'sum' }, '여럿은 한 통');

// ── 가짜 세계 ──
const OTHER = '99999999-2222-3333-4444-555555555555';
db.taloric_push_keys = []; db.taloric_push_subs = []; db.taloric_notifications = [];
const sent = []; let behave = () => 201;
install(async (url, init) => {
  if (/^https:\/\/(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|web\.push\.apple\.com)\//.test(url)) { sent.push({ url, h: init.headers, body: init.body }); return new Response(null, { status: behave(url) }); }
  return null;
});
const pushOf = (url) => sent.filter((s) => s.url === url);

// 열쇠: 처음 부르면 만들고, 다시 부르면 같은 것
let r = await call('/connections/pushkey', {}); ok(r.s === 200 && /^[\w-]{87}$/.test(r.j.key), '공개 열쇠(65바이트)');
const key1 = r.j.key; P._resetKeyCache();
r = await call('/connections/pushkey', {}); eq(r.j.key, key1, '다시 불러도 같은 열쇠(표에서 읽는다)'); eq(db.taloric_push_keys.length, 1, '표에는 한 줄');
r = await w_noauth(); async function w_noauth() { const w = (await import('./worker.js')).default; const x = await w.fetch(new Request('https://w.test/connections/pushkey', { method: 'POST', headers: { origin: 'https://taloric.frenchfries777.com', 'content-type': 'application/json', 'cf-connecting-ip': '7.7.7.7' }, body: '{}' }), env); return { s: x.status }; }
ok(r.s === 401, '로그인 없이는 거절');

// 등록
const devA = await newDevice('fcm.googleapis.com'), devB = await newDevice('updates.push.services.mozilla.com');
r = await call('/connections/pushsub', devA.sub); ok(r.s === 200 && r.j.ok && db.taloric_push_subs.length === 1 && db.taloric_push_subs[0].user_id === uid, '등록');
r = await call('/connections/pushsub', devA.sub); ok(r.j.ok && db.taloric_push_subs.length === 1, '같은 기기를 또 등록해도 한 줄');
r = await call('/connections/pushsub', { endpoint: 'https://evil.example/x', keys: devA.sub.keys }); ok(r.s === 400 && db.taloric_push_subs.length === 1, '이상한 주소는 거절');
db.taloric_push_subs[0].user_id = OTHER; r = await call('/connections/pushsub', devA.sub); ok(db.taloric_push_subs.length === 1 && db.taloric_push_subs[0].user_id === uid, '다른 사람이 쓰던 기기에 로그인하면 이 사람 것이 된다');
await call('/connections/pushsub', devB.sub);
for (let i = 0; i < 6; i++) await call('/connections/pushsub', (await newDevice('fcm.googleapis.com')).sub);
eq(db.taloric_push_subs.filter((s) => s.user_id === uid).length, 5, '한 사람 5개까지(오래된 것부터 밀려난다)');
ok(!db.taloric_push_subs.some((s) => s.endpoint === devA.sub.endpoint), '가장 오래된 기기가 밀려났다');
r = await call('/connections/pushoff', { endpoint: devB.sub.endpoint }); ok(r.j.ok && !db.taloric_push_subs.some((s) => s.endpoint === devB.sub.endpoint), '해제');
r = await call('/connections/pushoff', { endpoint: 'https://fcm.googleapis.com/other' }); ok(r.j.ok, '없는 것을 해제해도 괜찮다');

// ── 크론 ──
db.taloric_push_subs.length = 0; db.taloric_notifications.length = 0;
const dA = await newDevice('fcm.googleapis.com'), dB = await newDevice('updates.push.services.mozilla.com');
await call('/connections/pushsub', dA.sub); await call('/connections/pushsub', dB.sub);
const NOW = Date.now(), mk = (id, o) => db.taloric_notifications.push({ id, user_id: uid, kind: 'follow', title: '제목 ' + id, body: '내용 ' + id, created_at: new Date(NOW - 60000).toISOString(), read_at: null, pushed_at: null, ...o });
mk('n1'); mk('n2', { read_at: new Date().toISOString() }); mk('n3', { created_at: new Date(NOW - 30 * 3600 * 1000).toISOString() }); mk('n4', { user_id: OTHER });
const dd = { rest: (e, path, init) => fetch(e.SUPABASE_URL + '/rest/v1/' + path, { method: (init && init.method) || 'GET', headers: { ...((init && init.headers) || {}) }, body: init && init.body != null ? JSON.stringify(init.body) : undefined }).then(async (x) => { if (!x.ok) throw Object.assign(new Error('db ' + x.status), { status: x.status }); const t = await x.text(); return t ? JSON.parse(t) : null; }) };
let st = await P.pushTick(env, dd, NOW);
eq([st.picked, st.sent], [2, 2], '안 읽은 24시간 안의 것만 집고(n1, n4) 기기 둘에 보낸다');
eq(db.taloric_notifications.filter((x) => x.pushed_at).map((x) => x.id).sort(), ['n1', 'n4'], '읽은 것·오래된 것은 건드리지 않는다. 기기가 없는 사람(n4)의 것은 보냄 표시만');
const gA = pushOf(dA.sub.endpoint)[0], gB = pushOf(dB.sub.endpoint)[0];
ok(gA && gB && !pushOf(dA.sub.endpoint)[1], '기기마다 한 통');
eq(JSON.parse(await recv(gA.body, dA)), { t: '제목 n1', b: '내용 n1', u: 'inbox', g: 'n1' }, '기기 A 가 받은 글');
eq(JSON.parse(await recv(gB.body, dB)).t, '제목 n1', '기기 B 도 같은 글(각자 열쇠로)');
ok(gA.h['content-encoding'] === 'aes128gcm' && gA.h.ttl === '86400' && /^vapid t=[\w-]+\.[\w-]+\.[\w-]+, k=[\w-]{87}$/.test(gA.h.authorization), '머리말: 암호 방식, TTL, VAPID');
// VAPID 서명을 공개 열쇠로 확인
{ const [, t, k] = /^vapid t=([^,]+), k=(.+)$/.exec(gA.h.authorization), [h, c, s] = t.split('.'), pub = P.unb64u(k);
  const vk = await crypto.subtle.importKey('raw', pub, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
  ok(await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, vk, P.unb64u(s), new TextEncoder().encode(h + '.' + c)), 'VAPID 서명이 공개 열쇠로 맞는다');
  const cl = JSON.parse(new TextDecoder().decode(P.unb64u(c))); eq(cl.aud, 'https://fcm.googleapis.com', 'aud 는 푸시 서버 주소'); ok(cl.exp > NOW / 1000 && cl.exp - NOW / 1000 <= 86400 && cl.sub, '만료 24시간 안, sub 있음');
  eq(k, key1, '열쇠는 아까 그것'); }
sent.length = 0; st = await P.pushTick(env, dd, NOW + 1000); eq([st.picked, st.sent, sent.length], [0, 0, 0], '두 번째 크론은 아무것도 다시 보내지 않는다');

// 한꺼번에 쌓이면 한 통
for (let i = 5; i <= 9; i++) mk('n' + i);
sent.length = 0; st = await P.pushTick(env, dd, NOW + 2000);
eq(sent.length, 2, '5개가 쌓여도 기기마다 한 통'); eq(JSON.parse(await recv(pushOf(dA.sub.endpoint)[0].body, dA)).t, 'Taloric 알림 5개', '묶음 글');
// 3개 이하는 따로
mk('m1'); mk('m2'); sent.length = 0; await P.pushTick(env, dd, NOW + 3000); eq(pushOf(dA.sub.endpoint).length, 2, '3개 이하는 하나씩');

// 죽은 기기·실패
mk('g1'); behave = (u) => (u === dA.sub.endpoint ? 410 : u === dB.sub.endpoint ? 500 : 201);
st = await P.pushTick(env, dd, NOW + 4000);
ok(!db.taloric_push_subs.some((s) => s.endpoint === dA.sub.endpoint), '410 을 준 기기는 지운다');
eq(db.taloric_push_subs.find((s) => s.endpoint === dB.sub.endpoint).fail_count, 1, '500 은 실패 횟수만 올린다');
for (let i = 0; i < 9; i++) { mk('f' + i); await P.pushTick(env, dd, NOW + 5000 + i); }
ok(!db.taloric_push_subs.some((s) => s.endpoint === dB.sub.endpoint), '10번 연속 실패하면 지운다');
behave = () => 201;
// 성공하면 실패 횟수 0
const dC = await newDevice('web.push.apple.com'); await call('/connections/pushsub', dC.sub); db.taloric_push_subs.find((s) => s.endpoint === dC.sub.endpoint).fail_count = 3;
mk('z1'); await P.pushTick(env, dd, NOW + 9000); eq(db.taloric_push_subs.find((s) => s.endpoint === dC.sub.endpoint).fail_count, 0, '성공하면 실패 횟수를 지운다');
// 설정 「알림」에서 끈 종류는 잠금화면으로 안 보내고(보냄 표시만), 다른 종류는 그대로 보낸다
db.taloric_settings = [{ user_id: uid, notify_off: ['follow'] }];
sent.length = 0; mk('mu1'); mk('mu2', { kind: 'change' }); st = await P.pushTick(env, dd, NOW + 9200);
ok(db.taloric_notifications.find((x) => x.id === 'mu1').pushed_at, '끈 종류도 보냄 표시는 한다(나중에 켜도 옛 알림이 쏟아지지 않게)');
ok(sent.length > 0 && sent.every((s) => true), '끄지 않은 종류는 보낸다'); eq(JSON.parse(await recv(pushOf(dC.sub.endpoint)[0] ? pushOf(dC.sub.endpoint)[0].body : sent[0].body, dC)).g, 'mu2', '끈 종류(mu1)는 빠지고 mu2 만');
eq([P.mutedBy(['sched'], 'schedule_fail'), P.mutedBy(['sched'], 'change'), P.mutedBy([], 'follow'), P.mutedBy(null, 'site')], [true, false, false, false], '종류→묶음 표');
db.taloric_settings = [];
// 끄기·SQL 전
sent.length = 0; mk('o1'); st = await P.pushTick({ ...env, PUSH: 'off' }, dd, NOW + 9500); ok(sent.length === 0 && !db.taloric_notifications.find((x) => x.id === 'o1').pushed_at, 'PUSH=off 면 아무것도 안 한다');
const miss = { rest: async () => { throw Object.assign(new Error('db 400'), { status: 400 }); } };
eq(await P.pushTick(env, miss, NOW), { picked: 0, sent: 0, gone: 0, failed: 0 }, 'SQL 이 아직 없으면(열이 없으면) 조용히 끝난다');
// 환경 변수 열쇠가 우선
{ const g = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign']), j = await crypto.subtle.exportKey('jwk', g.privateKey);
  const k = await P.loadKeys({ VAPID_PUBLIC: 'PUB', VAPID_PRIVATE: j.d }, miss); eq(k, { pub: 'PUB', d: j.d }, '환경 변수 열쇠가 있으면 그것을 쓴다(표를 읽지 않는다)'); }
console.log('push.test.mjs: ' + n + ' passed');
