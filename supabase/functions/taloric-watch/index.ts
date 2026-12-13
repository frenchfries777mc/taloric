// Taloric 감시 확인 함수: 크론(pg_cron)이 5분마다 부른다.
// 배포: supabase functions deploy taloric-watch --no-verify-jwt   (인증은 아래 x-taloric-cron 비밀 헤더로 한다)
// 비밀값: TALORIC_CRON_SECRET, ANTHROPIC_API_KEY  (SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY 는 자동으로 들어온다)
// 선택: TALORIC_OFF=1(끄기), TALORIC_BATCH(20), TALORIC_DAILY_USD(0.5), TALORIC_USER_JUDGE_PER_DAY(20), TALORIC_USER_NOTIF_PER_DAY(10)
// 예약(같은 tick 에 얹혀 돈다): TALORIC_SCHED_OFF=1(끄기), TALORIC_SCHED_BATCH(10), TALORIC_SCHED_DAILY_USD(0.2), TALORIC_USER_SCHED_PER_DAY(5)
//   「지금 한 번 해 보기」는 브라우저가 로그인 토큰(Authorization: Bearer)으로 이 함수를 부른다. 허용 출처: TALORIC_ORIGINS(쉼표로 구분, 기본 taloric., tlrc., 본 사이트)
// 사이트 소식(같은 tick 에 얹혀 돈다): TALORIC_SITE_OFF=1(끄기), TALORIC_SITE_DAILY_USD(0.05), TALORIC_HUB_URL(허브 파일 주소), TALORIC_SITE_FORCE=1(글이 20% 넘게 줄어도 받아들임)
import { createClient } from 'npm:@supabase/supabase-js@2.45.4';
import { runTick, makeFetcher } from '../_shared/process.js';
import { callHaiku, parseSiteSummary } from '../_shared/judge.js';
import { runSchedTick, runPreview, parseAnswer, DEFAULTS as SCHED_DEFAULTS } from '../_shared/sched.js';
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
    // ---- 예약 ----
    async claimSched(n: number) { const { data, error } = await sb.rpc('taloric_sched_claim', { p_limit: n }); if (error) throw error; return data || []; },
    async finishSched(run: string, status: string, result: string | null, sources: unknown[], hash: string | null, cost: number, err: string | null, retryMin: number | null) {
      const { data, error } = await sb.rpc('taloric_sched_finish', { p_run: run, p_status: status, p_result: result, p_sources: sources || [], p_hash: hash, p_cost: Math.round(cost || 0), p_error: err, p_retry_min: retryMin });
      if (error) throw error;
      return String(data || '');
    },
    async releaseSched(id: string) { ok(await sb.from('taloric_schedules').update({ claimed_at: null }).eq('id', id)); },
    async getSkill(user: string, id: string) {
      if (!/^[0-9a-fA-F-]{36}$/.test(id)) return null;
      const { data, error } = await sb.from('taloric_skills').select('name,body,example').eq('id', id).eq('user_id', user).maybeSingle();
      if (error) throw error;
      return data;
    },
    // 감시가 받아 둔 허브 글 스냅샷에서 낱말이 들어간 글을 찾는다(낱말은 글자·숫자만 남겨서 필터 문법을 못 깨게 한다)
    async searchDocs(terms: string[]) {
      const t = terms.map((x) => x.replace(/[^0-9a-zA-Z가-힣]/g, '')).filter(Boolean).slice(0, 6);
      if (!t.length) return [];
      const { data, error } = await sb.from('taloric_site_docs').select('id,title,url,text').or(t.map((x) => `title.ilike.%${x}%`).concat(t.map((x) => `text.ilike.%${x}%`)).join(',')).limit(30);
      if (error) throw error;
      return data || [];
    },
    async countRunsToday(user: string, since: string) {
      const { count, error } = await sb.from('taloric_sched_runs').select('id', { count: 'exact', head: true }).eq('user_id', user).gte('created_at', since).neq('status', 'skipped');
      if (error) throw error;
      return count || 0;
    },
    async addPreviewRun(user: string, slot: string) {
      const { data, error } = await sb.from('taloric_sched_runs').insert({ user_id: user, schedule_id: null, slot, status: 'preview' }).select('id').single();
      if (error) throw error;
      return data.id as string;
    },
    async finishPreview(id: string, cost: number, err: string | null) { ok(await sb.from('taloric_sched_runs').update({ cost_micro: Math.round(cost || 0), error: err ? String(err).slice(0, 300) : null, finished_at: new Date().toISOString() }).eq('id', id)); },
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

const DEFAULT_ORIGINS = 'https://taloric.frenchfries777.com,https://tlrc.frenchfries777.com,https://frenchfries777.com';
function corsFor(req: Request): Record<string, string> {
  const o = req.headers.get('origin') || '';
  const ok = (env('TALORIC_ORIGINS') || DEFAULT_ORIGINS).split(',').map((x) => x.trim()).filter(Boolean).includes(o);
  return ok ? { 'access-control-allow-origin': o, 'access-control-allow-headers': 'authorization, apikey, content-type, x-client-info', 'access-control-allow-methods': 'POST, OPTIONS', vary: 'origin' } : { vary: 'origin' };
}

Deno.serve(async (req: Request) => {
  const cors = corsFor(req);
  const reply = (o: unknown, status = 200) => { const r = json(o, status); for (const [k, v] of Object.entries(cors)) r.headers.set(k, v); return r; };
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
  if (req.method !== 'POST') return reply({ error: 'method' }, 405);
  const secret = env('TALORIC_CRON_SECRET');
  const cron = req.headers.get('x-taloric-cron') || '';
  const bearer = /^Bearer\s+(.+)$/i.exec(req.headers.get('authorization') || '');

  const url = env('SUPABASE_URL'), key = env('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !key) return reply({ error: 'config' }, 500);
  const sb = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const apiKey = env('ANTHROPIC_API_KEY');
  const resolve = await makeResolver();
  const generate = (p: { system: string; user: string }) => (apiKey ? callHaiku({ apiKey, system: p.system, user: p.user, parse: parseAnswer, maxTokens: SCHED_DEFAULTS.maxTokens }) : Promise.resolve({ ok: false, reason: 'key' }));
  const schedConfig = {
    batch: Math.min(50, Math.max(1, Math.floor(num('TALORIC_SCHED_BATCH', 10)))),
    schedDailyMicro: Math.round(num('TALORIC_SCHED_DAILY_USD', 0.2) * 1e6),
    globalDailyMicro: Math.round(num('TALORIC_DAILY_USD', 0.5) * 1e6),
    userRunsPerDay: Math.floor(num('TALORIC_USER_SCHED_PER_DAY', 5)),
    deadlineMs: 30_000
  };

  // 「지금 한 번 해 보기」: 로그인한 사람이 저장하지 않은 예약 내용을 한 번 실행해 본다(크론 비밀 헤더 없이, 로그인 토큰으로만)
  if (!cron && bearer) {
    if (env('TALORIC_OFF') || env('TALORIC_SCHED_OFF')) return reply({ ok: false, error: '지금은 예약을 쓸 수 없어요.', code: 'off' });
    const { data: u, error: ue } = await sb.auth.getUser(bearer[1]);
    if (ue || !u || !u.user) return reply({ error: 'auth' }, 401);
    let body: { preview?: Record<string, unknown> } = {};
    try { body = await req.json(); } catch (_e) { return reply({ error: 'body' }, 400); }
    if (!body || !body.preview || typeof body.preview !== 'object') return reply({ error: 'body' }, 400);
    try {
      const store = makeStore(sb);
      const r = await runPreview(u.user.id, body.preview, { store, generate, fetchUrl: makeFetcher({ fetch: globalThis.fetch, resolve }), config: schedConfig });
      return reply(r);
    } catch (e) {
      console.error('[taloric-sched] preview failed', String((e as Error)?.message || e));
      return reply({ ok: false, error: '지금은 해 보지 못했어요. 잠시 뒤에 다시 해 주세요.', code: 'internal' }, 500);
    }
  }

  // 크론 비밀값: 함수 비밀값(TALORIC_CRON_SECRET)이 맞거나, Vault 의 taloric_cron_secret 과 맞으면 통과(service_role 만 부를 수 있는 taloric_cron_ok)
  let cronOk = !!secret && same(cron, secret);
  if (!cronOk && cron.length >= 32) { const { data } = await sb.rpc('taloric_cron_ok', { p_candidate: cron }); cronOk = data === true; }
  if (!cronOk) return reply({ error: 'auth' }, 401);
  if (env('TALORIC_OFF')) return reply({ ok: true, off: true });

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
    // 예약: 때가 된 것만 꺼내서(없으면 DB 질문 한 번으로 끝) 한 번씩 실행한다. 실패해도 감시에는 영향이 없다.
    let sched: unknown = { off: true };
    if (!env('TALORIC_SCHED_OFF')) {
      try {
        sched = await runSchedTick({ store, generate, fetchUrl: makeFetcher({ fetch: globalThis.fetch, resolve }), config: schedConfig, log: (...a: unknown[]) => console.error('[taloric-sched]', ...a) });
      } catch (e) { console.error('[taloric-sched] tick failed', String((e as Error)?.message || e)); sched = { error: true }; }
    }
    const stats = await runTick({
      store,
      fetchUrl: makeFetcher({ fetch: globalThis.fetch, resolve }),
      judge: (p: { system: string; user: string }) => (apiKey ? callHaiku({ apiKey, system: p.system, user: p.user }) : Promise.resolve({ ok: false, reason: 'key' })),
      config: {
        batch: Math.min(100, Math.max(1, Math.floor(num('TALORIC_BATCH', 20)))),
        deadlineMs: 70_000,
        globalDailyMicro: Math.round(num('TALORIC_DAILY_USD', 0.5) * 1e6),
        userJudgePerDay: Math.floor(num('TALORIC_USER_JUDGE_PER_DAY', 20)),
        userNotifPerDay: Math.floor(num('TALORIC_USER_NOTIF_PER_DAY', 10))
      },
      log: (...a: unknown[]) => console.error('[taloric-watch]', ...a)
    });
    return reply({ ok: true, resolver: resolve ? 'on' : 'off', stats, site, sched });
  } catch (e) {
    console.error('[taloric-watch] tick failed', String((e as Error)?.message || e));
    return reply({ error: 'tick' }, 500);
  }
});
