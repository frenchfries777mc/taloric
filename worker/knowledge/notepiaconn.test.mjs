// 실행: node worker/knowledge/notepiaconn.test.mjs   (Notepia 메모는 가짜 Yjs 문서)
// 연결 표시만으로 연결, 남의 메모는 안 읽힘, 휴지통 제외, 공유받은 메모 포함, 제목으로 읽기, 찾기, 전체 읽기, 연결 없으면 거절, 쓰기 길 없음.
import assert from 'node:assert';
import { db, call, install, uid, json } from './connfake.mjs';
import { Y } from './vendor/yjs-note.js';
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
const el = (name, at, kids) => { const e = new Y.XmlElement(name); for (const k in at || {}) e.setAttribute(k, at[k]); if (kids) e.insert(0, kids); return e; };
const tx = (s) => { const t = new Y.XmlText(); t.insert(0, s); return t; };
const para = (s) => el('paragraph', null, [tx(s)]);
function doc(nodes) { const d = new Y.Doc(); d.getXmlFragment('default').insert(0, nodes); return Buffer.from(Y.encodeStateAsUpdate(d)).toString('base64'); }
const other = '99999999-2222-3333-4444-555555555555', mid = (k) => '0000000' + k + '-0000-4000-8000-000000000000';
db.notepia_notes.push(
  { id: mid(1), title: '장보기', owner_id: uid, updated_at: '2026-12-26T10:00:00Z', trashed_at: null, snapshot_seq: 0, snapshot: doc([el('heading', { level: 2 }, [tx('이번 주')]), para('우유 2개'), el('bulletList', null, [el('listItem', null, [para('계란')])]), el('table', null, [el('tableRow', null, [el('tableHeader', null, [para('품목')]), el('tableHeader', null, [para('가격')])]), el('tableRow', null, [el('tableCell', null, [para('우유')]), el('tableCell', null, [para('2500')])])]), el('photo', { name: '영수증.png', path: 'x/y.png' })]) },
  { id: mid(2), title: '여행 계획', owner_id: uid, updated_at: '2026-12-20T10:00:00Z', trashed_at: null, snapshot_seq: 0, snapshot: null },
  { id: mid(3), title: '버린 메모', owner_id: uid, updated_at: '2026-12-27T10:00:00Z', trashed_at: '2026-12-27T11:00:00Z', snapshot_seq: 0, snapshot: doc([para('휴지통')]) },
  { id: mid(4), title: '남의 비밀', owner_id: other, updated_at: '2026-12-27T10:00:00Z', trashed_at: null, snapshot_seq: 0, snapshot: doc([para('비밀 계획')]) },
  { id: mid(5), title: '같이 쓰는 메모', owner_id: other, updated_at: '2026-12-25T10:00:00Z', trashed_at: null, snapshot_seq: 3, snapshot: doc([para('공유 내용')]) }
);
db.notepia_members.push({ note_id: mid(5), user_id: uid, role: 'view' });
// 여행 계획: 저장된 합본 없이 변경만 있다. 합본(seq 3 이하)에 든 변경은 다시 읽지 않는다
db.notepia_updates.push({ note_id: mid(2), seq: 1, data: doc([para('제주도 3박 4일')]) });
db.notepia_updates.push({ note_id: mid(5), seq: 2, data: doc([para('이미 합본에 든 변경')]) });
db.notepia_updates.push({ note_id: mid(1), seq: 1, data: doc([el('attachment', { name: 'recipe_01.pdf' })]) });
const storeCalls = [];
install(async (url, init, body) => {   // 가짜 비공개 저장소: 장보기 메모에 파일 하나
  if (url.endsWith('/storage/v1/object/list/notepia')) { storeCalls.push(body.prefix); return json(body.prefix === mid(1) ? [{ name: 'abc.pdf', metadata: { size: 928107, mimetype: 'application/pdf' } }, { name: '.emptyFolderPlaceholder' }] : []); }
  if (url.includes('/storage/v1/object/sign/notepia/')) return json({ signedURL: '/object/sign/notepia/' + url.split('/notepia/')[1] + '?token=T' });
  return null;
});

let r = await call('/connections/notepiaread', { kind: 'list' }); ok(r.j.error === 'unlinked', '연결 전에는 읽을 수 없어요');
r = await call('/connections/put', { service: 'notepia', token: 'abc' }); ok(r.j.error === 'token', '이상한 값');
r = await call('/connections/put', { service: 'notepia', token: 'wrong-value' }); ok(r.j.error === 'rejected', '표시 말고는 거절');
r = await call('/connections/put', { service: 'notepia', token: 'login' }); ok(r.j.ok && r.j.label === '내 메모', '연결');
ok(db.taloric_connections.length === 1 && db.taloric_connections[0].service === 'notepia', '표에 한 줄');

r = await call('/connections/notepiaread', { kind: 'list' });
ok(r.j.total === 3 && r.j.items.map((x) => x.title).join() === '장보기,같이 쓰는 메모,여행 계획', '내 메모와 공유받은 메모, 휴지통·남의 메모 제외, 최근순: ' + JSON.stringify(r.j));
ok(r.j.items[1].shared === true && r.j.items[0].shared === false, '공유 표시');

r = await call('/connections/notepiaread', { kind: 'note', q: '장보기' });
ok(r.j.title === '장보기' && /## 이번 주/.test(r.j.text) && /우유 2개/.test(r.j.text) && /• 계란/.test(r.j.text) && /우유 \| 2500/.test(r.j.text) && /\[사진: 영수증\.png\]/.test(r.j.text), '메모 글: ' + r.j.text);
r = await call('/connections/notepiaread', { kind: 'note', q: '여행' });
ok(r.j.title === '여행 계획' && r.j.text === '제주도 3박 4일', '제목 일부로 찾고 변경만 있는 메모도 읽어요');
r = await call('/connections/notepiaread', { kind: 'note', id: mid(5) });
ok(r.j.text === '공유 내용', '합본에 든 변경은 겹쳐 읽지 않아요: ' + r.j.text);
r = await call('/connections/notepiaread', { kind: 'note', id: mid(4) });
ok(r.j.error === 'nofound', '남의 메모는 번호를 알아도 못 읽어요');
r = await call('/connections/notepiaread', { kind: 'note', id: mid(3) });
ok(r.j.error === 'nofound', '휴지통 메모는 못 읽어요');
r = await call('/connections/notepiaread', { kind: 'note', q: '없는 제목' });
ok(r.j.error === 'nofound' && r.j.items.length === 3, '없으면 목록을 줘요');

r = await call('/connections/notepiaread', { kind: 'find', q: '제주도' });
ok(r.j.items.length === 1 && r.j.items[0].title === '여행 계획' && /제주도/.test(r.j.items[0].snippet), '본문으로 찾기');
r = await call('/connections/notepiaread', { kind: 'find', q: '비밀' });
ok(r.j.items.length === 0, '남의 메모 글은 안 걸려요');
r = await call('/connections/notepiaread', { kind: 'find', q: '' }); ok(r.j.error === 'bad', '빈 낱말');

r = await call('/connections/notepiaread', { kind: 'all' });
ok(r.j.items.length === 3 && r.j.items.every((x) => typeof x.text === 'string') && !/비밀|휴지통/.test(JSON.stringify(r.j)), '전체 읽기');
r = await call('/connections/notepiaread', { kind: 'files', q: '장보기' });
ok(r.j.items.length === 1 && r.j.items[0].name === 'recipe_01.pdf' && r.j.items[0].memo === '장보기' && /^https:\/\/kebsbuvuutilitwlvxzv\.supabase\.co\/storage\/v1\/object\/sign\/notepia\/00000001-0000-4000-8000-000000000000\/abc\.pdf\?token=T$/.test(r.j.items[0].url), '메모에 붙은 파일 주소: ' + JSON.stringify(r.j));
r = await call('/connections/notepiaread', { kind: 'files' });
ok(r.j.items.length === 1 && !storeCalls.includes(mid(3)) && !storeCalls.includes(mid(4)), '메모를 안 말하면 내 메모에서 찾고, 휴지통·남의 메모 저장소는 안 봐요: ' + storeCalls.join());
r = await call('/connections/notepiaread', { kind: 'files', q: '없는 제목' }); ok(r.j.error === 'nofound', '없는 메모');
r = await call('/connections/notepiaread', { kind: 'write' }); ok(r.s === 400, '쓰는 길은 없어요');

// 잠근 메모(여기까지는 잠금 표가 없는 DB 였다): 내 메모든 공유받은 메모든 어떤 길로도 안 나온다. 남이 잠근 것은 나와 상관없다
const clock = Date.now; Date.now = () => clock() + 61000;   // 1분 20번 한도가 다시 찬 뒤
db.notepia_locks = [{ user_id: uid, note_id: mid(1) }, { user_id: uid, note_id: mid(5) }, { user_id: other, note_id: mid(2) }];
r = await call('/connections/notepiaread', { kind: 'list' }); ok(r.j.total === 1 && r.j.items[0].title === '여행 계획', '잠근 메모는 목록에 없어요: ' + JSON.stringify(r.j));
for (const b of [{ q: '장보기' }, { id: mid(1) }, { id: mid(5) }]) { r = await call('/connections/notepiaread', { kind: 'note', ...b }); ok(r.j.error === 'nofound' && !/장보기|우유/.test(JSON.stringify(r.j)), '잠근 메모는 못 읽어요'); }
r = await call('/connections/notepiaread', { kind: 'find', q: '우유' }); ok(r.j.items.length === 0, '잠근 메모 글은 안 걸려요');
r = await call('/connections/notepiaread', { kind: 'all' }); ok(r.j.items.length === 1 && !/우유|공유 내용/.test(JSON.stringify(r.j)), '전체 읽기에도 없어요');
storeCalls.length = 0; r = await call('/connections/notepiaread', { kind: 'files' }); ok(r.j.items.length === 0 && !storeCalls.includes(mid(1)) && !storeCalls.includes(mid(5)), '잠근 메모의 파일 주소도 안 줘요: ' + JSON.stringify(r.j));
r = await call('/connections/notepiaread', { kind: 'files', q: '장보기' }); ok(r.j.error === 'nofound', '이름을 말해도 안 줘요');
const real = globalThis.fetch; globalThis.fetch = async (url, init) => (/notepia_locks/.test(String(url)) ? new Response('x', { status: 500 }) : real(url, init));
r = await call('/connections/notepiaread', { kind: 'list' }); ok(r.j.error === 'upstream', '잠금을 확인하지 못하면 아무것도 읽지 않아요'); globalThis.fetch = real;
db.notepia_locks = [];
r = await call('/connections/notepiaread', { kind: 'list' }); ok(r.j.total === 3, '잠금을 풀면 다시 보여요');

r = await call('/connections/remove', { service: 'notepia' }); ok(r.j.ok, '해제');
r = await call('/connections/notepiaread', { kind: 'list' }); ok(r.j.error === 'unlinked', '해제하면 못 읽어요');
console.log('notepiaconn.test: ' + n + ' checks passed');
