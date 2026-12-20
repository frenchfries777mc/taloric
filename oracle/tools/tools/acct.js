// 도구 「acct」: 전용 계정 관리. Worker 의 /web/sites·acct_set·acct_del 이 부른다(관리자 확인은 Worker 가 한다).
// 비밀번호는 받기만 하고(금고에 넣음) 돌려주는 일이 없다. 목록에는 "계정이 있는지(ready)"와 Worker 가 알아야 하는 사이트 규칙만 있다.
import { SITES, publicPolicy } from '../sites/index.js';
import crypto from 'node:crypto';
import { vaultFor, credOk } from '../vault.js';
import { checkLogin, createAccount } from '../check-login.js';

export default (env = process.env, deps = {}) => {
  const vault = deps.vault || vaultFor(env);
  const sites = deps.sites || SITES;
  const seen = new Map();   // 같은 아이디·비밀번호는 5분 동안 다시 확인하지 않는다(로그인 시도 횟수 제한을 아끼려고)
  return {
    name: 'acct', maxMs: 30000, limits: { concurrent: 8, perUserConcurrent: 4, perUserDay: 100000 },
    async http(req, res, ctx) {
      if (req.method !== 'POST') return ctx.send(405, { error: 'method' });
      const b = await ctx.readJson(2000);
      if (b.op === 'list') return ctx.send(200, { ok: true, vault: vault.usable, sites: Object.values(sites).map((r) => ({ ...publicPolicy(r), ready: vault.has(r.id) })) });
      if (b.op === 'create') {   // 사람이 아이디·비밀번호를 만들지 않아도 되게, 서버가 사이트에 계정을 만들어 금고에 바로 넣는다(이미 계정이 있으면 건드리지 않는다)
        const site0 = typeof b.site === 'string' ? b.site : '';
        if (!Object.prototype.hasOwnProperty.call(sites, site0) || !sites[site0].create) return ctx.send(404, { error: 'no_site' });
        if (!vault.usable) return ctx.send(503, { error: 'vault' });
        if (vault.has(site0)) return ctx.send(200, { ok: false, err: 'exists' });
        const made = await (deps.create || createAccount)(sites[site0]);
        if (!made.ok) return ctx.send(200, { ok: false, err: 'create', why: made.why });
        try { vault.set(site0, made.user, made.pass); } catch (e) { return ctx.send(e && e.status || 500, { error: 'vault' }); }
        const st = await (deps.check || checkLogin)(sites[site0], { user: made.user, pass: made.pass });
        return ctx.send(200, { ok: true, check: st });
      }
      if (b.op === 'check') {   // 관리자 화면용: 저장된 계정이 실제로 로그인되는지(비밀번호는 돌려주지 않고, 낱말과 글자 수만)
        const out = {};
        for (const r of Object.values(sites)) {
          if (!r.check) continue;
          const c = vault.get(r.id); if (!c) continue;
          const k = r.id + crypto.createHash('sha256').update(c.user + '\u0000' + c.pass).digest('hex'), hit = seen.get(k);
          let st = hit && Date.now() - hit.t < 300000 ? hit.st : null;
          if (!st) { st = await (deps.check || checkLogin)(r, c); seen.set(k, { t: Date.now(), st }); }
          out[r.id] = { st, ulen: c.user.length, plen: c.pass.length, ascii: /^[\x21-\x7e]+$/.test(c.pass) };
        }
        return ctx.send(200, { ok: true, checks: out });
      }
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
