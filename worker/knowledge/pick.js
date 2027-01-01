// 고르기 한 번 (/pick): 화면이 보낸 짧은 판정 글을 사용자가 고른 모델이 읽고 짧게 답한다. 판정 전용이라 자료·지시문·LoRA 를 붙이지 않는다.
// model 이 'fledge' 면 Fledge(Granite), 아니면 Metis(기본 모델, Gemma 4; 실패하면 라마). 실패하면 오류만 돌려주고 다른 모델로 넘기지 않는다(화면이 판정 없이 평소대로 진행한다).
const MAX_PROMPT = 3000, MAX_LONG = 12000, PER_MIN = 150, hits = new Map();   // 질문 하나에 고르기·보조 호출이 4~8번 들어서 40 이면 몇 번 빨리 물을 때 429 로 기능이 빠졌다(2026-12-25, 일주일에 25번)
export async function pickApi(req, env, d) {
  const { reply, aiText, runLlama, CHAT_BASE, fledgeModel, withTimeout, metisModel } = d;
  if (req.method !== 'POST') return reply(req, { error: 'method' }, 405);
  const now = Date.now(), ip = req.headers.get('cf-connecting-ip') || 'x', seen = (hits.get(ip) || []).filter((t) => now - t < 60000);
  if (seen.length >= PER_MIN) return reply(req, { error: 'rate' }, 429);
  seen.push(now); hits.set(ip, seen); if (hits.size > 2000) hits.clear();
  let b; try { b = await req.json(); } catch (e) { return reply(req, { error: 'bad' }, 400); }
  const prompt = b && typeof b.prompt === 'string' ? b.prompt.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]+/g, ' ').replace(/<\||\|>/g, ' ').trim() : '';
  const long = b && b.long === true;   // 긴 글(대화에서 사실 뽑기 같은 보조 작업): 글 12,000자까지, 답 1,500토큰까지
  if (!prompt || prompt.length > (long ? MAX_LONG : MAX_PROMPT)) return reply(req, { error: prompt ? 'big' : 'bad' }, prompt ? 413 : 400);
  const input = { messages: [{ role: 'user', content: prompt }], max_tokens: long ? 1500 : 160 };
  try {
    const ms = long ? 40000 : 8000, mm = b.model === 'fledge' || !metisModel ? null : metisModel(env);
    let out;
    if (b.model === 'fledge') out = await withTimeout(Promise.resolve(env.AI.run(fledgeModel(env), input)), ms);
    else {
      if (mm) { try { out = await withTimeout(Promise.resolve(env.AI.run(mm, { ...input, chat_template_kwargs: { enable_thinking: false } })), ms); } catch (e) { out = null; } }   // Metis = Gemma 4(생각 끔). 실패하면 예전 라마로 한 번 더
      if (out == null) out = await runLlama(env, CHAT_BASE, input, ms);
    }
    return reply(req, { text: String(aiText(out) || '').slice(0, long ? 6000 : 200) });
  } catch (e) { return reply(req, { error: 'fail' }, 502); }
}
