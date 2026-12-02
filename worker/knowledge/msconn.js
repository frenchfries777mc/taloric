// Microsoft 연결 (/connections/msread). Outlook 캘린더의 일정과 OneDrive 의 파일을 읽는다(읽기만 한다. 일정·파일을 만들거나 고치거나 지우는 일은 없다).
// 권한: offline_access, User.Read, Calendars.Read, Files.Read. 개인 계정(outlook.com, live.com)과 회사·학교 계정이 같이 된다(common 엔드포인트).
// 로그인+허용으로 받은 「앱ID:앱시크릿:리프레시토큰」을 저장하고 쓸 때마다 새 액세스 토큰을 받는다(oaref.js). Microsoft 는 리프레시 토큰을 새로 주므로 바뀌면 저장한다.
// 확인 못 한 것: 실제 계정 시험(경로는 공식 Graph 문서의 /me, /me/calendarView, /me/drive/… 를 따랐다).
import { registerProvider, registerRoute, loadToken } from './connections.js';
import { accessOf, splitRef, http, failOf, str, limiter } from './oaref.js';

export const MS_LIMITS = { events: 30, files: 30, textMax: 30000, days: 31, readMin: 20 };
export const MS_SCOPE = 'offline_access User.Read Calendars.Read Files.Read';
export const MS_REFRESH = { url: 'https://login.microsoftonline.com/common/oauth2/v2.0/token', basic: false, scope: MS_SCOPE };
const API = 'https://graph.microsoft.com/v1.0';
const ok = limiter(MS_LIMITS.readMin);
const get = (at, path, extra, wantText) => http(API + path, { headers: { authorization: 'Bearer ' + at, ...(extra || {}) } }, wantText);
const FILE_HOST = /(^|\.)(sharepoint\.com|1drv\.com|onedrive\.com|microsoftpersonalcontent\.com|live\.com|office\.com|office365\.com)$/i;
const TEXT_EXT = /\.(txt|md|csv|json|log|html?|xml|ya?ml|ini|tsv|rtf)$/i;

registerProvider('microsoft', {
  name: 'Microsoft',
  async check(token) {
    if (!splitRef(token)) throw new Error('shape');
    const at = await accessOf(token, MS_REFRESH); if (!at) throw new Error('rejected');
    const r = await get(at, '/me?$select=displayName'); if (r.s !== 200 || !r.j) throw new Error('rejected');
    return { label: str(r.j.displayName, 80) || 'Microsoft', meta: {} };   // 이메일 주소는 저장하지 않는다
  }
});

const file = (x) => ({ name: str(x.name, 200), folder: !!x.folder, size: Number(x.size) || 0, modified: str(x.lastModifiedDateTime, 30), id: /^[\w!-]{4,200}$/.test(str(x.id, 200)) ? x.id : '' });
// 질문마다 서버가 정한 길로만 간다: kind calendar(오늘부터 days 일), files(q 로 찾기 또는 최근 파일), read(files 로 얻은 id 의 글 파일 내용)
async function read(env, d, uid, b) {
  const c = await loadToken(env, d, uid, 'microsoft');
  if (!c) return { body: { error: 'unlinked' } };
  if (!ok(uid)) return { s: 429, body: { error: 'limit' } };
  const kind = str(b.kind, 10);
  if (!['calendar', 'files', 'read'].includes(kind)) return { s: 400, body: { error: 'bad' } };
  const at = await accessOf(c.token, MS_REFRESH, { env, d, uid, service: 'microsoft' }); if (!at) return { body: { error: 'denied' } };
  if (kind === 'calendar') {
    const days = Math.min(Math.max(parseInt(b.days, 10) || 7, 1), MS_LIMITS.days), from = new Date(), to = new Date(from.getTime() + days * 86400000);
    const r = await get(at, '/me/calendarView?startDateTime=' + encodeURIComponent(from.toISOString()) + '&endDateTime=' + encodeURIComponent(to.toISOString()) + '&$top=' + MS_LIMITS.events + '&$orderby=start/dateTime&$select=subject,start,end,location,isAllDay,isCancelled', { prefer: 'outlook.timezone="Asia/Seoul"' });
    if (r.s !== 200 || !r.j || !Array.isArray(r.j.value)) return { body: { error: failOf(r) } };
    return { body: { days, items: r.j.value.filter((e) => !e.isCancelled).map((e) => ({ title: str(e.subject, 200) || '(제목 없음)', start: str(e.start && e.start.dateTime, 30), end: str(e.end && e.end.dateTime, 30), allDay: !!e.isAllDay, where: str(e.location && e.location.displayName, 120) })) } };
  }
  if (kind === 'files') {
    const q = str(b.q, 100).trim().replace(/['"\\()]/g, ' ').trim();
    const r = q ? await get(at, "/me/drive/root/search(q='" + encodeURIComponent(q) + "')?$top=" + MS_LIMITS.files + '&$select=id,name,size,folder,lastModifiedDateTime') : await get(at, '/me/drive/recent?$top=' + MS_LIMITS.files);
    if (r.s !== 200 || !r.j || !Array.isArray(r.j.value)) return { body: { error: failOf(r) } };
    return { body: { q, items: r.j.value.map(file).filter((x) => x.name) } };
  }
  const id = str(b.id, 200);
  if (!/^[\w!-]{4,200}$/.test(id)) return { s: 400, body: { error: 'bad' } };
  const m = await get(at, '/me/drive/items/' + encodeURIComponent(id) + '?$select=name,size,folder');
  if (m.s !== 200 || !m.j) return { body: { error: failOf(m) } };
  if (m.j.folder || !TEXT_EXT.test(str(m.j.name, 200))) return { body: { status: 'notext', name: str(m.j.name, 200) } };   // 글 파일만 읽는다(사진·문서 파일은 안 읽는다)
  if ((Number(m.j.size) || 0) > 2000000) return { body: { status: 'big', name: str(m.j.name, 200) } };
  // 내용 주소는 다른 곳으로 넘어간다(302). 주소가 https 이고 Microsoft 파일 서버일 때만 한 번 따라가며, 그때는 토큰을 보내지 않는다.
  let r = await http(API + '/me/drive/items/' + encodeURIComponent(id) + '/content', { headers: { authorization: 'Bearer ' + at } }, true);
  if (r.s === 301 || r.s === 302 || r.s === 307) {
    let u = null; try { u = new URL(r.loc); } catch (e) { u = null; }
    if (!u || u.protocol !== 'https:' || !FILE_HOST.test(u.hostname)) return { body: { error: 'upstream' } };
    r = await http(u.toString(), {}, true);
  }
  if (r.s !== 200) return { body: { error: failOf(r) } };
  const t = r.t;
  return { body: { status: 'ok', name: str(m.j.name, 200), text: t.slice(0, MS_LIMITS.textMax), cut: t.length > MS_LIMITS.textMax } };
}
registerRoute('msread', read);
