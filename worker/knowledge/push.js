// 앱을 닫아도 오는 알림(웹 푸시). 지켜보기·예약·감시 결과가 알림함(taloric_notifications)에 쌓이면, 10분 크론이 아직 안 보낸 것만 골라
// 이 사람이 허락한 기기(taloric_push_subs)의 잠금화면으로 보낸다. 알림을 만드는 쪽(Supabase 함수·Worker)은 건드리지 않는다.
// 이 파일이 하는 일: ① VAPID 키(서버가 처음 한 번 만들어 taloric_push_keys 에 둔다. 환경 변수 VAPID_PUBLIC·VAPID_PRIVATE 가 있으면 그것이 우선)
//   ② 기기 등록·해제 길(/connections/pushkey, pushsub, pushoff) ③ RFC 8291(aes128gcm) 암호화와 RFC 8292(VAPID) 서명 ④ 크론에서 보내는 pushTick.
// 원칙: 알림 허용은 브라우저 권한창이 전부(설정 스위치 없음). 이미 읽은 알림·24시간 지난 알림은 보내지 않는다. 한 번에 많이 쌓이면 한 통으로 묶는다.
//       등록 주소는 알려진 푸시 서비스 주소만 받는다(서버가 그 주소로 요청을 보내므로 아무 주소나 받으면 안 된다).
//       받는 쪽이 사라졌다고(404·410) 하면 그 기기를 지운다. PUSH=off 로 끈다.
// 확인 못 한 것: 실제 크롬·사파리·파이어폭스 푸시 서버로 보낸 결과(이 환경은 바깥 접속이 막혀 있어 가짜 서버와 RFC 8291 부록 A 의 값으로만 시험했다).
import { registerRoute } from './connections.js';

export const PUSH_LIMITS = { subsPerUser: 5, perTick: 100, perUserTick: 3, ageMs: 24 * 3600 * 1000, ttl: 86400, failStop: 10, bodyMax: 140, titleMax: 80 };
const UA_ALLOW = [/^fcm\.googleapis\.com$/, /^updates\.push\.services\.mozilla\.com$/, /(^|\.)push\.apple\.com$/, /(^|\.)notify\.windows\.com$/, /^updates-autopush\.(stage\.)?mozaws\.net$/];
const enc = new TextEncoder();

// ---------------- base64url ----------------
export const b64u = (buf) => { const a = new Uint8Array(buf); let s = ''; for (let i = 0; i < a.length; i++) s += String.fromCharCode(a[i]); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
export const unb64u = (s) => { s = String(s || '').replace(/-/g, '+').replace(/_/g, '/'); s += '='.repeat((4 - (s.length % 4)) % 4); const r = atob(s), a = new Uint8Array(r.length); for (let i = 0; i < r.length; i++) a[i] = r.charCodeAt(i); return a; };
const cat = (...parts) => { const n = parts.reduce((t, p) => t + p.length, 0), o = new Uint8Array(n); let i = 0; for (const p of parts) { o.set(p, i); i += p.length; } return o; };
const iso = (ms) => new Date(ms).toISOString();
const clip = (s, n) => { s = String(s == null ? '' : s).replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1) + '…' : s; };

// ---------------- 등록 값 검사 ----------------
export function allowedEndpoint(u) {
  try { const p = new URL(String(u)); return p.protocol === 'https:' && !p.port && !p.username && !p.password && String(u).length <= 700 && UA_ALLOW.some((r) => r.test(p.hostname)); } catch (e) { return false; }
}
// → { endpoint, p256dh, auth } 또는 null
export function cleanSub(b) {
  if (!b || typeof b !== 'object' || !b.keys || typeof b.keys !== 'object') return null;
  if (!allowedEndpoint(b.endpoint)) return null;
  let k, a; try { k = unb64u(b.keys.p256dh); a = unb64u(b.keys.auth); } catch (e) { return null; }
  if (k.length !== 65 || k[0] !== 4 || a.length !== 16) return null;
  return { endpoint: String(b.endpoint), p256dh: b64u(k), auth: b64u(a) };
}

// ---------------- VAPID 키 ----------------
let keyCache = null;
async function makeKeys() {
  const kp = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign']);
  const j = await crypto.subtle.exportKey('jwk', kp.privateKey);
  return { pub: b64u(cat(Uint8Array.of(4), unb64u(j.x), unb64u(j.y))), d: j.d };
}
export async function loadKeys(env, d) {
  if (env.VAPID_PUBLIC && env.VAPID_PRIVATE) return { pub: String(env.VAPID_PUBLIC), d: String(env.VAPID_PRIVATE) };
  if (keyCache) return keyCache;
  const read = async () => { const r = await d.rest(env, 'taloric_push_keys?select=public_key,private_d&id=eq.1&limit=1'); return r && r[0] ? { pub: r[0].public_key, d: r[0].private_d } : null; };
  let k = await read();
  if (!k) {
    const n = await makeKeys();
    await d.rest(env, 'taloric_push_keys?on_conflict=id', { method: 'POST', headers: { prefer: 'resolution=ignore-duplicates,return=minimal' }, body: { id: 1, public_key: n.pub, private_d: n.d } });
    k = await read();   // 동시에 만든 쪽이 있으면 먼저 들어간 것이 이긴다
  }
  if (k) keyCache = k;
  return k;
}
export const _resetKeyCache = () => { keyCache = null; };

// ---------------- VAPID(RFC 8292) ----------------
export async function vapidHeader(keys, endpoint, subject, nowMs) {
  const pub = unb64u(keys.pub);
  const jwk = { kty: 'EC', crv: 'P-256', x: b64u(pub.slice(1, 33)), y: b64u(pub.slice(33, 65)), d: keys.d, ext: true };
  const key = await crypto.subtle.importKey('jwk', jwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const head = b64u(enc.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const claims = b64u(enc.encode(JSON.stringify({ aud: new URL(endpoint).origin, exp: Math.floor((nowMs || Date.now()) / 1000) + 12 * 3600, sub: subject })));
  const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, enc.encode(head + '.' + claims));   // WebCrypto 는 r||s 64바이트(JWS 모양)로 준다
  return 'vapid t=' + head + '.' + claims + '.' + b64u(sig) + ', k=' + keys.pub;
}

// ---------------- 내용 암호화(RFC 8291, aes128gcm) ----------------
// opts.eph / opts.salt 는 시험이 RFC 부록 A 의 값을 넣을 때만 쓴다.
export async function encryptPayload(sub, plain, opts) {
  const o = opts || {}, ua = unb64u(sub.p256dh), authSecret = unb64u(sub.auth);
  const uaKey = await crypto.subtle.importKey('raw', ua, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  let eph;
  if (o.eph) eph = { privateKey: await crypto.subtle.importKey('jwk', o.eph.jwk, { name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveBits']), pub: unb64u(o.eph.pub) };
  else { const kp = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']); eph = { privateKey: kp.privateKey, pub: new Uint8Array(await crypto.subtle.exportKey('raw', kp.publicKey)) }; }
  const secret = await crypto.subtle.deriveBits({ name: 'ECDH', public: uaKey }, eph.privateKey, 256);
  const hk = (salt, ikm, info, bits) => crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']).then((k) => crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, k, bits)).then((x) => new Uint8Array(x));
  const ikm = await hk(authSecret, new Uint8Array(secret), cat(enc.encode('WebPush: info\0'), ua, eph.pub), 256);
  const salt = o.salt ? unb64u(o.salt) : crypto.getRandomValues(new Uint8Array(16));
  const cek = await hk(salt, ikm, enc.encode('Content-Encoding: aes128gcm\0'), 128);
  const nonce = await hk(salt, ikm, enc.encode('Content-Encoding: nonce\0'), 96);
  const data = typeof plain === 'string' ? enc.encode(plain) : plain;
  if (data.length > 3800) throw new Error('payload');   // 한 조각(4096)에 들어가야 한다
  const aes = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt']);
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, aes, cat(data, Uint8Array.of(2))));
  return cat(salt, Uint8Array.of(0, 0, 16, 0), Uint8Array.of(eph.pub.length), eph.pub, ct);
}

// ---------------- 보내기 ----------------
// → 'ok' | 'gone'(받는 쪽이 없다고 함) | 'fail'
export async function sendOne(env, keys, sub, payloadObj, now) {
  if (!allowedEndpoint(sub.endpoint)) return 'gone';
  try {
    const body = await encryptPayload(sub, JSON.stringify(payloadObj));
    const r = await fetch(sub.endpoint, { method: 'POST', headers: { authorization: await vapidHeader(keys, sub.endpoint, env.VAPID_SUBJECT || 'https://taloric.frenchfries777.com', now), 'content-encoding': 'aes128gcm', 'content-type': 'application/octet-stream', ttl: String(PUSH_LIMITS.ttl), urgency: 'normal' }, body });
    if (r.status >= 200 && r.status < 300) return 'ok';
    return r.status === 404 || r.status === 410 ? 'gone' : 'fail';
  } catch (e) { return 'fail'; }
}

// 알림 종류 묶음(설정 「알림」 화면과 같은 표: js/notify.js). 사람이 끈 묶음의 알림은 잠금화면으로 보내지 않는다(알림함에는 그대로 쌓인다).
export const KIND_GROUP = { created: 'watch', change: 'watch', unreadable: 'watch', schedule: 'sched', schedule_fail: 'sched', follow: 'follow', site: 'site' };
export function mutedBy(off, kind) { return Array.isArray(off) && off.indexOf(KIND_GROUP[kind] || kind) >= 0; }

// 알림 한 줄 → 잠금화면에 뜰 글. 눌렀을 때 열 곳은 늘 알림함이다(u).
export function payloadFor(rows) {
  if (rows.length === 1) { const r = rows[0]; return { t: clip(r.title, PUSH_LIMITS.titleMax) || 'Taloric', b: clip(r.body, PUSH_LIMITS.bodyMax), u: 'inbox', g: String(r.id || '') }; }
  return { t: 'Taloric 알림 ' + rows.length + '개', b: clip(rows[rows.length - 1].title, PUSH_LIMITS.bodyMax), u: 'inbox', g: 'sum' };
}

// ---------------- 길 ----------------
const bodyOf = (b, s) => ({ body: b, s });
registerRoute('pushkey', async (env, d) => {
  if (String(env.PUSH || '') === 'off') return bodyOf({ error: 'off' });
  try { const k = await loadKeys(env, d); return k ? bodyOf({ key: k.pub }) : bodyOf({ error: 'off' }); } catch (e) { return bodyOf({ error: 'off' }); }
});
registerRoute('pushsub', async (env, d, uid, b) => {
  if (String(env.PUSH || '') === 'off') return bodyOf({ error: 'off' });
  const s = cleanSub(b);
  if (!s) return bodyOf({ error: 'bad' }, 400);
  try {
    await d.rest(env, 'taloric_push_subs?endpoint=eq.' + encodeURIComponent(s.endpoint), { method: 'DELETE', headers: { prefer: 'return=minimal' } });   // 같은 기기가 다른 사람으로 로그인하면 그 사람 것이 된다
    const mine = (await d.rest(env, 'taloric_push_subs?select=id&user_id=eq.' + uid + '&order=created_at.asc&limit=50')) || [];
    for (const old of mine.slice(0, Math.max(0, mine.length - (PUSH_LIMITS.subsPerUser - 1)))) await d.rest(env, 'taloric_push_subs?id=eq.' + old.id, { method: 'DELETE', headers: { prefer: 'return=minimal' } });
    await d.rest(env, 'taloric_push_subs', { method: 'POST', headers: { prefer: 'return=minimal' }, body: { user_id: uid, endpoint: s.endpoint, p256dh: s.p256dh, auth: s.auth } });
    return bodyOf({ ok: true });
  } catch (e) { return bodyOf({ error: 'fail' }, 500); }
});
registerRoute('pushoff', async (env, d, uid, b) => {
  const ep = String((b && b.endpoint) || '');
  if (!ep || ep.length > 700) return bodyOf({ error: 'bad' }, 400);
  try { await d.rest(env, 'taloric_push_subs?endpoint=eq.' + encodeURIComponent(ep) + '&user_id=eq.' + uid, { method: 'DELETE', headers: { prefer: 'return=minimal' } }); return bodyOf({ ok: true }); } catch (e) { return bodyOf({ error: 'fail' }, 500); }
});

// ---------------- 크론 ----------------
// 안 읽었고 아직 안 보낸 24시간 안의 알림을 집어(pushed_at 을 먼저 적어 두 번 보내지 않게 한다) 등록된 기기로 보낸다.
// 아직 SQL 이 안 들어가 열·표가 없으면 조용히 끝난다.
export async function pushTick(env, d, now) {
  const st = { picked: 0, sent: 0, gone: 0, failed: 0 };
  if (String(env.PUSH || '') === 'off') return st;
  now = now || Date.now();
  let rows;
  try { rows = await d.rest(env, 'taloric_notifications?select=id,user_id,kind,title,body,created_at&pushed_at=is.null&read_at=is.null&created_at=gte.' + encodeURIComponent(iso(now - PUSH_LIMITS.ageMs)) + '&order=created_at.asc&limit=' + PUSH_LIMITS.perTick); } catch (e) { return st; }
  if (!rows || !rows.length) return st;
  const users = [...new Set(rows.map((r) => r.user_id))];
  const subs = (await d.rest(env, 'taloric_push_subs?select=id,user_id,endpoint,p256dh,auth,fail_count&user_id=in.(' + users.join(',') + ')&limit=500').catch(() => null)) || [];
  const by = new Map(); for (const s of subs) { if (!by.has(s.user_id)) by.set(s.user_id, []); by.get(s.user_id).push(s); }
  // 먼저 집는다(기기가 없는 사람의 것도 "보냄" 표시를 해 둔다: 나중에 기기를 등록해도 옛 알림이 한꺼번에 쏟아지지 않게)
  const claimed = [];
  for (const r of rows) {
    const got = await d.rest(env, 'taloric_notifications?id=eq.' + r.id + '&pushed_at=is.null', { method: 'PATCH', headers: { prefer: 'return=representation' }, body: { pushed_at: iso(now) } }).catch(() => null);
    if (got && got.length) claimed.push(r);
  }
  st.picked = claimed.length;
  const targets = users.filter((u) => by.has(u) && by.get(u).length);
  if (!targets.length) return st;
  // 종류를 끈 사람(열이 아직 없으면 아무도 안 끈 것으로 본다)
  const offBy = new Map();
  const prefs = (await d.rest(env, 'taloric_settings?select=user_id,notify_off&user_id=in.(' + targets.join(',') + ')&limit=500').catch(() => null)) || [];
  for (const p of prefs) offBy.set(p.user_id, p.notify_off);
  const keys = await loadKeys(env, d).catch(() => null);
  if (!keys) return st;
  for (const u of targets) {
    const mine = claimed.filter((r) => r.user_id === u && !mutedBy(offBy.get(u), r.kind));
    if (!mine.length) continue;
    const msgs = mine.length > PUSH_LIMITS.perUserTick ? [payloadFor(mine)] : mine.map((r) => payloadFor([r]));
    for (const sub of by.get(u)) {
      let alive = true, anyOk = false;
      for (const m of msgs) {
        const res = await sendOne(env, keys, sub, m, now);
        if (res === 'ok') { st.sent++; anyOk = true; } else if (res === 'gone') { st.gone++; alive = false; break; } else st.failed++;
      }
      if (!alive) { await d.rest(env, 'taloric_push_subs?id=eq.' + sub.id, { method: 'DELETE', headers: { prefer: 'return=minimal' } }).catch(() => null); continue; }
      if (anyOk && sub.fail_count) await d.rest(env, 'taloric_push_subs?id=eq.' + sub.id, { method: 'PATCH', headers: { prefer: 'return=minimal' }, body: { fail_count: 0 } }).catch(() => null);
      else if (!anyOk) {
        const n = (sub.fail_count || 0) + 1;
        if (n >= PUSH_LIMITS.failStop) await d.rest(env, 'taloric_push_subs?id=eq.' + sub.id, { method: 'DELETE', headers: { prefer: 'return=minimal' } }).catch(() => null);
        else await d.rest(env, 'taloric_push_subs?id=eq.' + sub.id, { method: 'PATCH', headers: { prefer: 'return=minimal' }, body: { fail_count: n } }).catch(() => null);
      }
    }
  }
  return st;
}
