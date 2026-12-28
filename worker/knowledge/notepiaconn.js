// Notepia 연결 (/connections/notepiaread). Notepia(메모 앱)는 Taloric 과 같은 로그인(같은 Supabase)이라서 토큰도 개발자 앱도 필요 없고,
// 「연결」을 누르면 이 사람의 메모를 Taloric 이 읽어도 된다는 표시만 남는다(표 taloric_connections 의 한 줄, 비밀 없음).
// 읽는 것: 내가 만든 메모와 나에게 공유된 메모 중 휴지통에 없는 것. 내가 잠근 메모(notepia_locks)는 없는 것으로 친다. 서비스 키로 읽지만 항상 이 사람 번호(uid)로 걸러서 남의 메모는 못 본다.
// 하는 일: 메모 목록, 붙은 파일 받는 주소(kind files, 비공개 저장소 notepia 의 1시간 주소), 메모 하나 읽기(제목 또는 번호), 낱말로 찾기, 최근 메모 여러 개를 한꺼번에 읽기. 쓰기·지우기는 없다(읽기만).
// 메모 본문은 Yjs 문서라서 vendor/yjs-note.js(Yjs 와 글 바꾸기를 한 파일로 묶은 것, tools/yjs-note/)로 글로 바꾼다. 사진·파일은 이름만 나온다.
// 읽은 내용은 저장하지 않는다(Worker 메모리에도 남기지 않는다). 확인 못 한 것: 실제 Notepia 메모로 시험(가짜 문서로만 시험했다).
import { registerProvider, registerRoute, loadToken } from './connections.js';
import { noteText } from './vendor/yjs-note.js';
import { limiter } from './oaref.js';

export const NOTEPIA_LIMITS = { list: 40, shared: 30, textMax: 12000, allNotes: 12, allEach: 3000, allTotal: 24000, findScan: 40, findHits: 8, snippet: 160, readMin: 20, updates: 400, files: 6, fileMax: 30 * 1024 * 1024 };
const ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ok = limiter(NOTEPIA_LIMITS.readMin);
const str = (v, n) => (typeof v === 'string' ? v.slice(0, n) : '');

registerProvider('notepia', {
  name: 'Notepia', minLen: 5,
  async check(token) {
    if (token !== 'login') throw new Error('shape');   // 값은 없고 「연결 눌렀다」는 표시만 받는다
    return { label: '내 메모', meta: {} };
  }
});

// 이 사람이 잠근 메모 번호. 서비스 키로 읽으면 DB 의 잠금이 걸리지 않아서 여기서 직접 거른다. 메모 화면에서 열어 둔 동안에도 뺀다.
// 잠금 기능이 없는 DB(표 없음, 404)면 빈 목록이고, 다른 오류면 던져서 아무것도 읽지 않는다
async function lockedIds(env, d, uid, ids) {
  if (!ids.length) return new Set();
  try {
    const r = await d.rest(env, 'notepia_locks?select=note_id&user_id=eq.' + uid + '&note_id=in.(' + ids.join(',') + ')');
    return new Set(r.map((x) => x.note_id));
  } catch (e) { if (e && e.status === 404) return new Set(); throw e; }
}
// 내가 볼 수 있는 메모 목록(최근 고친 순). 본문은 아직 읽지 않는다
async function myNotes(env, d, uid) {
  const cols = 'id,title,updated_at,owner_id,snapshot_seq';
  const own = await d.rest(env, 'notepia_notes?select=' + cols + '&owner_id=eq.' + uid + '&trashed_at=is.null&order=updated_at.desc&limit=' + NOTEPIA_LIMITS.list);
  const mem = await d.rest(env, 'notepia_members?select=note_id&user_id=eq.' + uid + '&limit=' + NOTEPIA_LIMITS.shared);
  const shared = await Promise.all((Array.isArray(mem) ? mem : []).filter((m) => ID_RE.test(String(m.note_id))).map(async (m) => {
    const r = await d.rest(env, 'notepia_notes?select=' + cols + '&id=eq.' + m.note_id + '&trashed_at=is.null&limit=1');
    return Array.isArray(r) ? r[0] : null;
  }));
  const all = [...(Array.isArray(own) ? own : []).map((n) => ({ ...n, shared: false })), ...shared.filter(Boolean).map((n) => ({ ...n, shared: true }))];
  all.sort((a, b) => String(b.updated_at).localeCompare(String(a.updated_at)));
  const locked = await lockedIds(env, d, uid, all.map((n) => n.id));
  return all.filter((n) => !locked.has(n.id)).slice(0, NOTEPIA_LIMITS.list);
}
const item = (n) => ({ id: n.id, title: str(n.title, 200).trim() || '(제목 없음)', at: str(n.updated_at, 40), shared: !!n.shared });

// 메모 하나의 글(저장된 합본 + 그 뒤에 쌓인 변경)
async function textOfNote(env, d, n, max) {
  const r = await d.rest(env, 'notepia_notes?select=snapshot,snapshot_seq&id=eq.' + n.id + '&limit=1');
  const row = Array.isArray(r) ? r[0] : null; if (!row) return null;
  const up = await d.rest(env, 'notepia_updates?select=data&note_id=eq.' + n.id + '&seq=gt.' + (Number(row.snapshot_seq) || 0) + '&order=seq.asc&limit=' + NOTEPIA_LIMITS.updates);
  try { return noteText(row.snapshot || null, (Array.isArray(up) ? up : []).map((u) => u.data).filter((x) => typeof x === 'string'), max); } catch (e) { return null; }
}
const norm = (s) => String(s || '').toLowerCase().replace(/\s+/g, '');
function pickByTitle(notes, q) {
  const w = norm(q); if (!w) return null;
  return notes.find((n) => norm(n.title) === w) || notes.find((n) => norm(n.title).includes(w)) || notes.find((n) => w.includes(norm(n.title)) && norm(n.title).length >= 2) || null;
}
function snippet(text, q) {
  const low = text.toLowerCase(), words = String(q || '').toLowerCase().split(/\s+/).filter(Boolean);
  let at = -1; for (const w of words) { const i = low.indexOf(w); if (i >= 0 && (at < 0 || i < at)) at = i; }
  const from = Math.max(0, at < 0 ? 0 : at - 40);
  return text.slice(from, from + NOTEPIA_LIMITS.snippet).replace(/\s+/g, ' ').trim();
}

async function read(env, d, uid, b) {
  const c = await loadToken(env, d, uid, 'notepia');
  if (!c) return { body: { error: 'unlinked' } };
  if (!ok(uid)) return { s: 429, body: { error: 'limit' } };
  const kind = str(b.kind, 8), q = str(b.q, 100).trim();
  let notes;
  try { notes = await myNotes(env, d, uid); } catch (e) { return { body: { error: 'upstream' } }; }
  if (kind === 'list') return { body: { total: notes.length, items: notes.map(item) } };
  if (kind === 'note') {
    const n = ID_RE.test(String(b.id)) ? notes.find((x) => x.id === b.id) : pickByTitle(notes, q);
    if (!n) return { body: { error: 'nofound', items: notes.slice(0, 8).map(item) } };
    const text = await textOfNote(env, d, n, NOTEPIA_LIMITS.textMax);
    if (text == null) return { body: { error: 'upstream' } };
    return { body: { ...item(n), text } };
  }
  if (kind === 'find') {
    if (!q) return { body: { error: 'bad' } };
    const words = q.toLowerCase().split(/\s+/).filter(Boolean), hits = [];
    const scan = notes.slice(0, NOTEPIA_LIMITS.findScan);
    const texts = await Promise.all(scan.map((n) => textOfNote(env, d, n, 20000).catch(() => null)));
    scan.forEach((n, i) => {
      const t = texts[i] || '', hay = (n.title + '\n' + t).toLowerCase();
      if (words.every((w) => hay.includes(w))) hits.push({ ...item(n), snippet: snippet(t, q) });
    });
    return { body: { q, scanned: scan.length, total: notes.length, items: hits.slice(0, NOTEPIA_LIMITS.findHits) } };
  }
  if (kind === 'all') {   // 전체 메모에 대한 질문용: 최근 메모의 글을 한도 안에서 모아 준다
    const scan = notes.slice(0, NOTEPIA_LIMITS.allNotes);
    const texts = await Promise.all(scan.map((n) => textOfNote(env, d, n, NOTEPIA_LIMITS.allEach).catch(() => null)));
    let used = 0; const items = [];
    scan.forEach((n, i) => { const t = texts[i]; if (t == null || used >= NOTEPIA_LIMITS.allTotal) return; const cut = t.slice(0, Math.min(t.length, NOTEPIA_LIMITS.allTotal - used)); used += cut.length; items.push({ ...item(n), text: cut }); });
    return { body: { total: notes.length, items } };
  }
  if (kind === 'files') {   // 메모에 붙은 파일(PDF 등)을 1시간짜리 받는 주소로 준다. 메모를 말했으면 그 메모, 아니면 최근 메모 12개 안에서 찾는다
    const base = String(env.SUPABASE_URL || '').replace(/\/+$/, ''), hd = { apikey: env.SUPABASE_SERVICE_KEY, authorization: 'Bearer ' + env.SUPABASE_SERVICE_KEY, 'content-type': 'application/json' };
    const pick = q ? [pickByTitle(notes, q)].filter(Boolean) : notes.slice(0, NOTEPIA_LIMITS.allNotes);
    if (q && !pick.length) return { body: { error: 'nofound', items: notes.slice(0, 8).map(item) } };
    const out = [];
    for (const n of pick) {
      if (out.length >= NOTEPIA_LIMITS.files) break;
      let list; try { const r = await fetch(base + '/storage/v1/object/list/notepia', { method: 'POST', headers: hd, body: JSON.stringify({ prefix: n.id, limit: 20, sortBy: { column: 'created_at', order: 'asc' } }) }); list = r.ok ? await r.json() : null; } catch (e) { list = null; }
      list = (Array.isArray(list) ? list : []).filter((o) => o && o.name && o.metadata);
      if (!list.length) continue;
      const text = await textOfNote(env, d, n, NOTEPIA_LIMITS.textMax).catch(() => '') || '';
      const names = [...text.matchAll(/\[파일: ([^\]]+)\]/g)].map((m) => m[1]);
      for (let i = 0; i < list.length && out.length < NOTEPIA_LIMITS.files; i++) {
        const o = list[i], size = Number(o.metadata && o.metadata.size) || 0;
        if (size > NOTEPIA_LIMITS.fileMax) { out.push({ memo: item(n).title, name: names.length === list.length ? names[i] : o.name, size, tooBig: true }); continue; }
        let url = '';
        try { const r = await fetch(base + '/storage/v1/object/sign/notepia/' + n.id + '/' + encodeURIComponent(o.name), { method: 'POST', headers: hd, body: JSON.stringify({ expiresIn: 3600 }) }); const j = r.ok ? await r.json() : null; if (j && j.signedURL) url = base + '/storage/v1' + j.signedURL; } catch (e) { url = ''; }
        if (url) out.push({ memo: item(n).title, name: names.length === list.length ? names[i] : o.name, size, url });
      }
    }
    return { body: { items: out } };
  }
  return { s: 400, body: { error: 'bad' } };
}
registerRoute('notepiaread', read);
