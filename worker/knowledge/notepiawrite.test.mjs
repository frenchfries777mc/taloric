// 실행: node worker/knowledge/notepiawrite.test.mjs   (Notepia 는 가짜 DB 응답, 메모 변환은 진짜 notepia.js)
// 확인 카드 없이는 안 써지고, 덧붙이기·고치기·제목·휴지통이 되고, 글이 두 곳이거나 없으면 거절, 그 사이 바뀌면 거절, 남의 메모·읽기만 메모는 거절.
import assert from 'node:assert';
import { db, call, install, uid } from './connfake.mjs';
import { Y } from './vendor/yjs-note.js';
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
const el = (name, at, kids) => { const e = new Y.XmlElement(name); for (const k in at || {}) e.setAttribute(k, at[k]); if (kids) e.insert(0, kids); return e; };
const tx = (s) => { const t = new Y.XmlText(); t.insert(0, s); return t; };
const para = (s) => el('paragraph', null, [tx(s)]);
const b64 = (d) => Buffer.from(Y.encodeStateAsUpdate(d)).toString('base64');
function docOf(nodes) { const d = new Y.Doc(); d.getXmlFragment('default').insert(0, nodes); return d; }
const other = '99999999-2222-3333-4444-555555555555', mid = (k) => '0000000' + k + '-0000-4000-8000-000000000000';
const TOKEN = 'nta_' + 'ab'.repeat(32);
const notes = {
  [mid(1)]: { title: '장보기', role: 'owner', seq: 7, doc: docOf([para('우유 2개'), el('photo', { name: '영수증.png', path: 'x/y.png' }), para('계란')]) },
  [mid(2)]: { title: '같이 쓰는', role: 'view', seq: 3, doc: docOf([para('공유 내용')]) },
  [mid(3)]: { title: '중복', role: 'owner', seq: 1, doc: docOf([para('가 가')]) }
};
db.notepia_notes.push({ id: mid(1), title: '장보기', owner_id: uid, trashed_at: null }, { id: mid(2), title: '같이 쓰는', owner_id: other, trashed_at: null }, { id: mid(3), title: '중복', owner_id: uid, trashed_at: null }, { id: mid(4), title: '남의 비밀', owner_id: other, trashed_at: null });
db.notepia_members.push({ note_id: mid(2), user_id: uid, role: 'view' });
const calls = []; let bump = false;
install(async (url, init, body) => {
  const m = /\/rpc\/([a-z_]+)$/.exec(url); if (!m) return null;
  const fn = m[1]; calls.push([fn, body]);
  const J = (o, s) => new Response(JSON.stringify(o), { status: s || 200, headers: { 'content-type': 'application/json' } });
  if (fn === 'notepia_taloric_token') return body.p_user === uid ? J(TOKEN) : J({ message: 'notepia_token' }, 400);
  if (body && body.p_token && body.p_token !== TOKEN) return J({ message: 'notepia_token' }, 400);
  const x = notes[body.p_note];
  if (fn === 'notepia_api_read') { if (!x) return J({ message: 'notepia_not_found' }, 400); return J({ id: body.p_note, title: x.title, role: x.role, updated_at: 't', seq: x.seq + (bump ? 1 : 0), snapshot: b64(x.doc), updates: [] }); }
  if (fn === 'notepia_api_edit') { if (x.role === 'view') return J({ message: 'notepia_forbidden' }, 400); if (body.p_data) { Y.applyUpdate(x.doc, Uint8Array.from(Buffer.from(body.p_data, 'base64'))); x.seq++; } if (body.p_title != null) x.title = body.p_title; return J({ id: body.p_note, title: x.title, role: x.role, updated_at: 't' }); }
  if (fn === 'notepia_api_trash') { if (x.role !== 'owner') return J({ message: 'notepia_forbidden' }, 400); x.trashed = true; return J({ id: body.p_note, trashed: true }); }
  return null;
});
const text = (id) => notes[id].doc.getXmlFragment('default').toArray().map((e) => e.nodeName === 'paragraph' ? e.toString().replace(/<[^>]+>/g, '') : '[' + e.nodeName + ']').join('|');

let r = await call('/connections/notepiaplan', { kind: 'append', note: '장보기', text: '두부' }); ok(r.j.error === 'unlinked', '연결 전에는 계획도 못 세워요');
await call('/connections/put', { service: 'notepia', token: 'login' });
r = await call('/connections/notepiaplan', { kind: 'delete', note: '장보기' }); ok(r.s === 400, '모르는 종류');
r = await call('/connections/notepiaplan', { kind: 'append', note: '없는 메모', text: '두부' }); ok(r.j.status === 'nofound', '없는 메모');
r = await call('/connections/notepiaplan', { kind: 'append', note: '남의 비밀', text: '두부' }); ok(r.j.status === 'nofound', '남의 메모는 못 찾아요');
ok(!calls.some(([f]) => f === 'notepia_api_edit'), '계획만으로는 아무것도 쓰지 않아요');

// 덧붙이기
r = await call('/connections/notepiaplan', { kind: 'append', note: '장보기', text: '두부' }); ok(r.j.status === 'plan' && r.j.text === '두부' && r.j.plan_id && !r.j.red, '덧붙이기 계획');
let plan = r.j; ok(text(mid(1)) === '우유 2개|[photo]|계란', '카드 누르기 전에는 그대로');
r = await call('/connections/notepiarun', { kind: 'append', plan_id: plan.plan_id, hash: 'x'.repeat(64) }); ok(r.s === 410 || r.s === 409, '지문이 다르면 거절');
r = await call('/connections/notepiarun', { kind: 'append', plan_id: plan.plan_id, hash: plan.hash }); ok(r.j.ok, '덧붙이기');
ok(text(mid(1)) === '우유 2개|[photo]|계란|두부', '끝에 붙고 사진은 그대로: ' + text(mid(1)));
r = await call('/connections/notepiarun', { kind: 'append', plan_id: plan.plan_id, hash: plan.hash }); ok(r.s === 409 || r.s === 410, '같은 카드를 두 번 누르면 거절');

// 글 한 곳 고치기
r = await call('/connections/notepiaplan', { kind: 'edit', note: '장보기', old: '우유 2개', new: '우유 3개' }); ok(r.j.status === 'plan' && r.j.before === '우유 2개' && r.j.after === '우유 3개', '고치기 계획');
plan = r.j;
r = await call('/connections/notepiarun', { kind: 'edit', plan_id: plan.plan_id, hash: plan.hash }); ok(r.j.ok, '고치기');
ok(text(mid(1)) === '우유 3개|[photo]|계란|두부', '한 줄만 바뀌고 사진이 남아요: ' + text(mid(1)));
r = await call('/connections/notepiaplan', { kind: 'edit', note: '장보기', old: '없는글', new: 'x' }); ok(r.j.status === 'blocked' && /찾지 못했어요/.test(r.j.why), '없는 글');
r = await call('/connections/notepiaplan', { kind: 'edit', note: '중복', old: '가', new: '나' }); ok(r.j.status === 'blocked' && /2곳/.test(r.j.why), '두 곳이면 거절');
r = await call('/connections/notepiaplan', { kind: 'edit', note: '장보기', old: '', new: 'x' }); ok(r.j.status === 'blocked', '바꿀 글이 비면 거절');
// 카드를 만든 뒤 누가 고쳤다
r = await call('/connections/notepiaplan', { kind: 'edit', note: '장보기', old: '계란', new: '달걀' }); plan = r.j; bump = true;
r = await call('/connections/notepiarun', { kind: 'edit', plan_id: plan.plan_id, hash: plan.hash }); ok(r.j.error === 'changed', '그 사이 바뀌었으면 덮어쓰지 않아요'); bump = false;
ok(text(mid(1)) === '우유 3개|[photo]|계란|두부', '그대로');

// 제목, 읽기만 되는 메모
r = await call('/connections/notepiaplan', { kind: 'rename', note: '장보기', newTitle: '이번 주 장보기' }); plan = r.j; ok(plan.newTitle === '이번 주 장보기', '제목 계획');
r = await call('/connections/notepiarun', { kind: 'rename', plan_id: plan.plan_id, hash: plan.hash }); ok(r.j.ok && notes[mid(1)].title === '이번 주 장보기', '제목 바꾸기');
db.notepia_notes.find((x) => x.id === mid(1)).title = '이번 주 장보기';
r = await call('/connections/notepiaplan', { kind: 'rename', note: '이번 주 장보기' }); ok(r.j.status === 'blocked', '제목이 없으면 거절');
r = await call('/connections/notepiaplan', { kind: 'append', note: '같이 쓰는', text: '추가' }); ok(r.j.status === 'blocked' && /읽기만/.test(r.j.why), '읽기만 되는 메모는 고칠 수 없어요');

// 휴지통
r = await call('/connections/notepiaplan', { kind: 'trash', note: '같이 쓰는' }); ok(r.j.status === 'blocked' && /내가 만든/.test(r.j.why), '남이 만든 메모는 휴지통에 못 넣어요');
r = await call('/connections/notepiaplan', { kind: 'trash', note: '이번 주 장보기' }); plan = r.j; ok(plan.status === 'plan' && plan.red === true, '휴지통 계획(빨강 카드)');
ok(!notes[mid(1)].trashed, '카드 누르기 전에는 그대로');
r = await call('/connections/notepiarun', { kind: 'trash', plan_id: plan.plan_id, hash: plan.hash }); ok(r.j.ok && notes[mid(1)].trashed === true, '휴지통에 넣기');
ok(calls.filter(([f]) => f === 'notepia_taloric_token').every(([, b]) => b.p_user === uid), '토큰은 항상 부른 사람 몫');
console.log('notepiawrite.test: ' + n + ' checks passed');
