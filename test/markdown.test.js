'use strict';
// 실행: node test/markdown.test.js   (마크다운 렌더러. 가짜 DOM으로 노드 모양과 안전을 확인한다)
const assert = require('assert');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };

class Node { constructor(t) { this.tag = t; this.children = []; this.attrs = {}; this.style = {}; this.listeners = {}; this.className = ''; this._text = ''; this.classList = { add: (c) => { this.cls = (this.cls ? this.cls + ' ' : '') + c; } }; }
  appendChild(c) { const k = this.children.indexOf(c); if (k >= 0) this.children.splice(k, 1); this.children.push(c); return c; }
  set textContent(v) { this.children = []; this._text = v; if (v) this.children.push({ text: String(v) }); } get textContent() { return this.children.map((c) => c.text != null ? c.text : c.textContent).join(''); }
  addEventListener(ev, fn) { this.listeners[ev] = fn; } setAttribute(k, v) { this.attrs[k] = v; }
  set href(v) { this.attrs.href = v; } get href() { return this.attrs.href; } }
globalThis.document = { createElement: (t) => new Node(t), createTextNode: (t) => ({ text: String(t) }) };
const M = require('../js/markdown.js');
const html = (nd) => nd.children.map((c) => c.text != null ? c.text.replace(/&/g, '&amp;').replace(/</g, '&lt;') : '<' + c.tag + (c.attrs.href ? ' href=' + c.attrs.href : '') + '>' + html(c) + '</' + c.tag + '>').join('');
const R = (t) => html(M.render(new Node('div'), t));

ok(R('**굵게** 와 *기울임* 과 `코드`') === '<p><strong>굵게</strong> 와 <em>기울임</em> 과 <code>코드</code></p>', R('**굵게** 와 *기울임* 과 `코드`'));
ok(R('- 하나\n- 둘') === '<ul><li>하나</li><li>둘</li></ul>', '불릿 목록');
ok(R('1. 가\n2. 나') === '<ol><li>가</li><li>나</li></ol>', '번호 목록');
ok(R('## 제목\n본문') === '<div>제목</div><p>본문</p>', '제목');
ok(R('```js\nvar a = 1 < 2;\n```') === '<pre><code>var a = 1 &lt; 2;</code></pre>', '코드 블록');
ok(R('```\n열린 코드').includes('<pre><code>열린 코드</code></pre>'), '닫히지 않은 코드 블록');
ok(R('[사이트](https://frenchfries777.com/a)') === '<p><a href=https://frenchfries777.com/a>사이트</a></p>', '링크');
ok(R('[나쁨](javascript:alert(1)) [나쁨2](http://x.example/a) [나쁨3](data:text/html,x)').indexOf('<a ') < 0, 'https 아닌 링크는 글자로만');
ok(R('주소는 https://frenchfries777.com/b.') === '<p>주소는 <a href=https://frenchfries777.com/b>https://frenchfries777.com/b</a>.</p>', '맨 주소와 끝 마침표');
const x = R('<img src=x onerror=alert(1)> <script>alert(1)</script> **<b>x</b>**');
ok(!/<img|<script|<b>/.test(x) && x.includes('&lt;img') && x.includes('&lt;script&gt;'.replace('&gt;', '>')), 'HTML은 글자로: ' + x);
ok(R('> 인용') === '<blockquote><p>인용</p></blockquote>', '인용');
ok(R('줄1\n줄2') === '<p>줄1<br></br>줄2</p>', '줄바꿈 유지');
ok(R('2*3*4 곱하기') === '<p>2*3*4 곱하기</p>', '곱셈 별표는 기울임 아님');
ok(R('') === '' && R(null) === '', '빈 입력');
ok(R('---') === '<hr></hr>', '가로줄');
ok(R('**굵게 *안 닫힘').includes('**굵게'), '안 닫힌 서식은 글자로');
ok(!R('[도움말](https://frenchfries.com/ai/help/wiki/%ED%95%9C/)').includes('<a') && !R('https://frenchfries.com/ai/help/wiki/x/').includes('<a') && !R('[x](https://frenchfries777.com/ai/help/wiki/y/)').includes('<a'), '없는 주소(777 빠진 호스트, /ai/ 아래 경로)는 링크로 안 만든다');
ok(R('[ok](https://frenchfries777.com/wiki/)').includes('<a') && R('https://ko.wikipedia.org/wiki/a').includes('<a'), '진짜 주소는 링크');
ok(M.render(new Node('div'), 'x').cls === 'md', 'md 클래스');
// 표
const T = '| 이름 | 공격력 | 가격 |\n|---|---:|---|\n| 검 | 1,200 | 30원 |\n| 활 | 300 | 5원 |\n| 창 | 900 | 20원 |';
const tn = M.render(new Node('div'), T), tbl = tn.children[0];
ok(tbl.cls === undefined && tbl.className === 'md-tbl' && tbl.children[0].tag === 'table', '표가 그려진다');
const tb = tbl.children[0].children[1].children;
ok(tb.length === 3 && tb[0].children[1].children[0].className.indexOf('md-bar top') === 0 && tb[0].children[1].children[0].style.width === '100%', '숫자 열 최대값 막대 100%');
ok(tb[1].children[1].children[0].style.width === '25%', '막대 비율');
ok(tb[0].children[0].children.length === 1 && tb[0].children[0].children[0].text === '검', '글자 열엔 막대 없음');
const ths = tbl.children[0].children[0].children[0].children, rowsText = () => tbl.children[0].children[1].children.map((r) => r.children[0].textContent).join('');
ths[1].listeners.click(); ok(rowsText() === '검창활', '첫 클릭: 숫자 내림차순 ' + rowsText());
ths[1].listeners.click(); ok(rowsText() === '활창검', '두 번째: 오름차순');
ths[1].listeners.click(); ok(rowsText() === '검활창', '세 번째: 원래 순서');
ths[0].listeners.click(); ok(rowsText() === '검창활'.split('').sort((a, b) => a.localeCompare(b, 'ko')).join(''), '글자 열 오름차순');
ok(R('| a | b |\n|---|---|\n| 1 | 2 |').includes('<table>') && !R('a | b\n그냥 글').includes('<table'), '구분줄 있어야 표');
ok(R('| a | b |').indexOf('<table') < 0 && R('| a | b |\n|--').indexOf('<table') < 0, '스트리밍 중 반쯤 온 표는 글자로');
const mixed = M.render(new Node('div'), '| x | 값 |\n|---|---|\n| a | 10원 |\n| b | 20% |\n| c | 30 |');
ok(!JSON.stringify(mixed, (k, v) => k === 'listeners' ? undefined : v).includes('md-bar'), '단위가 섞인 열엔 막대 없음');
ok(!R('| a | b |\n|---|---|\n| <img src=x onerror=1> | 2 |\n| **x** | 3 |').includes('<img'), '표 칸의 HTML도 글자로');
ok(R('앞 문장\n| a | b |\n|---|---|\n| 1 | 2 |\n뒷 문장').startsWith('<p>앞 문장</p><div'.slice(0, 5)) , '문단 뒤 표');
console.log('markdown ok:', n);
