// Supabase SQL 연결 (/connections/sqlschema, sqlplan, sqlrun). 사용자가 붙여넣은 범위 좁은 토큰(sbp_…)으로 Supabase 관리 API 를 부른다.
// 설계: /taloric-connectors/design.md §6. 원칙:
//  ① AI 는 SQL 글만 쓴다. 읽기인지 쓰기인지, 막을지는 아래 classifySql(코드)이 정한다. 읽기는 읽기 전용 길(/database/query/read-only)로 바로, 쓰기는 확인 카드(계획+지문)를 눌러야만 한다.
//  ② 한 번에 문장 하나. DROP·TRUNCATE·GRANT·RLS 끄기·확장 설치·역할·함수 만들기·COPY·파일 읽기는 막는다. DELETE 는 WHERE 가 있고 세어 본 행이 한도 이하일 때만, 항상 빨강 카드.
//  ③ 결과는 행 50개까지, 이름이 password·token·secret·key 같은 열은 가린다. 결과는 화면에만 가고 AI 에게 돌려주지 않는다.
//  ④ Taloric 자기 DB 는 어떤 토큰으로도 고를 수 없다(목록에서 뺀다).
import { registerProvider, registerRoute, loadToken, createPlan, takePlan, finishPlan, logAct, countToday } from './connections.js';

export const SQL_LIMITS = { sqlChars: 8000, rows: 50, cell: 200, deleteMax: 100, writeDay: 30, readDay: 150, schemaChars: 6000, timeoutMs: 25000, projects: 10 };
const SELF_REFS = ['kebsbuvuutilitwlvxzv'];
const REF_RE = /^[a-z]{20}$/;
const API = 'https://api.supabase.com';

// ---------------- SQL 읽기 ----------------
// 글자 수를 그대로 둔 채 주석은 공백으로, 문자열 안은 '~' 로 바꾼다(그래서 code 의 자리가 원문의 자리와 같다).
export function blank(sql) {
  const s = String(sql); let out = '', i = 0;
  while (i < s.length) {
    const c = s[i], n = s[i + 1];
    if (c === '-' && n === '-') { while (i < s.length && s[i] !== '\n') { out += ' '; i++; } continue; }
    if (c === '/' && n === '*') { let depth = 0; while (i < s.length) { if (s[i] === '/' && s[i + 1] === '*') { depth++; out += '  '; i += 2; } else if (s[i] === '*' && s[i + 1] === '/') { depth--; out += '  '; i += 2; if (!depth) break; } else { out += s[i] === '\n' ? '\n' : ' '; i++; } } if (depth > 0) return { code: out, open: true }; continue; }
    if (c === "'") {
      const esc = /[eE]$/.test(out) && !/\w[eE]$/.test(out);   // E'...' 는 \ 로 따옴표를 피할 수 있다
      out += c; i++;
      while (i < s.length) { if (esc && s[i] === '\\' && i + 1 < s.length) { out += '~~'; i += 2; continue; } if (s[i] === "'") { if (s[i + 1] === "'") { out += '~~'; i += 2; continue; } break; } out += s[i] === '\n' ? '\n' : '~'; i++; }
      if (i < s.length) { out += "'"; i++; } else return { code: out, open: true };
      continue;
    }
    if (c === '"') {
      out += c; i++;
      while (i < s.length && s[i] !== '"') { out += s[i]; i++; }
      if (i < s.length) { out += '"'; i++; } else return { code: out, open: true };
      continue;
    }
    if (c === '$') {
      const m = /^\$([A-Za-z_]\w*)?\$/.exec(s.slice(i));
      if (m) {
        const end = s.indexOf(m[0], i + m[0].length);
        if (end < 0) return { code: out, open: true };
        out += m[0] + s.slice(i + m[0].length, end).replace(/[^\n]/g, '~') + m[0]; i = end + m[0].length; continue;
      }
    }
    out += c; i++;
  }
  return { code: out, open: false };
}
// 괄호 밖(깊이 0)에서 단어가 처음 나오는 자리. from 부터 찾는다. 없으면 -1.
export function topLevel(code, word, from) {
  const re = new RegExp('\\b' + word + '\\b', 'gi'); let depth = 0, last = from || 0;
  const marks = []; for (let i = last; i < code.length; i++) { if (code[i] === '(') depth++; else if (code[i] === ')') depth = Math.max(0, depth - 1); marks[i] = depth; }
  let m; re.lastIndex = from || 0;
  while ((m = re.exec(code))) if (!marks[m.index]) return m.index;
  return -1;
}
const BLOCK = [
  [/\b(GRANT|REVOKE)\b/i, '권한을 바꾸는 문장은 쓸 수 없어요.'],
  [/\b(DROP|TRUNCATE)\b/i, 'DROP·TRUNCATE 는 아직 쓸 수 없어요.'],
  [/\bCREATE\s+(?:OR\s+REPLACE\s+)?(?:EXTENSION|ROLE|USER|FUNCTION|PROCEDURE|TRIGGER|EVENT|PUBLICATION|SUBSCRIPTION|SERVER|FOREIGN|LANGUAGE|AGGREGATE|OPERATOR|CAST|RULE)\b/i, '확장·역할·함수·트리거를 만드는 문장은 쓸 수 없어요.'],
  [/\bALTER\s+(?:ROLE|USER|SYSTEM|DATABASE|EXTENSION|DEFAULT|FUNCTION|PROCEDURE|SCHEMA|PUBLICATION|SUBSCRIPTION|EVENT|TRIGGER)\b/i, '역할·확장·함수·시스템 설정을 바꾸는 문장은 쓸 수 없어요.'],
  [/\b(?:DISABLE|NO\s+FORCE)\s+ROW\s+LEVEL\s+SECURITY\b/i, 'RLS 를 끄는 문장은 쓸 수 없어요.'],
  [/\bSECURITY\s+DEFINER\b/i, 'SECURITY DEFINER 는 쓸 수 없어요.'],
  [/\bSET\s+(?:LOCAL\s+|SESSION\s+)?(?:ROLE|SESSION|AUTHORIZATION)\b/i, '역할을 바꾸는 문장은 쓸 수 없어요.'],
  [/\b(?:pg_read_file|pg_read_binary_file|pg_ls_dir|pg_stat_file|pg_sleep|pg_terminate_backend|pg_cancel_backend|pg_reload_conf|lo_import|lo_export|lo_from_bytea|dblink\w*|set_config|pg_authid|pg_shadow|pg_file_settings|pg_hba_file_rules)\b/i, '서버 안쪽을 건드리는 함수는 쓸 수 없어요.'],
  [/\bvault\s*\./i, '비밀 보관함(vault)은 읽을 수 없어요.']
];
// 돌려주는 값: { ok:true, kind:'read'|'insert'|'update'|'delete'|'ddl', table, red, count? } 또는 { ok:false, why }
export function classifySql(sqlIn) {
  const sql = String(sqlIn == null ? '' : sqlIn).trim();
  if (!sql) return { ok: false, why: 'SQL 이 비어 있어요.' };
  if (sql.length > SQL_LIMITS.sqlChars) return { ok: false, why: 'SQL 이 너무 길어요.' };
  const b = blank(sql);
  if (b.open) return { ok: false, why: 'SQL 의 따옴표나 주석이 닫히지 않았어요.' };
  const code = b.code;
  const semi = code.replace(/;\s*$/, '');
  if (semi.indexOf(';') >= 0) return { ok: false, why: '한 번에 문장 하나만 실행할 수 있어요.' };
  const text = sql.replace(/;\s*$/, '');
  const c = semi.trim();
  if (!c) return { ok: false, why: 'SQL 이 비어 있어요.' };
  for (const [re, why] of BLOCK) if (re.test(c)) return { ok: false, why };
  const first = (/^[A-Za-z]+/.exec(c) || [''])[0].toUpperCase();
  const tbl = (re) => { const m = re.exec(c); return m ? m[1].replace(/"/g, '').slice(0, 80) : ''; };
  if (first === 'SELECT' || first === 'VALUES' || first === 'TABLE' || first === 'SHOW' || first === 'WITH' || first === 'EXPLAIN') {
    if (first === 'EXPLAIN' && /\bANALYZE\b/i.test(c)) return { ok: false, why: 'EXPLAIN ANALYZE 는 실제로 실행하므로 쓸 수 없어요.' };
    if (first === 'WITH' && /\b(?:INSERT|UPDATE|DELETE|MERGE)\b/i.test(c)) return { ok: false, why: 'WITH 안에서 바꾸는 문장은 쓸 수 없어요.' };
    if (/\bINTO\b/i.test(c) && first !== 'EXPLAIN') return { ok: false, why: 'SELECT INTO 는 새 표를 만들어서 쓸 수 없어요.' };
    if (/\bFOR\s+(?:NO\s+KEY\s+)?(?:UPDATE|SHARE|KEY\s+SHARE)\b/i.test(c)) return { ok: false, why: '잠금을 거는 SELECT 는 쓸 수 없어요.' };
    return { ok: true, kind: 'read', table: '', red: false, text };
  }
  if (first === 'INSERT') { if (/\bON\s+CONFLICT\b[\s\S]*\bDO\s+UPDATE\b/i.test(c)) return { ok: true, kind: 'insert', table: tbl(/^INSERT\s+INTO\s+([\w."]+)/i), red: false, text, upsert: true }; return { ok: true, kind: 'insert', table: tbl(/^INSERT\s+INTO\s+([\w."]+)/i), red: false, text }; }
  if (first === 'UPDATE') {
    const table = tbl(/^UPDATE\s+(?:ONLY\s+)?([\w."]+)/i), w = topLevel(c, 'WHERE');
    return { ok: true, kind: 'update', table, red: w < 0, noWhere: w < 0, text };
  }
  if (first === 'DELETE') {
    const table = tbl(/^DELETE\s+FROM\s+(?:ONLY\s+)?([\w."]+)/i), w = topLevel(c, 'WHERE');
    if (w < 0) return { ok: false, why: 'WHERE 없는 DELETE 는 쓸 수 없어요.' };
    if (topLevel(c, 'USING') >= 0) return { ok: false, why: 'USING 이 있는 DELETE 는 아직 쓸 수 없어요.' };
    return { ok: true, kind: 'delete', table, red: true, text };
  }
  if (/^CREATE\s+(?:OR\s+REPLACE\s+)?(?:TEMP(?:ORARY)?\s+|UNLOGGED\s+)?(?:TABLE|UNIQUE\s+INDEX|INDEX|VIEW|MATERIALIZED\s+VIEW|SEQUENCE|TYPE|POLICY|SCHEMA)\b/i.test(c)) return { ok: true, kind: 'ddl', table: tbl(/\b(?:TABLE|VIEW|SEQUENCE|TYPE|SCHEMA)\s+(?:IF\s+NOT\s+EXISTS\s+)?([\w."]+)/i), red: false, text };
  if (/^ALTER\s+TABLE\b/i.test(c)) return { ok: true, kind: 'ddl', table: tbl(/^ALTER\s+TABLE\s+(?:IF\s+EXISTS\s+)?(?:ONLY\s+)?([\w."]+)/i), red: false, text };
  if (/^COMMENT\s+ON\b/i.test(c)) return { ok: true, kind: 'ddl', table: '', red: false, text };
  return { ok: false, why: '이 종류의 문장은 아직 쓸 수 없어요.' };
}
// 영향 행 수를 읽기로 세어 볼 SQL. 못 만들면 null.
export function countSql(cl) {
  if (!cl || !cl.ok || !cl.table) return null;
  const b = blank(cl.text), c = b.code;
  if (cl.kind === 'update' || cl.kind === 'delete') {
    if (cl.kind === 'update' && topLevel(c, 'FROM') >= 0) return null;   // UPDATE … FROM 은 세기 어렵다
    const w = topLevel(c, 'WHERE'); let tail = w < 0 ? '' : cl.text.slice(w + 5);
    const r = topLevel(blank(tail).code, 'RETURNING'); if (r >= 0) tail = tail.slice(0, r);
    return 'select count(*)::int as n from ' + cl.table + (tail.trim() ? ' where ' + tail.trim() : '');
  }
  return null;
}
const SECRET_COL = /(?:^|_)(?:pass(?:word)?|pwd|passwd|token|secret|hash|salt|jwt|otp|credential|api_?key|private_?key|key)(?:$|_)|pass(?:word)|secret|token/i;
export function maskRows(rows) {
  const arr = (Array.isArray(rows) ? rows : []).filter((r) => r && typeof r === 'object' && !Array.isArray(r));
  const cols = []; arr.slice(0, SQL_LIMITS.rows).forEach((r) => Object.keys(r).forEach((k) => { if (!cols.includes(k) && cols.length < 40) cols.push(k); }));
  const cell = (k, v) => {
    if (v == null) return null;
    if (SECRET_COL.test(k)) return '••••';
    let t = typeof v === 'object' ? JSON.stringify(v) : String(v);
    if (t.length > SQL_LIMITS.cell) t = t.slice(0, SQL_LIMITS.cell) + '…';
    return t;
  };
  return { cols, rows: arr.slice(0, SQL_LIMITS.rows).map((r) => cols.map((k) => cell(k, r[k]))), more: Math.max(0, arr.length - SQL_LIMITS.rows) };
}

// ---------------- 관리 API ----------------
async function mgmt(token, method, path, body) {
  const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), SQL_LIMITS.timeoutMs);
  try {
    const r = await fetch(API + path, { method, headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined, signal: ctl.signal, redirect: 'manual' });
    const j = await r.json().catch(() => null);
    return { s: r.status, j };
  } catch (e) { return { s: 0, j: null }; } finally { clearTimeout(timer); }
}
const selfRefs = (env) => { const out = SELF_REFS.slice(); const m = /^https:\/\/([a-z]{20})\.supabase\.co/.exec(String(env && env.SUPABASE_URL || '')); if (m) out.push(m[1]); return out; };
const proj = (p) => ({ ref: String(p.id || p.ref || ''), name: String(p.name || '').slice(0, 60) });
registerProvider('supabase', {
  name: 'Supabase',
  async check(token, env) {
    if (!/^sbp_[A-Za-z0-9_]{20,}$/.test(token)) throw new Error('shape');
    const r = await mgmt(token, 'GET', '/v1/projects');
    if (r.s !== 200 || !Array.isArray(r.j)) throw new Error('rejected');
    const self = selfRefs(env), list = r.j.map(proj).filter((p) => REF_RE.test(p.ref) && !self.includes(p.ref)).slice(0, SQL_LIMITS.projects);
    if (!list.length) throw new Error('empty');
    return { label: list.length === 1 ? list[0].name : '프로젝트 ' + list.length + '개', tooWide: list.length > 1, meta: { projects: list } };
  }
});

// ---------------- 길 ----------------
const str = (v, n) => (typeof v === 'string' ? v.slice(0, n) : '');
async function session(env, d, uid, ref) {
  const c = await loadToken(env, d, uid, 'supabase');
  if (!c) return { err: { body: { error: 'unlinked' } } };
  const projects = Array.isArray(c.meta.projects) ? c.meta.projects : [];
  const p = projects.find((x) => x.ref === ref) || (!ref && projects.length === 1 ? projects[0] : null);
  if (!p || !REF_RE.test(p.ref) || selfRefs(env).includes(p.ref)) return { err: { body: { error: 'project', projects } } };
  return { c, p, projects };
}
const failOf = (r) => (r.s === 401 || r.s === 403 ? 'denied' : r.s === 429 ? 'limit' : r.s === 0 ? 'net' : 'upstream');
const sqlMsg = (j) => (j && typeof j.message === 'string' ? j.message.slice(0, 240) : '');

async function schema(env, d, uid, b) {
  const S = await session(env, d, uid, str(b.project, 30)); if (S.err) return S.err;
  const q = "select table_name, column_name, data_type from information_schema.columns where table_schema = 'public' order by table_name, ordinal_position limit 600";
  const r = await mgmt(S.c.token, 'POST', '/v1/projects/' + S.p.ref + '/database/query/read-only', { query: q });
  if (r.s < 200 || r.s >= 300 || !Array.isArray(r.j)) return { body: { error: failOf(r) } };
  const by = new Map(); r.j.forEach((x) => { if (!x || !x.table_name) return; if (!by.has(x.table_name)) by.set(x.table_name, []); by.get(x.table_name).push(x.column_name + ' ' + x.data_type); });
  let out = ''; by.forEach((cols, t) => { if (out.length < SQL_LIMITS.schemaChars) out += t + '(' + cols.join(', ') + ')\n'; });
  return { body: { project: S.p, projects: S.projects, schema: out.slice(0, SQL_LIMITS.schemaChars) } };
}
async function plan(env, d, uid, b) {
  const S = await session(env, d, uid, str(b.project, 30)); if (S.err) return S.err;
  const sql = str(b.sql, SQL_LIMITS.sqlChars + 1), undo = str(b.undo, 2000), cl = classifySql(sql);
  if (!cl.ok) return { body: { status: 'blocked', why: cl.why } };
  const url = '/v1/projects/' + S.p.ref + '/database/query';
  if (cl.kind === 'read') {
    if ((await countToday(env, d, uid, 'supabase', 'read')) >= SQL_LIMITS.readDay) return { s: 429, body: { error: 'limit' } };
    const r = await mgmt(S.c.token, 'POST', url + '/read-only', { query: cl.text });
    await logAct(env, d, uid, 'supabase', 'read', S.p.name + ': ' + cl.text.replace(/\s+/g, ' ').slice(0, 60)).catch(() => null);
    if (r.s < 200 || r.s >= 300) return { body: r.s === 400 ? { status: 'error', msg: sqlMsg(r.j) } : { error: failOf(r) } };
    const m = maskRows(r.j);
    return { body: { status: 'rows', project: S.p.name, cols: m.cols, rows: m.rows, more: m.more } };
  }
  if ((await countToday(env, d, uid, 'supabase', 'write')) >= SQL_LIMITS.writeDay) return { s: 429, body: { error: 'limit' } };
  let est = null;
  const cs = countSql(cl);
  if (cs) { const r = await mgmt(S.c.token, 'POST', url + '/read-only', { query: cs }); if (r.s >= 200 && r.s < 300 && Array.isArray(r.j) && r.j[0] && Number.isFinite(Number(r.j[0].n))) est = Number(r.j[0].n); else if (r.s === 400) return { body: { status: 'error', msg: sqlMsg(r.j) } }; }
  if (cl.kind === 'delete' && (est == null || est > SQL_LIMITS.deleteMax)) return { body: { status: 'blocked', why: est == null ? '지울 행 수를 세지 못해서 실행할 수 없어요.' : '지울 행이 ' + est + '개예요. 한 번에 ' + SQL_LIMITS.deleteMax + '개까지만 지울 수 있어요.' } };
  const payload = { ref: S.p.ref, project: S.p.name, sql: cl.text, op: cl.kind, table: cl.table, red: !!cl.red, est, undo: cl.kind === 'ddl' || cl.kind === 'insert' ? undo : '', rev: S.c.rev };
  const pl = await createPlan(env, d, uid, { service: 'supabase', kind: 'sql', payload });
  return { body: { status: 'plan', plan_id: pl.id, hash: pl.hash, project: S.p.name, op: cl.kind, table: cl.table, sql: cl.text, red: !!cl.red, noWhere: !!cl.noWhere, est, undo: payload.undo } };
}
async function run(env, d, uid, b) {
  const name = str(b.confirm, 80).trim().toLowerCase();
  const t = await takePlan(env, d, uid, str(b.plan_id, 60), { service: 'supabase', kind: 'sql', hash: str(b.hash, 80), verify: (p) => (p.red && name !== String(p.project).toLowerCase() ? 'confirm' : '') });
  if (t.error) return { s: t.error === 'used' ? 409 : t.error === 'confirm' ? 400 : 410, body: { error: t.error } };
  const p = t.payload, fail = async (e) => { await finishPlan(env, d, t.id, false, { error: e }).catch(() => null); return { body: { error: e } }; };
  const c = await loadToken(env, d, uid, 'supabase');
  if (!c || c.rev !== p.rev || !(c.meta.projects || []).some((x) => x.ref === p.ref) || selfRefs(env).includes(p.ref)) return fail('changed');
  const cl = classifySql(p.sql); if (!cl.ok || cl.kind === 'read') return fail('changed');   // 저장된 계획도 한 번 더 코드로 본다
  const r = await mgmt(c.token, 'POST', '/v1/projects/' + p.ref + '/database/query', { query: p.sql });
  if (r.s < 200 || r.s >= 300) { const msg = r.s === 400 ? sqlMsg(r.j) : ''; await finishPlan(env, d, t.id, false, { error: r.s === 400 ? 'sql' : failOf(r) }).catch(() => null); return { body: r.s === 400 ? { error: 'sql', msg } : { error: failOf(r) } }; }
  await logAct(env, d, uid, 'supabase', 'write', p.op + ' ' + p.table + ' @' + p.project).catch(() => null);
  await finishPlan(env, d, t.id, true, { op: p.op, table: p.table }).catch(() => null);
  const m = Array.isArray(r.j) && r.j.length ? maskRows(r.j) : null;
  return { body: { ok: true, project: p.project, op: p.op, table: p.table, cols: m ? m.cols : [], rows: m ? m.rows : [], more: m ? m.more : 0 } };
}
registerRoute('sqlschema', schema);
registerRoute('sqlplan', plan);
registerRoute('sqlrun', run);
