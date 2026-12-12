'use strict';
// 실행: node test/coderun.test.js   (코드 실행 확인 화면 쪽: 코드 블록 고르기, 돌려 볼 뜻 없는 코드 거르기, 결과 글, 붙이는 자리와 실패 시 조용함. 서버와 화면은 가짜)
const assert = require('assert');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; }, eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
let signed = true, calls = [], reply = null;
globalThis.TaloricAuth = { state: () => ({ signedIn: signed }), token: async () => 'tok.aaaaaaaaaaaaaaaaaaaaaaaa' };
globalThis.TALORIC_CONFIG = { knowledgeUrl: 'https://k.test/' };
globalThis.fetch = async (url, init) => { calls.push({ url, init }); const r = reply(url, init); if (r instanceof Error) throw r; return new Response(JSON.stringify(r.body), { status: r.status }); };
function node(tag) {
  const e = { tag, children: [], attrs: {}, className: '', _t: '', parentNode: null, isConnected: true };
  Object.defineProperty(e, 'textContent', { get() { return e._t + e.children.map((c) => c.textContent).join(''); }, set(v) { e._t = String(v); e.children = []; } });
  e.appendChild = (c) => { c.parentNode = e; e.children.push(c); return c; };
  e.insertBefore = (c, ref) => { c.parentNode = e; const i = ref ? e.children.indexOf(ref) : -1; if (i < 0) e.children.push(c); else e.children.splice(i, 0, c); return c; };
  e.setAttribute = (k, v) => { e.attrs[k] = String(v); };
  e.querySelector = (sel) => (sel === ':scope > .fb' ? e.children.find((c) => c.className.split(' ').includes('fb')) || null : null);
  return e;
}
globalThis.document = { createElement: node };
const C = require('../js/coderun.js');

const T = (lang, code) => '설명이에요.\n\n```' + lang + '\n' + code + '\n```\n끝';
// 블록 고르기
eq(C.pick(T('python', 'print(1+1)')), { lang: 'python', code: 'print(1+1)' });
eq(C.pick(T('js', 'console.log(2)')).lang, 'js'); eq(C.pick(T('javascript', 'console.log(2)')).lang, 'js'); eq(C.pick(T('py', 'print(2)')).lang, 'python'); eq(C.pick(T('Python', 'print(2)')).lang, 'python');
eq(C.pick('```bash\nls\n```\n```python\nprint(1)\n```').code, 'print(1)', '다른 언어 블록은 건너뛴다');
eq(C.pick('코드 없음'), null); eq(C.pick(T('', 'print(1)')), null, '언어 이름이 없으면 안 돌린다'); eq(C.pick(T('python', '   ')), null);
eq(C.pick(T('python', 'x = 1\n'.repeat(1500))), null, '너무 길면 안 돌린다');
// 돌려 볼 뜻이 없는 코드
for (const c of ['name = input("이름")', 'x = prompt("a")', 'alert(1)', 'document.getElementById("a")', 'import requests\nrequests.get("https://a.com")', 'fetch("https://a.com")', 'from flask import Flask', 'const readline = require("readline")', 'import subprocess', 'time.sleep(30)', 'os.system("ls")']) eq(C.pick(T(c.includes('import') || c.includes('from') ? 'python' : 'js', c)), null, '거른다: ' + c.split('\n')[0]);
ok(C.pick(T('python', 'import math\nprint(math.sqrt(2))')) && C.pick(T('js', 'const a=[1,2];console.log(a.map(x=>x*2))')), '평범한 코드는 돌린다');
// 결과 글
eq(C.summarize({ ok: true, out: '2\n', ms: 42 }), { head: '실행 결과 · 0.1초 안', body: '2', bad: false });
eq(C.summarize({ ok: true, out: '', ms: 1500 }).head, '오류 없이 끝났어요 · 1.5초');
{ const s = C.summarize({ ok: false, out: '', err: 'a\nb\nc\nd\ne\nf\ng\nh\ni\nj\nZeroDivisionError', ms: 60 }); ok(s.bad && s.head.startsWith('실행하니 오류가 났어요') && s.body.split('\n').length === 8 && s.body.endsWith('ZeroDivisionError'), '오류는 끝 8줄만'); }
eq(C.summarize({ ok: false, timedOut: true, out: 'x' }).head, '3초 안에 끝나지 않았어요'); eq(C.summarize(null), null);

(async () => {
  // 붙이기: 👍/👎 줄 위에
  reply = () => ({ status: 200, body: { ok: true, run: { ok: true, out: '45\n', err: '', ms: 40 } } });
  let msg = node('div'); const fb = node('div'); fb.className = 'fb'; msg.appendChild(node('div')); msg.appendChild(fb);
  const box = await C.attach(msg, T('python', 'print(sum(range(10)))'));
  ok(box && msg.children[1] === box && msg.children[2] === fb, '👍/👎 줄 위에 붙는다');
  eq(box.children[0].textContent, '실행 결과 · 0.1초 안'); eq(box.children[1].textContent, '45', '결과는 textContent 로');
  eq(JSON.parse(calls[0].init.body), { lang: 'python', code: 'print(sum(range(10)))' }); ok(calls[0].url === 'https://k.test/run' && /^Bearer /.test(calls[0].init.headers.authorization), '/run 로 로그인 토큰과 함께');
  // 안 붙이는 경우: 서버 꺼짐·자리 없음·네트워크 오류·로그인 안 함·코드 없음
  const none = async (label, text, rep, sig) => { calls.length = 0; signed = sig !== false; reply = rep; const m = node('div'); const r = await C.attach(m, text); signed = true; ok(r === null && m.children.length === 0, label); return calls.length; };
  await none('서버 꺼짐(503)', T('js', 'console.log(1)'), () => ({ status: 503, body: { ok: false, err: 'off' } }));
  await none('자리 없음(429)', T('js', 'console.log(1)'), () => ({ status: 429, body: { ok: false, err: 'busy' } }));
  await none('네트워크 오류', T('js', 'console.log(1)'), () => new Error('net'));
  eq(await none('로그인 안 함', T('js', 'console.log(1)'), () => ({ status: 200, body: {} }), false), 0, '로그인하지 않으면 부르지도 않는다');
  eq(await none('코드 없는 답', '그냥 말', () => ({ status: 200, body: {} })), 0, '코드가 없으면 부르지도 않는다');
  eq(await none('입력을 기다리는 코드', T('python', 'input()'), () => ({ status: 200, body: {} })), 0, '돌려 볼 뜻 없는 코드는 부르지도 않는다');
  // 오류 결과는 빨갛게
  reply = () => ({ status: 200, body: { ok: true, run: { ok: false, out: '', err: 'ZeroDivisionError: division by zero', exit: 1, ms: 80 } } });
  const b2 = await C.attach(node('div'), T('python', 'print(1/0)')); ok(/bad/.test(b2.className) && /ZeroDivisionError/.test(b2.children[1].textContent), '오류 표시');
  console.log('coderun: ' + n + ' checks ok');
})().catch((e) => { console.error(e); process.exit(1); });
