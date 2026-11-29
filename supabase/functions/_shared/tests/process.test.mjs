import test from 'node:test';
import assert from 'node:assert/strict';
import { runTick, NIL_USER, reasonText } from '../process.js';
import { urlKey } from '../urlguard.js';

const HOUR = 3600_000;
const T0 = new Date('2026-12-01T00:00:00Z');

function page(price, extra = '') {
  return `<html><head><title>신발</title></head><body><main><h1>멋진 신발</h1><p>가격: ${price}원</p><p>${'설명이 이어집니다. '.repeat(12)}</p>${extra}</main></body></html>`;
}

function memStore(watches) {
  const s = { watches: new Map(watches.map((w) => [w.id, { ...w }])), pages: new Map(), notifs: [], usage: new Map(), claimed: 0 };
  s.claimDue = async (n) => { const out = [...s.watches.values()].filter((w) => w.status === 'active' && Date.parse(w.next_check_at) <= clock.t.getTime()).slice(0, n); s.claimed += out.length; return out.map((w) => ({ ...w })); };
  s.getPage = async (k) => (s.pages.has(k) ? { ...s.pages.get(k) } : null);
  s.savePage = async (p) => { s.pages.set(p.url_key, { ...p }); };
  s.updateWatch = async (id, patch) => { Object.assign(s.watches.get(id), patch); };
  s.addNotification = async (n) => { s.notifs.push(n); };
  s.getUsage = async (d, u) => s.usage.get(d + u) || { calls: 0, micro: 0 };
  s.addUsage = async (d, u, c, m) => { const v = s.usage.get(d + u) || { calls: 0, micro: 0 }; s.usage.set(d + u, { calls: v.calls + c, micro: v.micro + m }); };
  s.countNotificationsToday = async (u) => s.notifs.filter((n) => n.user_id === u && n.kind === 'change').length;
  return s;
}
const clock = { t: T0 };
const now = () => clock.t;

async function mkWatch(over = {}) {
  const url = over.url || 'https://shop.example.com/item/1';
  return { id: over.id || 'w1', user_id: over.user_id || 'u1', url, url_key: await urlKey(url), intent: over.intent || '5만원 아래로 내려가면 알려줘', interval_min: 360, status: 'active', quiet_streak: 0, fail_count: 0, baseline_text: null, baseline_hash: null, next_check_at: T0.toISOString(), ...over.extra };
}

function harness(store, site, judgeImpl) {
  const calls = { fetch: [], judge: [] };
  return {
    calls,
    deps: {
      store, now, config: { hostGapMs: 0 },
      fetchUrl: async (url, headers) => {
        calls.fetch.push({ url, headers });
        const r = site(url, headers);
        return r;
      },
      judge: async (prompt) => { calls.judge.push(prompt); return judgeImpl ? judgeImpl(prompt) : { ok: true, verdict: { important: false, title: '', reason: '관계없음' }, micro: 250 }; }
    }
  };
}
const htmlOk = (body, extra = {}) => ({ ok: true, status: 200, finalUrl: 'https://shop.example.com/item/1', contentType: 'text/html', etag: 'e1', lastModified: null, text: body, ...extra });

test('첫 확인은 기준만 저장하고 AI를 부르지 않는다', async () => {
  const st = memStore([await mkWatch()]);
  const h = harness(st, () => htmlOk(page('59,000')));
  const s = await runTick(h.deps);
  assert.equal(s.claimed, 1); assert.equal(s.judged, 0);
  assert.equal(st.notifs.length, 1); assert.equal(st.notifs[0].kind, 'created');
  assert.ok(st.watches.get('w1').baseline_hash);
  assert.equal(h.calls.judge.length, 0);
});

test('안 바뀌면 AI 0번, 다음 확인은 점점 늦어진다', async () => {
  const st = memStore([await mkWatch()]);
  const h = harness(st, (u, hd) => htmlOk(page('59,000')));
  await runTick(h.deps);
  for (let i = 1; i <= 6; i++) {
    clock.t = new Date(T0.getTime() + i * 25 * HOUR);   // 페이지 캐시(30분)가 지나도록
    st.watches.get('w1').next_check_at = clock.t.toISOString();
    await runTick(h.deps);
  }
  assert.equal(h.calls.judge.length, 0);
  assert.equal(st.watches.get('w1').quiet_streak, 6);
  const next = Date.parse(st.watches.get('w1').next_check_at) - clock.t.getTime();
  assert.equal(next, 1440 * 60_000);
});

test('가격이 바뀌면 AI에게 묻고 중요하면 알림, 기준은 새 내용으로', async () => {
  clock.t = T0;
  const st = memStore([await mkWatch()]);
  let price = '59,000';
  const h = harness(st, () => htmlOk(page(price), { etag: 'e' + price }), () => ({ ok: true, verdict: { important: true, title: '49,000원으로 내려갔어요', reason: '59,000원에서 49,000원으로' }, micro: 300 }));
  await runTick(h.deps);
  clock.t = new Date(T0.getTime() + 7 * HOUR);
  st.watches.get('w1').next_check_at = clock.t.toISOString();
  price = '49,000';
  const s = await runTick(h.deps);
  assert.equal(s.judged, 1); assert.equal(s.notified, 1);
  assert.match(h.calls.judge[0].user, /가격: 49,000원/);
  assert.match(h.calls.judge[0].user, /<condition>5만원 아래로/);
  const n = st.notifs.at(-1);
  assert.deepEqual([n.kind, n.title], ['change', '49,000원으로 내려갔어요']);
  assert.equal(st.watches.get('w1').quiet_streak, 0);
  assert.match(st.watches.get('w1').baseline_text, /49,000원/);
  assert.deepEqual(st.usage.get('2026-12-01u1'), { calls: 1, micro: 300 });
  assert.deepEqual(st.usage.get('2026-12-01' + NIL_USER), { calls: 1, micro: 300 });
});

test('시계나 조회수만 바뀌면 AI를 부르지 않는다', async () => {
  clock.t = T0;
  const st = memStore([await mkWatch()]);
  let n = 10;
  const h = harness(st, () => htmlOk(page('59,000', `<p>조회수 ${n}</p><p>지금 10:${n}:00</p>`), { etag: 'x' + n }));
  await runTick(h.deps);
  n = 55;
  clock.t = new Date(T0.getTime() + 7 * HOUR);
  st.watches.get('w1').next_check_at = clock.t.toISOString();
  const s = await runTick(h.deps);
  assert.equal(s.judged, 0);
  assert.equal(st.notifs.length, 1);
});

test('같은 주소를 여러 사람이 감시해도 한 번만 가져오고 둘 다 판단받는다', async () => {
  clock.t = T0;
  const st = memStore([await mkWatch({ id: 'a', user_id: 'u1' }), await mkWatch({ id: 'b', user_id: 'u2', intent: '품절이면 알려줘' })]);
  let price = '59,000';
  const h = harness(st, () => htmlOk(page(price), { etag: price }));
  await runTick(h.deps);
  assert.equal(h.calls.fetch.length, 1);
  clock.t = new Date(T0.getTime() + 7 * HOUR);
  for (const w of st.watches.values()) w.next_check_at = clock.t.toISOString();
  price = '39,000';
  await runTick(h.deps);
  assert.equal(h.calls.fetch.length, 2);
  assert.equal(h.calls.judge.length, 2);
  assert.equal(h.calls.fetch[1].headers['if-none-match'], '59,000');
});

test('판단 한도(사람별, 전체)를 넘으면 AI를 부르지 않고 기준을 유지한 채 미룬다', async () => {
  clock.t = T0;
  const st = memStore([await mkWatch()]);
  let price = '59,000';
  const h = harness(st, () => htmlOk(page(price), { etag: price }));
  await runTick(h.deps);
  st.usage.set('2026-12-01' + NIL_USER, { calls: 5, micro: 500_000 });
  clock.t = new Date(T0.getTime() + 7 * HOUR);
  st.watches.get('w1').next_check_at = clock.t.toISOString();
  price = '39,000';
  const s = await runTick(h.deps);
  assert.equal(s.deferred, 1); assert.equal(h.calls.judge.length, 0);
  assert.match(st.watches.get('w1').baseline_text, /59,000/);
});

test('AI 판단이 실패하면 기준을 바꾸지 않고 1시간 안에 다시 시도한다', async () => {
  clock.t = T0;
  const st = memStore([await mkWatch()]);
  let price = '59,000';
  const h = harness(st, () => htmlOk(page(price), { etag: price }), () => ({ ok: false, reason: 'busy' }));
  await runTick(h.deps);
  clock.t = new Date(T0.getTime() + 7 * HOUR);
  st.watches.get('w1').next_check_at = clock.t.toISOString();
  price = '39,000';
  await runTick(h.deps);
  const w = st.watches.get('w1');
  assert.match(w.baseline_text, /59,000/);
  assert.equal(Date.parse(w.next_check_at) - clock.t.getTime(), 60 * 60_000);
  assert.equal(st.notifs.length, 1);
});

test('읽을 수 없으면 정직하게 알리고 멈춘다: 영구 사유는 바로, 일시 사유는 3번 뒤', async () => {
  clock.t = T0;
  const st = memStore([await mkWatch({ id: 'p' }), await mkWatch({ id: 't', url: 'https://other.example.com/x' })]);
  const h = harness(st, (url) => (url.includes('shop') ? { ok: false, reason: 'robots-disallowed' } : { ok: false, reason: 'http-503' }));
  await runTick(h.deps);
  assert.equal(st.watches.get('p').status, 'unreadable');
  assert.equal(st.watches.get('t').status, 'active');
  assert.equal(st.watches.get('t').fail_count, 1);
  const n = st.notifs.find((x) => x.watch_id === 'p');
  assert.equal(n.kind, 'unreadable'); assert.match(n.body, /robots\.txt/);
  for (let i = 0; i < 2; i++) {
    clock.t = new Date(clock.t.getTime() + 2 * HOUR);
    st.watches.get('t').next_check_at = clock.t.toISOString();
    await runTick(h.deps);
  }
  assert.equal(st.watches.get('t').status, 'unreadable');
  assert.match(st.notifs.find((x) => x.watch_id === 't').body, /서버에 문제/);
});

test('자바스크립트 전용 페이지, 로그인 페이지는 이유와 함께 멈춘다', async () => {
  clock.t = T0;
  const st = memStore([await mkWatch({ id: 'j' }), await mkWatch({ id: 'l', url: 'https://l.example.com/mypage' })]);
  const h = harness(st, (url) => (url.includes('shop')
    ? htmlOk('<html><head><title>앱</title></head><body><div id="root"></div><script src="/a.js"></script></body></html>')
    : htmlOk(page('1'), { finalUrl: 'https://l.example.com/login?next=/mypage' })));
  await runTick(h.deps);
  assert.match(st.notifs.find((n) => n.watch_id === 'j').body, /자바스크립트/);
  assert.match(st.notifs.find((n) => n.watch_id === 'l').body, /로그인/);
});

test('한 감시에서 오류가 나도 다른 감시는 계속 처리한다', async () => {
  clock.t = T0;
  const st = memStore([await mkWatch({ id: 'a', url: 'https://a.example.com/' }), await mkWatch({ id: 'b', url: 'https://b.example.com/' })]);
  const real = st.addNotification;
  st.addNotification = async (n) => { if (n.watch_id === 'a') throw new Error('db down'); return real(n); };
  const h = harness(st, (url) => htmlOk(page('1'), { finalUrl: url }));
  const s = await runTick(h.deps);
  assert.equal(s.failed, 1);
  assert.equal(st.notifs.filter((n) => n.watch_id === 'b').length, 1);
});

test('하루 알림 한도를 넘으면 알림은 만들지 않는다', async () => {
  clock.t = T0;
  const st = memStore([await mkWatch()]);
  let price = '59,000';
  const h = harness(st, () => htmlOk(page(price), { etag: price }), () => ({ ok: true, verdict: { important: true, title: 't', reason: 'r' }, micro: 1 }));
  h.deps.config.userNotifPerDay = 0;
  await runTick(h.deps);
  clock.t = new Date(T0.getTime() + 7 * HOUR);
  st.watches.get('w1').next_check_at = clock.t.toISOString();
  price = '39,000';
  const s = await runTick(h.deps);
  assert.equal(s.judged, 1); assert.equal(s.notified, 0);
});

test('읽을 수 없는 이유 문구는 비어 있지 않다', () => {
  for (const r of ['blocked-url:private-host', 'robots-disallowed', 'robots-unavailable', 'not-text', 'http-403', 'http-404', 'http-429', 'http-503', 'timeout', 'js-only', 'empty', 'login', 'redirects', 'weird'])
    assert.ok(reasonText(r).length > 8, r);
});

test('내부 주소가 DB에 들어와 있어도 가져오지 않고 멈춘다', async () => {
  clock.t = T0;
  const st = memStore([await mkWatch({ id: 'x', url: 'http://169.254.169.254/latest/meta-data/' }), await mkWatch({ id: 'y', url: 'https://shop.example.com/item/1#reviews' })]);
  const h = harness(st, (url) => htmlOk(page('1'), { finalUrl: url }));
  await runTick(h.deps);
  assert.equal(st.watches.get('x').status, 'unreadable');
  assert.equal(h.calls.fetch.length, 1);
  assert.equal(h.calls.fetch[0].url, 'https://shop.example.com/item/1');   // 조각(#)은 지워서 가져온다
  assert.match(st.notifs.find((n) => n.watch_id === 'x').body, /감시할 수 없는 종류/);
});
