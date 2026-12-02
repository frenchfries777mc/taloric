// 새 로그인+허용 서비스 시험이 함께 쓰는 도우미: 관리자가 앱 정보를 넣고 → 로그인 주소 → (서비스가 돌려보낸 척) 콜백 → 끝내기까지 한 번에 한다.
import w from './worker.js';
import { db, call, env, uid } from './connfake.mjs';
const W = 'https://w.test', NEXT = 'https://taloric.frenchfries777.com/connect.html';
const sha = async (s) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))].map((x) => x.toString(16).padStart(2, '0')).join('');
let ip = 0;
export async function linkOAuth(service, id, secret, code = 'good-code') {
  db.taloric_oauth_apps = db.taloric_oauth_apps || []; env.ADMIN_USER_IDS = uid;
  await call('/connections/oauthapp', { service, client_id: id, client_secret: secret });
  const stv = 'ab'.repeat(12), start = await call('/connections/oauthstart', { service, st_hash: await sha(stv), next: NEXT });
  if (!start.j || !start.j.url) return { err: 'start', start };
  const u = new URL(start.j.url);
  const res = await w.fetch(new Request(W + '/connections/callback?state=' + encodeURIComponent(u.searchParams.get('state')) + '&code=' + code, { method: 'GET', headers: { 'cf-connecting-ip': '7.7.7.' + (ip++ % 250) } }), env, { waitUntil() {} });
  const loc = res.headers.get('location') || '';
  if (!/#oacb=v1\./.test(loc)) return { err: loc.split('#oacb=')[1] || 'cb', authUrl: u };
  const r = await call('/connections/oauthfinish', { ticket: loc.split('#oacb=')[1], st: stv });
  return { r: r.j, s: r.s, authUrl: u };
}
