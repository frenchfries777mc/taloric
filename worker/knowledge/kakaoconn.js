// 카카오톡 「나에게 보내기」 연결 (/connections/kakaoplan, kakaorun). 내 카카오톡 「나와의 채팅」으로 글 한 통을 보낸다(확인 카드의 「보내기」를 눌러야만). 읽기·친구에게 보내기는 없다.
// 로그인+허용(권한 동의항목 talk_message)으로 받은 「REST API 키:클라이언트 시크릿:리프레시토큰」을 저장하고 쓸 때마다 새 액세스 토큰을 받는다(oaref.js). 카카오는 리프레시 토큰이 한 달 안 남았을 때만 새 것을 주므로 그때 바꿔 저장한다.
// 카카오 문서(kakaotalk-message)에 따르면 나에게 보내기는 별도 사용 신청·심사·비즈 앱이 필요 없고, 친구에게 보내기만 사용 권한 심사가 필요하다. 문서가 「앱 멤버가 아닌 사용자」 조건을 따로 적지는 않아서 실제 계정 시험은 필요하다.
// 글은 text 템플릿(200자까지)이고 링크는 Taloric 주소다. 하루 20번까지.
import { registerProvider, registerRoute, loadToken, createPlan, takePlan, finishPlan, logAct, countToday } from './connections.js';
import { accessOf, splitRef, http, failOf, str } from './oaref.js';

export const KK_LIMITS = { textMax: 200, writeDay: 20 };
export const KK_REFRESH = { url: 'https://kauth.kakao.com/oauth/token', basic: false };

registerProvider('kakao', {
  name: '카카오톡',
  async check(token) {
    if (!splitRef(token)) throw new Error('shape');
    const at = await accessOf(token, KK_REFRESH); if (!at) throw new Error('rejected');
    const r = await http('https://kapi.kakao.com/v1/user/access_token_info', { headers: { authorization: 'Bearer ' + at } });
    if (r.s !== 200 || !r.j) throw new Error('rejected');
    return { label: '카카오톡 나와의 채팅', meta: {} };   // 카카오 회원번호는 저장하지 않는다
  }
});

async function plan(env, d, uid, b) {
  const c = await loadToken(env, d, uid, 'kakao');
  if (!c) return { body: { error: 'unlinked' } };
  if ((await countToday(env, d, uid, 'kakao', 'write')) >= KK_LIMITS.writeDay) return { s: 429, body: { error: 'limit' } };
  const text = str(b.text, KK_LIMITS.textMax + 1).replace(/\u0000/g, '').trim();
  if (!text) return { body: { status: 'blocked', why: '보낼 글이 비어 있어요.' } };
  if (text.length > KK_LIMITS.textMax) return { body: { status: 'blocked', why: '카카오톡으로는 200자까지만 보낼 수 있어요.' } };
  const pl = await createPlan(env, d, uid, { service: 'kakao', kind: 'send', payload: { text, rev: c.rev } });
  return { body: { status: 'plan', plan_id: pl.id, hash: pl.hash, text } };
}
async function run(env, d, uid, b) {
  const t = await takePlan(env, d, uid, str(b.plan_id, 60), { service: 'kakao', kind: 'send', hash: str(b.hash, 80) });
  if (t.error) return { s: t.error === 'used' ? 409 : 410, body: { error: t.error } };
  const p = t.payload, fail = async (e) => { await finishPlan(env, d, t.id, false, { error: e }).catch(() => null); return { body: { error: e } }; };
  const c = await loadToken(env, d, uid, 'kakao');
  if (!c || c.rev !== p.rev) return fail('changed');
  const at = await accessOf(c.token, KK_REFRESH, { env, d, uid, service: 'kakao' }); if (!at) return fail('denied');
  const link = 'https://taloric.frenchfries777.com';
  const r = await http('https://kapi.kakao.com/v2/api/talk/memo/default/send', { method: 'POST', headers: { authorization: 'Bearer ' + at, 'content-type': 'application/x-www-form-urlencoded;charset=utf-8' }, body: new URLSearchParams({ template_object: JSON.stringify({ object_type: 'text', text: p.text, link: { web_url: link, mobile_web_url: link } }) }).toString() });
  if (r.s !== 200 || !r.j || r.j.result_code !== 0) return fail(r.s === 403 ? 'denied' : failOf(r));   // 403 은 동의항목(talk_message)이 꺼져 있을 때도 온다
  await logAct(env, d, uid, 'kakao', 'write', 'send').catch(() => null);
  await finishPlan(env, d, t.id, true, {}).catch(() => null);
  return { body: { ok: true } };
}
registerRoute('kakaoplan', plan);
registerRoute('kakaorun', run);
