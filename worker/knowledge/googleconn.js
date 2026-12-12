// Google 연결 (/connections/google*). Gmail·Drive·Docs·Sheets 를 한 번의 연결로 쓴다. 사용자가 「클라이언트ID:클라이언트시크릿:리프레시토큰」을 붙여넣는다(본인의 Google Cloud OAuth 클라이언트).
// 할 수 있는 일: Gmail 검색·읽기(요약은 화면 쪽 AI 가 한다), Drive 파일 찾기·글 읽기, Docs 읽기·글 덧붙이기, Sheets 읽기·행 덧붙이기. 쓰는 일(Docs 덧붙이기, Sheets 행 덧붙이기)은 확인 카드를 눌러야 하고 덮어쓰기·삭제는 없다.
// Gmail 은 읽기 권한만 쓴다(보내기·삭제·라벨 바꾸기 없음). 어떤 서비스를 쓸 수 있는지는 리프레시 토큰이 가진 권한(scope)이 정한다: gmail.readonly, drive.readonly, documents(.readonly), spreadsheets(.readonly).
// 확인 못 한 것: 실제 계정 시험(경로·필드는 각 공식 REST 문서를 따랐다). 사용자 본인 OAuth 앱이 「테스트 중」이면 리프레시 토큰이 7일 뒤 만료되니 「프로덕션」으로 게시해야 오래 쓴다.
import { registerProvider, registerRoute, loadToken, createPlan, takePlan, finishPlan, logAct, countToday } from './connections.js';

export const G_LIMITS = { perMin: 40, mailMax: 10, mailChars: 6000, textChars: 12000, rowsMax: 100, colsMax: 20, appendRows: 50, appendChars: 20000, writeDay: 30, timeoutMs: 20000 };
const TOKEN_RE = /^([\w.-]{10,120}\.apps\.googleusercontent\.com):([\w-]{10,80}):([\w\-./]{30,320})$/;
const ID_RE = /^[\w-]{20,100}$/, MAIL_RE = /^[0-9a-f]{8,32}$/, RANGE_RE = /^[\w가-힣 ._'!:$-]{1,80}$/;
const SC = 'https://www.googleapis.com/auth/';
const recent = new Map();
const str = (v, n) => (typeof v === 'string' ? v.slice(0, n) : '');

async function call(url, init) {
  const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), G_LIMITS.timeoutMs);
  try { const r = await fetch(url, { ...init, signal: ctl.signal, redirect: 'manual' }); const raw = await r.text(); let j = null; try { j = JSON.parse(raw); } catch (e) { /* 글 내보내기는 JSON 이 아니다 */ } return { s: r.status, j, raw }; }
  catch (e) { return { s: 0, j: null, raw: '' }; } finally { clearTimeout(timer); }
}
// 리프레시 토큰 → 짧은 액세스 토큰(저장하지 않는다). 돌려주는 값: { at, scopes } 또는 null
async function access(token) {
  const m = TOKEN_RE.exec(token); if (!m) return null;
  const r = await call('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: 'grant_type=refresh_token&client_id=' + encodeURIComponent(m[1]) + '&client_secret=' + encodeURIComponent(m[2]) + '&refresh_token=' + encodeURIComponent(m[3]) });
  if (r.s !== 200 || !r.j || typeof r.j.access_token !== 'string') return null;
  return { at: r.j.access_token, scopes: String(r.j.scope || '').split(/\s+/).filter(Boolean) };
}
export function abilities(scopes) {   // 권한 → 쓸 수 있는 것
  const has = (n) => scopes.includes(SC + n);
  return { calendar: has('calendar.events') || has('calendar') ? 'rw' : has('calendar.events.readonly') || has('calendar.readonly') ? 'r' : '', slides: has('presentations') || has('presentations.readonly') ? 'r' : '', gmail: has('gmail.readonly'), drive: has('drive.readonly') || has('drive'), put: has('drive.file') || has('drive') ? 'rw' : '', docs: has('documents') ? 'rw' : has('documents.readonly') ? 'r' : '', sheets: has('spreadsheets') ? 'rw' : has('spreadsheets.readonly') ? 'r' : '' };
}
const NAME = { gmail: 'Gmail', drive: 'Drive', docs: 'Docs', sheets: 'Sheets', calendar: 'Calendar', slides: 'Slides' };
registerProvider('google', { name: 'Google',
  async check(token) {
    if (!TOKEN_RE.test(token)) throw new Error('shape');
    const a = await access(token); if (!a) throw new Error('rejected');
    const ab = abilities(a.scopes), on = Object.keys(NAME).filter((k) => ab[k]);
    if (!on.length) throw new Error('scope');
    return { label: 'Google · ' + on.map((k) => NAME[k]).join(', '), meta: { ab } };
  },
  async revoke() { /* 사용자의 Google 계정 쪽 권한은 사용자가 myaccount.google.com 에서 직접 거둔다 */ }
});

const hdr = (at) => ({ authorization: 'Bearer ' + at });
const failOf = (r) => (r.s === 401 || r.s === 403 ? 'denied' : r.s === 404 ? 'nofound' : r.s === 429 ? 'limit' : r.s === 0 ? 'net' : 'upstream');
async function guard(env, d, uid, need, rw) {
  const c = await loadToken(env, d, uid, 'google');
  if (!c) return { out: { body: { error: 'unlinked' } } };
  const ab = (c.meta && c.meta.ab) || {};
  if (!ab[need] || (rw && ab[need] !== 'rw')) return { out: { body: { error: 'scope', need } } };
  const now = Date.now(), hits = (recent.get(uid) || []).filter((t) => now - t < 60000);
  if (hits.length >= G_LIMITS.perMin) return { out: { s: 429, body: { error: 'limit' } } };
  hits.push(now); recent.set(uid, hits); if (recent.size > 2000) recent.clear();
  const a = await access(c.token); if (!a) return { out: { body: { error: 'denied' } } };
  return { c, at: a.at };
}

// ---------------- Gmail (읽기만) ----------------
const b64 = (s) => { try { const x = atob(String(s).replace(/-/g, '+').replace(/_/g, '/')); return new TextDecoder().decode(Uint8Array.from(x, (ch) => ch.charCodeAt(0))); } catch (e) { return ''; } };
const strip = (h) => h.replace(/<(style|script)[\s\S]*?<\/\1>/gi, ' ').replace(/<br\s*\/?>|<\/p>|<\/div>/gi, '\n').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/[ \t]+/g, ' ').replace(/\n\s*\n+/g, '\n\n').trim();
export function bodyOf(p) {   // text/plain 을 먼저, 없으면 html 을 글로
  let plain = '', html = '';
  (function walk(x) {
    if (!x) return;
    if (x.mimeType === 'text/plain' && x.body && x.body.data && !plain) plain = b64(x.body.data);
    else if (x.mimeType === 'text/html' && x.body && x.body.data && !html) html = b64(x.body.data);
    (x.parts || []).forEach(walk);
  })(p);
  return plain.trim() ? plain.trim() : strip(html);
}
const head = (m, n) => { const h = (m.payload && m.payload.headers || []).find((x) => String(x.name).toLowerCase() === n); return h ? str(h.value, 200) : ''; };
async function gmail(env, d, uid, b) {
  const g = await guard(env, d, uid, 'gmail'); if (g.out) return g.out;
  if (b.op === 'read') {
    const id = str(b.id, 40); if (!MAIL_RE.test(id)) return { s: 400, body: { error: 'bad' } };
    const r = await call('https://gmail.googleapis.com/gmail/v1/users/me/messages/' + id + '?format=full', { headers: hdr(g.at) });
    if (r.s !== 200 || !r.j) return { body: { error: failOf(r) } };
    const text = bodyOf(r.j.payload);
    return { body: { id, from: head(r.j, 'from'), subject: head(r.j, 'subject'), date: head(r.j, 'date'), text: text.slice(0, G_LIMITS.mailChars), cut: text.length > G_LIMITS.mailChars } };
  }
  const q = str(b.q, 200), max = Math.min(Math.max(parseInt(b.max, 10) || 5, 1), G_LIMITS.mailMax);
  const l = await call('https://gmail.googleapis.com/gmail/v1/users/me/messages?maxResults=' + max + '&q=' + encodeURIComponent(q), { headers: hdr(g.at) });
  if (l.s !== 200 || !l.j) return { body: { error: failOf(l) } };
  const ids = (l.j.messages || []).map((m) => m.id).filter((x) => MAIL_RE.test(String(x))).slice(0, max);
  const got = await Promise.all(ids.map((id) => call('https://gmail.googleapis.com/gmail/v1/users/me/messages/' + id + '?format=metadata&metadataHeaders=From&metadataHeaders=Subject&metadataHeaders=Date', { headers: hdr(g.at) })));
  const items = got.map((r, i) => (r.s === 200 && r.j ? { id: ids[i], from: head(r.j, 'from'), subject: head(r.j, 'subject'), date: head(r.j, 'date'), snippet: str(r.j.snippet, 200) } : null)).filter(Boolean);
  return { body: { items } };
}

// ---------------- Drive (읽기만) ----------------
const MIME = { doc: 'application/vnd.google-apps.document', sheet: 'application/vnd.google-apps.spreadsheet', slide: 'application/vnd.google-apps.presentation' };
const qq = (s) => String(s).replace(/\\/g, '\\\\').replace(/'/g, "\\'");
async function drive(env, d, uid, b) {
  const g = await guard(env, d, uid, 'drive'); if (g.out) return g.out;
  if (b.op === 'read') {
    const id = str(b.id, 120); if (!ID_RE.test(id)) return { s: 400, body: { error: 'bad' } };
    const m = await call('https://www.googleapis.com/drive/v3/files/' + id + '?fields=name,mimeType,webViewLink,size', { headers: hdr(g.at) });
    if (m.s !== 200 || !m.j) return { body: { error: failOf(m) } };
    const mt = String(m.j.mimeType || '');
    let url = '';
    if (mt === MIME.doc || mt === 'application/vnd.google-apps.presentation') url = 'https://www.googleapis.com/drive/v3/files/' + id + '/export?mimeType=' + encodeURIComponent('text/plain');
    else if (mt === MIME.sheet) url = 'https://www.googleapis.com/drive/v3/files/' + id + '/export?mimeType=' + encodeURIComponent('text/csv');
    else if (/^text\//.test(mt) || mt === 'application/json') { if (Number(m.j.size) > 2000000) return { body: { error: 'big' } }; url = 'https://www.googleapis.com/drive/v3/files/' + id + '?alt=media'; }
    else return { body: { error: 'type', name: str(m.j.name, 200) } };
    const r = await call(url, { headers: hdr(g.at) });
    if (r.s !== 200) return { body: { error: failOf(r) } };
    return { body: { id, name: str(m.j.name, 200), text: r.raw.slice(0, G_LIMITS.textChars), cut: r.raw.length > G_LIMITS.textChars } };
  }
  const t = str(b.q, 100).trim(); if (!t) return { s: 400, body: { error: 'bad' } };
  const kind = MIME[b.kind] ? ' and mimeType = \'' + MIME[b.kind] + '\'' : '';
  const r = await call('https://www.googleapis.com/drive/v3/files?pageSize=10&orderBy=modifiedTime%20desc&fields=files(id,name,mimeType,modifiedTime,webViewLink)&q=' + encodeURIComponent("(name contains '" + qq(t) + "' or fullText contains '" + qq(t) + "') and trashed = false" + kind), { headers: hdr(g.at) });
  if (r.s !== 200 || !r.j) return { body: { error: failOf(r) } };
  const items = (r.j.files || []).map((f) => ({ id: str(f.id, 100), name: str(f.name, 200), type: str(f.mimeType, 80), modified: str(f.modifiedTime, 30), link: /^https:\/\/(docs|drive)\.google\.com\//.test(String(f.webViewLink || '')) ? f.webViewLink : '' })).filter((f) => ID_RE.test(f.id));
  return { body: { items } };
}

// ---------------- Docs ----------------
function docText(content) {
  let out = '';
  (function walk(list) { (list || []).forEach((e) => { if (e.paragraph) (e.paragraph.elements || []).forEach((x) => { if (x.textRun && typeof x.textRun.content === 'string') out += x.textRun.content; }); else if (e.table) (e.table.tableRows || []).forEach((r) => (r.tableCells || []).forEach((c) => walk(c.content))); }); })(content);
  return out;
}
async function docs(env, d, uid, b) {
  const g = await guard(env, d, uid, 'docs'); if (g.out) return g.out;
  const id = str(b.id, 120); if (!ID_RE.test(id)) return { s: 400, body: { error: 'bad' } };
  const r = await call('https://docs.googleapis.com/v1/documents/' + id + '?fields=title,body.content', { headers: hdr(g.at) });
  if (r.s !== 200 || !r.j) return { body: { error: failOf(r) } };
  const text = docText(r.j.body && r.j.body.content);
  return { body: { id, name: str(r.j.title, 200), text: text.slice(0, G_LIMITS.textChars), cut: text.length > G_LIMITS.textChars } };
}

// ---------------- Sheets ----------------
async function sheets(env, d, uid, b) {
  const g = await guard(env, d, uid, 'sheets'); if (g.out) return g.out;
  const id = str(b.id, 120); if (!ID_RE.test(id)) return { s: 400, body: { error: 'bad' } };
  const meta = await call('https://sheets.googleapis.com/v4/spreadsheets/' + id + '?fields=properties.title,sheets.properties.title', { headers: hdr(g.at) });
  if (meta.s !== 200 || !meta.j) return { body: { error: failOf(meta) } };
  const tabs = (meta.j.sheets || []).map((s) => str(s.properties && s.properties.title, 80)).filter(Boolean);
  let range = str(b.range, 80).trim();
  if (range && !RANGE_RE.test(range)) return { s: 400, body: { error: 'bad' } };
  if (!range) range = tabs[0] || '';
  const r = await call('https://sheets.googleapis.com/v4/spreadsheets/' + id + '/values/' + encodeURIComponent(range) + '?valueRenderOption=FORMATTED_VALUE', { headers: hdr(g.at) });
  if (r.s !== 200 || !r.j) return { body: { error: failOf(r) } };
  const all = Array.isArray(r.j.values) ? r.j.values : [];
  const rows = all.slice(0, G_LIMITS.rowsMax).map((row) => (Array.isArray(row) ? row : []).slice(0, G_LIMITS.colsMax).map((v) => str(String(v), 200)));
  return { body: { id, name: str(meta.j.properties && meta.j.properties.title, 200), range: str(r.j.range, 100), tabs, rows, more: all.length - rows.length } };
}

// ---------------- Calendar (기본 캘린더만. 일정 추가는 확인 카드) ----------------
const ISO_RE = /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2})?(Z|[+-]\d{2}:\d{2}))?$/;
const isoMs = (v) => (ISO_RE.test(String(v)) ? Date.parse(String(v).length === 10 ? v + 'T00:00:00Z' : v) : NaN);
async function calendar(env, d, uid, b) {
  const g = await guard(env, d, uid, 'calendar'); if (g.out) return g.out;
  const from = b.from ? isoMs(b.from) : Date.now(), days = Math.min(31, Math.max(1, Number(b.days) || 7));
  if (!isFinite(from)) return { s: 400, body: { error: 'bad' } };
  const q = str(b.q, 100).trim();
  const u = 'https://www.googleapis.com/calendar/v3/calendars/primary/events?singleEvents=true&orderBy=startTime&maxResults=25&timeMin=' + encodeURIComponent(new Date(from).toISOString()) + '&timeMax=' + encodeURIComponent(new Date(from + days * 86400000).toISOString()) + (q ? '&q=' + encodeURIComponent(q) : '') + '&fields=items(id,summary,start,end,location)';
  const r = await call(u, { headers: hdr(g.at) });
  if (r.s !== 200 || !r.j) return { body: { error: failOf(r) } };
  const items = (r.j.items || []).map((e) => ({ title: str(e.summary, 200) || '(제목 없음)', start: str(e.start && (e.start.dateTime || e.start.date), 40), end: str(e.end && (e.end.dateTime || e.end.date), 40), allDay: !!(e.start && e.start.date && !e.start.dateTime), where: str(e.location, 120) })).filter((e) => e.start);
  return { body: { items } };
}

// ---------------- Slides (읽기만) ----------------
function slideText(slides) {
  return (slides || []).map((sl, i) => {
    const parts = [];
    (sl.pageElements || []).forEach((el) => { const t = el.shape && el.shape.text && el.shape.text.textElements; if (Array.isArray(t)) { const x = t.map((e) => (e.textRun && typeof e.textRun.content === 'string' ? e.textRun.content : '')).join('').trim(); if (x) parts.push(x); } });
    return parts.length ? '[' + (i + 1) + '] ' + parts.join('\n') : '';
  }).filter(Boolean).join('\n\n');
}
async function slides(env, d, uid, b) {
  const g = await guard(env, d, uid, 'slides'); if (g.out) return g.out;
  const id = str(b.id, 120); if (!ID_RE.test(id)) return { s: 400, body: { error: 'bad' } };
  const r = await call('https://slides.googleapis.com/v1/presentations/' + id + '?fields=title,slides.pageElements.shape.text.textElements.textRun.content', { headers: hdr(g.at) });
  if (r.s !== 200 || !r.j) return { body: { error: failOf(r) } };
  const text = slideText(r.j.slides);
  return { body: { id, name: str(r.j.title, 200), text: text.slice(0, G_LIMITS.textChars), cut: text.length > G_LIMITS.textChars, count: (r.j.slides || []).length } };
}

// ---------------- 쓰기: 계획 → 확인 카드 → 실행 ----------------
const KINDS = ['docappend', 'sheetappend', 'calevent', 'drivefile'], NEEDOF = { docappend: 'docs', sheetappend: 'sheets', calevent: 'calendar', drivefile: 'put' };
const FILE_EXT = /\.(txt|md|csv|json)$/i;
export function fileName(v) {   // 새 글 파일 이름: 경로·제어 문자를 빼고, 글 파일 확장자가 아니면 .txt 를 붙인다
  let n = String(typeof v === 'string' ? v : '').replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().replace(/^\.+/, '').slice(0, 80).trim();
  if (!n) return '';
  return FILE_EXT.test(n) ? n : n.replace(/\.+$/, '') + '.txt';
}
async function plan(env, d, uid, b) {
  const kind = KINDS.includes(b.kind) ? b.kind : '';
  if (!kind) return { s: 400, body: { error: 'bad' } };
  const g = await guard(env, d, uid, NEEDOF[kind], true); if (g.out) return g.out;
  if ((await countToday(env, d, uid, 'google', 'write')) >= G_LIMITS.writeDay) return { s: 429, body: { error: 'limit' } };
  if (kind === 'drivefile') {   // 새 글 파일 하나(Drive 맨 위 폴더). 같은 이름이 있어도 덮어쓰지 않고 새로 만든다. 확인 카드를 눌러야만 만든다
    const name = fileName(b.name), text = str(b.text, G_LIMITS.appendChars + 1);
    if (!name) return { body: { status: 'blocked', why: '파일 이름을 알려 주세요.' } };
    if (text.length > G_LIMITS.appendChars) return { body: { status: 'blocked', why: '글이 너무 길어요. 2만 자까지만 담아요.' } };
    const payload = { title: name, name, text, rev: g.c.rev };
    const pl = await createPlan(env, d, uid, { service: 'google', kind, payload });
    return { body: { status: 'plan', plan_id: pl.id, hash: pl.hash, kind, title: name, preview: text.slice(0, 600), more: text.length > 600 } };
  }
  if (kind === 'calevent') {   // 일정 하나: 제목, 시작, 끝(길이 하루 안). 확인 카드를 눌러야만 만든다
    const title = str(b.title, 200).trim(), a = isoMs(b.start), z = isoMs(b.end || b.start);
    if (!title) return { body: { status: 'blocked', why: '일정 제목을 알려 주세요.' } };
    if (!isFinite(a) || !isFinite(z) || z < a || z - a > 86400000 * 2) return { body: { status: 'blocked', why: '시작과 끝 시간을 다시 알려 주세요.' } };
    const allDay = String(b.start).length === 10, where = str(b.where, 120).trim();
    const payload = { title, start: String(b.start), end: String(b.end || b.start), allDay, where, rev: g.c.rev };
    const pl = await createPlan(env, d, uid, { service: 'google', kind, payload });
    return { body: { status: 'plan', plan_id: pl.id, hash: pl.hash, kind, title, start: payload.start, end: payload.end, allDay, where } };
  }
  const id = str(b.id, 120); if (!ID_RE.test(id)) return { body: { status: 'blocked', why: '문서나 시트를 찾지 못했어요.' } };
  if (kind === 'docappend') {
    const text = str(b.text, G_LIMITS.appendChars + 1);
    if (!text.trim()) return { body: { status: 'blocked', why: '덧붙일 글이 비어 있어요.' } };
    if (text.length > G_LIMITS.appendChars) return { body: { status: 'blocked', why: '한 번에 2만 자까지만 덧붙여요.' } };
    const r = await call('https://docs.googleapis.com/v1/documents/' + id + '?fields=title', { headers: hdr(g.at) });
    if (r.s !== 200 || !r.j) return { body: { error: failOf(r) } };
    const title = str(r.j.title, 200), payload = { id, title, text, rev: g.c.rev };
    const pl = await createPlan(env, d, uid, { service: 'google', kind, payload });
    return { body: { status: 'plan', plan_id: pl.id, hash: pl.hash, kind, title, preview: text.slice(0, 600), more: text.length > 600 } };
  }
  const rangeIn = str(b.range, 80).trim();
  if (rangeIn && !RANGE_RE.test(rangeIn)) return { body: { status: 'blocked', why: '시트 이름이 올바르지 않아요.' } };
  const rows = (Array.isArray(b.rows) ? b.rows : []).slice(0, G_LIMITS.appendRows + 1).map((row) => (Array.isArray(row) ? row : []).slice(0, G_LIMITS.colsMax).map((v) => (typeof v === 'number' && isFinite(v) ? v : str(String(v == null ? '' : v), 500))));
  if (!rows.length || rows.every((r) => !r.length)) return { body: { status: 'blocked', why: '덧붙일 행이 비어 있어요.' } };
  if (rows.length > G_LIMITS.appendRows) return { body: { status: 'blocked', why: '한 번에 50행까지만 덧붙여요.' } };
  const m = await call('https://sheets.googleapis.com/v4/spreadsheets/' + id + '?fields=properties.title,sheets.properties.title', { headers: hdr(g.at) });
  if (m.s !== 200 || !m.j) return { body: { error: failOf(m) } };
  const tabs = (m.j.sheets || []).map((s) => str(s.properties && s.properties.title, 80)).filter(Boolean), tab = rangeIn || tabs[0];
  if (!tab || (!rangeIn.includes('!') && !tabs.includes(tab))) return { body: { status: 'blocked', why: '「' + tab + '」 시트를 찾지 못했어요. (' + tabs.join(', ') + ')' } };
  const payload = { id, title: str(m.j.properties && m.j.properties.title, 200), tab, rows, rev: g.c.rev };
  const pl = await createPlan(env, d, uid, { service: 'google', kind, payload });
  return { body: { status: 'plan', plan_id: pl.id, hash: pl.hash, kind, title: payload.title, tab, rows } };
}
async function run(env, d, uid, b) {
  const kind = KINDS.includes(b.kind) ? b.kind : '';
  if (!kind) return { s: 400, body: { error: 'bad' } };
  const t = await takePlan(env, d, uid, str(b.plan_id, 60), { service: 'google', kind, hash: str(b.hash, 80) });
  if (t.error) return { s: t.error === 'used' ? 409 : 410, body: { error: t.error } };
  const p = t.payload, fail = async (e) => { await finishPlan(env, d, t.id, false, { error: e }).catch(() => null); return { body: { error: e } }; };
  const c = await loadToken(env, d, uid, 'google');
  const ab = c && c.meta && c.meta.ab || {};
  if (!c || c.rev !== p.rev || (kind !== 'calevent' && kind !== 'drivefile' && !ID_RE.test(String(p.id))) || ab[NEEDOF[kind]] !== 'rw') return fail('changed');
  const a = await access(c.token); if (!a) return fail('denied');
  let r;
  if (kind === 'drivefile') {
    const bd = 'tal' + crypto.randomUUID().replace(/-/g, '');
    r = await call('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,webViewLink', { method: 'POST', headers: { ...hdr(a.at), 'content-type': 'multipart/related; boundary=' + bd }, body: '--' + bd + '\r\ncontent-type: application/json; charset=UTF-8\r\n\r\n' + JSON.stringify({ name: p.name, mimeType: 'text/plain' }) + '\r\n--' + bd + '\r\ncontent-type: text/plain; charset=UTF-8\r\n\r\n' + p.text + '\r\n--' + bd + '--' });
  } else if (kind === 'calevent') {
    const day = (v, plus) => new Date(Date.parse(v + 'T00:00:00Z') + plus * 86400000).toISOString().slice(0, 10);
    const ev = p.allDay ? { summary: p.title, start: { date: p.start }, end: { date: day(p.end, 1) } } : { summary: p.title, start: { dateTime: p.start }, end: { dateTime: p.end } };
    if (p.where) ev.location = p.where;
    r = await call('https://www.googleapis.com/calendar/v3/calendars/primary/events', { method: 'POST', headers: { ...hdr(a.at), 'content-type': 'application/json' }, body: JSON.stringify(ev) });
  } else if (kind === 'docappend') {
    const doc = await call('https://docs.googleapis.com/v1/documents/' + p.id + '?fields=body.content(endIndex)', { headers: hdr(a.at) });
    const list = doc.j && doc.j.body && doc.j.body.content, end = Array.isArray(list) && list.length ? Number(list[list.length - 1].endIndex) : 0;
    if (doc.s !== 200 || !(end > 1)) return fail(failOf(doc));
    r = await call('https://docs.googleapis.com/v1/documents/' + p.id + ':batchUpdate', { method: 'POST', headers: { ...hdr(a.at), 'content-type': 'application/json' }, body: JSON.stringify({ requests: [{ insertText: { location: { index: end - 1 }, text: '\n' + p.text } }] }) });
  } else {
    r = await call('https://sheets.googleapis.com/v4/spreadsheets/' + p.id + '/values/' + encodeURIComponent(p.tab) + ':append?valueInputOption=RAW&insertDataOption=INSERT_ROWS', { method: 'POST', headers: { ...hdr(a.at), 'content-type': 'application/json' }, body: JSON.stringify({ values: p.rows }) });   // RAW: 「=…」로 시작하는 글이 수식으로 실행되지 않는다
  }
  if (r.s !== 200) return fail(failOf(r));
  await logAct(env, d, uid, 'google', 'write', (kind === 'docappend' ? 'doc ' : kind === 'calevent' ? 'event ' : kind === 'drivefile' ? 'file ' : 'sheet ') + String(p.title).slice(0, 80)).catch(() => null);
  await finishPlan(env, d, t.id, true, { title: p.title }).catch(() => null);
  const link = kind === 'drivefile' && r.j && /^https:\/\/(docs|drive)\.google\.com\//.test(String(r.j.webViewLink || '')) ? r.j.webViewLink : '';
  return { body: { ok: true, title: p.title, ...(link ? { link } : {}) } };
}
registerRoute('googlegmail', gmail);
registerRoute('googledrive', drive);
registerRoute('googledocs', docs);
registerRoute('googlesheets', sheets);
registerRoute('googlecalendar', calendar);
registerRoute('googleslides', slides);
registerRoute('googleplan', plan);
registerRoute('googlerun', run);
