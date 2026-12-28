// CI 시험·벤치가 Cloudflare 토큰으로 Workers AI 를 직접 부를 때 쓰는 상한. 하루 무료 몫(10,000 뉴런)을 사이트 채팅과 나눠 쓰므로
// (2026-12-25 code-fixloop 이 하루 몫을 다 써서 채팅이 멈췄다) 한 번 돌 때 쓰는 양을 막는다.
//   start(acct, tok): 오늘 이미 쓴 뉴런이 AI_DAY_STOP(기본 3000)을 넘었으면 시작하지 않고 던진다. 읽지 못하면(토큰 권한 등) 호출 수 상한만 쓴다.
//   take(): 호출 한 번마다 부른다. 한 번 돌 때 AI_MAX_CALLS(기본 200)번을 넘으면 던진다.
'use strict';
const MAX = () => Number(process.env.AI_MAX_CALLS || 200), STOP = () => Number(process.env.AI_DAY_STOP || 3000);
let calls = 0;
function take() { if (++calls > MAX()) throw new Error('AI 호출이 상한 ' + MAX() + '번을 넘어 멈춤(AI_MAX_CALLS 로 바꿈): 하루 무료 몫을 사이트 채팅과 나눠 씀'); }
async function usedToday(acct, tok) {
  const now = new Date(), s = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())).toISOString();
  const query = 'query($a:String!,$s:Time!,$e:Time!){viewer{accounts(filter:{accountTag:$a}){aiInferenceAdaptiveGroups(limit:200,filter:{datetime_geq:$s,datetime_leq:$e}){sum{totalNeurons}}}}}';
  try {
    const r = await fetch('https://api.cloudflare.com/client/v4/graphql', { method: 'POST', headers: { Authorization: 'Bearer ' + tok, 'Content-Type': 'application/json' }, body: JSON.stringify({ query, variables: { a: acct, s, e: now.toISOString() } }), signal: AbortSignal.timeout(20000) });
    const j = await r.json(), g = j && j.data && j.data.viewer && j.data.viewer.accounts && j.data.viewer.accounts[0];
    return g ? g.aiInferenceAdaptiveGroups.reduce((a, x) => a + (x.sum.totalNeurons || 0), 0) : null;
  } catch (e) { return null; }
}
async function start(acct, tok) {
  calls = 0;
  const used = await usedToday(acct, tok);
  if (used == null) { console.log('오늘 쓴 뉴런을 읽지 못함: 호출 수 상한(' + MAX() + ')만 적용'); return null; }
  console.log('오늘 쓴 뉴런 약 ' + Math.round(used) + ' (시작 상한 ' + STOP() + ')');
  if (used > STOP()) throw new Error('오늘 이미 약 ' + Math.round(used) + ' 뉴런을 썼어요(상한 ' + STOP() + '). 하루 몫이 사이트 채팅 몫이라 시작하지 않아요. 내일(한국 오전 9시 뒤)에 다시 돌려요');
  return used;
}
module.exports = { start, take, _reset: () => { calls = 0; } };
