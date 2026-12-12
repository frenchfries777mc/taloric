// Slack 연결 (/connections/slackread). 내가 들어가 있는 채널의 최근 대화를 읽는다(읽기만 한다. 글 쓰기·반응·채널 만들기는 없다. DM 은 읽지 않는다).
// 로그인+허용(Slack OAuth v2 의 user_scope)으로 받은 사용자 토큰(xoxp-…)을 그대로 저장한다. 권한: channels:read, groups:read, channels:history, groups:history, users:read.
// 채널 이름은 사용자가 말한 글이고 서버가 내가 들어 있는 채널 목록에서 찾는다(정확히 같은 이름 > 포함). 못 찾으면 이름 목록을 돌려준다.
// 확인 못 한 것: 실제 워크스페이스 시험(경로는 공식 Web API 문서의 auth.test, users.conversations, conversations.history, users.info 를 따랐다). 토큰 교체(rotation)를 켠 앱은 지원하지 않는다.
import { registerProvider, registerRoute, loadToken } from './connections.js';
import { http, str, limiter } from './oaref.js';

export const SL_LIMITS = { messages: 80, hoursMax: 168, channels: 40, readMin: 12 };
const API = 'https://slack.com/api/';
const ok = limiter(SL_LIMITS.readMin);
const TOKEN_RE = /^xox[pe]-[A-Za-z0-9-]{10,300}$/;
const call = async (token, method, params) => {
  const r = await http(API + method + '?' + new URLSearchParams(params || {}).toString(), { headers: { authorization: 'Bearer ' + token } });
  if (r.s === 429) return { err: 'limit' };
  return r.s === 200 && r.j && r.j.ok === true ? { j: r.j } : { err: r.s === 0 ? 'net' : r.j && typeof r.j.error === 'string' ? r.j.error : 'upstream' };
};

registerProvider('slack', {
  name: 'Slack',
  async check(token) {
    if (!TOKEN_RE.test(token)) throw new Error('shape');
    const r = await call(token, 'auth.test'); if (r.err) throw new Error('rejected');
    return { label: [str(r.j.team, 60), str(r.j.user, 40)].filter(Boolean).join(' · ') || 'Slack', meta: {} };
  }
});

const clean = (t, names) => str(t, 1500).replace(/<@([UW][A-Z0-9]{2,20})(?:\|[^>]*)?>/g, (m, id) => '@' + (names[id] || '누군가')).replace(/<#[A-Z0-9]+\|([^>]*)>/g, '#$1').replace(/<(https?:\/\/[^|>\s]+)(?:\|([^>]*))?>/g, (m, u, l) => l || u).replace(/<!(here|channel|everyone)[^>]*>/g, '@$1');
async function read(env, d, uid, b) {
  const c = await loadToken(env, d, uid, 'slack');
  if (!c || !TOKEN_RE.test(c.token)) return { body: { error: 'unlinked' } };
  if (!ok(uid)) return { s: 429, body: { error: 'limit' } };
  const fail = (e) => ({ body: { error: e === 'limit' ? 'limit' : /invalid_auth|token_revoked|account_inactive|not_authed|missing_scope/.test(e) ? 'denied' : e === 'net' ? 'net' : 'upstream' } });
  const lc = await call(c.token, 'users.conversations', { types: 'public_channel,private_channel', exclude_archived: 'true', limit: '200' });
  if (lc.err) return fail(lc.err);
  const chans = (lc.j.channels || []).filter((x) => x && /^[CG][A-Z0-9]{2,20}$/.test(str(x.id, 30)) && x.name).map((x) => ({ id: x.id, name: str(x.name, 80) }));
  const want = str(b.channel, 80).trim().replace(/^#/, '').toLowerCase();
  const hit = want ? chans.find((x) => x.name.toLowerCase() === want) || chans.find((x) => x.name.toLowerCase().includes(want)) : null;
  if (!hit) return { body: { status: 'nochan', channels: chans.slice(0, SL_LIMITS.channels).map((x) => x.name) } };
  const hours = Math.min(Math.max(parseInt(b.hours, 10) || 24, 1), SL_LIMITS.hoursMax);
  const h = await call(c.token, 'conversations.history', { channel: hit.id, oldest: String(Math.floor(Date.now() / 1000) - hours * 3600), limit: String(SL_LIMITS.messages) });
  if (h.err) return fail(h.err);
  const msgs = (h.j.messages || []).filter((m) => m && m.type === 'message' && !m.subtype && typeof m.text === 'string' && m.text.trim());
  const names = {}, ids = [...new Set(msgs.map((m) => str(m.user, 20)).filter((x) => /^[UW][A-Z0-9]{2,20}$/.test(x)))].slice(0, 15);
  await Promise.all(ids.map(async (id) => { const u = await call(c.token, 'users.info', { user: id }); if (!u.err && u.j.user) names[id] = str(u.j.user.profile && u.j.user.profile.display_name, 40) || str(u.j.user.real_name, 40) || str(u.j.user.name, 40); }));
  return { body: { status: 'ok', channel: hit.name, hours, items: msgs.slice().reverse().map((m) => ({ who: names[m.user] || '누군가', text: clean(m.text, names), ts: Math.floor(Number(m.ts) || 0) })) } };
}
registerRoute('slackread', read);
