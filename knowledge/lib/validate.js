// 올리기 전 검사: 모양 검사, 비공개 글 걸러내기, 비밀처럼 보이는 내용 찾기.
'use strict';
const crypto = require('crypto');

const CATEGORY_MAP = { '위키': 'wiki', '사이트 안내': 'site', '게임': 'game', wiki: 'wiki', site: 'site', game: 'game' };
const ID_RE = /^[A-Za-z0-9._\-\/@]{1,200}$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const DEFAULT_URL_PREFIXES = ['https://frenchfries777.com/'];

// 비밀처럼 보이는 모양. 하나라도 걸리면 그 글은 올리지 않고 보고한다.
const SECRET_PATTERNS = [
  ['jwt', /eyJ[A-Za-z0-9_-]{15,}\.[A-Za-z0-9_-]{15,}/],
  ['supabase_key', /sb_(publishable|secret)_[A-Za-z0-9_-]{8,}/],
  ['service_role', /service[_ -]?role/i],
  ['openai_key', /\bsk-[A-Za-z0-9_-]{16,}/],
  ['anthropic_key', /\bsk-ant-[A-Za-z0-9_-]{8,}/],
  ['github_token', /\b(ghp|gho|ghs|github_pat)_[A-Za-z0-9_]{16,}/],
  ['aws_key', /\bAKIA[0-9A-Z]{16}\b/],
  ['private_key', /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
  ['bearer', /\bBearer\s+[A-Za-z0-9._~+\/-]{20,}/],
  ['email', /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+\.[A-Za-z]{2,}/],
  ['long_hex', /\b[0-9a-f]{32,}\b/i],
  ['private_ip', /\b(10\.\d{1,3}|192\.168|172\.(1[6-9]|2\d|3[01]))\.\d{1,3}\.\d{1,3}\b/]
];

function scanSecrets(text) {
  const hits = [];
  for (const [name, re] of SECRET_PATTERNS) {
    const m = re.exec(text);
    if (m) hits.push({ name, sample: m[0].slice(0, 4) + '…' });   // 본문 전체를 로그에 남기지 않는다
  }
  return hits;
}

function contentHash(d) {
  return crypto.createHash('sha256').update(JSON.stringify([d.id, d.category, d.title, d.url, d.lang, d.text])).digest('hex');
}

// 글 하나 검사. { ok:true, doc } | { ok:false, kind:'invalid'|'private'|'secret', reason }
function validateDoc(x, opts) {
  opts = opts || {};
  const prefixes = opts.urlPrefixes || DEFAULT_URL_PREFIXES;
  if (!x || typeof x !== 'object') return { ok: false, kind: 'invalid', reason: '글이 객체가 아니에요' };
  const id = typeof x.id === 'string' ? x.id : '';
  const fail = (kind, reason) => ({ ok: false, kind, id, reason });
  if (!ID_RE.test(id)) return fail('invalid', 'id 모양이 틀려요');
  if (x.private === true || (x.visibility != null && x.visibility !== 'public')) return fail('private', '공개 글이 아니에요');
  const category = CATEGORY_MAP[x.category];
  if (!category) return fail('invalid', '모르는 분류: ' + JSON.stringify(x.category));
  if (typeof x.title !== 'string' || !x.title.trim() || x.title.length > 200) return fail('invalid', '제목이 없거나 너무 길어요');
  if (typeof x.url !== 'string' || !prefixes.some((p) => x.url.startsWith(p))) return fail('invalid', '주소가 허용된 사이트가 아니에요');
  if (typeof x.lang !== 'string' || !/^[a-z]{2,3}$/.test(x.lang)) return fail('invalid', 'lang 모양이 틀려요');
  if (typeof x.text !== 'string' || x.text.trim().length < 25) return fail('invalid', '본문이 25자보다 짧아요');
  if (x.updated != null && !DATE_RE.test(String(x.updated))) return fail('invalid', 'updated 는 YYYY-MM-DD 여야 해요');
  const hits = scanSecrets(x.title + '\n' + x.text);
  if (hits.length) return fail('secret', '비밀처럼 보이는 내용: ' + hits.map((h) => h.name + '(' + h.sample + ')').join(', '));
  const doc = { id, category, title: x.title.trim(), url: x.url, lang: x.lang, text: x.text, updated: x.updated || null, visibility: 'public', topic: null };
  doc.content_hash = contentHash(doc);
  return { ok: true, doc };
}

module.exports = { CATEGORY_MAP, SECRET_PATTERNS, scanSecrets, contentHash, validateDoc, DEFAULT_URL_PREFIXES };
