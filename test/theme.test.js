'use strict';
// 실행: node test/theme.test.js   (브라우저 없이 화면 설정 저장·복원만 시험한다)
const assert = require('assert');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
const fresh = (store) => {
  delete require.cache[require.resolve('../js/theme.js')];
  globalThis.localStorage = store ? { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); } } : { getItem() { throw new Error('막힘'); }, setItem() { throw new Error('막힘'); } };
  return require('../js/theme.js');
};

let store = {};
let T = fresh(store);
ok(T.state().theme === 'dark' && T.state().size === 'm' && T.state().resolved === 'dark', '기본은 어둡게·보통');
T.setTheme('light'); T.setSize('xl');
ok(store['taloric.v1.theme'] === 'light' && store['taloric.v1.fontsize'] === 'xl', '고른 값을 저장');
T = fresh(store);
ok(T.state().theme === 'light' && T.state().size === 'xl' && T.state().resolved === 'light', '다시 열면 복원');
T.setTheme('bogus'); T.setSize('huge');
ok(T.state().theme === 'light' && T.state().size === 'xl', '이상한 값은 무시');
T = fresh({ 'taloric.v1.theme': 'neon', 'taloric.v1.fontsize': '9' });
ok(T.state().theme === 'dark' && T.state().size === 'm', '저장된 값이 이상하면 기본으로');
let seen = 0; T.onChange(() => { seen++; }); T.setTheme('system');
ok(seen === 1 && T.state().theme === 'system' && T.state().resolved === 'dark', '시스템 선택(여기선 밝기 정보가 없어 어둡게)와 알림');
T = fresh(null);
T.setTheme('light');
ok(T.state().theme === 'light', '저장이 막혀도 이 탭에서는 바뀐다');
console.log('theme 시험 ' + n + '개 통과');
