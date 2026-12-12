// 붙여 넣은 키·토큰 다듬기. 사용자가 복사한 글을 그대로 붙여도 되게, 값만 남긴다.
// 지우는 것: 앞뒤 공백·줄바꿈·안 보이는 글자, 감싼 따옴표·백틱, "Bearer "/"Token "/"Bot " 같은 앞말,
// "HF_TOKEN=", "export X=", "Authorization: " 같은 이름 앞말, 값 사이의 공백·줄바꿈.
// JSON 을 통째로 붙이면 키 칸을 골라낸다(kaggle.json 은 "사용자:키"). "계정ID:토큰" 같은 콜론 형식은 그대로 둔다.
// 값은 기록하지도, 오류에 싣지도 않는다. js/aikey.js 에 같은 함수가 있고, pastekey.test.mjs 가 둘이 같은지 본다.

const C = (...cps) => String.fromCharCode(...cps);   // 특수 글자는 코드로 적는다(복사·배포 도구가 유니코드 표기를 풀어 버리는 일이 있어서)
const QCH = '"\'`' + C(0x201c, 0x201d, 0x2018, 0x2019);
const QUOTES = new RegExp('^[' + QCH + ']+|[' + QCH + ']+$', 'g');
const INVISIBLE = new RegExp('[\\x00-\\x08\\x0b\\x0c\\x0e-\\x1f\\x7f' + C(0xad, 0x200b) + '-' + C(0x200f, 0x2028, 0x2029, 0x202a) + '-' + C(0x202e, 0x2060) + '-' + C(0x2064, 0xfeff) + ']', 'g');
const SCHEME = /^(?:bearer|token|bot|basic|deepl-auth-key|apikey|api-key)\s+/i;
const NAME_WORD = /^(?:authorization|x-api-key|x-goog-api-key|api[-_ ]?key|apikey|access[-_ ]?token|auth[-_ ]?token|token|secret|key|password|client[-_ ]?(?:id|secret))$/i;
const JSON_KEYS = ['token', 'api_key', 'apiKey', 'apikey', 'key', 'access_token', 'accessToken', 'auth_token', 'authToken', 'secret', 'client_secret', 'value'];

const isEnvName = (n) => /^[A-Z][A-Z0-9_]*$/.test(n) && n.length >= 3;
const unquote = (s) => s.replace(QUOTES, '').trim();

function fromJson(s, service) {
  if (s[0] !== '{' || s[s.length - 1] !== '}') return null;
  let j;
  try { j = JSON.parse(s); } catch (e) { return null; }
  if (!j || typeof j !== 'object' || Array.isArray(j)) return null;
  if (j.installed && typeof j.installed === 'object') j = j.installed; else if (j.web && typeof j.web === 'object') j = j.web;   // Google 앱 정보 파일
  const want = /^field:(\w+)$/.exec(service || '');
  if (want) return typeof j[want[1]] === 'string' && j[want[1]].trim() ? j[want[1]].trim() : null;
  if (typeof j.username === 'string' && typeof j.key === 'string' && (service === 'kaggle' || !service)) return j.username.trim() + ':' + j.key.trim();
  for (const k of JSON_KEYS) if (typeof j[k] === 'string' && j[k].trim()) return j[k].trim();
  return null;
}

// service: 연결 이름(없어도 된다). 'field:client_id' 처럼 주면 JSON 에서 그 칸을 고른다. 다듬은 글을 돌려준다(빈 값이면 '').
export function cleanKey(raw, service) {
  let s = String(raw == null ? '' : raw).replace(INVISIBLE, '').replace(/\r\n?/g, '\n').trim();
  if (!s) return '';
  s = unquote(s);
  const j = fromJson(s, service);
  if (j != null) s = j;
  // 여러 줄 중 이름=값 줄이 하나뿐이면 그 줄만 쓴다(.env 조각을 붙인 경우)
  const lines = s.split('\n').map((l) => l.trim()).filter(Boolean);
  if (lines.length > 1) { const kv = lines.filter((l) => /^(?:export\s+)?[A-Za-z_][\w-]*\s*[=:]\s*\S/.test(l)); if (kv.length === 1) s = kv[0]; else if (kv.length > 1) return s; }
  for (let i = 0; i < 3; i++) {
    const before = s;
    s = unquote(s);
    let m = /^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*([\s\S]+)$/.exec(s);
    if (m && m[1].length <= 40 && m[2].trim().length >= 4 && (isEnvName(m[1]) || m[1].includes('_') || NAME_WORD.test(m[1]))) s = m[2];
    m = /^([A-Za-z][\w -]{0,30}?)\s*:\s+([\s\S]+)$/.exec(s);
    if (m && (NAME_WORD.test(m[1]) || isEnvName(m[1]))) s = m[2];
    s = unquote(s).replace(SCHEME, '');
    if (s === before) break;
  }
  s = s.replace(/\s+/g, '');
  s = unquote(s).replace(/[;,]+$/, '');
  if ((service === 'bluesky' || service === 'mastodon' || service === 'chesscom' || service === 'lichess') && s[0] === '@') s = s.slice(1);
  return s;
}
