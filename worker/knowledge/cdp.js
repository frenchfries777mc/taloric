// Cloudflare Browser Run(바인딩 BROWSER)의 크롬을 CDP(크롬 개발자 도구 규약)로 직접 다루는 작은 손. 서버 브라우저(webrun.js)만 쓴다.
// Puppeteer 같은 큰 라이브러리 없이(배포 의존성 없음) 필요한 것만 한다: 세션 열기·이어 붙기, 페이지 하나에서 이동·글 실행·진짜 클릭·글 입력·키·화면 사진·요청 가로채기.
// 규약은 @cloudflare/puppeteer 가 쓰는 것과 같다: POST https://fake.host/v1/devtools/browser?keep_alive=ms 로 세션을 얻고,
// GET https://fake.host/v1/devtools/browser/{sessionId} (Upgrade: websocket) 로 이어 붙는다. 이어 붙은 연결을 끊어도 세션은 keep_alive 동안 남는다.
const FAKE = 'https://fake.host';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// site 가 있으면(Oracle 전용) 그 사이트의 Taloric 전용 계정으로 로그인된 브라우저를 달라는 뜻이다.
export async function acquire(binding, keepMs, site) {
  const r = await binding.fetch(FAKE + '/v1/devtools/browser?keep_alive=' + Math.floor(keepMs) + (site ? '&site=' + encodeURIComponent(site) : ''), { method: 'POST' });
  const t = await r.text();
  if (r.status !== 200) throw Object.assign(new Error('acquire ' + r.status + ' ' + t.slice(0, 120)), { status: r.status });
  let j; try { j = JSON.parse(t); } catch (e) { j = null; }
  if (!j || typeof j.sessionId !== 'string') throw new Error('acquire: no session');
  return j.sessionId;
}
export async function connect(binding, sessionId) {
  const r = await binding.fetch(FAKE + '/v1/devtools/browser/' + encodeURIComponent(sessionId), { headers: { Upgrade: 'websocket' } });
  if (!r.webSocket) throw Object.assign(new Error('connect ' + r.status + ' ' + (await r.text().catch(() => '')).slice(0, 120)), { status: r.status });
  r.webSocket.accept();
  return new Conn(r.webSocket);
}

export class Conn {
  constructor(ws) {
    this.ws = ws; this.id = 0; this.pend = new Map(); this.subs = new Set(); this.closed = false;
    ws.addEventListener('message', (e) => this._msg(e.data));
    ws.addEventListener('close', () => this._closed());
    ws.addEventListener('error', () => this._closed());
  }
  _msg(d) {
    let m; try { m = JSON.parse(typeof d === 'string' ? d : new TextDecoder().decode(d)); } catch (e) { return; }
    if (typeof m.id === 'number') {
      const p = this.pend.get(m.id);
      if (p) { this.pend.delete(m.id); clearTimeout(p.t); if (m.error) p.rej(Object.assign(new Error(m.error.message || 'cdp error'), { code: m.error.code })); else p.res(m.result || {}); }
      return;
    }
    for (const f of this.subs) { try { f(m); } catch (e) { /* 한 구독자의 오류가 다른 구독자를 막지 않게 */ } }
  }
  _closed() {
    this.closed = true;
    for (const p of this.pend.values()) { clearTimeout(p.t); p.rej(new Error('Session closed')); }
    this.pend.clear();
  }
  send(method, params, sid, ms) {
    if (this.closed) return Promise.reject(new Error('Session closed'));
    const id = ++this.id, msg = { id, method, params: params || {} };
    if (sid) msg.sessionId = sid;
    return new Promise((res, rej) => {
      const t = setTimeout(() => { this.pend.delete(id); rej(new Error('timeout ' + method)); }, ms || 30000);
      this.pend.set(id, { res, rej, t });
      try { this.ws.send(JSON.stringify(msg)); } catch (e) { clearTimeout(t); this.pend.delete(id); rej(e); }
    });
  }
  on(f) { this.subs.add(f); return () => this.subs.delete(f); }
  async pages() { const r = await this.send('Target.getTargets'); return (r.targetInfos || []).filter((t) => t.type === 'page'); }
  async newPage() { const r = await this.send('Target.createTarget', { url: 'about:blank' }); return r.targetId; }
  async closeTarget(id) { try { await this.send('Target.closeTarget', { targetId: id }, '', 8000); } catch (e) { /* 이미 닫혔다 */ } }
  async closeBrowser() { try { await this.send('Browser.close', {}, '', 8000); } catch (e) { /* 닫히면서 연결이 끊긴다 */ } this.close(); }
  close() { try { this.ws.close(); } catch (e) { /* 이미 닫혔다 */ } }
}

const KEYS = {
  Enter: { key: 'Enter', code: 'Enter', vk: 13, text: '\r' }, Tab: { key: 'Tab', code: 'Tab', vk: 9 }, Escape: { key: 'Escape', code: 'Escape', vk: 27 },
  ArrowDown: { key: 'ArrowDown', code: 'ArrowDown', vk: 40 }, ArrowUp: { key: 'ArrowUp', code: 'ArrowUp', vk: 38 }, ArrowLeft: { key: 'ArrowLeft', code: 'ArrowLeft', vk: 37 }, ArrowRight: { key: 'ArrowRight', code: 'ArrowRight', vk: 39 },
  Backspace: { key: 'Backspace', code: 'Backspace', vk: 8 }
};

// 페이지 하나. 연결(Conn)에서 붙은 뒤 init() 으로 화면 크기와 요청 검사를 건다. 연결을 끊으면 이 설정들은 사라진다(그래서 이어 붙을 때마다 다시 한다).
export class Page {
  constructor(conn, targetId, sid) { this.c = conn; this.targetId = targetId; this.sid = sid; this.offs = []; }
  static async attach(conn, targetId) {
    const r = await conn.send('Target.attachToTarget', { targetId, flatten: true });
    return new Page(conn, targetId, r.sessionId);
  }
  send(method, params, ms) { return this.c.send(method, params, this.sid, ms); }
  // 이 페이지의 사건만 듣는다
  on(fn) { const off = this.c.on((m) => { if (m.sessionId === this.sid) fn(m); }); this.offs.push(off); return off; }
  // opts: { view:{width,height,deviceScaleFactor}, allow(url, isDocument, { method, type }) → Promise<boolean> }
  async init(opts) {
    await this.send('Page.enable');
    if (opts.view) await this.send('Emulation.setDeviceMetricsOverride', { width: opts.view.width, height: opts.view.height, deviceScaleFactor: opts.view.deviceScaleFactor || 1, mobile: false });
    this.on((m) => {
      if (m.method === 'Page.javascriptDialogOpening') this.send('Page.handleJavaScriptDialog', { accept: false }, 5000).catch(() => {});
      if (m.method === 'Fetch.requestPaused') {
        const p = m.params || {}, rid = p.requestId, url = p.request && p.request.url || '';
        Promise.resolve().then(() => opts.allow(url, p.resourceType === 'Document', { method: String(p.request && p.request.method || 'GET').toUpperCase(), type: p.resourceType }))
          .then((ok) => (ok ? this.send('Fetch.continueRequest', { requestId: rid }, 8000) : this.send('Fetch.failRequest', { requestId: rid, errorReason: 'BlockedByClient' }, 8000)))
          .catch(() => this.send('Fetch.failRequest', { requestId: rid, errorReason: 'BlockedByClient' }, 8000).catch(() => {}));
      }
    });
    if (opts.allow) await this.send('Fetch.enable', { patterns: [{ urlPattern: '*' }] });
  }
  dispose() { for (const f of this.offs) f(); this.offs = []; }

  async eval(expr) {
    const r = await this.send('Runtime.evaluate', { expression: expr, returnByValue: true });
    if (r.exceptionDetails) throw new Error('eval: ' + String((r.exceptionDetails.exception && r.exceptionDetails.exception.description) || r.exceptionDetails.text || '').slice(0, 160));
    return r.result ? r.result.value : undefined;
  }
  async url() { const r = await this.c.send('Target.getTargetInfo', { targetId: this.targetId }); return r.targetInfo ? r.targetInfo.url : ''; }
  _wait(name, ms) {
    let off, timer, done;
    const p = new Promise((res) => { off = this.on((m) => { if (m.method === name) { done(); res(true); } }); timer = setTimeout(() => { done(); res(false); }, ms); });
    done = () => { clearTimeout(timer); if (off) off(); };
    return p;
  }
  // 이동하고 DOMContentLoaded 를 기다린다(시간이 지나도 안 오면 이어 간다). 막히거나 실패하면 던진다.
  async goto(url, ms) {
    const loaded = this._wait('Page.domContentEventFired', ms || 15000);
    const r = await this.send('Page.navigate', { url }, 20000);
    if (r.errorText) throw new Error('nav ' + r.errorText);
    await loaded;
  }
  async back() {
    const h = await this.send('Page.getNavigationHistory');
    const e = (h.entries || [])[(h.currentIndex || 0) - 1];
    if (!e) throw new Error('nav no_history');
    const loaded = this._wait('Page.domContentEventFired', 8000);
    await this.send('Page.navigateToHistoryEntry', { entryId: e.id });
    await loaded;
  }
  // 동작 뒤에 화면이 가라앉기를 기다린다(이동 중이면 다 읽힐 때까지)
  async settle() {
    await sleep(450);
    for (let i = 0; i < 10; i++) { try { if ((await this.eval('document.readyState')) === 'complete') break; } catch (e) { /* 이동 중 */ } await sleep(300); }
    await sleep(150);
  }
  async click(x, y) {
    const o = { x, y, button: 'left', clickCount: 1 };
    await this.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
    await this.send('Input.dispatchMouseEvent', { type: 'mousePressed', ...o });
    await this.send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...o });
  }
  async type(text) { await this.send('Input.insertText', { text: String(text) }); }
  async press(name) {
    const k = KEYS[name]; if (!k) throw new Error('key ' + name);
    const d = { key: k.key, code: k.code, windowsVirtualKeyCode: k.vk, nativeVirtualKeyCode: k.vk };
    await this.send('Input.dispatchKeyEvent', { type: 'keyDown', ...d, ...(k.text ? { text: k.text } : {}) });
    await this.send('Input.dispatchKeyEvent', { type: 'keyUp', ...d });
  }
  async shot() { const r = await this.send('Page.captureScreenshot', { format: 'jpeg', quality: 50 }, 20000); return r.data || ''; }
}
