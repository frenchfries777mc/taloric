'use strict';
// 실행: node test/github-wants.test.js  (GitHub 말 알아보기: 폴더를 연결한 대화에서도 GitHub 라고 분명히 말하면 알아본다)
const assert = require('assert');
global.window = global;
global.document = { getElementById() { return null; }, addEventListener() {}, readyState: 'complete' };
require('../js/github.js');
const G = window.TaloricGitHub;
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
['깃헙 PR 열어줘', 'GitHub PR 열어 줘', '깃허브에서 PR 열기', 'README 고쳐서 PR 열어줘'].forEach((q) => { ok(G.wants(q, false), q + ' (폴더 없음)'); ok(G.wants(q, true), q + ' (폴더 연결)'); });
['내 저장소 파일 고쳐 줘', '레포 정리해 줘', 'Incompetech에서 너가 할 수 있는 것'].forEach((q) => ok(!G.wants(q, true), q + ' 는 폴더 대화에 맡긴다'));
ok(G.wants('저장소 파일 고쳐 줘', false), '폴더 없으면 저장소 말도 GitHub');
console.log('github-wants OK (' + n + ')');
