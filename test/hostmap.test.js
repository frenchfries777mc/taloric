'use strict';
// 실행: node test/hostmap.test.js   (github.io 로 들어오면 .com 링크를 github.io 링크로 바꾸기)
const assert = require('assert');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
const H = require('../js/hostmap.js');
const gh = { hostname: 'frenchfries777mc.github.io', origin: 'https://frenchfries777mc.github.io' };
const com = { hostname: 'taloric.frenchfries777.com', origin: 'https://taloric.frenchfries777.com' };
const eq = (u, want, loc, m) => { const got = H.map(u, loc); ok(got === want, m + ': ' + got); };
const B = 'https://frenchfries777mc.github.io';
eq('https://frenchfries777.com/wiki/#a', B + '/hub/wiki/#a', gh, '위키는 hub 아래');
eq('https://frenchfries777.com/', B + '/hub/', gh, '허브 첫 화면');
eq('https://www.frenchfries777.com/log-in/?m=up', B + '/hub/log-in/?m=up', gh, '로그인');
eq('https://frenchfries777.com/games/avatars/a.svg', B + '/games/avatars/a.svg', gh, '게임은 맨 위 경로');
eq('https://frenchfries777.com/educations/x/', B + '/educations/x/', gh, '교육');
eq('https://frenchfries777.com/tools/sheet/', B + '/tools/sheet/', gh, '도구');
eq('https://frenchfries777.com/prototypes/#ironline', B + '/prototypes/#ironline', gh, '시제품');
eq('https://frenchfries777.com/patchnotes/#stickseum', B + '/hub/patchnotes/#stickseum', gh, '패치노트');
eq('https://taloric.frenchfries777.com/js/chiptune.js', B + '/taloric/js/chiptune.js', gh, 'Taloric 자기 주소');
eq('https://tlrc.frenchfries777.com/', B + '/taloric/', gh, '짧은 주소');
// 바꾸지 않는 것
eq('https://frenchfries777.com/wiki/', 'https://frenchfries777.com/wiki/', com, '.com 으로 들어오면 그대로');
eq('https://example.com/wiki/', 'https://example.com/wiki/', gh, '다른 사이트는 그대로');
eq('https://frenchfries777.com.evil.example/x', 'https://frenchfries777.com.evil.example/x', gh, '비슷한 주소는 그대로');
eq('https://frenchfries777.com:8443/x', 'https://frenchfries777.com:8443/x', gh, '포트가 붙으면 그대로');
eq('http://frenchfries777.com/x', 'http://frenchfries777.com/x', gh, 'http 는 그대로');
eq('not a url', 'not a url', gh, '주소가 아니면 그대로');
eq('', '', gh, '빈 값');
ok(H.map('https://frenchfries777.com/wiki/', undefined) === 'https://frenchfries777.com/wiki/', '화면이 없으면 그대로');
console.log('hostmap.test.js: ' + n + ' checks passed');
