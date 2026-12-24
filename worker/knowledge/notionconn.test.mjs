// 실행: node worker/knowledge/notionconn.test.mjs   (Notion API 는 가짜. 실제로는 아무데도 부르지 않는다)
// 연결(토큰 모양), 페이지 찾기, 읽기(글자만, 길이 제한), 덧붙이기·새 페이지 계획·실행(카드 한 번만, 지문), 연결 바꾸면 무효, 하루 한도, 토큰 비노출.
import assert from 'node:assert';
import { db, call, install, json, uid } from './connfake.mjs';
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
const TOKEN = 'ntn_' + 'aBcDeFgHiJ'.repeat(3);
const T = (s) => [{ plain_text: s }];
const pageObj = (id, title, extra) => ({ object: 'page', id, url: 'https://www.notion.so/' + id.replace(/-/g, ''), archived: false, last_edited_time: '2026-11-30T00:00:00Z', properties: { Name: { type: 'title', title: T(title) } }, ...extra });
const P1 = '11111111-aaaa-4aaa-8aaa-111111111111', P2 = '22222222-bbbb-4bbb-8bbb-222222222222';
const nt = { calls: [], appended: [], created: [], long: false };
install(async (url, init, body, h, method) => {
  if (!url.startsWith('https://api.notion.com/v1')) return null;
  const p = url.slice('https://api.notion.com/v1'.length); nt.calls.push({ p, method, auth: h.authorization, ver: h['notion-version'] });
  if (!/^Bearer (ntn_|secret_)/.test(String(h.authorization || ''))) return json({ object: 'error' }, 401);
  if (p === '/users/me') return json({ object: 'user', type: 'bot', name: '타로릭 통합', bot: { workspace_name: '우리 팀' } });
  if (p === '/search') { const q = String(body.query || '').toLowerCase(); const all = [pageObj(P2, '회의록 정리'), pageObj(P1, '회의록'), { ...pageObj('33333333-cccc-4ccc-8ccc-333333333333', '보관됨'), archived: true }, { object: 'database', id: 'x' }]; return json({ results: all.filter((o) => o.object === 'page' && String(o.properties.Name.title[0].plain_text).toLowerCase().includes(q)) }); }
  let m = /^\/pages\/([^/]+)$/.exec(p); if (m && method === 'GET') return m[1] === P1 ? json(pageObj(P1, '회의록')) : json({}, 404);
  m = /^\/blocks\/([^/?]+)\/children/.exec(p);
  if (m && method === 'GET') {
    if (m[1] === 'kid1') return json({ results: [{ type: 'table_row', table_row: { cells: [T('가'), T('나')] } }, { type: 'child_page', child_page: { title: '하위' } }], has_more: false });
    const blocks = [{ type: 'heading_1', heading_1: { rich_text: T('제목') } }, { type: 'paragraph', paragraph: { rich_text: T('첫 줄 <b>x</b>') } }, { type: 'bulleted_list_item', bulleted_list_item: { rich_text: T('항목') } }, { type: 'to_do', to_do: { rich_text: T('할 일'), checked: true } }, { type: 'image', image: {} }, { type: 'paragraph', paragraph: { rich_text: [] } }];
    if (nt.nest) blocks.push({ type: 'toggle', id: 'kid1', has_children: true, toggle: { rich_text: T('접힘') } });
    if (nt.long) for (let i = 0; i < 3; i++) blocks.push({ type: 'paragraph', paragraph: { rich_text: T('가'.repeat(2000)) } });
    return json({ results: blocks, has_more: false });
  }
  if (m && method === 'PATCH') { nt.appended.push({ id: m[1], children: body.children }); return json({ results: [] }); }
  if (p === '/pages' && method === 'POST') { nt.created.push(body); return json({ object: 'page', url: 'https://www.notion.so/new123' }); }
  return null;
});

// ── 연결 ──
let r = await call('/connections/put', { service: 'notion', token: 'ntn_short' }); ok(r.j.error === 'token' || r.j.error === 'rejected', '짧은 토큰');
r = await call('/connections/put', { service: 'notion', token: 'xx_' + 'a'.repeat(30) }); ok(r.j.error === 'rejected', 'ntn_ 나 secret_ 이 아니면 거절');
r = await call('/connections/put', { service: 'notion', token: TOKEN }); ok(r.j.ok && r.j.label === '우리 팀', '연결(작업공간 이름이 이름표)');
ok(nt.calls.every((c) => c.ver === '2022-06-28'), 'Notion-Version 고정');
ok(!JSON.stringify(db.taloric_connections).includes(TOKEN) && !JSON.stringify((await call('/connections/list', {})).j).includes(TOKEN), '토큰은 암호문, 목록에 없다');
// ── 찾기 ──
r = await call('/connections/notionsearch', { q: '회의록' }); ok(r.j.items.length === 2 && r.j.items[0].title === '회의록 정리' && r.j.items[1].url.startsWith('https://www.notion.so/') && r.j.workspace === '우리 팀', '페이지만, 보관된 것·데이터베이스는 뺀다');
r = await call('/connections/notionsearch', { q: '없는말' }); ok(r.j.items.length === 0, '없으면 빈 목록');
// ── 읽기 ──
r = await call('/connections/notionread', { q: '회의록' }); ok(r.j.status === 'ok' && r.j.page.title === '회의록' && r.j.page.id === P1, '제목이 같은 페이지를 먼저 고른다');
ok(r.j.text === '# 제목\n첫 줄 <b>x</b>\n• 항목\n☑ 할 일' && !r.j.cut, '글 블록만 글자로(그림·빈 줄은 뺀다)');
nt.nest = true; r = await call('/connections/notionread', { q: '회의록' }); ok(r.j.text.endsWith('접힘\n  가 | 나\n  ▸ 하위'), '접힌 블록·표·하위 페이지도 읽는다'); nt.nest = false;
r = await call('/connections/notionread', { id: P1.replace(/-/g, '') }); ok(r.j.status === 'ok' && r.j.page.title === '회의록', '아이디로 읽기');
r = await call('/connections/notionread', { id: P2 }); ok(r.j.error === 'nofound', '못 찾는 아이디');
r = await call('/connections/notionread', { q: '없는말' }); ok(r.j.status === 'nofound', '없는 제목');
nt.long = true; r = await call('/connections/notionread', { q: '회의록' }); ok(r.j.text.length === 4000 && r.j.cut === true, '긴 글은 4000자에서 자른다'); nt.long = false;
// ── 덧붙이기 ──
r = await call('/connections/notionplan', { kind: 'append', page: '회의록', text: '  ' }); ok(r.j.status === 'blocked', '내용이 없으면 막는다');
r = await call('/connections/notionplan', { kind: 'append', page: '', text: '안녕' }); ok(r.j.status === 'blocked', '페이지가 없으면 막는다');
r = await call('/connections/notionplan', { kind: 'append', page: '없는말', text: '안녕' }); ok(r.j.status === 'nofound', '없는 페이지');
r = await call('/connections/notionplan', { kind: 'append', page: '회의록', text: '오늘 결정\n내일 다시' }); const planA = r.j;
ok(planA.status === 'plan' && planA.page === '회의록' && planA.red === false && nt.appended.length === 0, '카드: 고른 페이지와 내용, 누르기 전엔 쓰지 않는다');
r = await call('/connections/notionrun', { kind: 'append', plan_id: planA.plan_id, hash: 'f'.repeat(64) }); ok(r.s === 410 && nt.appended.length === 0, '지문이 다르면 거절');
r = await call('/connections/notionrun', { kind: 'append', plan_id: planA.plan_id, hash: planA.hash }); ok(r.j.ok && nt.appended.length === 1 && nt.appended[0].id === P1 && nt.appended[0].children.length === 2 && nt.appended[0].children[0].paragraph.rich_text[0].text.content === '오늘 결정', '덧붙이기 실행(줄마다 문단)');
r = await call('/connections/notionrun', { kind: 'append', plan_id: planA.plan_id, hash: planA.hash }); ok(r.s === 409 && nt.appended.length === 1, '두 번 눌러도 한 번만');
r = await call('/connections/notionplan', { kind: 'append', page: '회의록', text: '가'.repeat(4000) }); const planBig = r.j;
await call('/connections/notionrun', { kind: 'append', plan_id: planBig.plan_id, hash: planBig.hash }); ok(nt.appended[1].children.length === 3 && nt.appended[1].children.every((c) => c.paragraph.rich_text[0].text.content.length <= 1900), '긴 줄은 1900자씩 잘라 넣는다(Notion 한도 2000)');
// ── 새 페이지 ──
r = await call('/connections/notionplan', { kind: 'create', parent: '회의록', title: '', text: '내용' }); ok(r.j.status === 'blocked', '제목이 없으면 막는다');
r = await call('/connections/notionplan', { kind: 'create', parent: '회의록', title: '12월 계획', text: '할 일 목록' }); const planC = r.j;
ok(planC.status === 'plan' && planC.title === '12월 계획' && planC.page === '회의록' && nt.created.length === 0, '새 페이지 카드');
r = await call('/connections/notionrun', { kind: 'create', plan_id: planC.plan_id, hash: planC.hash }); ok(r.j.ok && r.j.url === 'https://www.notion.so/new123' && nt.created[0].parent.page_id === P1 && nt.created[0].properties.title.title[0].text.content === '12월 계획', '새 페이지 실행(고른 페이지 아래)');
// ── 연결을 바꾸면 이전 계획 무효, 한도, 해제 ──
r = await call('/connections/notionplan', { kind: 'append', page: '회의록', text: '나중에' }); const planL = r.j;
await call('/connections/put', { service: 'notion', token: TOKEN });
r = await call('/connections/notionrun', { kind: 'append', plan_id: planL.plan_id, hash: planL.hash }); ok(r.j.error === 'changed' && nt.appended.length === 2, '그새 연결을 바꿨으면 계획은 못 쓴다');
db.taloric_conn_log.push(...Array.from({ length: 30 }, () => ({ user_id: uid, service: 'notion', kind: 'write', ref: 'x', created_at: new Date().toISOString() })));
r = await call('/connections/notionplan', { kind: 'append', page: '회의록', text: '한도' }); ok(r.s === 429, '하루 한도');
ok(!JSON.stringify(db.taloric_plans).includes(TOKEN) && !JSON.stringify(db.taloric_conn_log).includes(TOKEN), '계획과 기록에 토큰이 없다');
await call('/connections/remove', { service: 'notion' }); r = await call('/connections/notionsearch', { q: 'a' }); ok(r.j.error === 'unlinked', '해제하면 연결 없음');
console.log('notionconn.test.mjs OK (' + n + ')');
