// 실행: node test/kaggle-token.test.mjs   (바깥에 접속하지 않는다) Kaggle 키 붙여넣기 모양 맞추기(worker/knowledge/connections.js normalizeToken)
import assert from 'assert';
import { normalizeToken } from '../worker/knowledge/connections.js';
let n = 0; const eq = (a, b, m) => { assert.strictEqual(a, b, m); n++; };
const KEY = '0123456789abcdef0123456789abcdef';
eq(normalizeToken('kaggle', '{"username":"frenchfries777","key":"' + KEY + '"}'), 'frenchfries777:' + KEY, 'kaggle.json 내용 그대로');
eq(normalizeToken('kaggle', ' {\n  "username": " ff7 ",\n  "key": "' + KEY + '"\n}\n'), 'ff7:' + KEY, '줄바꿈·공백이 있어도');
eq(normalizeToken('kaggle', 'frenchfries777:' + KEY), 'frenchfries777:' + KEY, '예전 모양은 그대로');
eq(normalizeToken('kaggle', '{"username":"a"}'), '{"username":"a"}', 'key 가 없으면 바꾸지 않는다(검사에서 걸린다)');
eq(normalizeToken('kaggle', '{not json'), '{not json', '깨진 JSON 은 그대로');
eq(normalizeToken('github', '{"username":"a","key":"' + KEY + '"}'), '{"username":"a","key":"' + KEY + '"}', '다른 서비스는 손대지 않는다');
console.log('kaggle-token.test: ' + n + ' ok');
