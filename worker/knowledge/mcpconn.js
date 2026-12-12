// 내 MCP 서버 붙이기 (/connections/mcpadd, mcptools, mcpplan, mcprun). 사용자가 자기 MCP 서버 주소(와 필요하면 토큰)를 넣으면 Taloric 이 그 서버의 도구를 말로 쓴다.
// 서비스 이름은 mcp1~mcp3(서버 3개까지). 주소와 토큰은 JSON 한 줄로 암호문(AES-GCM)에 넣어 사용자별 한 줄로만 저장한다: 브라우저·로그·AI·연결 목록에는 이름(label)과 호스트, 도구 개수뿐이다.
// 안전:
//  ① 주소는 https, 공개 이름, 443 포트, 비밀번호 없음만(webrun.js urlOk) 받고, 이름을 실제 주소로 풀어(DoH) 하나라도 사설·내부 주소면 막는다(resolvesPublic).
//     붙일 때만이 아니라 도구 목록을 읽을 때와 실행할 때마다 다시 본다. 리다이렉트는 따라가지 않는다(manual). Cloudflare Worker 의 바깥 요청은 원래 사설망에 닿지 못하지만 우리 쪽에서도 막는다.
//  ② 토큰은 사용자 본인 서버로만 간다. 다른 사용자 것과 섞이지 않는다(user_id 별 한 줄). 서버가 답에 토큰을 되돌려 써도 결과에서 지운다.
//  ③ 도구는 쓰기 전에 반드시 확인 카드(계획)를 거친다. 도구 이름과 값이 서버가 들고 있는 계획 그대로만 실행되고(takePlan), 카드는 한 번만, 30분 안에만, 연결이 그대로일 때만 쓸 수 있다.
//     도구 설명과 결과는 남의 서버가 쓴 글이다: AI 는 도구를 고르는 데만 쓰고(화면 js/mcp.js), 실행은 사용자가 누른 카드가 한다.
//  ④ 한도: 서버 붙이기 분당 6, 도구 목록 분당 30, 도구 실행 사람 하루 60번(taloric_conn_log).
// 지원하는 것: Streamable HTTP(JSON 또는 SSE 한 번 응답)의 MCP. 옛 방식(HTTP+SSE 두 길)과 로그인(OAuth)이 필요한 서버는 아직 못 붙인다. 도구만 쓴다(자료·프롬프트·샘플링 없음).
import { registerRoute, loadToken, saveConnection, createPlan, takePlan, finishPlan, logAct, countToday } from './connections.js';
import { limiter } from './oaref.js';
import { urlOk, resolvesPublic } from './webrun.js';

export const MCP_LIMITS = { slots: 3, tools: 40, descChars: 300, schemaChars: 1500, argsChars: 4000, resultChars: 12000, bodyBytes: 1000000, sessionMs: 20000, callMs: 30000, addMin: 6, listMin: 30, callDay: 60, tokenChars: 2000, ttl: 300000 };
const PROTO = '2025-03-26';
export const SLOTS = ['mcp1', 'mcp2', 'mcp3'];
const lim = {};   // 한도 값을 시험에서 바꿀 수 있게 부를 때 만든다
const gate = (key, uid) => { const max = MCP_LIMITS[key]; if (!lim[key] || lim[key].max !== max) lim[key] = { max, f: limiter(max) }; return lim[key].f(uid); };
const addOk = (uid) => gate('addMin', uid), listOk = (uid) => gate('listMin', uid);
const str = (v, n) => (typeof v === 'string' ? v.slice(0, n) : '');
const clean = (s, n) => String(s == null ? '' : s).replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);

// ---------------- MCP 한 번의 요청 ----------------
// 돌려주는 값: { ok:true, msg, sid } 또는 { err: 'url'|'denied'|'proto'|'limit'|'net'|'big'|'upstream'|'redirect'|'timeout' }
async function post(u, token, sid, body, wantId, signal) {
  const headers = { 'content-type': 'application/json', accept: 'application/json, text/event-stream', 'mcp-protocol-version': PROTO };
  if (token) headers.authorization = 'Bearer ' + token;
  if (sid) headers['mcp-session-id'] = sid;
  let r;
  try { r = await fetch(u, { method: 'POST', headers, body: JSON.stringify(body), redirect: 'manual', signal }); }
  catch (e) { return { err: signal && signal.aborted ? 'timeout' : 'net' }; }
  const next = r.headers.get('mcp-session-id') || sid || '';
  if (r.status >= 300 && r.status < 400) return { err: 'redirect' };
  if (r.status === 401 || r.status === 403) return { err: 'denied' };
  if (r.status === 404 || r.status === 405 || r.status === 406 || r.status === 415) return { err: 'proto' };
  if (r.status === 429) return { err: 'limit' };
  if (r.status === 202 && wantId == null) return { ok: true, sid: next };
  if (r.status < 200 || r.status >= 300) return { err: 'upstream' };
  if (wantId == null) { try { await r.body.cancel(); } catch (e) { /* 알림은 내용이 필요 없다 */ } return { ok: true, sid: next }; }
  const sse = /text\/event-stream/i.test(r.headers.get('content-type') || '');
  const rd = r.body && r.body.getReader ? r.body.getReader() : null;
  if (!rd) return { err: 'upstream' };
  const dec = new TextDecoder();
  let buf = '', total = 0;
  const pick = (j) => { const list = Array.isArray(j) ? j : [j]; return list.find((m) => m && typeof m === 'object' && m.id === wantId && ('result' in m || 'error' in m)); };
  try {
    for (;;) {
      const x = await rd.read();
      if (x.done) break;
      total += x.value.length;
      if (total > MCP_LIMITS.bodyBytes) { try { await rd.cancel(); } catch (e) { /* 이미 끊김 */ } return { err: 'big' }; }
      buf += dec.decode(x.value, { stream: true });
      if (sse) {   // 이벤트(빈 줄로 끝남)마다 data 줄을 모아 읽는다. 찾는 답이 나오면 바로 끝낸다
        const events = buf.split(/\r?\n\r?\n/); buf = events.pop();
        for (const ev of events) {
          const data = ev.split(/\r?\n/).filter((l) => l.startsWith('data:')).map((l) => l.slice(5).replace(/^ /, '')).join('\n');
          if (!data) continue;
          let j = null; try { j = JSON.parse(data); } catch (e) { j = null; }
          const m = j && pick(j);
          if (m) { try { await rd.cancel(); } catch (e) { /* 이미 끊김 */ } return { ok: true, msg: m, sid: next }; }
        }
      }
    }
  } catch (e) { return { err: signal && signal.aborted ? 'timeout' : 'net' }; }
  buf += dec.decode();
  let j = null;
  if (sse) {
    for (const ev of buf.split(/\r?\n\r?\n/)) { const data = ev.split(/\r?\n/).filter((l) => l.startsWith('data:')).map((l) => l.slice(5).replace(/^ /, '')).join('\n'); try { j = JSON.parse(data); } catch (e) { j = null; } const m = j && pick(j); if (m) return { ok: true, msg: m, sid: next }; }
    return { err: 'proto' };
  }
  try { j = JSON.parse(buf); } catch (e) { return { err: 'proto' }; }
  const m = pick(j);
  return m ? { ok: true, msg: m, sid: next } : { err: 'proto' };
}

// 한 번의 일: initialize → initialized → fn(rpc) → (세션이 있으면) 닫기. 모두 한 제한 시간 안에서 한다.
async function session(c, fn, ms) {
  const u = urlOk(c.u);
  if (!u) return { err: 'url' };
  let host = ''; try { host = new URL(u).hostname; } catch (e) { return { err: 'url' }; }
  if (!(await resolvesPublic(host))) return { err: 'url' };
  const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), ms || MCP_LIMITS.sessionMs);
  let id = 0, sid = '';
  const rpc = async (method, params) => {
    const my = ++id, r = await post(u, c.t, sid, { jsonrpc: '2.0', id: my, method, params: params || {} }, my, ctl.signal);
    if (r.err) return r;
    if (r.sid) sid = r.sid;
    if (r.msg.error) return { err: 'rpc', code: Number(r.msg.error.code) || 0 };
    return { ok: true, result: r.msg.result };
  };
  try {
    const init = await rpc('initialize', { protocolVersion: PROTO, capabilities: {}, clientInfo: { name: 'taloric', version: '1' } });
    if (init.err) return init;
    await post(u, c.t, sid, { jsonrpc: '2.0', method: 'notifications/initialized' }, null, ctl.signal);
    const out = await fn(rpc, { server: clean(init.result && init.result.serverInfo && init.result.serverInfo.name, 40) });
    if (sid) { try { await fetch(u, { method: 'DELETE', headers: { 'mcp-session-id': sid, ...(c.t ? { authorization: 'Bearer ' + c.t } : {}) }, redirect: 'manual', signal: AbortSignal.timeout(3000) }); } catch (e) { /* 닫기는 못 해도 된다 */ } }
    return out;
  } finally { clearTimeout(timer); }
}

// ---------------- 도구 목록 ----------------
function normTool(t) {
  if (!t || typeof t !== 'object' || !/^[A-Za-z0-9_.-]{1,64}$/.test(String(t.name || ''))) return null;
  const sch = t.inputSchema && typeof t.inputSchema === 'object' ? t.inputSchema : {}, props = sch.properties && typeof sch.properties === 'object' ? sch.properties : {};
  const names = Object.keys(props).slice(0, 20), req = (Array.isArray(sch.required) ? sch.required : []).filter((x) => typeof x === 'string' && /^[\w.-]{1,64}$/.test(x)).slice(0, 20);
  const slim = { type: 'object', properties: {}, required: req };
  for (const k of names) { const p = props[k] && typeof props[k] === 'object' ? props[k] : {}; slim.properties[k] = { type: typeof p.type === 'string' ? p.type.slice(0, 20) : undefined, description: p.description ? clean(p.description, 120) : undefined, enum: Array.isArray(p.enum) ? p.enum.slice(0, 12).filter((x) => ['string', 'number', 'boolean'].includes(typeof x)) : undefined }; }
  let schema = JSON.stringify(slim);
  if (schema.length > MCP_LIMITS.schemaChars) { for (const k of names) { delete slim.properties[k].description; } schema = JSON.stringify(slim); }
  if (schema.length > MCP_LIMITS.schemaChars) schema = JSON.stringify({ type: 'object', properties: Object.fromEntries(names.map((k) => [k, {}])), required: req });
  const a = t.annotations && typeof t.annotations === 'object' ? t.annotations : {};
  return { name: String(t.name), desc: clean(t.description, MCP_LIMITS.descChars), schema: schema.slice(0, MCP_LIMITS.schemaChars), req, ro: a.readOnlyHint === true, destructive: a.destructiveHint === true };
}
async function fetchTools(c) {
  return session(c, async (rpc, info) => {
    const tools = []; let cursor;
    for (let page = 0; page < 3 && tools.length < MCP_LIMITS.tools; page++) {
      const r = await rpc('tools/list', cursor ? { cursor } : {});
      if (r.err) return r;
      for (const t of (r.result && Array.isArray(r.result.tools) ? r.result.tools : [])) { const n = normTool(t); if (n && tools.length < MCP_LIMITS.tools) tools.push(n); }
      cursor = r.result && typeof r.result.nextCursor === 'string' ? r.result.nextCursor : '';
      if (!cursor) break;
    }
    return { ok: true, tools, server: info.server };
  });
}
const cache = new Map();   // 사용자|서비스|연결 번호 → { tools, exp } (이 Worker 인스턴스 안에서만, 5분)
async function toolsOf(uid, service, c, rev) {
  const k = uid + '|' + service + '|' + rev, hit = cache.get(k);
  if (hit && hit.exp > Date.now()) return { ok: true, tools: hit.tools };
  const r = await fetchTools(c);
  if (r.ok) { cache.set(k, { tools: r.tools, exp: Date.now() + MCP_LIMITS.ttl }); if (cache.size > 500) cache.clear(); }
  return r;
}
function parseConn(tok) {
  try { const j = JSON.parse(tok.token); return j && typeof j.u === 'string' ? { u: j.u, t: typeof j.t === 'string' ? j.t : '' } : null; } catch (e) { return null; }
}
const failCode = (r) => (r.err === 'url' || r.err === 'denied' || r.err === 'proto' || r.err === 'limit' || r.err === 'net' || r.err === 'big' || r.err === 'timeout' || r.err === 'redirect' ? r.err : 'upstream');

// ---------------- 길 ----------------
async function add(env, d, uid, b) {
  const url = urlOk(b.url);
  if (!url) return { s: 400, body: { error: 'url' } };
  if (!addOk(uid)) return { s: 429, body: { error: 'limit' } };   // 모양부터 틀린 주소는 한도를 쓰지 않는다
  const token = str(b.token, MCP_LIMITS.tokenChars + 1).trim().replace(/^Bearer\s+/i, '');
  if (token.length > MCP_LIMITS.tokenChars || /[^\x21-\x7e]/.test(token)) return { s: 400, body: { error: 'token' } };
  let host = ''; try { host = new URL(url).hostname; } catch (e) { return { s: 400, body: { error: 'url' } }; }
  if (!(await resolvesPublic(host))) return { s: 400, body: { error: 'url' } };
  // 자리: 같은 주소가 이미 있으면 그 자리를 바꾸고, 아니면 빈 자리. 다 찼으면 거절
  let slot = '';
  for (const s of SLOTS) { const cur = await loadToken(env, d, uid, s); if (cur) { const p = parseConn(cur); if (p && p.u === url) { slot = s; break; } } else if (!slot) slot = s; }
  if (!slot) return { s: 400, body: { error: 'full' } };
  const c = { u: url, t: token }, r = await fetchTools(c);
  if (r.err) return { body: { ok: false, error: failCode(r) } };
  if (!r.tools.length) return { body: { ok: false, error: 'empty' } };
  const label = r.server || host;
  await saveConnection(env, d, uid, slot, JSON.stringify(c), label, { host, tools: r.tools.length });
  return { body: { ok: true, service: slot, label, host, tools: r.tools.length } };
}
async function tools(env, d, uid) {
  if (!listOk(uid)) return { s: 429, body: { error: 'limit' } };
  const out = await Promise.all(SLOTS.map(async (service) => {
    const tok = await loadToken(env, d, uid, service); if (!tok) return null;
    const c = parseConn(tok); if (!c) return null;
    const r = await toolsOf(uid, service, c, tok.rev);
    return r.err ? { service, label: tok.label, host: (tok.meta || {}).host || '', error: failCode(r), tools: [] } : { service, label: tok.label, host: (tok.meta || {}).host || '', tools: r.tools.map((t) => ({ name: t.name, desc: t.desc, schema: t.schema, ro: t.ro, destructive: t.destructive })) };
  }));
  return { body: { servers: out.filter(Boolean) } };
}
function argsOk(a) {
  if (a === undefined || a === null) return {};
  if (typeof a !== 'object' || Array.isArray(a)) return null;
  let s; try { s = JSON.stringify(a); } catch (e) { return null; }
  return s.length <= MCP_LIMITS.argsChars ? JSON.parse(s) : null;
}
async function plan(env, d, uid, b) {
  const service = str(b.service, 8), name = str(b.tool, 80);
  if (!SLOTS.includes(service)) return { s: 400, body: { error: 'service' } };
  const tok = await loadToken(env, d, uid, service), c = tok && parseConn(tok);
  if (!c) return { body: { error: 'unlinked' } };
  if ((await countToday(env, d, uid, 'mcp', 'call')) >= MCP_LIMITS.callDay) return { s: 429, body: { error: 'limit' } };
  const args = argsOk(b.args);
  if (!args) return { body: { status: 'blocked', why: '도구에 넘길 값이 너무 길거나 모양이 맞지 않아요.' } };
  const r = await toolsOf(uid, service, c, tok.rev);
  if (r.err) return { body: { error: failCode(r) } };
  const t = r.tools.find((x) => x.name === name);
  if (!t) return { body: { status: 'blocked', why: '이 서버에 「' + clean(name, 40) + '」 도구가 없어요.' } };
  const miss = t.req.filter((k) => args[k] === undefined || args[k] === null || args[k] === '');
  if (miss.length) return { body: { status: 'blocked', why: '필요한 값이 빠졌어요: ' + miss.join(', ') } };
  const pl = await createPlan(env, d, uid, { service: 'mcp', kind: 'call', payload: { service, tool: name, args, rev: tok.rev } });
  return { body: { status: 'plan', plan_id: pl.id, hash: pl.hash, server: tok.label, host: (tok.meta || {}).host || '', tool: name, desc: t.desc, args, ro: t.ro, destructive: t.destructive } };
}
function textOf(res, token) {
  const parts = [];
  for (const x of (res && Array.isArray(res.content) ? res.content : [])) {
    if (!x || typeof x !== 'object') continue;
    if (x.type === 'text' && typeof x.text === 'string') parts.push(x.text);
    else if (x.type === 'image') parts.push('[이미지]');
    else if (x.type === 'audio') parts.push('[소리]');
    else if (x.type === 'resource' && x.resource) parts.push(typeof x.resource.text === 'string' ? x.resource.text : '[자료 ' + clean(x.resource.uri, 120) + ']');
    else if (x.type === 'resource_link') parts.push('[링크 ' + clean(x.uri, 200) + ']');
  }
  let t = parts.join('\n');
  if (!t.trim() && res && res.structuredContent) { try { t = JSON.stringify(res.structuredContent, null, 1); } catch (e) { t = ''; } }
  t = t.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '');
  if (token && token.length >= 8) t = t.split(token).join('…');   // 서버가 토큰을 되돌려 써도 보이지 않게
  const cut = t.length > MCP_LIMITS.resultChars;
  return { text: t.slice(0, MCP_LIMITS.resultChars), cut };
}
async function run(env, d, uid, b) {
  const t = await takePlan(env, d, uid, str(b.plan_id, 60), { service: 'mcp', kind: 'call', hash: str(b.hash, 80) });
  if (t.error) return { s: t.error === 'used' ? 409 : 410, body: { error: t.error } };
  const p = t.payload, fail = async (e) => { await finishPlan(env, d, t.id, false, { error: e }).catch(() => null); return { body: { error: e } }; };
  if (!SLOTS.includes(p.service)) return fail('changed');
  const tok = await loadToken(env, d, uid, p.service), c = tok && parseConn(tok);
  if (!c || tok.rev !== p.rev) return fail('changed');
  await logAct(env, d, uid, 'mcp', 'call', p.tool).catch(() => null);
  const r = await session(c, (rpc) => rpc('tools/call', { name: p.tool, arguments: p.args }), MCP_LIMITS.callMs);
  if (r.err) return fail(r.err === 'rpc' ? 'tool' : failCode(r));
  const out = textOf(r.result, c.t);
  await finishPlan(env, d, t.id, true, { chars: out.text.length, error: r.result && r.result.isError === true }).catch(() => null);
  return { body: { ok: true, isError: !!(r.result && r.result.isError === true), text: out.text, cut: out.cut } };
}
registerRoute('mcpadd', add);
registerRoute('mcptools', tools);
registerRoute('mcpplan', plan);
registerRoute('mcprun', run);
