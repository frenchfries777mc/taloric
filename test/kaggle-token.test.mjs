// 실행: node test/kaggle-token.test.mjs   (바깥에 접속하지 않는다) Kaggle 키 붙여넣기 모양 맞추기(worker/knowledge/connections.js normalizeToken)
import assert from 'assert';
import { normalizeToken } from '../worker/knowledge/connections.js';
let n = 0; const eq = (a, b, m) => { assert.strictEqual(a, b, m); n++; };
const KEY = '0123456789abcdef0123456789abcdef';
eq(normalizeToken('kaggle', '{"username":"frenchfries777","key":"' + KEY + '"}'), 'frenchfries777:' + KEY, 'kaggle.json 내용 그대로');
eq(normalizeToken('kaggle', ' {\n  "username": " ff7 ",\n  "key": "' + KEY + '"\n}\n'), 'ff7:' + KEY, '줄바꿈·공백이 있어도');
eq(normalizeToken('kaggle', 'frenchfries777:' + KEY), 'frenchfries777:' + KEY, '예전 모양은 그대로');
eq(normalizeToken('kaggle', '{"username":"a"}'), '{"username":"a"}', 'key 가 없으면 바꾸지 않는다(검사에서 걸린다)');
// 붙인 글의 값 사이 공백은 지운다(worker/knowledge/pastekey.js, 복사하다 줄이 끊겨도 되게). 깨진 JSON 은 키로 바뀌지 않고 { 가 그대로 남아서 저장 전 글자 검사(/^[\w.\-=:+/@]+$/)에서 걸린다.
eq(normalizeToken('kaggle', '{not json'), '{notjson', '깨진 JSON 은 공백만 지워질 뿐 키로 바뀌지 않는다');
eq(/^[\w.\-=:+/@]+$/.test(normalizeToken('kaggle', '{not json')), false, '깨진 JSON 은 글자 검사에서 걸린다');
// 다른 서비스는 kaggle 처럼 「사용자이름:키」로 합치지 않는다. JSON 을 통째로 붙이면 키 칸 값만 고른다(pastekey.js JSON_KEYS).
eq(normalizeToken('github', '{"username":"a","key":"' + KEY + '"}'), KEY, '다른 서비스는 사용자이름을 붙이지 않고 키 칸만 고른다');
console.log('kaggle-token.test: ' + n + ' ok');
