// Reddit 연결 (/connections/redditnew). 내가 구독한 서브레딧의 새 글을 읽는다(읽기만 한다. 글·댓글·투표는 없다).
// 권한: identity, mysubreddits, read. 로그인+허용으로 받은 「앱ID:앱시크릿:리프레시토큰」(duration=permanent)을 저장하고 쓸 때마다 새 액세스 토큰을 받는다(oaref.js).
// Reddit 은 설명이 있는 User-Agent 를 요구한다. 글 제목은 남이 쓴 글이라 화면 쪽에서 AI 에게 「자료」로만 준다.
// 확인 못 한 것: 실제 계정 시험, 그리고 Reddit 이 Cloudflare Worker 주소의 요청을 막는지(막으면 upstream/denied 로 나온다). 새 앱은 Reddit 의 API 사용 승인이 필요할 수 있다.
import { registerProvider, registerRoute, loadToken } from './connections.js';
import { accessOf, splitRef, http, failOf, str, limiter } from './oaref.js';

export const RD_LIMITS = { max: 25, readMin: 10 };
const UA = 'web:taloric-knowledge:v1 (by /u/taloric-app)';
export const RD_REFRESH = { url: 'https://www.reddit.com/api/v1/access_token', basic: true, headers: { 'user-agent': UA } };
const API = 'https://oauth.reddit.com';
const ok = limiter(RD_LIMITS.readMin);
const get = (at, path) => http(API + path, { headers: { authorization: 'Bearer ' + at, 'user-agent': UA } });

registerProvider('reddit', {
  name: 'Reddit',
  async check(token) {
    if (!splitRef(token)) throw new Error('shape');
    const at = await accessOf(token, RD_REFRESH); if (!at) throw new Error('rejected');
    const r = await get(at, '/api/v1/me'); if (r.s !== 200 || !r.j || !r.j.name) throw new Error('rejected');
    return { label: 'u/' + str(r.j.name, 40), meta: {} };
  }
});

async function news(env, d, uid, b) {
  const c = await loadToken(env, d, uid, 'reddit');
  if (!c) return { body: { error: 'unlinked' } };
  if (!ok(uid)) return { s: 429, body: { error: 'limit' } };
  const at = await accessOf(c.token, RD_REFRESH, { env, d, uid, service: 'reddit' }); if (!at) return { body: { error: 'denied' } };
  const sub = str(b.sub, 40).trim().replace(/^\/?r\//i, '');
  if (sub && !/^\w{2,30}$/.test(sub)) return { s: 400, body: { error: 'bad' } };
  const r = await get(at, (sub ? '/r/' + sub : '') + '/new?limit=' + RD_LIMITS.max + '&raw_json=1');   // 서브레딧을 안 말하면 내 구독 전체의 새 글
  const kids = r.s === 200 && r.j && r.j.data && Array.isArray(r.j.data.children) ? r.j.data.children : null;
  if (!kids) return { body: { error: failOf(r) } };
  return { body: { sub, items: kids.map((k) => k && k.data).filter((x) => x && x.title).map((x) => ({ sub: str(x.subreddit, 40), title: str(x.title, 300), author: str(x.author, 40), score: Number(x.score) || 0, comments: Number(x.num_comments) || 0, url: /^\/r\/\w+\/comments\//.test(str(x.permalink, 300)) ? 'https://www.reddit.com' + x.permalink : '', text: str(x.selftext, 400), created: Number(x.created_utc) || 0 })) } };
}
registerRoute('redditnew', news);
