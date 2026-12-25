// 이 서버에서 돌아가는 모델(oracle/llm, llama.cpp, 127.0.0.1:8793)로 채팅 답을 넘겨 주는 도구. Taloric 의 「Taloric Finch 1.0」이 쓴다.
// 요청: POST /t/llm/ {messages:[{role,content}], max_tokens}  →  OpenAI 스트림(data: {...})을 그대로 흘려 준다(Worker 의 chatStream 이 읽는 모양).
// 모델은 한 번에 한 건만 돌리고 나머지는 모델 서버 안에서 차례를 기다린다(순번은 화면에 안 보여 준다). 기다리는 동안 터널이 끊지 않게 15초마다 빈 줄(주석)을 흘린다.
import http from 'node:http';
const UP = { host: '127.0.0.1', port: Number(process.env.LLM_PORT || 8793), path: '/v1/chat/completions' };
const ROLES = new Set(['system', 'user', 'assistant']);
export function cleanBody(b) {
  if (!b || !Array.isArray(b.messages) || !b.messages.length || b.messages.length > 40) return null;
  let total = 0; const messages = [];
  for (const m of b.messages) {
    if (!m || !ROLES.has(m.role) || typeof m.content !== 'string') return null;
    total += m.content.length; messages.push({ role: m.role, content: m.content });
  }
  if (total > 30000) return null;
  const mt = Math.max(16, Math.min(4000, parseInt(b.max_tokens, 10) || 500));
  return { messages, max_tokens: mt, stream: true, temperature: 0.3 };
}
export default () => ({
  name: 'llm', maxMs: 600000, limits: { concurrent: 6, perUserConcurrent: 2, perUserDay: 100000 },
  async http(req, res, ctx) {
    if (req.method !== 'POST') return ctx.send(405, { error: 'method' });
    let b; try { b = cleanBody(await ctx.readJson(40000)); } catch (e) { return ctx.send(e && e.status || 400, { error: 'bad' }); }
    if (!b) return ctx.send(400, { error: 'bad' });
    const l = ctx.lease();
    if (!l.ok) return ctx.send(429, { error: l.why });
    const payload = JSON.stringify(b);
    let up = null, started = false, ka = null;
    const done = () => { clearInterval(ka); l.release(); };
    const head = () => { if (started) return; started = true; res.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-cache' }); };
    // 손님이 끊으면 모델 쪽 요청도 끊어 자리를 돌려 준다
    res.on('close', () => { if (up) up.destroy(); done(); });
    ka = setInterval(() => { head(); res.write(': wait\n\n'); }, 15000);
    up = http.request({ ...UP, method: 'POST', headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(payload) } }, (r) => {
      if (r.statusCode !== 200) { r.resume(); if (!started) { done(); return ctx.send(r.statusCode === 503 ? 503 : 502, { error: 'llm' }); } return res.end(); }
      head(); r.pipe(res);
    });
    up.on('error', () => { if (!started) { done(); ctx.send(503, { error: 'off' }); } else res.end(); });
    up.end(payload);
  }
});
