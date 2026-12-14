// 도구가 여는 크롬이 지나가는 문. 크롬은 이 프록시로만 밖에 나가고, 프록시는 "공개 인터넷의 https(443)"만 연결한다.
// Oracle 서버 안쪽(127.0.0.1 의 Postgres, 사설망, 클라우드 메타데이터 169.254.169.254 등)은 이 문을 지나갈 수 없다.
// 이름은 여기서 직접 풀어(모든 주소가 공개여야 함) 그 주소로 바로 연결하므로, 풀 때와 연결할 때 주소가 달라지는 속임수(DNS rebinding)도 안 통한다.
import net from 'node:net';
import dns from 'node:dns/promises';

const BAD_TLD = /\.(localhost|local|internal|intranet|lan|home|corp|private|test|invalid|example|onion|arpa|localdomain)$/i;

// 사설·내부·예약 주소인지. 모르는 모양이면 사설로 본다(worker/knowledge/webrun.js 의 isPrivateIp 와 같은 규칙).
export function isPrivateIp(ip) {
  const s = String(ip || '').trim().toLowerCase().replace(/^\[|\]$/g, '');
  const m4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(s);
  if (m4) {
    const [a, b, c] = [Number(m4[1]), Number(m4[2]), Number(m4[3])];
    if ([m4[1], m4[2], m4[3], m4[4]].some((x) => Number(x) > 255)) return true;
    return a === 0 || a === 10 || a === 127 || a >= 224 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 192 && b === 0 && (c === 0 || c === 2)) || (a === 198 && (b === 18 || b === 19)) || (a === 198 && b === 51 && c === 100) || (a === 203 && b === 0 && c === 113);   // 192.0.0/24 · 192.0.2/24 · 198.51.100/24 · 203.0.113/24 만 예약 대역이다(192.0.64/18 = 워드프레스닷컴, 192.0.43/24 = IANA 는 공개 주소)
  }
  if (s.indexOf(':') >= 0) {
    const mapped = /^(?:0{0,4}:){0,5}(?:ffff:)?(\d{1,3}(?:\.\d{1,3}){3})$/.exec(s) || /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/.exec(s);
    if (mapped) return isPrivateIp(mapped[1]);
    if (s === '::' || s === '::1' || /^(::ffff:|64:ff9b:)/.test(s)) return true;
    return /^f[cd]/.test(s) || /^fe[89ab]/.test(s) || /^ff/.test(s) || /^2001:(0)?:/.test(s) || /^2001:db8/.test(s) || /^100:/.test(s);
  }
  return true;
}
export function publicHost(host) {
  const h = String(host || '').toLowerCase().replace(/\.$/, '');
  if (!h || h.length > 253 || h.indexOf('.') < 0 || h.indexOf(':') >= 0 || h.indexOf('[') >= 0) return false;
  if (!/^[a-z0-9.-]+$/.test(h) || /\.\.|^\.|^-|-\.|\.-/.test(h)) return false;
  if (/^[\d.]+$/.test(h) || /^0x[0-9a-f]+/.test(h) || /\.(\d+|0x[0-9a-f]+)$/.test(h)) return false;
  return !(BAD_TLD.test(h) || h === 'localhost');
}

// CONNECT host:443 만 받는 프록시. deps.lookup(host) → [주소…] 를 바꿔 끼울 수 있다(시험용).
export function createGuardProxy(deps = {}) {
  const lookup = deps.lookup || (async (h) => (await dns.lookup(h, { all: true })).map((x) => x.address));
  const idleMs = deps.idleMs || 60000;
  const dial = deps.dial || ((addr) => net.connect({ host: addr, port: 443 }));   // 시험에서만 바꾼다
  const server = net.createServer((sock) => {
    sock.setTimeout(10000);
    let buf = Buffer.alloc(0), done = false;
    const deny = (code, why) => { if (done) return; done = true; try { sock.end('HTTP/1.1 ' + code + ' ' + why + '\r\nConnection: close\r\nContent-Length: 0\r\n\r\n'); } catch (e) { sock.destroy(); } };
    sock.on('error', () => {});
    sock.on('timeout', () => { if (!done) sock.destroy(); });
    sock.on('data', async function head(chunk) {
      if (done) return;
      buf = Buffer.concat([buf, chunk]);
      if (buf.length > 8192) return deny(431, 'Too Large');
      const end = buf.indexOf('\r\n\r\n');
      if (end < 0) return;
      sock.removeListener('data', head); sock.pause();
      const rest = buf.subarray(end + 4);
      const m = /^CONNECT ([^\s:]+|\[[0-9a-f:.]+\]):(\d{1,5}) HTTP\/1\.[01]\r\n/i.exec(buf.subarray(0, end + 2).toString('latin1'));
      if (!m) return deny(403, 'Forbidden');                       // CONNECT 말고는 안 받는다(http 평문 포함)
      const host = m[1].toLowerCase(), port = Number(m[2]);
      if (port !== 443 || !publicHost(host)) return deny(403, 'Forbidden');
      let addrs;
      try { addrs = await lookup(host); } catch (e) { return deny(502, 'Bad Gateway'); }
      if (!addrs || !addrs.length || addrs.some(isPrivateIp)) return deny(403, 'Forbidden');
      const up = dial(addrs[0]);
      up.setTimeout(10000);
      up.on('error', () => { if (!done) deny(502, 'Bad Gateway'); else sock.destroy(); });
      up.once('connect', () => {
        if (done) return up.destroy();
        done = true; sock.setTimeout(0); up.setTimeout(0);
        sock.write('HTTP/1.1 200 Connection Established\r\n\r\n');
        if (rest.length) up.write(rest);
        sock.pipe(up); up.pipe(sock);
        const idle = () => { sock.destroy(); up.destroy(); };
        sock.setTimeout(idleMs, idle); up.setTimeout(idleMs, idle);
        sock.resume();
      });
      up.on('close', () => sock.destroy());
      sock.on('close', () => up.destroy());
    });
  });
  return {
    server,
    listen: () => new Promise((res) => server.listen(0, '127.0.0.1', () => res(server.address().port))),
    close: () => new Promise((res) => { server.close(() => res()); server.closeAllConnections && server.closeAllConnections(); }),
  };
}
