// 도구 「acct」: 전용 계정 관리. Worker 의 /web/sites·acct_set·acct_del 이 부른다(관리자 확인은 Worker 가 한다).
// 비밀번호는 받기만 하고(금고에 넣음) 돌려주는 일이 없다. 목록에는 "계정이 있는지(ready)"와 Worker 가 알아야 하는 사이트 규칙만 있다.
import { SITES, publicPolicy } from '../sites/index.js';
import { vaultFor, credOk } from '../vault.js';

export default (env = process.env, deps = {}) => {
  const vault = deps.vault || vaultFor(env);
  const sites = deps.sites || SITES;
  return {
    name: 'acct', maxMs: 10000, limits: { concurrent: 8, perUserConcurrent: 4, perUserDay: 100000 },
    async http(req, res, ctx) {
      if (req.method !== 'POST') return ctx.send(405, { error: 'method' });
      const b = await ctx.readJson(2000);
      if (b.op === 'list') return ctx.send(200, { ok: true, vault: vault.usable, sites: Object.values(sites).map((r) => ({ ...publicPolicy(r), ready: vault.has(r.id) })) });
      const site = typeof b.site === 'string' ? b.site : '';
      if (!Object.prototype.hasOwnProperty.call(sites, site)) return ctx.send(404, { error: 'no_site' });
      if (b.op === 'set') {
        if (!vault.usable) return ctx.send(503, { error: 'vault' });
        if (!credOk(b.user) || !credOk(b.pass)) return ctx.send(400, { error: 'cred' });
        try { vault.set(site, b.user, b.pass); } catch (e) { return ctx.send(e && e.status || 500, { error: 'vault' }); }
        return ctx.send(200, { ok: true });
      }
      if (b.op === 'del') return ctx.send(200, { ok: true, had: vault.del(site) });
      return ctx.send(400, { error: 'op' });
    }
  };
};
