// 사용자가 넣은 주소를 안전하게 가져온다: 주소 검사, 이동(redirect)마다 재검사, 크기와 시간 제한, 글자 형식만 받기.
import { checkUrl, isPrivateIp } from './urlguard.js';

export const UA = 'TaloricWatcher/1.0 (+https://frenchfries777.com; page change checker, read-only)';
const TEXT_TYPES = /^(text\/|application\/(xhtml\+xml|xml|rss\+xml|atom\+xml|json|feed\+json|ld\+json))/i;

function sniffCharset(bytes, contentType) {
  const m = /charset\s*=\s*["']?([\w-]+)/i.exec(contentType || '');
  if (m) return m[1];
  const head = new TextDecoder('latin1').decode(bytes.slice(0, 2048));
  const m2 = /<meta[^>]+charset\s*=\s*["']?([\w-]+)/i.exec(head) || /<\?xml[^>]+encoding\s*=\s*["']([\w-]+)/i.exec(head);
  return m2 ? m2[1] : 'utf-8';
}

export function decodeBody(bytes, contentType) {
  const cs = sniffCharset(bytes, contentType);
  try { return new TextDecoder(cs).decode(bytes); }
  catch (e) { return new TextDecoder('utf-8').decode(bytes); }
}

async function readLimited(res, maxBytes) {
  if (!res.body) return { bytes: new Uint8Array(0), truncated: false };
  const rd = res.body.getReader();
  const chunks = [];
  let n = 0, truncated = false;
  for (;;) {
    const r = await rd.read();
    if (r.done) break;
    n += r.value.length;
    if (n > maxBytes) {
      chunks.push(r.value.slice(0, r.value.length - (n - maxBytes)));
      truncated = true;
      try { await rd.cancel(); } catch (e) { /* 이미 닫힘 */ }
      break;
    }
    chunks.push(r.value);
  }
  const bytes = new Uint8Array(Math.min(n, maxBytes));
  let o = 0;
  for (const c of chunks) { bytes.set(c, o); o += c.length; }
  return { bytes, truncated };
}

// opts: { fetch, resolve(host) -> 주소 배열 | null, maxBytes, timeoutMs, maxRedirects, headers }
// 돌려주는 값: {ok:true, status, finalUrl, etag, lastModified, contentType, text, truncated} | {ok:true, notModified:true} | {ok:false, reason, status?}
export async function safeFetch(rawUrl, opts = {}) {
  const f = opts.fetch || globalThis.fetch;
  const maxBytes = opts.maxBytes || 500_000;
  const timeoutMs = opts.timeoutMs || 10_000;
  const maxRedirects = opts.maxRedirects == null ? 3 : opts.maxRedirects;
  let url = rawUrl;
  for (let hop = 0; hop <= maxRedirects; hop++) {
    const chk = checkUrl(url);
    if (!chk.ok) return { ok: false, reason: 'blocked-url:' + chk.reason };
    if (opts.resolve) {
      let addrs = null;
      try { addrs = await opts.resolve(chk.host); } catch (e) { return { ok: false, reason: 'dns' }; }
      if (!addrs || !addrs.length) return { ok: false, reason: 'dns' };
      if (addrs.some(isPrivateIp)) return { ok: false, reason: 'blocked-url:private-address' };
    }
    let res;
    try {
      res = await f(chk.url, {
        method: 'GET', redirect: 'manual', credentials: 'omit',
        signal: AbortSignal.timeout(timeoutMs),
        headers: Object.assign({ 'user-agent': UA, accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,text/plain;q=0.8,*/*;q=0.1', 'accept-language': 'ko,en;q=0.8' }, opts.headers || {})
      });
    } catch (e) {
      return { ok: false, reason: e && e.name === 'TimeoutError' ? 'timeout' : 'network' };
    }
    if (res.status >= 300 && res.status < 400 && res.status !== 304) {
      const loc = res.headers.get('location');
      try { if (res.body) await res.body.cancel(); } catch (e) { /* 무시 */ }
      if (!loc) return { ok: false, reason: 'http-' + res.status, status: res.status };
      try { url = new URL(loc, chk.url).toString(); } catch (e) { return { ok: false, reason: 'blocked-url:bad-url' }; }
      continue;
    }
    if (res.status === 304) return { ok: true, notModified: true, status: 304, finalUrl: chk.url };
    if (res.status < 200 || res.status >= 300) {
      try { if (res.body) await res.body.cancel(); } catch (e) { /* 무시 */ }
      return { ok: false, reason: 'http-' + res.status, status: res.status };
    }
    const ct = res.headers.get('content-type') || '';
    if (ct && !TEXT_TYPES.test(ct)) {
      try { if (res.body) await res.body.cancel(); } catch (e) { /* 무시 */ }
      return { ok: false, reason: 'not-text' };
    }
    let body;
    try { body = await readLimited(res, maxBytes); } catch (e) { return { ok: false, reason: 'network' }; }
    return {
      ok: true, status: res.status, finalUrl: chk.url, contentType: ct,
      etag: res.headers.get('etag') || null, lastModified: res.headers.get('last-modified') || null,
      text: decodeBody(body.bytes, ct), truncated: body.truncated
    };
  }
  return { ok: false, reason: 'redirects' };
}
