// 새 도구를 만드는 틀. 파일 하나에 이름·한도·처리 함수를 적고, Worker 쪽 worker/knowledge/oracletool.js 의 TOOLS 에 같은 이름을 한 줄 등록하면 끝이다.
//   http(req, res, ctx)   JSON 요청 처리. ctx.readJson(), ctx.send(코드, 객체), ctx.lease() (일을 여는 동안 한도 센다), ctx.user(사용자 번호 해시)
//   upgrade(req, socket, head, ctx)   웹소켓이 필요한 도구만(브라우저 도구가 쓴다)
//   limits   { concurrent, perUserConcurrent, perUserDay }   maxMs   요청 하나의 최대 시간
//   close()  서버가 꺼질 때 정리
// 밖으로 나가야 하면 netguard.js 의 프록시(공개 https 만)를 거치게 한다. 이 도구는 아무 데도 안 나간다.
import { readFileSync } from 'node:fs';
import os from 'node:os';
export default () => ({
  name: 'ping', maxMs: 5000, limits: { concurrent: 4, perUserConcurrent: 2, perUserDay: 1000 },
  async http(req, res, ctx) {
    if (req.method !== 'POST') return ctx.send(405, { error: 'method' });
    const b = await ctx.readJson(2000);
    const l = ctx.lease();
    if (!l.ok) return ctx.send(429, { error: l.why });
    try {
      const out = { ok: true, echo: typeof b.text === 'string' ? b.text.slice(0, 200) : '', user: ctx.user.slice(0, 8) };
      if (b.diag === true) {   // 서버가 방금 다시 켜졌는지(up 이 작으면 직전에 죽었다), 남은 메모리, 마지막으로 죽은 이유. Worker 로그에만 실린다
        out.up = Math.round(process.uptime()); out.freeMB = Math.round(os.freemem() / 1048576); out.totalMB = Math.round(os.totalmem() / 1048576);
        try { const c = JSON.parse(readFileSync((process.env.TOOLS_STATE_DIR || '/var/lib/taloric-tools') + '/lastcrash.json', 'utf8')); out.crash = { t: c.t, kind: c.kind, msg: String(c.msg).slice(0, 200) }; } catch (e) { /* 없음 */ }
      }
      ctx.send(200, out);
    } finally { l.release(); }
  }
});
