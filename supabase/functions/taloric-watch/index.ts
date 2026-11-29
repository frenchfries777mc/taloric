// Taloric 감시 확인 함수: 크론(pg_cron)이 5분마다 부른다.
// 배포: supabase functions deploy taloric-watch --no-verify-jwt   (인증은 아래 x-taloric-cron 비밀 헤더로 한다)
// 비밀값: TALORIC_CRON_SECRET, ANTHROPIC_API_KEY  (SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY 는 자동으로 들어온다)
// 선택: TALORIC_OFF=1(끄기), TALORIC_BATCH(20), TALORIC_DAILY_USD(0.5), TALORIC_USER_JUDGE_PER_DAY(20), TALORIC_USER_NOTIF_PER_DAY(10)
// 사이트 소식(같은 tick 에 얹혀 돈다): TALORIC_SITE_OFF=1(끄기), TALORIC_SITE_DAILY_USD(0.05), TALORIC_HUB_URL(허브 파일 주소), TALORIC_SITE_FORCE=1(글이 20% 넘게 줄어도 받아들임)
import { createClient } from 'npm:@supabase/supabase-js@2.45.4';
import { runTick, makeFetcher } from '../_shared/process.js';
import { callHaiku, parseSiteSummary } from '../_shared/judge.js';
import { runSiteTick, fetchHub, DEFAULT_HUB_URL } from '../_shared/site.js';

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

// 사이트 소식용 저장소: 감시 저장소의 사용량 함수를 같이 쓴다.
function makeSiteStore(sb: ReturnType<typeof createClient>, base: ReturnType<typeof makeStore>) {
  const ok = ({ error }: { error: unknown }) => { if (error) throw error; };
  const DOC_COLS = ['id', 'topic', 'title', 'url', 'hash', 'text'];
  const slim = (d: Record<string, unknown>) => { const r: Record<string, unknown> = {}; for (const c of DOC_COLS) r[c] = d[c]; r.seen_at = new Date().toISOString(); return r; };
  return {
    getUsage: base.getUsage, addUsage: base.addUsage,
    async getState() { const { data, error } = await sb.from('taloric_site_state').select('*').eq('key', 'hub').maybeSingle(); if (error) throw error; return data; },
    async saveState(patch: Record<string, unknown>) { ok(await sb.from('taloric_site_state').upsert({ key: 'hub', ...patch }, { onConflict: 'key' })); },
    async getDocIndex() {
      const m = new Map<string, Record<string, unknown>>();
      for (let from = 0; ; from += 1000) {
        const { data, error } = await sb.from('taloric_site_docs').select('id,topic,title,url,hash').order('id').range(from, from + 999);
        if (error) throw error;
        for (const r of data || []) m.set(r.id as string, r);
        if (!data || data.length < 1000) break;
      }
      return m;
    },
    async getDocTexts(ids: string[]) {
      const m = new Map<string, string>();
      for (let i = 0; i < ids.length; i += 40) {
        const { data, error } = await sb.from('taloric_site_docs').select('id,text').in('id', ids.slice(i, i + 40));
        if (error) throw error;
        for (const r of data || []) m.set(r.id as string, r.text as string);
      }
      return m;
    },
    async upsertDocs(docs: Record<string, unknown>[]) { for (let i = 0; i < docs.length; i += 100) ok(await sb.from('taloric_site_docs').upsert(docs.slice(i, i + 100).map(slim), { onConflict: 'id' })); },
    async deleteDocs(ids: string[]) { for (let i = 0; i < ids.length; i += 100) ok(await sb.from('taloric_site_docs').delete().in('id', ids.slice(i, i + 100))); },
    async activeTopics() { const { data, error } = await sb.rpc('taloric_site_active_topics'); if (error) throw error; return (data || []) as string[]; },
    async upsertTopics(rows: Record<string, unknown>[]) { ok(await sb.from('taloric_site_topics').upsert(rows.map((r) => ({ ...r, updated_at: new Date().toISOString() })), { onConflict: 'topic' })); },
    async getTopics() { const { data, error } = await sb.from('taloric_site_topics').select('topic,label,last_digest_at'); if (error) throw error; return data || []; },
    async insertChanges(rows: Record<string, unknown>[]) { for (let i = 0; i < rows.length; i += 200) ok(await sb.from('taloric_site_changes').upsert(rows.slice(i, i + 200), { onConflict: 'doc_id,hash,topic', ignoreDuplicates: true })); },
    async listPending(since: string) {
      const { data, error } = await sb.from('taloric_site_changes').select('id,topic,kind,doc_id,title,url,added,removed,detected_at').is('published_at', null).gte('detected_at', since).order('detected_at').limit(500);
      if (error) throw error;
      return data || [];
    },
    async publish(a: { topic: string; title: string; body: string; url: string | null; ids: number[] }) {
      const { data, error } = await sb.rpc('taloric_site_publish', { p_topic: a.topic, p_title: a.title, p_body: a.body, p_url: a.url, p_ids: a.ids });
      if (error) throw error;
      return Number(data) || 0;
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
    const store = makeStore(sb);
    // 사이트 소식은 허브 파일이 안 바뀌었으면 거의 공짜라서 먼저 돌린다(감시 확인이 오래 걸려도 소식 알림은 밀리지 않게). 실패해도 감시에는 영향이 없다.
    let site: unknown = { off: true };
    if (!env('TALORIC_SITE_OFF')) {
      site = await runSiteTick({
        store: makeSiteStore(sb, store),
        fetchHub: (o: { etag?: string; lastModified?: string }) => fetchHub({ fetch: globalThis.fetch, url: env('TALORIC_HUB_URL') || DEFAULT_HUB_URL, etag: o.etag, lastModified: o.lastModified }),
        judge: (p: { system: string; user: string }) => (apiKey ? callHaiku({ apiKey, system: p.system, user: p.user, parse: parseSiteSummary }) : Promise.resolve({ ok: false, reason: 'key' })),
        config: {
          siteDailyMicro: Math.round(num('TALORIC_SITE_DAILY_USD', 0.05) * 1e6),
          globalDailyMicro: Math.round(num('TALORIC_DAILY_USD', 0.5) * 1e6),
          force: !!env('TALORIC_SITE_FORCE')
        },
        log: (...a: unknown[]) => console.error('[taloric-site]', ...a)
      });
    }
    const stats = await runTick({
      store,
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
    return json({ ok: true, resolver: resolve ? 'on' : 'off', stats, site });
  } catch (e) {
    console.error('[taloric-watch] tick failed', String((e as Error)?.message || e));
    return json({ error: 'tick' }, 500);
  }
});
