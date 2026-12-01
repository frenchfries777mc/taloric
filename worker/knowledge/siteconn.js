// Taloric 전용 사이트 읽기 통로 (/connections/siteread). FF777 사이트 데이터를 "내 것만" 묶어서 돌려준다.
// 사이트(hub)는 정적 페이지라 서버가 따로 없고 같은 Supabase 위에 있다. 그래서 통로는 DB 함수 taloric_site_read 이고(supabase/migrations/20261201100000_taloric_site_read.sql),
// 이 함수는 서비스 키로만 열린다. 서비스 키는 이 Worker 의 서버 비밀값이라 브라우저에도 다른 AI 에도 없다. 사이트에 로그인한 토큰만으로는 이 묶음을 못 받는다.
// 원칙: ① 누구인지는 로그인 토큰으로 확인한 id 하나뿐이다(남의 id 를 넘길 길이 없다). ② 읽기만 한다. ③ 토큰·키는 어디에도 쓰거나 남기지 않는다.
import { registerRoute } from './connections.js';

export const SITE_KINDS = ['today', 'coins', 'apps', 'live', 'recap'];   // recap: 정한 기간(days, 0은 전체)의 기록 묶음(DB 함수 taloric_site_recap, 내 기록 포스터)
export const SITE_LIMITS = { perMin: 20 };
const recent = new Map();

async function siteread(env, d, uid, body) {
  const kind = body && typeof body.kind === 'string' ? body.kind : '';
  if (!SITE_KINDS.includes(kind)) return { body: { error: 'bad' }, s: 400 };
  const now = Date.now(), hits = (recent.get(uid) || []).filter((t) => now - t < 60000);
  if (hits.length >= SITE_LIMITS.perMin) return { body: { error: 'limit' }, s: 429 };
  hits.push(now); recent.set(uid, hits); if (recent.size > 2000) recent.clear();
  let data;
  try {
    if (kind === 'recap') {
      const days = body.days === undefined ? 30 : body.days;
      if (!Number.isInteger(days) || days < 0 || days > 365) return { body: { error: 'bad' }, s: 400 };
      data = await d.rest(env, 'rpc/taloric_site_recap', { method: 'POST', body: { p_uid: uid, p_days: days } });
    } else data = await d.rest(env, 'rpc/taloric_site_read', { method: 'POST', body: { p_uid: uid, p_kind: kind } });
  } catch (e) { return { body: { error: 'upstream' }, s: 502 }; }
  if (data == null) return { body: { error: 'unlinked' } };   // 사이트 계정이 아닌 로그인(예: Google)
  return { body: { kind, data } };
}
registerRoute('siteread', siteread);
