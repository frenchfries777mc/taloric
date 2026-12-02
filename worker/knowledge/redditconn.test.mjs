// 실행: node worker/knowledge/redditconn.test.mjs   (Reddit 은 가짜)
import assert from 'node:assert';
import { db, call, install, json, env } from './connfake.mjs';
import { decrypt } from './connections.js';
import { linkOAuth } from './oauthfake.mjs';
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
const ID = 'redditclient14', SEC = 'reddit-secret_abcdefghij', RT = '123456-' + 'Rt'.repeat(15), seen = { paths: [], uas: [] };
install(async (url, init, body, h) => {
  const u = new URL(url);
  if (u.hostname === 'www.reddit.com' && u.pathname === '/api/v1/access_token') {
    seen.uas.push(h['user-agent']);
    if (h.authorization !== 'Basic ' + btoa(ID + ':' + SEC)) return json({ error: 401 }, 401);
    const f = new URLSearchParams(String(init.body));
    if (f.get('grant_type') === 'refresh_token') return f.get('refresh_token') === RT ? json({ access_token: 'RDAT', token_type: 'bearer' }) : json({ error: 'invalid_grant' }, 400);
    return f.get('code') === 'good-code' ? json({ access_token: 'RDAT', refresh_token: RT, scope: 'identity read mysubreddits' }) : json({ error: 'invalid_grant' }, 400);
  }
  if (u.hostname !== 'oauth.reddit.com') return null;
  seen.uas.push(h['user-agent']); seen.paths.push(u.pathname);
  if (h.authorization !== 'Bearer RDAT') return json({}, 401);
  if (u.pathname === '/api/v1/me') return json({ name: 'pri' });
  if (u.pathname === '/new' || u.pathname === '/r/korea/new') return json({ data: { children: [{ data: { subreddit: 'korea', title: '제목 <b>1</b>', author: 'a', score: 10, num_comments: 3, permalink: '/r/korea/comments/abc/x/', selftext: '본문', created_utc: 1 } }, { data: {} }, { data: { subreddit: 'x', title: '링크 없음', permalink: 'javascript:1' } }] } });
  return null;
});
let r = await linkOAuth('reddit', ID, SEC);
ok(r.r && r.r.ok && r.r.label === 'u/pri' && r.authUrl.searchParams.get('duration') === 'permanent' && r.authUrl.searchParams.get('scope') === 'identity mysubreddits read', '연결(duration=permanent)');
ok((await decrypt(env, db.taloric_connections[0].tok_enc)) === ID + ':' + SEC + ':' + RT && seen.uas.every((x) => /taloric/.test(x)), '저장 모양, 모든 요청에 설명 있는 User-Agent');
r = await call('/connections/redditnew', {}); ok(r.j.items.length === 2 && r.j.items[0].url === 'https://www.reddit.com/r/korea/comments/abc/x/' && r.j.items[1].url === '' && seen.paths.includes('/new'), '구독 새 글(이상한 주소는 비운다, 빈 줄은 뺀다)');
r = await call('/connections/redditnew', { sub: 'r/korea' }); ok(r.j.sub === 'korea' && seen.paths.includes('/r/korea/new'), '서브레딧 지정');
r = await call('/connections/redditnew', { sub: '../x' }); ok(r.s === 400, '이상한 이름은 거절');
const lim = await Promise.all(Array.from({ length: 15 }, () => call('/connections/redditnew', {}))); ok(lim.some((x) => x.s === 429), '분당 한도');
await call('/connections/remove', { service: 'reddit' }); r = await call('/connections/redditnew', {}); ok(r.j.error === 'unlinked', '해제');
console.log('redditconn.test.mjs OK (' + n + ')');
