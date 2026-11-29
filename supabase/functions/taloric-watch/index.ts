// Taloric 감시 확인 함수: 크론(pg_cron)이 5분마다 부른다.
// 배포: supabase functions deploy taloric-watch --no-verify-jwt   (인증은 아래 x-taloric-cron 비밀 헤더로 한다)
// 비밀값: TALORIC_CRON_SECRET, ANTHROPIC_API_KEY  (SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY 는 자동으로 들어온다)
// 선택: TALORIC_OFF=1(끄기), TALORIC_BATCH(20), TALORIC_DAILY_USD(0.5), TALORIC_USER_JUDGE_PER_DAY(20), TALORIC_USER_NOTIF_PER_DAY(10)
import { createClient } from 'npm:@supabase/supabase-js@2.45.4';
import { runTick, makeFetcher } from '../_shared/process.js';
import { callHaiku } from '../_shared/judge.js';

const env = (k: string) => Deno.env.get(k) || '';
const num = (k: string, d: number) => { const n = parseFloat(env(k)); return Number.isFinite(n) && n >= 0 ? n : d; };

function same(a: string, b: string) {   // 시간이 일정한 비교
  if (a.length !== b.length) return false;
  let x = 0;
  for (let i = 0; i < a.length; i++) x |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return x === 0;
}

const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });

// 이름을 주소(IP)로 바꿔서 내부 주소인지 미리 본다. 이 환경에서 못 쓰면 끄고 그 사실을 응답에 적는다.
async function makeResolver() {
  const d = Deno as unknown as { resolveDns?: (h: string, t: string) => Promise<string[]> };
  if (typeof d.resolveDns !== 'function') return null;
  try { await d.resolveDns('example.com', 'A'); } catch (_e) { return null; }
  return async (host: string) => {
    const out: string[] = [];
    for (const t of ['A', 'AAAA']) { try { out.push(...(await d.resolveDns!(host, t))); } catch (_e) { /* 그 종류 주소 없음 */ } }
    return out;
  };
}

function makeStore(sb: ReturnType<typeof createClient>) {
  const ok = ({ error }: { error: unknown }) => { if (error) throw error; };
  const PAGE_COLS = ['url_key', 'url', 'etag', 'last_modified', 'content_hash', 'text', 'title', 'status', 'reason', 'fetched_at'];
  return {
    async claimDue(n: number) { const { data, error } = await sb.rpc('taloric_claim_due', { p_limit: n }); if (error) throw error; return data || []; },
    async getPage(k: string) { const { data, error } = await sb.from('taloric_pages').select('*').eq('url_key', k).maybeSingle(); if (error) throw error; return data; },
    async savePage(p: Record<string, unknown>) {
      const row: Record<string, unknown> = {};
      for (const c of PAGE_COLS) row[c] = p[c] === undefined ? null : p[c];
      ok(await sb.from('taloric_pages').upsert(row, { onConflict: 'url_key' }));
    },
    async updateWatch(id: string, patch: Record<string, unknown>) { ok(await sb.from('taloric_watches').update(patch).eq('id', id)); },
    async addNotification(n: Record<string, unknown>) { ok(await sb.from('taloric_notifications').insert(n)); },
    async getUsage(day: string, user: string) {
      const { data, error } = await sb.from('taloric_usage').select('calls,micro').eq('day', day).eq('user_id', user).maybeSingle();
      if (error) throw error;
      return { calls: data ? Number(data.calls) : 0, micro: data ? Number(data.micro) : 0 };
    },
    async addUsage(day: string, user: string, calls: number, micro: number) { ok(await sb.rpc('taloric_usage_add', { p_day: day, p_user: user, p_calls: calls, p_micro: micro })); },
    async countNotificationsToday(user: string, since: string) {
      const { count, error } = await sb.from('taloric_notifications').select('id', { count: 'exact', head: true }).eq('user_id', user).eq('kind', 'change').gte('created_at', since);
      if (error) throw error;
      return count || 0;
    }
  };
}

Deno.serve(async (req: Request) => {
  if (req.method !== 'POST') return json({ error: 'method' }, 405);
  const secret = env('TALORIC_CRON_SECRET');
  if (!secret || !same(req.headers.get('x-taloric-cron') || '', secret)) return json({ error: 'auth' }, 401);
  if (env('TALORIC_OFF')) return json({ ok: true, off: true });

  const url = env('SUPABASE_URL'), key = env('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !key) return json({ error: 'config' }, 500);
  const sb = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const apiKey = env('ANTHROPIC_API_KEY');
  const resolve = await makeResolver();

  try {
    const stats = await runTick({
      store: makeStore(sb),
      fetchUrl: makeFetcher({ fetch: globalThis.fetch, resolve }),
      judge: (p: { system: string; user: string }) => (apiKey ? callHaiku({ apiKey, system: p.system, user: p.user }) : Promise.resolve({ ok: false, reason: 'key' })),
      config: {
        batch: Math.min(100, Math.max(1, Math.floor(num('TALORIC_BATCH', 20)))),
        globalDailyMicro: Math.round(num('TALORIC_DAILY_USD', 0.5) * 1e6),
        userJudgePerDay: Math.floor(num('TALORIC_USER_JUDGE_PER_DAY', 20)),
        userNotifPerDay: Math.floor(num('TALORIC_USER_NOTIF_PER_DAY', 10))
      },
      log: (...a: unknown[]) => console.error('[taloric-watch]', ...a)
    });
    return json({ ok: true, resolver: resolve ? 'on' : 'off', stats });
  } catch (e) {
    console.error('[taloric-watch] tick failed', String((e as Error)?.message || e));
    return json({ error: 'tick' }, 500);
  }
});
