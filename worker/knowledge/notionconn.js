// Notion 연결 (/connections/notionsearch, notionread, notionplan, notionrun). 사용자가 붙여넣은 내부 통합 토큰(ntn_… 또는 secret_…)으로 Notion API 를 부른다.
// 할 수 있는 일: 통합에 공유된 페이지 찾기, 페이지 내용 읽기(글자만), 페이지 끝에 글 덧붙이기, 공유된 페이지 아래 새 페이지 만들기.
// 지우기·고치기·옮기기는 없다. 쓰는 일은 확인 카드(계획+지문)를 눌러야 한다. 읽은 내용은 AI 에게 보내지 않고 화면 카드로만 준다.
// 확인 못 한 것: 실제 계정 시험(이 코드는 공식 문서의 경로·모양만 따랐다), 요청 한도(문서상 초당 평균 3번), Notion-Version 값은 2022-06-28 로 고정.
import { registerProvider, registerRoute, loadToken, createPlan, takePlan, finishPlan, logAct, countToday } from './connections.js';

export const NOTION_LIMITS = { search: 8, writeDay: 30, textMax: 4000, appendMax: 6000, titleMax: 120, timeoutMs: 20000, pages: 3 };
const API = 'https://api.notion.com/v1', VERSION = '2022-06-28';
const ID_RE = /^[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12}$/i;
const recent = new Map();

async function nt(token, method, path, body) {
  const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), NOTION_LIMITS.timeoutMs);
  try {
    const r = await fetch(API + path, { method, headers: { authorization: 'Bearer ' + token, 'notion-version': VERSION, ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined, signal: ctl.signal, redirect: 'manual' });
    const j = await r.json().catch(() => null);
    return { s: r.status, j };
  } catch (e) { return { s: 0, j: null }; } finally { clearTimeout(timer); }
}
const failOf = (r) => (r.s === 401 ? 'denied' : r.s === 403 ? 'denied' : r.s === 404 ? 'nofound' : r.s === 429 ? 'limit' : r.s === 0 ? 'net' : 'upstream');
const str = (v, n) => (typeof v === 'string' ? v.slice(0, n) : '');
const plain = (arr) => (Array.isArray(arr) ? arr.map((t) => str(t && t.plain_text, 2000)).join('') : '');
export function titleOf(o) {
  if (!o) return '';
  if (o.object === 'database') return plain(o.title).slice(0, NOTION_LIMITS.titleMax);
  const ps = o.properties || {};
  for (const k of Object.keys(ps)) if (ps[k] && ps[k].type === 'title') return plain(ps[k].title).slice(0, NOTION_LIMITS.titleMax);
  return '';
}
const pageItem = (o) => ({ id: str(o && o.id, 40), title: titleOf(o) || '(제목 없음)', url: /^https:\/\/(?:www\.)?notion\.(?:so|site)\//.test(o && o.url) ? o.url : '', edited: str(o && o.last_edited_time, 30) });
const normId = (s) => { const h = String(s).replace(/-/g, '').toLowerCase(); return h.length === 32 ? h.slice(0, 8) + '-' + h.slice(8, 12) + '-' + h.slice(12, 16) + '-' + h.slice(16, 20) + '-' + h.slice(20) : ''; };

registerProvider('notion', {
  name: 'Notion',
  async check(token, env, opts) {
    if (!(opts && opts.oauth) && !/^(?:ntn_|secret_)[A-Za-z0-9]{20,}$/.test(token)) throw new Error('shape');   // 로그인+허용으로 받은 토큰은 모양을 따지지 않고 서비스에 물어본다
    const r = await nt(token, 'GET', '/users/me');
    if (r.s !== 200 || !r.j || r.j.type !== 'bot') throw new Error('rejected');
    const ws = str(r.j.bot && r.j.bot.workspace_name, 80), nm = str(r.j.name, 80);
    return { label: ws || nm || 'Notion', meta: { workspace: ws, bot: nm } };   // 통합은 공유한 페이지만 보므로 좁다(넓다고 따로 알리지 않는다)
  }
});

async function findPages(token, q, n) {
  const r = await nt(token, 'POST', '/search', { query: q, filter: { property: 'object', value: 'page' }, sort: { direction: 'descending', timestamp: 'last_edited_time' }, page_size: n || NOTION_LIMITS.search });
  if (r.s !== 200 || !r.j || !Array.isArray(r.j.results)) return { error: failOf(r) };
  return { items: r.j.results.filter((o) => o && o.object === 'page' && !o.archived).map(pageItem).filter((x) => x.id) };
}
const pick = (items, q) => { const low = String(q).trim().toLowerCase(); return items.find((x) => x.title.toLowerCase() === low) || items[0] || null; };

async function search(env, d, uid, b) {
  const c = await loadToken(env, d, uid, 'notion');
  if (!c) return { body: { error: 'unlinked' } };
  const q = str(b.q, 100).trim(), now = Date.now(), hits = (recent.get(uid) || []).filter((t) => now - t < 60000);
  if (hits.length >= 20) return { s: 429, body: { error: 'limit' } };
  hits.push(now); recent.set(uid, hits); if (recent.size > 2000) recent.clear();
  const r = await findPages(c.token, q);
  if (r.error) return { body: { error: r.error } };
  return { body: { q, workspace: c.meta.workspace || '', items: r.items } };
}

const TEXTY = ['paragraph', 'heading_1', 'heading_2', 'heading_3', 'bulleted_list_item', 'numbered_list_item', 'to_do', 'quote', 'callout', 'toggle', 'code'];
async function read(env, d, uid, b) {
  const c = await loadToken(env, d, uid, 'notion');
  if (!c) return { body: { error: 'unlinked' } };
  const q = str(b.q, 120).trim(), id = normId(str(b.id, 60));
  let page = null;
  if (id) { const r = await nt(c.token, 'GET', '/pages/' + id); if (r.s !== 200) return { body: { error: failOf(r) } }; page = pageItem(r.j); }
  else {
    if (!q) return { s: 400, body: { error: 'bad' } };
    const f = await findPages(c.token, q); if (f.error) return { body: { error: f.error } };
    page = pick(f.items, q); if (!page) return { body: { status: 'nofound', q } };
  }
  const lines = []; let cursor = '', more = false;
  for (let i = 0; i < NOTION_LIMITS.pages; i++) {
    const r = await nt(c.token, 'GET', '/blocks/' + page.id + '/children?page_size=100' + (cursor ? '&start_cursor=' + encodeURIComponent(cursor) : ''));
    if (r.s !== 200 || !r.j || !Array.isArray(r.j.results)) return { body: { error: failOf(r) } };
    for (const bl of r.j.results) {
      if (!bl || !TEXTY.includes(bl.type)) continue;
      const t = plain(bl[bl.type] && bl[bl.type].rich_text);
      if (t) lines.push((bl.type === 'bulleted_list_item' ? '• ' : bl.type === 'to_do' ? (bl.to_do.checked ? '☑ ' : '☐ ') : '') + t);
    }
    if (!r.j.has_more) { cursor = ''; break; }
    cursor = str(r.j.next_cursor, 100); more = true;
  }
  let text = lines.join('\n'), cut = false;
  if (text.length > NOTION_LIMITS.textMax) { text = text.slice(0, NOTION_LIMITS.textMax); cut = true; }
  return { body: { status: 'ok', page, text, cut: cut || (more && !!cursor) } };
}

const blocksOf = (text) => String(text).split(/\n+/).map((s) => s.trim()).filter(Boolean).slice(0, 40).flatMap((s) => {
  const out = []; for (let i = 0; i < s.length; i += 1900) out.push({ object: 'block', type: 'paragraph', paragraph: { rich_text: [{ type: 'text', text: { content: s.slice(i, i + 1900) } }] } });
  return out;
}).slice(0, 90);

async function plan(env, d, uid, b) {
  const c = await loadToken(env, d, uid, 'notion');
  if (!c) return { body: { error: 'unlinked' } };
  if ((await countToday(env, d, uid, 'notion', 'write')) >= NOTION_LIMITS.writeDay) return { s: 429, body: { error: 'limit' } };
  const kind = str(b.kind, 10), text = str(b.text, NOTION_LIMITS.appendMax).trim();
  if (!text) return { body: { status: 'blocked', why: '쓸 내용을 따옴표 「」 안에 적어 주세요.' } };
  if (kind === 'append' || kind === 'create') {
    const target = str(kind === 'append' ? b.page : b.parent, 120).trim();
    if (!target) return { body: { status: 'blocked', why: kind === 'append' ? '어느 페이지인지 제목을 말해 주세요.' : '새 페이지를 어느 페이지 아래에 만들지 제목을 말해 주세요.' } };
    const f = await findPages(c.token, target); if (f.error) return { body: { error: f.error } };
    const pg = pick(f.items, target); if (!pg) return { body: { status: 'nofound', q: target } };
    const title = kind === 'create' ? str(b.title, NOTION_LIMITS.titleMax).trim() : '';
    if (kind === 'create' && !title) return { body: { status: 'blocked', why: '새 페이지의 제목을 말해 주세요.' } };
    const payload = { kind, page_id: pg.id, page_title: pg.title, url: pg.url, title, text, rev: c.rev };
    const pl = await createPlan(env, d, uid, { service: 'notion', kind, payload });
    return { body: { status: 'plan', kind, plan_id: pl.id, hash: pl.hash, page: pg.title, url: pg.url, title, text, red: false } };
  }
  return { s: 400, body: { error: 'kind' } };
}
async function run(env, d, uid, b) {
  const kind = str(b.kind, 10);
  if (kind !== 'append' && kind !== 'create') return { s: 400, body: { error: 'kind' } };
  const t = await takePlan(env, d, uid, str(b.plan_id, 60), { service: 'notion', kind, hash: str(b.hash, 80) });
  if (t.error) return { s: t.error === 'used' ? 409 : 410, body: { error: t.error } };
  const p = t.payload, fail = async (e) => { await finishPlan(env, d, t.id, false, { error: e }).catch(() => null); return { body: { error: e } }; };
  const c = await loadToken(env, d, uid, 'notion');
  if (!c || c.rev !== p.rev || !ID_RE.test(p.page_id)) return fail('changed');
  const children = blocksOf(p.text);
  if (!children.length) return fail('changed');
  let r;
  if (kind === 'append') r = await nt(c.token, 'PATCH', '/blocks/' + p.page_id + '/children', { children });
  else r = await nt(c.token, 'POST', '/pages', { parent: { page_id: p.page_id }, properties: { title: { title: [{ type: 'text', text: { content: p.title } }] } }, children });
  if (r.s < 200 || r.s >= 300) return fail(failOf(r));
  await logAct(env, d, uid, 'notion', 'write', kind + ' ' + p.page_title).catch(() => null);
  const url = kind === 'create' && r.j && /^https:\/\/(?:www\.)?notion\.(?:so|site)\//.test(r.j.url) ? r.j.url : p.url;
  await finishPlan(env, d, t.id, true, { page: p.page_title }).catch(() => null);
  return { body: { ok: true, kind, page: p.page_title, title: p.title, url } };
}
registerRoute('notionsearch', search);
registerRoute('notionread', read);
registerRoute('notionplan', plan);
registerRoute('notionrun', run);
