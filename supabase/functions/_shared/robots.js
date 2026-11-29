// robots.txt 해석 (RFC 9309 방식): 가장 구체적인(긴) 규칙이 이기고, 같으면 허용.
import { safeFetch } from './safefetch.js';

export const TOKEN = 'taloricwatcher';

export function parseRobots(text) {
  const groups = [];
  let cur = null, lastWasAgent = false;
  for (let line of String(text || '').split(/\r?\n/)) {
    line = line.replace(/#.*$/, '').trim();
    if (!line) continue;
    const i = line.indexOf(':');
    if (i < 0) continue;
    const key = line.slice(0, i).trim().toLowerCase(), val = line.slice(i + 1).trim();
    if (key === 'user-agent') {
      if (!cur || !lastWasAgent) { cur = { agents: [], rules: [] }; groups.push(cur); }
      cur.agents.push(val.toLowerCase());
      lastWasAgent = true;
    } else if (key === 'allow' || key === 'disallow') {
      if (cur) cur.rules.push({ allow: key === 'allow', path: val });
      lastWasAgent = false;
    } else lastWasAgent = false;
  }
  return groups;
}

function toRegex(p) {
  let end = false;
  if (p.endsWith('$')) { end = true; p = p.slice(0, -1); }
  const re = p.split('*').map((s) => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*');
  return new RegExp('^' + re + (end ? '$' : ''));
}

// path: 경로+쿼리 (예: /a/b?x=1)
export function isAllowed(groups, path, token = TOKEN) {
  let best = [], bestLen = -1;
  for (const g of groups) {
    for (const a of g.agents) {
      if (a === '*') { if (bestLen < 0) { best = [g]; bestLen = 0; } else if (bestLen === 0) best.push(g); }
      else if (a && token.includes(a)) {
        if (a.length > bestLen) { best = [g]; bestLen = a.length; } else if (a.length === bestLen) best.push(g);
      }
    }
  }
  let verdict = true, vlen = -1;
  for (const g of best) {
    for (const r of g.rules) {
      if (!r.path) continue;   // "Disallow:" 빈 값은 전부 허용
      if (!toRegex(r.path).test(path)) continue;
      const len = r.path.length;
      if (len > vlen || (len === vlen && r.allow)) { verdict = r.allow; vlen = len; }
    }
  }
  return verdict;
}

// 주소의 robots.txt를 확인한다. cache(Map)는 한 번의 실행 안에서 호스트별로 재사용한다.
// 돌려주는 값: {allowed:true} | {allowed:false, reason}
export async function robotsCheck(urlStr, opts = {}, cache = new Map()) {
  const u = new URL(urlStr);
  const origin = u.origin;
  let ent = cache.get(origin);
  if (!ent) {
    const r = await safeFetch(origin + '/robots.txt', Object.assign({}, opts, { maxBytes: 500_000, timeoutMs: 8000 }));
    if (r.ok && !r.notModified) ent = { groups: parseRobots(r.text) };
    else if (!r.ok && /^http-4/.test(r.reason) && r.status !== 429) ent = { groups: [] };   // 없으면(404 등) 모두 허용
    else ent = { error: r.reason };                                                          // 5xx, 429, 연결 실패는 안전하게 거절
    cache.set(origin, ent);
  }
  if (ent.error) return { allowed: false, reason: 'robots-unavailable' };
  return isAllowed(ent.groups, u.pathname + u.search) ? { allowed: true } : { allowed: false, reason: 'robots-disallowed' };
}
