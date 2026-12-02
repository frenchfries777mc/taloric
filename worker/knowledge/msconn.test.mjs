// 실행: node worker/knowledge/msconn.test.mjs   (Microsoft 는 가짜)
import assert from 'node:assert';
import { db, call, install, json, env } from './connfake.mjs';
import { decrypt } from './connections.js';
import { linkOAuth } from './oauthfake.mjs';
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
const ID = '11111111-2222-4333-8444-555555555555', SEC = 'abC8Q~secretvalue.xyz', RT = '0.AXEA' + 'r'.repeat(900), seen = { urls: [], authToDl: [] };
install(async (url, init, body, h) => {
  const u = new URL(url);
  if (u.hostname === 'login.microsoftonline.com' && u.pathname === '/common/oauth2/v2.0/token') {
    const f = new URLSearchParams(String(init.body));
    if (f.get('client_id') !== ID || f.get('client_secret') !== SEC) return json({ error: 'invalid_client' }, 401);
    if (f.get('grant_type') === 'refresh_token') return f.get('refresh_token') === RT && /Calendars.Read/.test(f.get('scope')) ? json({ access_token: 'MSAT' }) : json({ error: 'invalid_grant' }, 400);
    return f.get('code') === 'good-code' ? json({ access_token: 'MSAT', refresh_token: RT, scope: 'x' }) : json({ error: 'invalid_grant' }, 400);
  }
  if (u.hostname === 'files.sharepoint.com' || u.hostname === 'evil.example.com') { seen.authToDl.push(h.authorization || ''); return new Response('안녕하세요 파일 내용입니다'); }
  if (u.hostname !== 'graph.microsoft.com') return null;
  seen.urls.push(u.pathname + u.search);
  if (h.authorization !== 'Bearer MSAT') return json({}, 401);
  const p = u.pathname;
  if (p === '/v1.0/me') return json({ displayName: '프라이', mail: 'secret@example.com' });
  if (p === '/v1.0/me/calendarView') return json({ value: [{ subject: '회의', start: { dateTime: '2026-12-03T10:00:00.0000000' }, end: { dateTime: '2026-12-03T11:00:00.0000000' }, location: { displayName: '3층' }, isAllDay: false }, { subject: '취소됨', isCancelled: true }, { start: { dateTime: '2026-12-04T00:00:00' }, isAllDay: true }] });
  if (p === '/v1.0/me/drive/recent' || p.includes('/search(')) return json({ value: [{ id: 'FILE1', name: 'notes.txt', size: 100 }, { id: 'FILE2', name: '폴더', folder: {} }, { id: 'FILE3', name: 'photo.png', size: 5 }, { id: 'FILE4', name: 'huge.txt', size: 3000000 }] });
  if (p === '/v1.0/me/drive/items/FILE1') return json({ name: 'notes.txt', size: 100 });
  if (p === '/v1.0/me/drive/items/FILE3') return json({ name: 'photo.png', size: 5 });
  if (p === '/v1.0/me/drive/items/FILE4') return json({ name: 'huge.txt', size: 3000000 });
  if (p === '/v1.0/me/drive/items/FILE1/content') return new Response(null, { status: 302, headers: { location: 'https://files.sharepoint.com/dl/abc' } });
  return null;
});
let r = await linkOAuth('microsoft', ID, SEC);
ok(r.r && r.r.ok && r.r.label === '프라이' && r.authUrl.origin === 'https://login.microsoftonline.com' && r.authUrl.searchParams.get('scope') === 'offline_access User.Read Calendars.Read Files.Read', '연결(읽기 권한만)');
ok((await decrypt(env, db.taloric_connections[0].tok_enc)) === ID + ':' + SEC + ':' + RT && !JSON.stringify(db.taloric_connections).includes('secret@example.com'), '긴 리프레시 토큰도 저장, 이메일은 저장하지 않는다');
r = await call('/connections/msread', { kind: 'calendar', days: 3 }); ok(r.j.days === 3 && r.j.items.length === 2 && r.j.items[0].where === '3층' && r.j.items[1].title === '(제목 없음)' && r.j.items[1].allDay, '일정(취소된 것은 뺀다)');
r = await call('/connections/msread', { kind: 'calendar', days: 999 }); ok(r.j.days === 31, '기간은 31일까지');
r = await call('/connections/msread', { kind: 'files', q: '' }); ok(r.j.items.length === 4 && r.j.items[1].folder && seen.urls.some((x) => x.includes('/me/drive/recent')), '최근 파일');
r = await call('/connections/msread', { kind: 'files', q: "회의록'); drop" }); ok(r.j.items.length === 4 && seen.urls.some((x) => x.includes('/search(q=') && !x.includes("'%29")), '검색어의 따옴표·괄호는 지운다');
r = await call('/connections/msread', { kind: 'read', id: 'FILE1' }); ok(r.j.status === 'ok' && r.j.text === '안녕하세요 파일 내용입니다' && seen.authToDl[0] === '', '글 파일 읽기(다운로드 주소에는 토큰을 보내지 않는다)');
r = await call('/connections/msread', { kind: 'read', id: 'FILE3' }); ok(r.j.status === 'notext', '글 파일이 아니면 읽지 않는다');
r = await call('/connections/msread', { kind: 'read', id: 'FILE4' }); ok(r.j.status === 'big', '2MB 넘는 파일');
r = await call('/connections/msread', { kind: 'read', id: '../x' }); ok(r.s === 400, '이상한 아이디');
r = await call('/connections/msread', { kind: 'send' }); ok(r.s === 400, '읽기 말고는 없다');
const lim = await Promise.all(Array.from({ length: 25 }, () => call('/connections/msread', { kind: 'calendar' }))); ok(lim.some((x) => x.s === 429), '분당 한도');
await call('/connections/remove', { service: 'microsoft' }); r = await call('/connections/msread', { kind: 'calendar' }); ok(r.j.error === 'unlinked', '해제');
console.log('msconn.test.mjs OK (' + n + ')');
