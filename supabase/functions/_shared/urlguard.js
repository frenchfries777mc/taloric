// 감시할 주소를 검사한다. 사용자가 넣은 주소가 사이트 안쪽(내부망, 메타데이터 주소 등)을 가리키지 못하게 막는 첫 관문이다.
// 순수 함수라서 node --test 로 그대로 시험한다.

const PRIVATE_SUFFIXES = ['.localhost', '.local', '.internal', '.lan', '.home', '.home.arpa', '.intranet', '.corp', '.private', '.localdomain', '.test', '.invalid', '.example'];
const MAX_URL = 2048;

function v4ToInt(a) {
  const p = a.split('.');
  if (p.length !== 4) return null;
  let n = 0;
  for (const s of p) {
    if (!/^\d{1,3}$/.test(s)) return null;
    const v = +s;
    if (v > 255) return null;
    n = n * 256 + v;
  }
  return n;
}

function inV4(n, base, bits) {
  const b = v4ToInt(base);
  const size = 2 ** (32 - bits);
  return n >= b && n < b + size;
}

const V4_BLOCKS = [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12],
  ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24],
  ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4]
];

// IPv4 문자열이 공용 인터넷 주소가 아니면 true
export function isPrivateV4(ip) {
  const n = v4ToInt(ip);
  if (n === null) return true;   // 읽을 수 없으면 막는다
  return V4_BLOCKS.some(([b, bits]) => inV4(n, b, bits));
}

// IPv6 문자열을 16비트 8칸으로 푼다. 실패하면 null
function parseV6(s) {
  s = s.replace(/^\[|\]$/g, '').split('%')[0].toLowerCase();
  let tail = [];
  const dot = s.lastIndexOf('.');
  if (dot >= 0) {
    const i = s.lastIndexOf(':');
    const n = v4ToInt(s.slice(i + 1));
    if (n === null) return null;
    tail = [(n >>> 16) & 0xffff, n & 0xffff];
    s = s.slice(0, i + 1) + '0:0';
  }
  const halves = s.split('::');
  if (halves.length > 2) return null;
  const toNums = (x) => (x === '' ? [] : x.split(':').map((h) => (/^[0-9a-f]{1,4}$/.test(h) ? parseInt(h, 16) : NaN)));
  const a = toNums(halves[0]);
  const b = halves.length === 2 ? toNums(halves[1]) : [];
  let out;
  if (halves.length === 2) {
    const fill = 8 - a.length - b.length;
    if (fill < 1) return null;
    out = a.concat(new Array(fill).fill(0), b);
  } else out = a;
  if (out.length !== 8 || out.some((x) => Number.isNaN(x))) return null;
  if (tail.length) { out[6] = tail[0]; out[7] = tail[1]; }
  return out;
}

const v4From = (hi, lo) => [(hi >> 8) & 255, hi & 255, (lo >> 8) & 255, lo & 255].join('.');

export function isPrivateV6(ip) {
  const h = parseV6(ip);
  if (!h) return true;
  if (h.every((x) => x === 0)) return true;                                     // ::
  if (h.slice(0, 7).every((x) => x === 0) && h[7] === 1) return true;          // ::1
  if ((h[0] & 0xffc0) === 0xfe80) return true;                                  // fe80::/10 링크 로컬
  if ((h[0] & 0xfe00) === 0xfc00) return true;                                  // fc00::/7 고유 로컬
  if ((h[0] & 0xff00) === 0xff00) return true;                                  // ff00::/8 멀티캐스트
  if (h[0] === 0x2001 && h[1] === 0x0db8) return true;                          // 문서용
  if (h.slice(0, 5).every((x) => x === 0) && h[5] === 0xffff) return isPrivateV4(v4From(h[6], h[7]));   // ::ffff:a.b.c.d
  if (h.slice(0, 6).every((x) => x === 0)) return true;                         // ::a.b.c.d (옛 호환 주소)
  if (h[0] === 0x0064 && h[1] === 0xff9b) return isPrivateV4(v4From(h[6], h[7])); // NAT64
  if (h[0] === 0x2002) return isPrivateV4(v4From(h[1], h[2]));                  // 6to4
  return false;
}

export function isPrivateIp(ip) {
  return ip.includes(':') ? isPrivateV6(ip) : isPrivateV4(ip);
}

// raw 주소를 검사해서 {ok:true, url, host} 또는 {ok:false, reason} 으로 돌려준다.
// 사유: bad-url, too-long, scheme, credentials, port, ip-literal, private-host
export function checkUrl(raw) {
  if (typeof raw !== 'string') return { ok: false, reason: 'bad-url' };
  raw = raw.trim();
  if (!raw || raw.length > MAX_URL) return { ok: false, reason: raw ? 'too-long' : 'bad-url' };
  if (/[\u0000-\u001f\u007f\s]/.test(raw)) return { ok: false, reason: 'bad-url' };
  let u;
  try { u = new URL(raw); } catch (e) { return { ok: false, reason: 'bad-url' }; }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return { ok: false, reason: 'scheme' };
  if (u.username || u.password) return { ok: false, reason: 'credentials' };
  if (u.port && u.port !== '80' && u.port !== '443') return { ok: false, reason: 'port' };
  let host = u.hostname.toLowerCase().replace(/\.$/, '');
  if (!host) return { ok: false, reason: 'bad-url' };
  // URL 파서가 0x7f.1, 2130706433 같은 변형을 점으로 나뉜 숫자로 바꿔 주므로 여기서 모두 잡힌다
  if (host.startsWith('[') || /^\d+(\.\d+){3}$/.test(host)) return { ok: false, reason: 'ip-literal' };
  if (!host.includes('.')) return { ok: false, reason: 'private-host' };
  if (/^[\d.]+$/.test(host) || /^\d+$/.test(host.split('.').pop())) return { ok: false, reason: 'ip-literal' };
  if (host === 'localhost' || PRIVATE_SUFFIXES.some((s) => host.endsWith(s))) return { ok: false, reason: 'private-host' };
  u.hash = '';
  return { ok: true, url: u.toString(), host };
}

// 같은 페이지를 여러 사람이 감시해도 한 번만 가져오기 위한 키 (소문자 호스트 + 경로 + 쿼리)
export async function urlKey(url) {
  const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(url));
  return Array.from(new Uint8Array(b)).map((x) => x.toString(16).padStart(2, '0')).join('').slice(0, 32);
}
