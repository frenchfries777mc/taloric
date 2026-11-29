// 한 번의 확인(tick): 확인할 때가 된 감시를 꺼내서, 주소별로 한 번만 가져오고, 싼 필터부터 거쳐 필요할 때만 AI에게 묻는다.
// 저장소(store)와 바깥 세상(fetch, 판정)은 deps 로 받아서 DB 없이도 시험할 수 있다.
import { safeFetch } from './safefetch.js';
import { robotsCheck } from './robots.js';
import { extractPage } from './extract.js';
import { contentHash, prefilter } from './diff.js';
import { buildPrompt } from './judge.js';
import { nextIntervalMin, retryDelayMin, addMinutes } from './schedule.js';
import { checkUrl, urlKey } from './urlguard.js';

export const NIL_USER = '00000000-0000-0000-0000-000000000000';

export const DEFAULTS = {
  batch: 20,                 // 한 번에 처리할 감시 수 (Edge Function CPU 2초 제한 때문에 작게)
  concurrency: 4,
  deadlineMs: 100_000,       // 이 시간이 지나면 새 주소는 시작하지 않고 다음 tick 으로 넘긴다
  hostGapMs: 1000,           // 같은 사이트에는 1초 간격
  pageFreshMin: 30,          // 이 시간 안에 받은 페이지는 다시 안 받는다
  maxFails: 3,
  userJudgePerDay: 20,       // 사람마다 하루 AI 판단 횟수
  globalDailyMicro: 500_000, // 전체 하루 AI 비용 상한 ($0.50)
  userNotifPerDay: 10,
  minChars: 6
};

export function reasonText(reason) {
  const r = String(reason || '');
  if (r.startsWith('blocked-url:')) return '이 주소는 감시할 수 없는 종류예요. 내부 주소이거나 일반 웹 주소(http, https)가 아니에요.';
  if (r === 'robots-disallowed') return '이 사이트가 자동 확인을 허용하지 않아서(robots.txt) 감시할 수 없어요.';
  if (r === 'robots-unavailable') return '이 사이트의 robots.txt를 확인하지 못했어요. 사이트 서버 문제일 수 있어요.';
  if (r === 'not-text') return '글로 된 페이지가 아니라서 읽을 수 없어요. 이미지나 파일일 수 있어요.';
  if (r === 'http-401' || r === 'http-403' || r === 'http-451') return '이 페이지가 접근을 막고 있어요. 로그인이 필요하거나 자동 접속을 거절하는 것 같아요.';
  if (r === 'http-404' || r === 'http-410') return '페이지가 사라졌거나 주소가 바뀐 것 같아요. 오류 ' + r.slice(5) + '.';
  if (r === 'http-429') return '사이트가 너무 자주 접속한다며 거절했어요.';
  if (/^http-5/.test(r)) return '사이트 서버에 문제가 있어요. 오류 ' + r.slice(5) + '.';
  if (r === 'timeout' || r === 'network' || r === 'dns') return '사이트에 접속하지 못했어요. 응답이 없거나 주소를 찾을 수 없어요.';
  if (r === 'js-only') return '이 페이지는 자바스크립트로만 그려져서 글을 읽을 수 없어요.';
  if (r === 'empty') return '읽을 수 있는 글이 거의 없어요.';
  if (r === 'login') return '로그인이 필요한 페이지예요.';
  if (r === 'redirects') return '주소가 계속 다른 곳으로 넘어가요.';
  return '페이지를 읽지 못했어요 (' + r + ').';
}

const PERMANENT = /^(blocked-url:|robots-disallowed$|not-text$|js-only$|login$|http-401$|http-403$|http-451$)/;

export function looksLikeLogin(requestUrl, finalUrl) {
  try {
    const re = /\/(log-?in|sign-?in|signin|sso|auth|accounts\/login|member\/login)(\/|$|\?)/i;
    const a = new URL(requestUrl).pathname, b = new URL(finalUrl).pathname;
    return !re.test(a + '/') && re.test(b + '/');
  } catch (e) { return false; }
}

// robots.txt 확인 + 안전한 가져오기를 한 번에 (robots 는 한 tick 안에서 호스트별로 기억)
export function makeFetcher({ fetch, resolve }) {
  const cache = new Map();
  return async (url, headers) => {
    const rb = await robotsCheck(url, { fetch, resolve }, cache);
    if (!rb.allowed) return { ok: false, reason: rb.reason };
    return safeFetch(url, { fetch, resolve, headers });
  };
}

const ageMin = (iso, now) => (iso ? (now.getTime() - Date.parse(iso)) / 60_000 : Infinity);
const sleep = (ms) => (ms > 0 ? new Promise((r) => setTimeout(r, ms)) : Promise.resolve());

export async function runTick(deps) {
  const cfg = Object.assign({}, DEFAULTS, deps.config || {});
  const store = deps.store;
  const clock = deps.now || (() => new Date());
  const started = Date.now();
  const stats = { claimed: 0, fetched: 0, judged: 0, notified: 0, skipped: 0, unchanged: 0, failed: 0, deferred: 0, unreadable: 0, micro: 0 };
  const claimed = await store.claimDue(cfg.batch);
  stats.claimed = claimed.length;

  // 주소를 정리해서(조각 제거 등) 같은 페이지는 한 묶음으로 만든다. 가져올 수 없는 주소는 여기서 바로 멈춘다.
  const watches = [];
  for (const w of claimed) {
    const c = checkUrl(w.url);
    if (!c.ok) {
      try { await handleFail(w, 'blocked-url:' + c.reason, clock()); }
      catch (e) { if (deps.log) deps.log('watch-error', w.id, String(e && e.message || e)); }
      continue;
    }
    w.url = c.url;
    w.url_key = await urlKey(c.url);
    watches.push(w);
  }
  const byUrl = new Map();
  for (const w of watches) { if (!byUrl.has(w.url_key)) byUrl.set(w.url_key, []); byUrl.get(w.url_key).push(w); }
  const groups = Array.from(byUrl.values());
  const hostChain = new Map();

  async function loadPage(w) {
    const now = clock();
    const stored = await store.getPage(w.url_key);
    if (stored && ageMin(stored.fetched_at, now) < cfg.pageFreshMin) return stored;
    const headers = {};
    if (stored && stored.status === 'ok' && stored.etag) headers['if-none-match'] = stored.etag;
    if (stored && stored.status === 'ok' && stored.last_modified) headers['if-modified-since'] = stored.last_modified;
    const r = await deps.fetchUrl(w.url, headers);
    stats.fetched++;
    const base = { url_key: w.url_key, url: w.url, fetched_at: now.toISOString() };
    let page;
    if (!r.ok) {
      page = Object.assign({}, stored || {}, base, { status: 'bad', reason: r.reason });
    } else if (r.notModified) {
      page = stored && stored.text ? Object.assign({}, stored, base, { status: 'ok', reason: null }) : Object.assign({}, base, { status: 'bad', reason: 'empty' });
    } else if (looksLikeLogin(w.url, r.finalUrl)) {
      page = Object.assign({}, stored || {}, base, { status: 'bad', reason: 'login' });
    } else {
      const ex = extractPage(r.text, r.contentType);
      if (!ex.readable) page = Object.assign({}, stored || {}, base, { status: 'bad', reason: ex.reason || 'empty' });
      else page = Object.assign({}, base, { etag: r.etag, last_modified: r.lastModified, content_hash: await contentHash(ex.lines), text: ex.lines.join('\n'), title: ex.title, status: 'ok', reason: null });
    }
    await store.savePage(page);
    return page;
  }

  async function handleFail(w, reason, now) {
    const fails = (w.fail_count || 0) + 1;
    stats.failed++;
    if (PERMANENT.test(reason) || fails >= cfg.maxFails) {
      stats.unreadable++;
      await store.updateWatch(w.id, { status: 'unreadable', unreadable_reason: reasonText(reason), fail_count: fails, last_checked_at: now.toISOString(), next_check_at: addMinutes(now, 365 * 24 * 60).toISOString() });
      await store.addNotification({ user_id: w.user_id, watch_id: w.id, kind: 'unreadable', title: '이 페이지를 더 이상 읽을 수 없어서 감시를 멈췄어요', body: reasonText(reason) + ' (조건: ' + w.intent + ')', url: w.url });
      return;
    }
    await store.updateWatch(w.id, { fail_count: fails, last_checked_at: now.toISOString(), next_check_at: addMinutes(now, retryDelayMin(fails, w.interval_min || 360)).toISOString() });
  }

  async function handleWatch(w, page) {
    const now = clock();
    const base = w.interval_min || 360;
    if (page.status !== 'ok') return handleFail(w, page.reason, now);
    const lines = page.text.split('\n');
    const common = { last_checked_at: now.toISOString(), fail_count: 0 };

    if (!w.baseline_hash || w.baseline_text == null) {
      let host = ''; try { host = new URL(w.url).hostname; } catch (e) { /* 무시 */ }
      await store.updateWatch(w.id, Object.assign({}, common, { baseline_text: page.text, baseline_hash: page.content_hash, quiet_streak: 0, next_check_at: addMinutes(now, base).toISOString() }));
      await store.addNotification({ user_id: w.user_id, watch_id: w.id, kind: 'created', title: '감시를 시작했어요', body: '"' + (page.title || host) + '" 페이지를 읽었어요. 앞으로 바뀌면 "' + w.intent + '" 조건에 맞는지 살펴볼게요.', url: w.url });
      return;
    }

    const quiet = (w.quiet_streak || 0) + 1;
    if (w.baseline_hash === page.content_hash) {
      stats.unchanged++;
      await store.updateWatch(w.id, Object.assign({}, common, { quiet_streak: quiet, next_check_at: addMinutes(now, nextIntervalMin(base, quiet)).toISOString() }));
      return;
    }
    const pf = prefilter(w.baseline_text.split('\n'), lines, { minChars: cfg.minChars });
    if (pf.action === 'skip') {
      stats.skipped++;
      await store.updateWatch(w.id, Object.assign({}, common, { quiet_streak: quiet, next_check_at: addMinutes(now, nextIntervalMin(base, quiet)).toISOString() }));
      return;
    }

    // 여기부터 AI 비용이 든다: 사람별, 전체 하루 한도를 먼저 본다
    const day = now.toISOString().slice(0, 10);
    const [u, g] = await Promise.all([store.getUsage(day, w.user_id), store.getUsage(day, NIL_USER)]);
    if (u.calls >= cfg.userJudgePerDay || g.micro >= cfg.globalDailyMicro) {
      stats.deferred++;
      await store.updateWatch(w.id, Object.assign({}, common, { next_check_at: addMinutes(now, base).toISOString() }));
      return;
    }
    const prompt = buildPrompt({ intent: w.intent, url: w.url, title: page.title, added: pf.added, removed: pf.removed, context: lines.slice(0, 8), moreAdded: pf.moreAdded, moreRemoved: pf.moreRemoved });
    const r = await deps.judge(prompt);
    stats.judged++;
    if (r.micro) {
      stats.micro += r.micro;
      await store.addUsage(day, w.user_id, 1, r.micro);
      await store.addUsage(day, NIL_USER, 1, r.micro);
    }
    if (!r.ok) {
      // 판단을 못 했으면 기준(baseline)을 그대로 두고 조금 뒤에 다시 시도한다
      await store.updateWatch(w.id, Object.assign({}, common, { next_check_at: addMinutes(now, Math.min(base, 60)).toISOString() }));
      return;
    }
    const important = r.verdict.important;
    if (important) {
      const dayStart = day + 'T00:00:00.000Z';
      const n = await store.countNotificationsToday(w.user_id, dayStart);
      if (n < cfg.userNotifPerDay) {
        await store.addNotification({ user_id: w.user_id, watch_id: w.id, kind: 'change', title: r.verdict.title, body: r.verdict.reason, url: w.url });
        stats.notified++;
      }
    }
    const q = important ? 0 : quiet;
    await store.updateWatch(w.id, Object.assign({}, common, {
      baseline_text: page.text, baseline_hash: page.content_hash, quiet_streak: q,
      last_change_at: important ? now.toISOString() : w.last_change_at || null,
      next_check_at: addMinutes(now, nextIntervalMin(base, q)).toISOString()
    }));
  }

  async function processGroup(group) {
    const host = (() => { try { return new URL(group[0].url).hostname; } catch (e) { return ''; } })();
    const prev = hostChain.get(host) || Promise.resolve();
    const job = prev.then(async () => {
      if (Date.now() - started > cfg.deadlineMs) {
        const t = clock().toISOString();
        for (const w of group) await store.updateWatch(w.id, { next_check_at: t }).catch(() => {});
        return;
      }
      let page;
      try { page = await loadPage(group[0]); } catch (e) { page = { status: 'bad', reason: 'internal' }; }
      for (const w of group) {
        try { await handleWatch(w, page); }
        catch (e) {
          stats.failed++;
          if (deps.log) deps.log('watch-error', w.id, String(e && e.message || e));
          await store.updateWatch(w.id, { next_check_at: addMinutes(clock(), 30).toISOString() }).catch(() => {});
        }
      }
      await sleep(cfg.hostGapMs);
    });
    hostChain.set(host, job.catch(() => {}));
    return job;
  }

  // 간단한 작업 풀: concurrency 개씩 동시에
  let idx = 0;
  const workers = [];
  for (let i = 0; i < Math.min(cfg.concurrency, groups.length); i++) {
    workers.push((async () => { while (idx < groups.length) { const g = groups[idx++]; await processGroup(g); } })());
  }
  await Promise.all(workers);
  return stats;
}
