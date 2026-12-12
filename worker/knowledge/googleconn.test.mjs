// 실행: node worker/knowledge/googleconn.test.mjs   (Google 은 가짜. 실제로는 아무데도 부르지 않는다)
// 연결(권한 읽기), Gmail 검색·읽기(읽기 전용), Drive 찾기·읽기, Docs 읽기·덧붙이기, Sheets 읽기·덧붙이기(확인 카드, 덮어쓰기 없음), 권한 모자람, 한도, 토큰 비노출.
import assert from 'node:assert';
import { db, call, install, json, uid } from './connfake.mjs';
import { bodyOf, abilities, fileName } from './googleconn.js';
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
const CID = 'abc123-xyz.apps.googleusercontent.com', SEC = 'GOCSPX-secretsecret1234', RT = '1//0gRefreshTokenRefreshTokenRefresh-_x', TOK = CID + ':' + SEC + ':' + RT;
const SC = 'https://www.googleapis.com/auth/';
const g = { scopes: [SC + 'gmail.readonly', SC + 'drive.readonly', SC + 'documents', SC + 'spreadsheets'], calls: [], writes: [] };
const b64 = (s) => Buffer.from(s, 'utf8').toString('base64url');
const DOC = 'D'.repeat(25), SHEET = 'S'.repeat(25), FILE = 'F'.repeat(25);
install(async (url, init, body, h) => {
  const u = new URL(url), raw = init && init.body; g.calls.push(init && init.method === 'POST' ? 'POST ' + u.pathname : u.pathname);
  if (u.host === 'oauth2.googleapis.com') { const f = new URLSearchParams(String(raw)); return f.get('client_id') === CID && f.get('client_secret') === SEC && f.get('refresh_token') === RT ? json({ access_token: 'AT-1', scope: g.scopes.join(' ') }) : json({ error: 'invalid_grant' }, 400); }
  if (!/googleapis\.com$/.test(u.host)) return null;
  if (h.authorization !== 'Bearer AT-1') return json({}, 401);
  if (u.host === 'gmail.googleapis.com') {
    if (u.pathname.endsWith('/messages')) return json({ messages: [{ id: 'aa11bb22' }, { id: 'cc33dd44' }] });
    if (u.searchParams.get('format') === 'metadata') return json({ snippet: '미리보기', payload: { headers: [{ name: 'From', value: '철수 <c@example.com>' }, { name: 'Subject', value: '회의 ' + u.pathname.slice(-8) }, { name: 'Date', value: 'Mon, 1 Dec 2026' }] } });
    return json({ payload: { headers: [{ name: 'Subject', value: '제목' }], mimeType: 'multipart/alternative', parts: [{ mimeType: 'text/html', body: { data: b64('<p>HTML 본문</p>') } }, { mimeType: 'text/plain', body: { data: b64('본문입니다 ' + 'x'.repeat(7000)) } }] } });
  }
  if (u.host === 'www.googleapis.com' && u.pathname === '/upload/drive/v3/files' && init && init.method === 'POST') { g.writes.push({ up: raw, ct: h['content-type'], q: u.search }); return json({ id: 'N'.repeat(25), name: 'x', webViewLink: 'https://drive.google.com/file/d/' + 'N'.repeat(25) + '/view' }); }
  if (u.host === 'www.googleapis.com') {
    if (u.pathname === '/drive/v3/files') return json({ files: [{ id: FILE, name: '메모', mimeType: 'application/vnd.google-apps.document', modifiedTime: '2026-12-01T00:00:00Z', webViewLink: 'https://docs.google.com/document/d/' + FILE }, { id: 'bad', name: 'x' }, { id: 'E'.repeat(25), name: 'y', webViewLink: 'javascript:alert(1)' }], _q: u.searchParams.get('q') });
    if (u.pathname === '/drive/v3/files/' + FILE + '/export') return new Response('문서 글', { status: 200 });
    if (u.pathname === '/drive/v3/files/' + FILE) return json({ name: '메모', mimeType: 'application/vnd.google-apps.document' });
    if (u.pathname === '/drive/v3/files/' + 'P'.repeat(25)) return json({ name: 'a.pdf', mimeType: 'application/pdf' });
  }
  if (u.host === 'docs.googleapis.com') {
    if (u.pathname === '/v1/documents/' + DOC + ':batchUpdate') { g.writes.push(JSON.parse(raw)); return json({}); }
    if (u.pathname === '/v1/documents/' + DOC) return json({ title: '일기', body: { content: [{ endIndex: 1 }, { paragraph: { elements: [{ textRun: { content: '첫 줄\n' } }] }, endIndex: 5 }, { table: { tableRows: [{ tableCells: [{ content: [{ paragraph: { elements: [{ textRun: { content: '칸' } }] } }] }] }] }, endIndex: 9 }] } });
  }
  if (u.host === 'slides.googleapis.com') return json({ title: '발표', slides: [{ pageElements: [{ shape: { text: { textElements: [{ textRun: { content: '제목 슬라이드\n' } }] } } }, { shape: {} }] }, { pageElements: [] }, { pageElements: [{ shape: { text: { textElements: [{ textRun: { content: '마지막 줄' } }] } } }] }] });
  if (u.host === 'www.googleapis.com' && u.pathname === '/calendar/v3/calendars/primary/events') {
    if (init && init.method === 'POST') { g.writes.push({ ev: JSON.parse(raw) }); return json({ id: 'e1' }); }
    g.calQ = u.search;
    return json({ items: [{ id: 'e1', summary: '치과', start: { dateTime: '2026-12-02T10:00:00+09:00' }, end: { dateTime: '2026-12-02T11:00:00+09:00' }, location: '강남' }, { id: 'e2', summary: '휴가', start: { date: '2026-12-03' }, end: { date: '2026-12-04' } }, { id: 'e3' }] });
  }
  if (u.host === 'sheets.googleapis.com') {
    if (u.pathname.endsWith(':append')) { g.writes.push({ q: u.search, b: JSON.parse(raw), p: decodeURIComponent(u.pathname) }); return json({}); }
    if (u.pathname.includes('/values/')) return json({ range: '시트1!A1:B2', values: [['이름', '점수'], ['가', 3], ['나']] });
    return json({ properties: { title: '성적' }, sheets: [{ properties: { title: '시트1' } }, { properties: { title: '시트2' } }] });
  }
  return null;
});
ok(abilities([SC + 'documents.readonly', SC + 'drive']).docs === 'r' && abilities([SC + 'drive']).drive === true && abilities([]).gmail === false, '권한 읽기');
ok(bodyOf({ mimeType: 'text/html', body: { data: b64('<style>a{}</style><p>안녕&amp;</p>') } }) === '안녕&', 'html 본문은 글로');
let r = await call('/connections/gmail', {}); // 이 길은 없다
ok(r.s === 405, '없는 길');
r = await call('/connections/googlegmail', { q: 'x' }); ok(r.j.error === 'unlinked', '연결 없음');
r = await call('/connections/put', { service: 'google', token: 'short' }); ok(r.j.error === 'token' || r.j.error === 'rejected', '짧은 토큰');
r = await call('/connections/put', { service: 'google', token: CID + ':' + SEC + ':1//0gWrongTokenWrongTokenWrongToken-_x' }); ok(r.j.error === 'rejected', '틀린 리프레시 토큰');
g.scopes = [SC + 'userinfo.email']; r = await call('/connections/put', { service: 'google', token: TOK }); ok(r.j.error === 'rejected', '쓸 수 있는 권한이 하나도 없으면 거절');
g.scopes = [SC + 'gmail.readonly', SC + 'drive.readonly', SC + 'documents.readonly', SC + 'spreadsheets'];
r = await call('/connections/put', { service: 'google', token: TOK }); ok(r.j.ok && /Gmail, Drive, Docs, Sheets/.test(r.j.label) && r.j.meta.ab.docs === 'r', '연결(권한이 표시 이름에)');
ok(!JSON.stringify(db.taloric_connections).includes(SEC) && !JSON.stringify(db.taloric_connections).includes(RT) && !JSON.stringify((await call('/connections/list', {})).j).includes(SEC), '토큰은 암호문');
r = await call('/connections/googlegmail', { op: 'search', q: 'from:철수', max: 5 }); ok(r.j.items.length === 2 && r.j.items[0].from.includes('철수') && r.j.items[0].snippet === '미리보기', 'Gmail 검색');
r = await call('/connections/googlegmail', { op: 'read', id: 'aa11bb22' }); ok(r.j.text.startsWith('본문입니다') && r.j.cut === true && r.j.text.length === 6000, 'Gmail 읽기(text/plain 우선, 6000자)');
r = await call('/connections/googlegmail', { op: 'read', id: '../x' }); ok(r.s === 400, '이상한 메일 id');
ok(g.calls.every((c) => !/send|modify|trash|delete|labels/.test(c)), 'Gmail 은 읽기 길만 쓴다');
r = await call('/connections/googledrive', { q: "내 '메모'" }); ok(r.j.items.length === 2 && r.j.items[0].link.startsWith('https://docs.google.com/') && r.j.items[1].link === '', 'Drive 찾기(이상한 줄 빼고, 이상한 링크는 비움)');
r = await call('/connections/googledrive', { op: 'read', id: FILE }); ok(r.j.text === '문서 글' && r.j.name === '메모', 'Drive 글 읽기(내보내기)');
r = await call('/connections/googledrive', { op: 'read', id: 'P'.repeat(25) }); ok(r.j.error === 'type', '글이 아닌 파일');
r = await call('/connections/googledocs', { id: DOC }); ok(r.j.text === '첫 줄\n칸' && r.j.name === '일기', 'Docs 읽기(표 안 글 포함)');
r = await call('/connections/googlesheets', { id: SHEET }); ok(r.j.rows.length === 3 && r.j.rows[1][1] === '3' && r.j.tabs.length === 2 && r.j.range === '시트1!A1:B2', 'Sheets 읽기');
r = await call('/connections/googlesheets', { id: SHEET, range: 'x;drop' }); ok(r.s === 400, '이상한 범위');
// 쓰기: Docs 는 읽기 권한뿐 → 거절
r = await call('/connections/googleplan', { kind: 'docappend', id: DOC, text: '덧붙임' }); ok(r.j.error === 'scope', '쓰기 권한이 없으면 계획도 안 만든다');
r = await call('/connections/put', { service: 'google', token: TOK }); g.scopes = [SC + 'gmail.readonly', SC + 'documents', SC + 'spreadsheets']; r = await call('/connections/put', { service: 'google', token: TOK }); ok(r.j.meta.ab.docs === 'rw' && r.j.meta.ab.drive === false, '권한이 바뀌면 다시 연결로 새로 읽는다');
r = await call('/connections/googledrive', { q: 'a' }); ok(r.j.error === 'scope', 'Drive 권한이 없으면 안 한다');
r = await call('/connections/googleplan', { kind: 'docappend', id: DOC, text: '  ' }); ok(r.j.status === 'blocked', '빈 글');
r = await call('/connections/googleplan', { kind: 'docappend', id: DOC, text: '오늘 한 일' }); const pd = r.j;
ok(pd.status === 'plan' && pd.title === '일기' && g.writes.length === 0, '덧붙이기 카드: 누르기 전엔 쓰지 않는다');
r = await call('/connections/googlerun', { kind: 'docappend', plan_id: pd.plan_id, hash: 'f'.repeat(64) }); ok(r.s === 410 && g.writes.length === 0, '지문이 다르면 거절');
r = await call('/connections/googlerun', { kind: 'sheetappend', plan_id: pd.plan_id, hash: pd.hash }); ok(r.s === 410 && g.writes.length === 0, '종류가 다르면 거절');
r = await call('/connections/googlerun', { kind: 'docappend', plan_id: pd.plan_id, hash: pd.hash }); ok(r.j.ok && g.writes[0].requests[0].insertText.location.index === 8 && g.writes[0].requests[0].insertText.text === '\n오늘 한 일', 'Docs 맨 끝에 덧붙인다(앞 글은 그대로)');
r = await call('/connections/googlerun', { kind: 'docappend', plan_id: pd.plan_id, hash: pd.hash }); ok(r.s === 409 && g.writes.length === 1, '두 번 눌러도 한 번만');
r = await call('/connections/googleplan', { kind: 'sheetappend', id: SHEET, range: '없는시트', rows: [['a']] }); ok(r.j.status === 'blocked', '없는 시트');
r = await call('/connections/googleplan', { kind: 'sheetappend', id: SHEET, rows: [] }); ok(r.j.status === 'blocked', '빈 행');
r = await call('/connections/googleplan', { kind: 'sheetappend', id: SHEET, rows: [['=IMPORTXML("x")', 5, null]] }); const ps = r.j;
ok(ps.status === 'plan' && ps.tab === '시트1' && ps.rows[0][1] === 5 && ps.rows[0][2] === '', '시트 덧붙이기 카드(첫 시트)');
r = await call('/connections/googlerun', { kind: 'sheetappend', plan_id: ps.plan_id, hash: ps.hash });
ok(r.j.ok && /valueInputOption=RAW/.test(g.writes[1].q) && /INSERT_ROWS/.test(g.writes[1].q) && g.writes[1].b.values[0][0] === '=IMPORTXML("x")' && g.writes[1].p.includes('시트1:append'), '값 그대로(RAW), 새 행으로(덮어쓰지 않는다)');
r = await call('/connections/googleplan', { kind: 'docappend', id: DOC, text: '나중에' }); const pl = r.j;
await call('/connections/put', { service: 'google', token: TOK });
r = await call('/connections/googlerun', { kind: 'docappend', plan_id: pl.plan_id, hash: pl.hash }); ok(r.j.error === 'changed' && g.writes.length === 2, '그새 연결을 바꿨으면 계획은 못 쓴다');
// ── Calendar·Slides ──
ok(abilities([SC + 'calendar.events']).calendar === 'rw' && abilities([SC + 'calendar.readonly']).calendar === 'r' && abilities([SC + 'presentations.readonly']).slides === 'r' && abilities([]).calendar === '', 'Calendar·Slides 권한 읽기');
r = await call('/connections/googlecalendar', {}); ok(r.j.error === 'scope', 'Calendar 권한이 없으면 안 한다');
g.scopes = [SC + 'calendar.events', SC + 'presentations.readonly', SC + 'documents', SC + 'spreadsheets'];
r = await call('/connections/put', { service: 'google', token: TOK }); ok(r.j.ok && /Calendar, Slides/.test(r.j.label) && r.j.meta.ab.calendar === 'rw', '연결(Calendar, Slides 가 이름에)');
r = await call('/connections/googlecalendar', { from: '2026-12-02T00:00:00+09:00', days: 3, q: '치과' });
ok(r.j.items.length === 2 && r.j.items[0].title === '치과' && r.j.items[0].where === '강남' && r.j.items[1].allDay === true && /timeMin=2026-12-01T15/.test(g.calQ) && /q=%EC%B9%98%EA%B3%BC/.test(g.calQ), '일정 보기(제목 없는 줄은 뺀다, 기본 캘린더만)');
r = await call('/connections/googlecalendar', { from: 'x;drop' }); ok(r.s === 400, '이상한 시작 시각');
r = await call('/connections/googleslides', { id: 'S'.repeat(25) }); ok(r.j.name === '발표' && r.j.text === '[1] 제목 슬라이드\n\n[3] 마지막 줄' && r.j.count === 3, 'Slides 글 읽기(빈 슬라이드는 빼고 번호는 유지)');
r = await call('/connections/googleslides', { id: '../x' }); ok(r.s === 400, '이상한 슬라이드 id');
const w0 = g.writes.length;
r = await call('/connections/googleplan', { kind: 'calevent', title: '', start: '2026-12-05T10:00:00+09:00' }); ok(r.j.status === 'blocked', '제목 없는 일정');
r = await call('/connections/googleplan', { kind: 'calevent', title: '회의', start: '2026-12-05T10:00' }); ok(r.j.status === 'blocked', '시간대 없는 시각은 거절');
r = await call('/connections/googleplan', { kind: 'calevent', title: '회의', start: '2026-12-05T10:00:00+09:00', end: '2026-12-05T09:00:00+09:00' }); ok(r.j.status === 'blocked', '끝이 시작보다 빠르면 거절');
r = await call('/connections/googleplan', { kind: 'calevent', title: '회의', start: '2026-12-05T10:00:00+09:00', end: '2026-12-05T11:00:00+09:00', where: '3층' }); const pc = r.j;
ok(pc.status === 'plan' && pc.title === '회의' && g.writes.length === w0, '일정 카드: 누르기 전엔 만들지 않는다');
r = await call('/connections/googlerun', { kind: 'calevent', plan_id: pc.plan_id, hash: pc.hash });
ok(r.j.ok && g.writes[w0].ev.summary === '회의' && g.writes[w0].ev.start.dateTime === '2026-12-05T10:00:00+09:00' && g.writes[w0].ev.location === '3층', '확인하면 기본 캘린더에 만든다');
r = await call('/connections/googlerun', { kind: 'calevent', plan_id: pc.plan_id, hash: pc.hash }); ok(r.s === 409 && g.writes.length === w0 + 1, '두 번 눌러도 한 번만');
r = await call('/connections/googleplan', { kind: 'calevent', title: '휴가', start: '2026-12-10', end: '2026-12-11' }); const pa = r.j;
r = await call('/connections/googlerun', { kind: 'calevent', plan_id: pa.plan_id, hash: pa.hash });
ok(pa.allDay === true && g.writes[w0 + 1].ev.start.date === '2026-12-10' && g.writes[w0 + 1].ev.end.date === '2026-12-12', '하루 종일 일정(끝 날짜는 다음 날로)');
ok(g.calls.filter((c) => /calendar/.test(c)).every((c) => !/DELETE|PATCH|PUT/.test(c) && !/\/calendars\/(?!primary)/.test(c)), '지우기·고치기 없음, 기본 캘린더만');
// Drive 새 글 파일 만들기: drive.file 권한이 있어야 하고, 확인 카드를 눌러야만 만든다
r = await call('/connections/googleplan', { kind: 'drivefile', name: '메모', text: '안녕' }); ok(r.j.error === 'scope' && r.j.need === 'put', 'drive.file 권한이 없으면 파일 만들기는 막힌다(읽기 권한만으로는 안 됨)');
g.scopes = [SC + 'drive.readonly', SC + 'drive.file', SC + 'documents', SC + 'spreadsheets', SC + 'calendar.events'];
r = await call('/connections/put', { service: 'google', token: TOK }); ok(r.j.ok && r.j.meta.ab.put === 'rw', 'drive.file 이 있으면 파일 만들기 권한');
ok(abilities([SC + 'drive.readonly']).put === '' && abilities([SC + 'drive']).put === 'rw', '읽기 전용 권한은 만들기 아님');
r = await call('/connections/googleplan', { kind: 'drivefile', name: '', text: 'x' }); ok(r.j.status === 'blocked', '이름 없는 파일');
r = await call('/connections/googleplan', { kind: 'drivefile', name: '메모', text: 'x'.repeat(20001) }); ok(r.j.status === 'blocked', '너무 긴 글');
ok(fileName('../a/b:c*.txt') === 'a b c .txt' && fileName('일기') === '일기.txt' && fileName('a.md') === 'a.md' && fileName('x.exe') === 'x.exe.txt' && fileName('...') === '' && fileName(5) === '', '파일 이름 다듬기');
const wf = g.writes.length;
r = await call('/connections/googleplan', { kind: 'drivefile', name: '오늘 메모', text: '안녕 Taloric' }); const pf = r.j;
ok(pf.status === 'plan' && pf.title === '오늘 메모.txt' && pf.preview === '안녕 Taloric' && g.writes.length === wf, '파일 카드: 누르기 전엔 만들지 않는다');
r = await call('/connections/googlerun', { kind: 'drivefile', plan_id: pf.plan_id, hash: pf.hash });
ok(r.j.ok && r.j.link.startsWith('https://drive.google.com/') && g.writes[wf].up.includes('"name":"오늘 메모.txt"') && g.writes[wf].up.includes('안녕 Taloric') && /^multipart\/related; boundary=tal/.test(g.writes[wf].ct) && g.writes[wf].q.includes('uploadType=multipart'), '확인하면 새 파일을 만든다');
r = await call('/connections/googlerun', { kind: 'drivefile', plan_id: pf.plan_id, hash: pf.hash }); ok(r.s === 409 && g.writes.length === wf + 1, '두 번 눌러도 한 번만');
ok(g.calls.filter((c) => /upload\/drive/.test(c)).every((c) => c.startsWith('POST')), '만들기는 새 파일 올리기 한 길뿐(덮어쓰기·지우기 없음)');
db.taloric_conn_log.push(...Array.from({ length: 30 }, () => ({ user_id: uid, service: 'google', kind: 'write', ref: 'x', created_at: new Date().toISOString() })));
r = await call('/connections/googleplan', { kind: 'docappend', id: DOC, text: '한도' }); ok(r.s === 429, '하루 한도');
ok(!JSON.stringify(db.taloric_plans).includes(SEC) && !JSON.stringify(db.taloric_plans).includes(RT) && !JSON.stringify(db.taloric_conn_log).includes('AT-1'), '계획과 기록에 토큰이 없다');
await call('/connections/remove', { service: 'google' }); r = await call('/connections/googlegmail', { q: 'x' }); ok(r.j.error === 'unlinked', '해제하면 연결 없음');
console.log('googleconn.test.mjs OK (' + n + ')');
