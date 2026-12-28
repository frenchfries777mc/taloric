// 실행: node worker/knowledge/dropboxconn.test.mjs   (Dropbox API 는 가짜. 실제로는 아무데도 부르지 않는다)
// 연결(액세스 토큰, 리프레시 모양), 폴더 보기, 글 올리기 계획·실행(카드 한 번만, 지문, 덮어쓰기 없음), 이상한 경로 거절, 한도, 토큰 비노출.
import assert from 'node:assert';
import { db, call, install, json, uid } from './connfake.mjs';
import { cleanPath } from './dropboxconn.js';
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
const AT = 'sl.' + 'aBcDeFgHiJ'.repeat(5), RT = 'appkey12345:appsecret99:' + 'rEfReSh_-'.repeat(6);
const dbx = { calls: [], uploads: [], refreshed: 0, taken: new Set(['/memo/taken.txt']) };
install(async (url, init, body, h) => {
  const raw = init && init.body;
  if (url === 'https://api.dropboxapi.com/oauth2/token') { dbx.refreshed++; return h.authorization === 'Basic ' + btoa('appkey12345:appsecret99') && /refresh_token=rEfReSh/.test(String(raw)) ? json({ access_token: AT }) : json({ error: 'invalid_grant' }, 400); }
  if (!url.startsWith('https://api.dropboxapi.com') && !url.startsWith('https://content.dropboxapi.com')) return null;
  const p = new URL(url).pathname; dbx.calls.push({ p, auth: h.authorization });
  if (h.authorization !== 'Bearer ' + AT) return json({ error: 'invalid_access_token' }, 401);
  if (p === '/2/users/get_current_account') return json({ name: { display_name: '프라이' }, email: 'secret@example.com' });
  if (p === '/2/files/list_folder') return body.path === '/nope' ? json({ error: 'path/not_found' }, 409) : json({ entries: [{ '.tag': 'folder', name: '메모' }, { '.tag': 'file', name: 'a.txt', size: 12, server_modified: '2026-11-30T00:00:00Z' }, { '.tag': 'file' }], has_more: false });
  if (p === '/2/files/upload' || p === '/2/files/download') { if (/[^\x00-\xff]/.test(h['dropbox-api-arg'] || '')) return json({ error: 'bad header' }, 400); }   // 진짜 HTTP 머리글처럼 한글이 그대로 들어 있으면 거절
  if (p === '/2/files/upload' && dbx.noScope) return json({ error_summary: 'missing_scope/', error: { '.tag': 'missing_scope', required_scope: 'files.content.write' } }, 401);
  if (p === '/2/files/upload') {
    const arg = JSON.parse(h['dropbox-api-arg']); const dup = dbx.taken.has(arg.path.toLowerCase());
    dbx.uploads.push({ arg, text: new TextDecoder().decode(raw) });
    return json({ path_display: dup && arg.autorename ? arg.path.replace('.txt', ' (1).txt') : arg.path });
  }
  if (p === '/2/files/search_v2') return json({ matches: body.query === '없는파일' ? [] : [{ metadata: { metadata: { '.tag': 'file', name: 'pic.png', path_display: '/pic.png' } } }, { metadata: { metadata: { '.tag': 'file', name: 'notes.txt', path_display: '/메모/notes.txt' } } }] });
  if (p === '/2/files/download') {
    const arg = JSON.parse(h['dropbox-api-arg']); dbx.downloads = (dbx.downloads || []).concat(arg.path);
    if (arg.path === '/없음.txt') return json({ error: 'path/not_found' }, 409);
    if (arg.path === '/큰.txt') return new Response('x', { headers: { 'dropbox-api-result': JSON.stringify({ name: 'big.txt', size: 5000000, path_display: '/big.txt' }) } });
    return new Response(arg.path === '/긴.txt' ? 'a'.repeat(30000) : '오늘 할 일\n- 장보기', { headers: { 'dropbox-api-result': JSON.stringify({ name: arg.path.split('/').pop(), size: 30, path_display: arg.path }).replace(/[\u007f-\uffff]/g, (c) => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0')) } });
  }
  return null;
});
ok(cleanPath('메모/a.txt') === '/메모/a.txt' && cleanPath('//a///b.txt') === '/a/b.txt' && cleanPath('/a/../b') === null && cleanPath('/a/b?.txt') === null && cleanPath('') === '', '경로 정리');
let r = await call('/connections/put', { service: 'dropbox', token: 'short' }); ok(r.j.error === 'token' || r.j.error === 'rejected', '짧은 토큰');
r = await call('/connections/put', { service: 'dropbox', token: 'sl.' + 'z'.repeat(60) }); ok(r.j.error === 'rejected', '틀린 토큰은 401 → 거절');
r = await call('/connections/put', { service: 'dropbox', token: AT }); ok(r.j.ok && r.j.label === '프라이', '연결(표시 이름이 이름표)');
ok(!JSON.stringify(db.taloric_connections).includes(AT) && !JSON.stringify(db.taloric_connections).includes('secret@example.com') && !JSON.stringify((await call('/connections/list', {})).j).includes(AT), '토큰은 암호문, 이메일은 저장하지 않는다');
r = await call('/connections/put', { service: 'dropbox', token: RT }); ok(r.j.ok && dbx.refreshed >= 1, '앱키:앱시크릿:리프레시토큰 도 연결(액세스 토큰으로 바꿔 쓴다)');
r = await call('/connections/dropboxlist', {}); ok(r.j.items.length === 2 && r.j.items[0].folder === true && r.j.items[1].size === 12 && dbx.refreshed >= 2, '폴더 보기(이상한 줄은 뺀다), 리프레시는 쓸 때마다 새 액세스 토큰');
r = await call('/connections/dropboxlist', { path: '/nope' }); ok(r.j.error === 'nofound', '없는 폴더');
r = await call('/connections/dropboxlist', { path: '/a/../b' }); ok(r.s === 400, '상위 폴더 경로는 거절');
r = await call('/connections/dropboxplan', { path: '/메모/', text: '내용' }); ok(r.j.status === 'blocked', '파일 이름이 없으면 막는다');
r = await call('/connections/dropboxplan', { path: '/메모/a.txt', text: '  ' }); ok(r.j.status === 'blocked', '빈 내용');
r = await call('/connections/dropboxplan', { path: '/메모/a.txt', text: 'x'.repeat(40001) }); ok(r.j.status === 'blocked', '4만 자 초과');
r = await call('/connections/dropboxplan', { path: '메모/new.txt', text: '안녕\n하세요' }); const planU = r.j;
ok(planU.status === 'plan' && planU.path === '/메모/new.txt' && planU.size === 16 && dbx.uploads.length === 0, '올리기 카드: 누르기 전엔 올리지 않는다');
r = await call('/connections/dropboxrun', { plan_id: planU.plan_id, hash: 'f'.repeat(64) }); ok(r.s === 410 && dbx.uploads.length === 0, '지문이 다르면 거절');
r = await call('/connections/dropboxrun', { plan_id: planU.plan_id, hash: planU.hash }); ok(r.j.ok && r.j.path === '/메모/new.txt' && !r.j.renamed && dbx.uploads[0].arg.mode === 'add' && dbx.uploads[0].arg.autorename === true && dbx.uploads[0].text === '안녕\n하세요', '올리기 실행(덮어쓰기 없는 모드)');
r = await call('/connections/dropboxrun', { plan_id: planU.plan_id, hash: planU.hash }); ok(r.s === 409 && dbx.uploads.length === 1, '두 번 눌러도 한 번만');
r = await call('/connections/dropboxplan', { path: '/memo/taken.txt', text: 'again' }); const planT = r.j;
r = await call('/connections/dropboxrun', { plan_id: planT.plan_id, hash: planT.hash }); ok(r.j.ok && r.j.renamed === true && r.j.path === '/memo/taken (1).txt', '같은 이름이 있으면 새 이름으로(덮어쓰지 않는다)');
r = await call('/connections/dropboxplan', { path: '/a.txt', text: '나중에' }); const planL = r.j;
await call('/connections/put', { service: 'dropbox', token: AT });
r = await call('/connections/dropboxrun', { plan_id: planL.plan_id, hash: planL.hash }); ok(r.j.error === 'changed' && dbx.uploads.length === 2, '그새 연결을 바꿨으면 계획은 못 쓴다');
r = await call('/connections/dropboxplan', { path: '/s.txt', text: '권한' }); const planS = r.j; dbx.noScope = true;
r = await call('/connections/dropboxrun', { plan_id: planS.plan_id, hash: planS.hash }); dbx.noScope = false; ok(r.j.error === 'scope' && r.j.scope === 'files.content.write' && JSON.stringify(db.taloric_plans).includes('missing_scope'), '권한 모자람은 scope 로 구분(무슨 권한인지, 기록에 원인)');
r = await call('/connections/dropboxplan', { path: '/빈.txt', text: '' }); ok(r.j.status === 'plan' && r.j.size === 0 && r.j.empty === true, '빈 글 파일도 계획이 선다');
const planE = r.j; r = await call('/connections/dropboxrun', { plan_id: planE.plan_id, hash: planE.hash }); ok(r.j.ok && dbx.uploads[dbx.uploads.length - 1].text === '' && dbx.uploads[dbx.uploads.length - 1].arg.path === '/빈.txt', '빈 파일 올리기(0바이트)');
r = await call('/connections/dropboxread', { path: '/메모/notes.txt' }); ok(r.j.status === 'ok' && r.j.name === 'notes.txt' && r.j.text.includes('장보기') && !r.j.cut, '경로로 글 파일 읽기');
r = await call('/connections/dropboxread', { q: 'notes' }); ok(r.j.status === 'ok' && r.j.path === '/메모/notes.txt' && dbx.downloads.includes('/메모/notes.txt'), '이름으로 찾아 읽기: 글이 아닌 파일(png)은 건너뛴다');
r = await call('/connections/dropboxread', { q: '없는파일' }); ok(r.j.status === 'nofound', '이름으로 못 찾음');
r = await call('/connections/dropboxread', { path: '/사진.png' }); ok(r.j.status === 'type' && !dbx.downloads.includes('/사진.png'), '글이 아닌 확장자는 내려받지 않는다');
r = await call('/connections/dropboxread', { path: '/없음.txt' }); ok(r.j.error === 'nofound', '없는 파일');
r = await call('/connections/dropboxread', { path: '/큰.txt' }); ok(r.j.status === 'big', '1MB 넘으면 거절');
r = await call('/connections/dropboxread', { path: '/긴.txt', max: 2000 }); ok(r.j.status === 'ok' && r.j.text.length === 2000 && r.j.cut === true, '길면 앞부분만(max)');
r = await call('/connections/dropboxread', { path: '/a/../b.txt' }); ok(r.s === 400, '상위 폴더 경로는 거절');
ok(!JSON.stringify(db.taloric_conn_log).includes(AT), '읽기 기록에 토큰이 없다');
db.taloric_conn_log.push(...Array.from({ length: 20 }, () => ({ user_id: uid, service: 'dropbox', kind: 'write', ref: 'x', created_at: new Date().toISOString() })));
r = await call('/connections/dropboxplan', { path: '/a.txt', text: '한도' }); ok(r.s === 429, '하루 한도');
ok(!JSON.stringify(db.taloric_plans).includes(AT) && !JSON.stringify(db.taloric_conn_log).includes(AT) && !JSON.stringify(db.taloric_plans).includes('rEfReSh'), '계획과 기록에 토큰이 없다');
await call('/connections/remove', { service: 'dropbox' }); r = await call('/connections/dropboxlist', {}); ok(r.j.error === 'unlinked', '해제하면 연결 없음');
console.log('dropboxconn.test.mjs OK (' + n + ')');
