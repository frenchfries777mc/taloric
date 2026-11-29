'use strict';
// 실행: node test/feedback.test.js   (답변 평가 화면 쪽: 자료 정보 만들기, 저장된 값 거르기, 👍/👎 누르기 흐름. 서버와 화면은 가짜)
const assert = require('assert');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
const store = {}; globalThis.localStorage = { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); } };
let signed = true, calls = [], server = () => ({ status: 201, body: { ok: true } });
globalThis.TaloricAuth = { state: () => ({ signedIn: signed }), token: async () => (signed ? 'tok.aaaaaaaaaaaaaaaaaaaaaaaa' : '') };
globalThis.TALORIC_CONFIG = { knowledgeUrl: 'https://k.test/' };
globalThis.fetch = async (url, init) => { calls.push({ url, init }); const r = server(url, init); return new Response(JSON.stringify(r.body), { status: r.status }); };

// ---- 아주 작은 가짜 화면 ----
function node(tag) {
  const e = { tag, children: [], attrs: {}, className: '', _t: '', hidden: false, disabled: false, parentNode: null };
  e.classList = { toggle(c, on) { const s = new Set(e.className.split(' ').filter(Boolean)); if (on) s.add(c); else s.delete(c); e.className = [...s].join(' '); }, contains: (c) => e.className.split(' ').includes(c) };
  Object.defineProperty(e, 'textContent', { get() { return e._t + e.children.map((c) => c.textContent).join(''); }, set(v) { e._t = String(v); e.children = []; } });
  e.appendChild = (c) => { c.parentNode = e; e.children.push(c); return c; };
  e.setAttribute = (k, v) => { e.attrs[k] = String(v); };
  e.querySelector = () => null;
  e.find = (cls) => { for (const c of e.children) { if (c.className.split(' ').includes(cls)) return c; const r = c.find(cls); if (r) return r; } return null; };
  e.findAll = (cls) => { let out = []; for (const c of e.children) { if (c.className.split(' ').includes(cls)) out.push(c); out = out.concat(c.findAll(cls)); } return out; };
  return e;
}
globalThis.document = { createElement: node, addEventListener() {} };
const F = require('../js/feedback.js');
const settle = () => new Promise((r) => setTimeout(r, 20));

(async () => {
  // ---- meta ----
  ok(F.meta(null, false).state === null && F.meta({}, false).cite.length === 0, '검색을 안 했으면 자료도 상태도 없다');
  let m = F.meta({ results: [{ id: 'wiki/a', score: 0.91234 }, { doc_id: 'wiki/b', score: 5 }, { id: '<x>"y' }, null, { id: 'c' }, { id: 'd' }, { id: 'e' }], sent: 4, top: 0.9, min: 0.79 }, false);
  ok(m.state === 'ok' && m.cite.map((c) => c.id).join() === 'wiki/a,wiki/b,xy,c' && m.cite[0].score === 0.912 && m.cite[1].score === null && m.top === 0.9 && m.min === 0.79, '읽은 자료만(AI 에게 넘긴 4개), 번호 거르기, 점수 0~1');
  ok(F.meta({ results: [{ id: 'a' }] }, true).state === 'declined' && F.meta({ results: [] }, false).state === 'none' && F.meta({ results: [], failed: true }, false).state === 'failed', '상태: 모른다고 함, 자료 없음, 검색 실패');
  // ---- sanitize ----
  ok(F.sanitize('x') === null && F.sanitize(null) === null, '이상한 모양은 null');
  let sn = F.sanitize({ vote: -1, reason: 'long', cite: [{ id: 'wiki/a', score: 0.5 }, { id: '' }, 'x'], state: 'ok', top: 2, extra: 1 });
  ok(sn.vote === -1 && sn.reason === 'long' && sn.cite.length === 1 && sn.top === null && !('extra' in sn), '저장된 값 다시 거르기');
  ok(F.sanitize({ vote: 1, reason: 'long' }).reason === null && F.sanitize({ vote: 7, reason: 'long' }).vote === 0 && F.sanitize({ vote: -1, reason: 'zzz' }).reason === null, '👍 에는 이유가 없고 모르는 이유·표는 버린다');
  // ---- payload ----
  const msg = { id: 'ans-1234', fb: F.sanitize({ vote: 0, cite: [{ id: 'wiki/a', score: 0.9 }], state: 'ok', top: 0.9, min: 0.79 }) };
  let p = F.payload(msg, '가'.repeat(400), -1, 'wrong');
  ok(p.answer === 'ans-1234' && p.vote === -1 && p.reason === 'wrong' && p.question.length === 300 && p.cited[0].id === 'wiki/a' && p.state === 'ok', '본문');
  ok(F.payload(msg, 'q', 1, 'wrong').reason === undefined, '👍 에는 이유를 보내지 않는다');
  ok(!JSON.stringify(F.payload(msg, 'q', 1)).includes('answer_text') && Object.keys(F.payload(msg, 'q', 1)).every((k) => ['answer', 'vote', 'reason', 'question', 'state', 'top', 'min', 'cited'].includes(k)), '보내는 칸은 정해진 것뿐(답 내용과 대화는 없다)');

  // ---- 보이는 조건 ----
  const host = () => node('div');
  // 서버가 준비되기 전(0009 SQL 이나 Worker 가 아직)에는 단추를 그리지 않는다
  server = () => ({ status: 502, body: { error: 'feedback' } });
  const h0 = host(); ok(F.render(h0, msg, {}) === null, '서버가 준비 안 됐으면 바로는 안 그린다'); await settle(); ok(h0.find('fb') === null && (await F.ready()) === false, '서버가 502 면 끝내 안 그린다(2분 안에는 다시 묻지 않는다)');
  server = () => ({ status: 200, body: { share: true, count: 0 } });
  ok((await F.ready()) === false, '실패하고 2분 안에는 서버에 다시 묻지 않는다');
  const realNow = Date.now.bind(Date); Date.now = () => realNow() + 3 * 60000;
  const h1 = host(); ok(F.render(h1, msg, {}) === null, '서버가 준비된 걸 확인하는 동안에는 바로 돌려주지 않는다'); await settle(); ok(h1.find('fb') !== null, '2분 뒤 다시 물어 보고 준비됐으면 그린다'); Date.now = realNow;
  ok(F.render(host(), msg, {}) !== null && F.enabled() === true, '로그인하고 기본(켜짐)이면 그린다');
  server = () => ({ status: 201, body: { ok: true } });
  store['taloric.v1.feedback'] = '0'; ok(F.render(host(), msg, {}) === null && F.enabled() === false, '스위치를 끄면 안 그린다');
  delete store['taloric.v1.feedback']; signed = false; ok(F.render(host(), msg, {}) === null, '로그인 안 했으면 안 그린다');
  signed = true;
  ok(F.render(host(), { id: 'x', fb: msg.fb }, {}) === null && F.render(host(), { id: 'ans-1234' }, {}) === null && F.render(null, msg, {}) === null, '번호나 평가 정보가 없으면 안 그린다');

  // ---- 누르기 흐름 ----
  let saves = 0; const ctx = { question: () => '스틱시움 보스 공략', save: () => { saves++; } };
  const h = host(), box = F.render(h, msg, ctx), up = box.children[1], dn = box.children[2], why = box.find('fb-why');
  ok(up.attrs['aria-pressed'] === 'false' && why.hidden === true, '처음엔 아무것도 안 눌렸고 이유 칸은 숨김');
  calls = []; up.onclick(); await settle();
  let sent = JSON.parse(calls[0].init.body);
  ok(calls[0].url === 'https://k.test/feedback' && calls[0].init.method === 'POST' && calls[0].init.headers.authorization === 'Bearer tok.aaaaaaaaaaaaaaaaaaaaaaaa' && sent.vote === 1 && sent.question === '스틱시움 보스 공략', '👍: 서버로 보낸다');
  ok(msg.fb.vote === 1 && up.attrs['aria-pressed'] === 'true' && saves === 1 && box.find('fb-note').textContent === '기록했어요', '보낸 뒤에 상태와 기록이 바뀐다');
  calls = []; up.onclick(); await settle();
  ok(calls[0].init.method === 'DELETE' && calls[0].url === 'https://k.test/feedback/ans-1234' && msg.fb.vote === 0 && up.attrs['aria-pressed'] === 'false' && box.find('fb-note').textContent === '취소했어요', '같은 표를 다시 누르면 취소');
  calls = []; dn.onclick(); await settle();
  ok(JSON.parse(calls[0].init.body).vote === -1 && msg.fb.vote === -1 && why.hidden === false && why.findAll('fb-chip').length === 5, '👎: 이유 칩 5개가 나온다');
  calls = []; why.findAll('fb-chip')[2].onclick(); await settle();
  sent = JSON.parse(calls[0].init.body);
  ok(sent.vote === -1 && sent.reason === 'long' && msg.fb.reason === 'long' && why.findAll('fb-chip')[2].attrs['aria-pressed'] === 'true', '이유 칩: 너무 김');
  calls = []; why.findAll('fb-chip')[2].onclick(); await settle();
  ok(JSON.parse(calls[0].init.body).reason === undefined && msg.fb.reason === null && msg.fb.vote === -1, '같은 칩을 다시 누르면 이유만 지운다');
  calls = []; up.onclick(); await settle();
  ok(JSON.parse(calls[0].init.body).vote === 1 && msg.fb.vote === 1 && why.hidden === true && msg.fb.reason === null, '👍 로 바꾸면 이유 칸이 닫힌다');

  // ---- 실패 ----
  server = () => ({ status: 403, body: { error: 'off' } }); const before = saves;
  dn.onclick(); await settle();
  ok(msg.fb.vote === 1 && saves === before && box.find('fb-note').textContent.indexOf('꺼져 있어요') >= 0 && !dn.disabled, '서버가 거절하면 표시는 그대로이고 이유를 알려 준다');
  server = () => ({ status: 429, body: { error: 'day', message: '오늘 남길 수 있는 평가를 다 썼어요.' } });
  dn.onclick(); await settle(); ok(box.find('fb-note').textContent.indexOf('다 썼어요') >= 0, '하루 한도');
  globalThis.fetch = async () => { throw new Error('net'); }; dn.onclick(); await settle();
  ok(box.find('fb-note').textContent === '서버에 연결하지 못했어요.' && msg.fb.vote === 1, '연결 실패');
  globalThis.fetch = async (url, init) => { calls.push({ url, init }); const r = server(url, init); return new Response(JSON.stringify(r.body), { status: r.status }); };

  // ---- 설정 쪽 서버 호출 ----
  server = (url, init) => ({ status: 200, body: init.method === 'GET' ? { share: false, count: 3 } : { share: false } });
  calls = []; ok((await F.status()).count === 3 && calls[0].url === 'https://k.test/feedback', '내 평가 개수 읽기');
  await F.setShare(false); ok(calls.at(-1).init.method === 'PUT' && calls.at(-1).url === 'https://k.test/feedback/settings' && JSON.parse(calls.at(-1).init.body).share === false, '공유 끄기 보내기');
  await F.clearAll(); ok(calls.at(-1).init.method === 'DELETE' && calls.at(-1).url === 'https://k.test/feedback', '전체 지우기');
  signed = false; let err = null; try { await F.status(); } catch (e) { err = e; } ok(err && err.code === 'auth', '로그인 안 했으면 서버에 안 묻는다');

  console.log('feedback client: ' + n + ' ok');
})().catch((e) => { console.error(e); process.exit(1); });
