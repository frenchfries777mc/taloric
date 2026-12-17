// 전용 계정 금고. Taloric 전용 사이트 계정(아이디·비밀번호)을 이 서버에만 둔다.
// - Worker·DB·저장소·로그·AI 답에는 비밀번호가 없다. 관리자가 연결 화면에서 넣으면 Worker 는 그대로 이 서버로 넘기기만 하고 아무 데도 남기지 않는다.
// - 파일(TOOLS_ACCOUNTS_FILE, 기본 /var/lib/taloric-tools/accounts.json)은 서비스 사용자만 읽고(0600),
//   안의 값은 읽기용 비밀 값(ORACLE_TOKEN)에서 만든 열쇠로 한 번 더 암호화한다(파일이 백업 등으로 새어도 그대로는 못 읽는다).
// - 비밀번호를 읽는 곳은 browser 도구가 로그인 칸에 넣을 때 하나뿐이다. list 같은 길은 "계정이 있는지"만 안다.
import crypto from 'node:crypto';
import { readFileSync, writeFileSync, renameSync, mkdirSync, existsSync, chmodSync } from 'node:fs';
import { dirname } from 'node:path';

const CTRL = /[\u0000-\u001f\u007f]/;
export const credOk = (v) => typeof v === 'string' && v.length >= 1 && v.length <= 200 && !CTRL.test(v);
const SITE = /^[a-z][a-z0-9-]{1,23}$/;

export function makeVault(file, secret) {
  const sec = String(secret || '');
  const usable = sec.length >= 16 && !!file;
  const key = usable ? Buffer.from(crypto.hkdfSync('sha256', Buffer.from(sec), Buffer.from('taloric-acct-salt'), Buffer.from('taloric-acct-v1'), 32)) : null;
  const read = () => {
    try { const j = JSON.parse(readFileSync(file, 'utf8')); return j && j.v === 1 && j.items && typeof j.items === 'object' ? j.items : {}; }
    catch (e) { return {}; }
  };
  const write = (items) => {
    mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
    const tmp = file + '.tmp' + process.pid;
    writeFileSync(tmp, JSON.stringify({ v: 1, items }), { mode: 0o600 });
    try { chmodSync(tmp, 0o600); } catch (e) { /* 지원 안 하는 파일 시스템 */ }
    renameSync(tmp, file);
  };
  const seal = (site, obj) => {
    const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', key, iv);
    c.setAAD(Buffer.from(site));
    const ct = Buffer.concat([c.update(JSON.stringify(obj), 'utf8'), c.final()]);
    return { iv: iv.toString('base64'), tag: c.getAuthTag().toString('base64'), ct: ct.toString('base64') };
  };
  const open = (site, it) => {
    try {
      const d = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(it.iv, 'base64'));
      d.setAAD(Buffer.from(site)); d.setAuthTag(Buffer.from(it.tag, 'base64'));
      const o = JSON.parse(Buffer.concat([d.update(Buffer.from(it.ct, 'base64')), d.final()]).toString('utf8'));
      return credOk(o.user) && credOk(o.pass) ? { user: o.user, pass: o.pass } : null;
    } catch (e) { return null; }   // 열쇠가 바뀌었거나 파일이 망가졌으면 없는 것으로 본다
  };
  return {
    usable,
    has(site) { return usable && SITE.test(site) && !!read()[site] && !!open(site, read()[site]); },
    get(site) { if (!usable || !SITE.test(site)) return null; const it = read()[site]; return it ? open(site, it) : null; },
    set(site, user, pass) {
      if (!usable) throw Object.assign(new Error('vault off'), { status: 503 });
      if (!SITE.test(site) || !credOk(user) || !credOk(pass)) throw Object.assign(new Error('bad'), { status: 400 });
      const items = read(); items[site] = seal(site, { user, pass }); write(items);
    },
    del(site) {
      if (!usable || !SITE.test(site)) return false;
      const items = read(); if (!items[site]) return false;
      delete items[site]; write(items); return true;
    },
    exists() { return existsSync(file); }
  };
}

const cache = new Map();
// 환경에서 금고를 만든다(도구들이 같은 파일을 같은 열쇠로 연다)
export function vaultFor(env = process.env, deps = {}) {
  const file = deps.file || env.TOOLS_ACCOUNTS_FILE || '/var/lib/taloric-tools/accounts.json';
  const secret = deps.secret || env.ORACLE_TOOLS_TOKEN || env.ORACLE_TOKEN || '';
  const k = file + '|' + crypto.createHash('sha256').update(String(secret)).digest('hex');
  if (!cache.has(k)) cache.set(k, makeVault(file, secret));
  return cache.get(k);
}
