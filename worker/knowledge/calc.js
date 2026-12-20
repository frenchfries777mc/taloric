// 계산 답변: 서고의 표(kb_tables)에서 값을 꺼내 코드로 계산한다. AI 는 "어느 표, 어느 행, 어떤 계산"만 고르고 숫자는 만들지 않는다.
// 이 파일은 계산과 모양 만들기만 한다(네트워크 없음). 표를 가져오고 AI 를 부르는 일은 worker.js 의 /calc 가 한다.
// 모든 계산은 분수(BigInt)로 해서 부동소수점 오차가 없고, 사람에게 보일 때만 반올림한다.
const MAX_ROWS_SHOWN = 12, MAX_N = 1000;

// ───────── 분수 ─────────
const babs = (a) => (a < 0n ? -a : a);
const gcd = (a, b) => { a = babs(a); b = babs(b); while (b) { [a, b] = [b, a % b]; } return a || 1n; };
export class Q {
  constructor(n, d) { n = BigInt(n); d = d === undefined ? 1n : BigInt(d); if (d === 0n) throw new Error('div0'); if (d < 0n) { n = -n; d = -d; } const g = gcd(n, d); this.n = n / g; this.d = d / g; }
  add(o) { return new Q(this.n * o.d + o.n * this.d, this.d * o.d); }
  sub(o) { return new Q(this.n * o.d - o.n * this.d, this.d * o.d); }
  mul(o) { return new Q(this.n * o.n, this.d * o.d); }
  div(o) { if (o.n === 0n) throw new Error('div0'); return new Q(this.n * o.d, this.d * o.n); }
  pow(k) { if (!Number.isInteger(k) || k < 0 || k > MAX_N) throw new Error('pow'); let r = new Q(1n); for (let i = 0; i < k; i++) r = r.mul(this); return r; }
  cmp(o) { const a = this.n * o.d, b = o.n * this.d; return a < b ? -1 : a > b ? 1 : 0; }
  isZero() { return this.n === 0n; }
  num() { return Number(this.n) / Number(this.d); }
  static dec(s) {   // "12", "0.04", "-3.5"
    const m = /^(-?)(\d+)(?:\.(\d+))?$/.exec(s); if (!m) throw new Error('num');
    const frac = m[3] || '';
    return new Q((m[1] ? -1n : 1n) * BigInt(m[2] + frac), 10n ** BigInt(frac.length));
  }
}
const Z = new Q(0n), ONE = new Q(1n), HUNDRED = new Q(100n);

// 소수 dp 자리까지 반올림한 글자(0 은 끝에서 지운다)
function toFixedQ(q, dp) {
  const neg = q.n < 0n, a = new Q(babs(q.n), q.d), scale = 10n ** BigInt(dp);
  let v = (a.n * scale * 2n + a.d) / (a.d * 2n);   // 반올림
  let s = v.toString().padStart(dp + 1, '0');
  let out = dp ? s.slice(0, -dp) + '.' + s.slice(-dp) : s;
  if (dp) out = out.replace(/\.?0+$/, '');
  return (neg && /[1-9]/.test(out) ? '-' : '') + out;
}
// 끝나는 소수(2·5 로만 나뉨)인지, 자릿수가 얼마인지
function exactDigits(q) {
  let d = q.d, two = 0, five = 0;
  while (d % 2n === 0n) { d /= 2n; two++; }
  while (d % 5n === 0n) { d /= 5n; five++; }
  return d === 1n ? Math.max(two, five) : -1;
}
// 사람에게 보일 글자: 정확히 끝나는 소수는 그대로(6자리까지), 아니면 유효숫자 sig 개
export function fmt(q, sig) {
  sig = sig || 3;
  const ex = exactDigits(q);
  if (ex >= 0 && ex <= 6) return toFixedQ(q, ex);
  const a = new Q(babs(q.n), q.d);
  let ip = (a.n / a.d).toString().length; if (a.n < a.d) ip = 0;
  let dp;
  if (ip > 0) dp = Math.max(1, sig - ip); else { let lead = 0, x = a; while (x.cmp(new Q(1n, 10n)) < 0 && lead < 12) { x = x.mul(new Q(10n)); lead++; } dp = lead + sig; }
  return toFixedQ(q, Math.min(dp, 12));
}
export const fmtPct = (q) => fmt(q.mul(HUNDRED), 3) + '%';
const withCommas = (s) => s.replace(/^(-?)(\d+)/, (m, sg, d) => sg + d.replace(/\B(?=(\d{3})+(?!\d))/g, ','));

// ───────── 칸 읽기 ─────────
const MISSING = /^(?:|-|—|–|n\/a|없음|해당 없음|추정 불가|계산 불가|확인 못함|모름|\?)$/i;
// → { q, pct, unit } | { list:[Q…] } | null(읽을 수 없음)
export function parseCell(raw) {
  let s = String(raw == null ? '' : raw).trim();
  if (MISSING.test(s)) return null;
  s = s.replace(/(\d),(?=\d{3}(?!\d))/g, '$1');
  if (/^\d+(?:\.\d+)?(?:\s*\/\s*\d+(?:\.\d+)?){1,9}$/.test(s)) return { list: s.split('/').map((x) => Q.dec(x.trim())) };
  const m = /^[×x*]?\s*(-?\d+(?:\.\d+)?)\s*(%|[가-힣A-Za-z/]{0,8})?$/.exec(s);
  if (!m) return null;
  return { q: Q.dec(m[1]), pct: m[2] === '%', unit: m[2] && m[2] !== '%' ? m[2] : '' };
}
const asQ = (c) => (c && c.q ? (c.pct ? c.q.div(HUNDRED) : c.q) : null);

// ───────── 식 계산(안전한 계산기: + − × ÷ ^ ( ) max min, 코드 실행 없음) ─────────
function tokenize(src) {
  const t = []; let i = 0;
  while (i < src.length) {
    const ch = src[i];
    if (/\s/.test(ch)) { i++; continue; }
    let m;
    if ((m = /^\d+(?:\.\d+)?/.exec(src.slice(i)))) { t.push({ k: 'num', v: m[0] }); i += m[0].length; if (src[i] === '%') { t[t.length - 1].pct = true; i++; } continue; }
    if ((m = /^[A-Za-z_][A-Za-z0-9_]*/.exec(src.slice(i)))) { t.push({ k: 'id', v: m[0] }); i += m[0].length; continue; }
    if ('+-−–×*÷/^(),x'.includes(ch)) { t.push({ k: 'op', v: ch === '−' || ch === '–' ? '-' : ch === '×' || ch === '*' ? '*' : ch === '÷' ? '/' : ch }); i++; continue; }
    throw new Error('char');
  }
  return t;
}
// 식 → 나무. 숫자 바로 뒤의 글자는 곱하기(0.2E = 0.2×E)
export function parseExpr(src) {
  const t = tokenize(src); let p = 0;
  const peek = () => t[p], eat = () => t[p++];
  const isOp = (v) => peek() && peek().k === 'op' && peek().v === v;
  function expr() { let l = term(); while (isOp('+') || isOp('-')) { const o = eat().v; l = { t: 'bin', o, l, r: term() }; } return l; }
  function term() {
    let l = pow();
    for (;;) {
      if (isOp('*') || isOp('/')) { const o = eat().v; l = { t: 'bin', o, l, r: pow() }; }
      else if (peek() && (peek().k === 'id' || (peek().k === 'op' && peek().v === '(')) && l.t === 'num') { l = { t: 'bin', o: '*', l, r: pow(), implicit: true }; }
      else break;
    }
    return l;
  }
  function pow() { const b = unary(); if (isOp('^')) { eat(); return { t: 'bin', o: '^', l: b, r: pow() }; } return b; }
  function unary() { if (isOp('-')) { eat(); return { t: 'neg', e: unary() }; } return primary(); }
  function primary() {
    const k = eat(); if (!k) throw new Error('eof');
    if (k.k === 'num') return { t: 'num', q: Q.dec(k.v), pct: !!k.pct, raw: k.v + (k.pct ? '%' : '') };
    if (k.k === 'id') {
      if (isOp('(')) {
        if (!/^(max|min)$/i.test(k.v)) throw new Error('fn');
        eat(); const args = [expr()]; while (isOp(',')) { eat(); args.push(expr()); }
        if (!isOp(')')) throw new Error('paren'); eat();
        return { t: 'call', fn: k.v.toLowerCase(), args };
      }
      return { t: 'var', name: k.v };
    }
    if (k.k === 'op' && k.v === '(') { const e = expr(); if (!isOp(')')) throw new Error('paren'); eat(); return { t: 'group', e }; }
    throw new Error('syntax');
  }
  const e = expr(); if (p < t.length) throw new Error('trail');
  return e;
}
function evalNode(n, vars) {
  switch (n.t) {
    case 'num': return n.pct ? n.q.div(HUNDRED) : n.q;
    case 'var': { if (!Object.prototype.hasOwnProperty.call(vars, n.name)) throw new Error('var:' + n.name); return vars[n.name]; }
    case 'neg': return Z.sub(evalNode(n.e, vars));
    case 'group': return evalNode(n.e, vars);
    case 'call': { const v = n.args.map((a) => evalNode(a, vars)); return v.reduce((a, b) => (n.fn === 'max' ? (b.cmp(a) > 0 ? b : a) : (b.cmp(a) < 0 ? b : a))); }
    case 'bin': {
      const a = evalNode(n.l, vars), b = evalNode(n.r, vars);
      if (n.o === '+') return a.add(b); if (n.o === '-') return a.sub(b); if (n.o === '*') return a.mul(b); if (n.o === '/') return a.div(b);
      if (b.d !== 1n) throw new Error('pow'); return a.pow(Number(b.n));
    }
    default: throw new Error('node');
  }
}
// 나무 → 글자. 변수는 값으로 바꾸고, collapse 면 함수 호출을 계산한 값으로 접는다.
function show(n, vars, collapse, pctOut) {
  const v = (x) => fmt(evalNode(x, vars), 4);
  switch (n.t) {
    case 'num': return n.raw;
    case 'var': return fmt(vars[n.name], 4);
    case 'neg': return '−' + show(n.e, vars, collapse, pctOut);
    case 'group': return '(' + show(n.e, vars, collapse, pctOut) + ')';
    case 'call': return collapse ? v(n) : n.fn + '(' + n.args.map((a) => show(a, vars, collapse, pctOut)).join(', ') + ')';
    case 'bin': { const o = n.o === '*' ? (n.implicit ? '×' : ' × ') : n.o === '/' ? ' ÷ ' : n.o === '-' ? ' − ' : n.o === '^' ? '^' : ' + '; return show(n.l, vars, collapse, pctOut) + o + show(n.r, vars, collapse, pctOut); }
    default: return '?';
  }
}
function calls(n, out) {
  out = out || [];
  if (n.t === 'call') { n.args.forEach((a) => calls(a, out)); out.push(n); }
  else if (n.t === 'bin') { calls(n.l, out); calls(n.r, out); }
  else if (n.t === 'neg' || n.t === 'group') calls(n.e, out);
  return out;
}
const hasPct = (n) => (n.t === 'num' ? n.pct : n.t === 'bin' ? hasPct(n.l) || hasPct(n.r) : n.t === 'call' ? n.args.some(hasPct) : n.t === 'neg' || n.t === 'group' ? hasPct(n.e) : false);

// 식 칸에서 "× (짐이 없으면 0.4)" 같은 조건 곱셈을 떼어 낸다. 남은 괄호 속 설명("15%(호위 훈련 연구)")은 지운다.
export function splitFormula(cell) {
  let s = String(cell || '').trim(); const toggles = [];
  s = s.replace(/\s*[×x*]\s*\(([^()]*?[가-힣][^()]*?)\s+(\d+(?:\.\d+)?)\)/g, (m, label, n) => { toggles.push({ label: label.trim(), f: Q.dec(n) }); return ''; });
  s = s.replace(/\(([^()]*[가-힣][^()]*)\)/g, '');
  return { expr: s.trim(), toggles };
}

// ───────── 이름 맞추기 ─────────
const norm = (s) => String(s || '').toLowerCase().replace(/[\s·・'"`()（）\[\]_-]+/g, '');
export function findName(list, want) {   // 같은 이름 → 하나만 겹치는 이름. 애매하면 null
  const w = norm(want); if (!w) return -1;
  const ex = list.map((x, i) => (norm(x) === w ? i : -1)).filter((i) => i >= 0);
  if (ex.length === 1) return ex[0];
  if (ex.length > 1) return -2;
  const part = list.map((x, i) => (norm(x) && (norm(x).includes(w) || w.includes(norm(x))) ? i : -1)).filter((i) => i >= 0);
  return part.length === 1 ? part[0] : part.length > 1 ? -2 : -1;
}

// ───────── 질문 읽기 ─────────
const NUM_WORDS = /확률|퍼센트|%|몇\s*(?:번|개|마리|판|회|명|레벨|렙|초|분|시간|골드|원|배|칸|턴)|평균|합계|합쳐|합이|다\s*합|총\s*\S{0,10}(?:비용|가격|합|경험치|시간|양|값|골드)|비용|가격|경험치|xp|쿨타임|쿨다운|dps|얼마|계산|기대|전부\s*최대|최대로\s*(?:올|강화)|probab|chance|odds|how\s+(?:many|much|long)|average|total|cost|price|cooldown|expected|\bsum\b|per\s+(?:minute|hour|second)/i;
const ARITH_WORDS = /곱하기|곱하면|곱셈|더하기|더하면|빼기|빼면|나누기|나누면|\d\s*[×÷*^+]\s*\d|\d\s*x\s*\d|\d\s[-/]\s\d|한\s*번\s*(?:이라도|이상)|적어도\s*한|at\s*least\s*once/i;
export const numericIntent = (q) => NUM_WORDS.test(String(q || '')) || ARITH_WORDS.test(String(q || ''));
const RATE_WORDS = /1\s*분|분당|시간당|초당|하루|per\s+(?:minute|hour|second)|an?\s+hour|each\s+(?:minute|hour)/i;
// 질문 글자와 표(제목, 소제목, 열 이름, 행 이름)가 얼마나 겹치는지: 행 이름이 그대로 나오면 크게, 낱말이 겹치면 조금
export function scoreTable(q, t) {
  const nq = norm(q); let s = 0;
  (t.rows || []).forEach((r) => { const k = norm(r[0]); if (k.length >= 2 && nq.includes(k)) s += 3; });
  const head = norm([t.heading, t.caption, (t.cols || []).join(' '), t.doc_title].join(' '));
  const words = String(q).toLowerCase().split(/[^0-9a-z가-힣]+/).filter((w) => w.length >= 2);
  words.forEach((w) => { const stem = /[가-힣]/.test(w) && w.length > 2 ? w.slice(0, 2) : w; if (head.includes(norm(w)) || head.includes(norm(stem))) s += 1; });
  return s;
}

// ───────── 계획(AI 가 고른 것) 검사 ─────────
const OPS = ['chance', 'sum', 'expected', 'formula'];
// AI 글에서 JSON 하나를 꺼낸다
export function readPlan(text) {
  const s = String(text || ''); const a = s.indexOf('{'); if (a < 0) return null;
  for (let b = s.lastIndexOf('}'); b > a; b = s.lastIndexOf('}', b - 1)) { try { const j = JSON.parse(s.slice(a, b + 1)); return j && typeof j === 'object' ? j : null; } catch (e) { /* 더 짧게 */ } }
  return null;
}
const str = (v, n) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f]+/g, ' ').trim().slice(0, n || 80) : '');
export function cleanPlan(p, tables) {
  if (!p || typeof p !== 'object') return null;
  const op = str(p.op, 12).toLowerCase(); if (!OPS.includes(op)) return null;
  const m = /^T?(\d{1,2})$/i.exec(str(p.table, 6)); const ti = m ? Number(m[1]) - 1 : -1;
  if (ti < 0 || ti >= tables.length) return null;
  const r = { op, ti, missing: str(p.missing, 60) };
  r.rows = p.rows === 'all' ? 'all' : Array.isArray(p.rows) ? p.rows.map((x) => str(x, 60)).filter(Boolean).slice(0, 40) : [];
  r.col = str(p.col, 60); r.col2 = str(p.col2, 60) || str(p.weight, 60);
  r.n = Number.isInteger(p.n) && p.n >= 1 && p.n <= MAX_N ? p.n : (typeof p.n === 'string' && /^\d{1,4}$/.test(p.n) && Number(p.n) >= 1 && Number(p.n) <= MAX_N ? Number(p.n) : 0);
  r.levels = Number.isInteger(p.levels) && p.levels >= 1 && p.levels <= 20 ? p.levels : 0;
  r.ask = Array.isArray(p.ask) ? p.ask.map((x) => str(x, 12)).filter((x) => ['p', 'avg', 'atleast'].includes(x)) : [];
  r.vars = {}; if (p.vars && typeof p.vars === 'object') Object.keys(p.vars).slice(0, 6).forEach((k) => { const v = p.vars[k]; if (/^[A-Za-z_][A-Za-z0-9_]{0,15}$/.test(k) && typeof v === 'number' && Number.isFinite(v) && Math.abs(v) < 1e6) r.vars[k] = String(v); });
  r.toggles = Array.isArray(p.toggles) ? p.toggles.map((x) => str(x, 40)).filter(Boolean).slice(0, 3) : [];
  return r;
}

// ───────── 말투(ko, en) ─────────
const koJosa = (w, pair) => { const c = String(w).replace(/[^가-힣0-9A-Za-z]+$/, '').slice(-1); const code = c.charCodeAt(0); const [a, b] = pair.split('/'); if (/[가-힣]/.test(c)) return (code - 0xac00) % 28 ? a : b; if (/[0-9]/.test(c)) return /[013678]/.test(c) ? a : b; return b; };
const T = {
  ko: {
    chip: '계산', chipPart: '일부만 계산', unknown: '모름',
    chanceP: (nm, p) => nm + koJosa(nm, '이/가') + ' 나올 확률은 ' + p + '예요.',
    chanceAvg: (nm, a) => nm + koJosa(nm, '이/가') + ' 나오려면 평균 ' + a + '번 시도해야 해요.',
    chanceAt: (n, x) => n + '번 안에 한 번이라도 나올 확률은 약 ' + x + '예요.',
    sum: (what, v) => what + ' 합은 ' + v + '이에요.', sumPart: (what, v) => what + ' 중 값이 있는 것만 더하면 ' + v + '이에요.',
    expected: (v, col) => '값 × 확률로 계산한 한 번당 기대값은 ' + v + '이에요.' + (col ? ' (' + col + ' 기준)' : ''),
    unk: (m) => '알 수 없어요. 자료에 ' + m + koJosa(m, '이/가') + ' 없어요.',
    formula: (nm, vs) => nm + ': ' + vs.join(', ') + '예요.',
    badSum: (a, b) => '표의 합이 표에 적힌 합과 달라서 계산하지 않았어요 (합 ' + a + ', 표기 ' + b + ').',
    allRows: '표의 모든 행', etc: (n) => ' 외 ' + n + '개',
    miss: (x) => x + ' — 찾은 자료에 없음', total: '합계', each: '각각', stepP: '가중치 ÷ 가중치 합', stepP2: '확률 칸 값', stepAvg: '평균 횟수 = 1 ÷ p', times: '번',
    stepAt: (n) => n + '번 중 1번 이상', stepExp: 'Σ 값 × 확률', stepMissing: (m) => m, stepMissingNote: '이 값이 없어서 그 기준의 값은 계산하지 않았어요',
    sumLabel: (col) => col + ' 합계', replace: '식에 값 대입', tog: (l) => l, tog2: (l) => l, valNote: (c) => '값 칸 ' + c,
    est: '추정'
  },
  en: {
    chip: 'Calculated', chipPart: 'Partly calculated', unknown: 'Unknown',
    chanceP: (nm, p) => 'The chance of ' + nm + ' is ' + p + '.',
    chanceAvg: (nm, a) => 'On average it takes ' + a + ' tries to get ' + nm + '.',
    chanceAt: (n, x) => 'The chance of at least one in ' + n + ' tries is about ' + x + '.',
    sum: (what, v) => 'The total of ' + what + ' is ' + v + '.', sumPart: (what, v) => 'Adding only the values that exist for ' + what + ' gives ' + v + '.',
    expected: (v, col) => 'The expected value per try, value × chance, is ' + v + '.' + (col ? ' (' + col + ')' : ''),
    unk: (m) => "I can't tell. The notes don't have " + m + '.',
    formula: (nm, vs) => nm + ': ' + vs.join(', ') + '.',
    badSum: (a, b) => "The table's weights add up to " + a + ' but the table says ' + b + ', so I did not calculate.',
    allRows: 'all rows in the table', etc: (n) => ' and ' + n + ' more',
    miss: (x) => x + ' — not in the notes I found', total: 'Total', each: 'each', stepP: 'weight ÷ total weight', stepP2: 'chance column', stepAvg: 'average tries = 1 ÷ p', times: '',
    stepAt: (n) => 'at least 1 in ' + n, stepExp: 'Σ value × chance', stepMissing: (m) => m, stepMissingNote: 'This value is missing, so anything based on it was not calculated',
    sumLabel: (col) => col + ' total', replace: 'plug in values', tog: (l) => l, tog2: (l) => l, valNote: (c) => 'value column ' + c,
    est: 'estimate'
  }
};
export const calcLang = (q) => (/[가-힣]/.test(q) ? 'ko' : /^[\x00-\x7f\s]*[A-Za-z]/.test(q) && !/[^\x00-\x7f]/.test(q) ? 'en' : null);

// ───────── 계산 ─────────
const step = (f, r, note, warn) => { const s = { f: String(f), r: String(r) }; if (note) s.note = String(note); if (warn) s.warn = 1; return s; };
const est = (t, col) => /추정/.test([t.heading, t.caption, t.notes, col].join(' '));

// 계획대로 계산한다. 못 하면 null. 계산하면 { status, lead, card }
export function compute(plan, tables, q, lang) {
  const t = tables[plan.ti]; if (!t) return null;
  const L = T[lang] || T.ko;
  const cols = t.cols || [], rows = t.rows || [];
  const names = rows.map((r) => r[0]);
  const ci = (name, dflt) => { if (!name) return dflt; const i = findName(cols, name); return i >= 0 ? i : -1; };
  const used = new Set(); const steps = []; let lead = ''; let status = 'ok'; let missing = plan.missing, blank = '';
  if (!missing && RATE_WORDS.test(q) && ['chance', 'expected'].includes(plan.op) && !cols.some((c) => /시간|초|분|time|sec|cooldown|쿨/i.test(c))) missing = lang === 'en' ? 'the time per try' : '한 번에 걸리는 시간';
  const showCol = [];
  let est1 = false;

  if (plan.op === 'chance') {
    const wc = ci(plan.col, -1); if (wc < 0) return null;
    const ri = plan.rows && plan.rows !== 'all' && plan.rows[0] ? findName(names, plan.rows[0]) : -1; if (ri < 0) return null;
    const ws = rows.map((r) => parseCell(r[wc])), w = ws[ri];
    if (!w || !w.q) { status = 'partial'; blank = rows[ri][0] + ' ' + cols[wc]; steps.push(step(rows[ri][0] + ' · ' + cols[wc], L.unknown, '', true)); used.add(ri); }
    else {
      let sum = Z, allNum = true;
      ws.forEach((x) => { if (x && x.q) sum = sum.add(x.q); else allNum = false; });
      if (t.total_hint != null && allNum && sum.cmp(Q.dec(String(t.total_hint))) !== 0) return { status: 'partial', lead: L.badSum(fmt(sum), String(t.total_hint)), card: { chip: L.chipPart, title: rows[ri][0], steps: [step(L.total, fmt(sum) + ' ≠ ' + t.total_hint, '', true)], table: tableView(t, [ri], [0, wc], L), source: source(t) } };
      if (!allNum) { if (t.total_hint == null) return null; sum = Q.dec(String(t.total_hint)); }
      const p = w.q.div(sum); used.add(ri); showCol.push(wc);
      const ask = plan.ask.length ? plan.ask : ['p', 'avg'];
      steps.push(step('p = ' + fmt(w.q) + ' ÷ ' + fmt(sum), fmt(p, 4), L.stepP));
      const nm = rows[ri][0], parts = [];
      if (ask.includes('p')) parts.push(L.chanceP(nm, fmtPct(p)));
      if (!p.isZero() && ask.includes('avg')) { const a = ONE.div(p); steps.push(step(L.stepAvg, fmt(a) + L.times)); parts.push(L.chanceAvg(nm, fmt(a))); }
      if (plan.n && !p.isZero() && (ask.includes('atleast') || plan.n)) {
        const miss1 = ONE.sub(p).pow(plan.n), at = ONE.sub(miss1);
        steps.push(step(L.stepAt(plan.n) + ' = 1 − (1 − ' + fmt(p, 4) + ')^' + plan.n, fmtPct(at), '= 1 − ' + fmt(miss1, 4)));
        parts.push(L.chanceAt(plan.n, fmtPct(at)));
      }
      if (!parts.length) parts.push(L.chanceP(nm, fmtPct(p)));
      lead = parts.join(' ');
      est1 = est(t, cols[wc]);
    }
  } else if (plan.op === 'sum') {
    const vc = ci(plan.col, -1); if (vc < 0) return null;
    let sel = plan.rows === 'all' || !plan.rows.length ? rows.map((r, i) => i) : plan.rows.map((x) => findName(names, x));
    if (sel.some((i) => i < 0)) return null;
    sel = sel.filter((v, i) => sel.indexOf(v) === i);
    const groups = []; let total = Z, miss = [];
    sel.forEach((i) => {
      const c = parseCell(rows[i][vc]); used.add(i);
      if (!c || (!c.q && !c.list)) { miss.push(rows[i][0]); return; }
      let vals = c.list || [c.pct ? c.q.div(HUNDRED) : c.q];
      if (plan.levels && vals.length > plan.levels) vals = vals.slice(0, plan.levels);
      const expr = vals.map((x) => fmt(x)).join(' + '), sub = vals.reduce((a, b) => a.add(b), Z);
      total = total.add(sub);
      const g = groups.find((x) => x.expr === expr); if (g) g.names.push(rows[i][0]); else groups.push({ expr, names: [rows[i][0]], sub, one: vals.length === 1 });
    });
    if (!groups.length) return null;
    groups.forEach((g) => {
      const label = g.names.length > 1 ? g.names.join('·') + ', ' + L.each + ' ' + g.expr : g.names[0] + ' ' + g.expr;
      steps.push(step(label, g.names.length > 1 ? fmt(g.sub) + ' × ' + g.names.length + ' = ' + fmt(g.sub.mul(new Q(g.names.length))) : fmt(g.sub)));
    });
    if (groups.length > 1) steps.push(step(groups.map((g) => fmt(g.sub.mul(new Q(g.names.length)))).join(' + '), fmt(total)));
    else if (groups[0].names.length > 1) { /* 마지막 값이 이미 합 */ }
    const what = plan.rows === 'all' || !plan.rows.length ? L.allRows : sel.length <= 3 ? sel.map((i) => rows[i][0]).join(', ') : sel.slice(0, 3).map((i) => rows[i][0]).join(', ') + L.etc(sel.length - 3);
    if (miss.length) { status = 'partial'; blank = miss.join(', ') + ' ' + cols[vc]; steps.push(step(miss.join(', ') + ' · ' + cols[vc], L.unknown, '', true)); lead = L.sumPart(what + ' ' + cols[vc], fmt(total)); }
    else lead = L.sum(what + ' ' + cols[vc], withCommas(fmt(total)));
    showCol.push(vc); est1 = est(t, cols[vc]);
  } else if (plan.op === 'expected') {
    const vc = ci(plan.col, -1), wc = ci(plan.col2, -1); if (vc < 0 || wc < 0 || vc === wc) return null;
    let sw = Z, sv = Z; const terms = []; let bad = [];
    rows.forEach((r, i) => {
      const v = asQ(parseCell(r[vc])), w = asQ(parseCell(r[wc]));
      if (!v || !w) { bad.push(r[0]); return; }
      sw = sw.add(w); sv = sv.add(v.mul(w)); terms.push(fmt(v) + '×' + fmt(w, 4)); used.add(i);
    });
    if (!terms.length) return null;
    if (bad.length) { status = 'partial'; blank = bad.join(', '); }
    if (sw.isZero()) return null;
    if (t.total_hint != null && !bad.length) { const H = Q.dec(String(t.total_hint)); if (sw.cmp(H) !== 0 && sw.mul(HUNDRED).cmp(H) !== 0 && sw.cmp(ONE) !== 0) return { status: 'partial', lead: L.badSum(fmt(sw), String(t.total_hint)), card: { chip: L.chipPart, title: cols[vc] + ' × ' + cols[wc], steps: [step(L.total, fmt(sw) + ' ≠ ' + t.total_hint, '', true)], table: tableView(t, [], [0, vc, wc], L), source: source(t) } }; }
    const e = sv.div(sw);
    const shown = terms.length > 7 ? terms.slice(0, 6).join(' + ') + ' + …' : terms.join(' + ');
    steps.push(step(L.stepExp + (sw.cmp(ONE) !== 0 ? ' ÷ ' + fmt(sw) : ''), fmt(e, 4), shown));
    lead = L.expected(fmt(e, 4), cols[vc]); showCol.push(vc, wc); est1 = est(t, cols[vc]) || est(t, cols[wc]);
  } else if (plan.op === 'formula') {
    const vc = ci(plan.col, cols.length - 1); if (vc < 0) return null;
    const ri = plan.rows && plan.rows !== 'all' && plan.rows[0] ? findName(names, plan.rows[0]) : -1; if (ri < 0) return null;
    const sp = splitFormula(rows[ri][vc]); let ast;
    try { ast = parseExpr(sp.expr); } catch (e) { return null; }
    const vars = {}; try { Object.keys(plan.vars).forEach((k) => { vars[k] = Q.dec(plan.vars[k]); }); } catch (e) { return null; }
    let base; try { base = evalNode(ast, vars); } catch (e) { return null; }
    const pct = hasPct(ast), out = (v) => (pct ? fmtPct(v) : fmt(v, 4));
    used.add(ri); showCol.push(vc);
    calls(ast).forEach((c) => { steps.push(step(show(c, vars, false), fmt(evalNode(c, vars), 4), '= ' + show(c, vars, true))); });
    steps.push(step(show(ast, vars, true), out(base), calls(ast).length ? '' : L.replace));
    const vs = [out(base)];
    const want = plan.toggles.map((x) => ({ x, tg: sp.toggles.find((g) => norm(g.label) === norm(x) || norm(g.label).includes(norm(x)) || norm(x).includes(norm(g.label))) })).filter((o) => o.tg);
    if (plan.toggles.length && want.length !== plan.toggles.length) return null;
    want.forEach((o) => { const v = base.mul(o.tg.f); steps.push(step(o.tg.label + ': ' + out(base) + ' × ' + fmt(o.tg.f), out(v))); vs.push(out(v)); });
    lead = want.length ? (lang === 'en' ? L.formula(rows[ri][0], [vs[0] + ' (base)'].concat(want.map((o, i) => vs[i + 1] + ' (' + o.tg.label + ')'))) : L.formula(rows[ri][0], [vs[0]].concat(want.map((o, i) => o.tg.label + ' ' + vs[i + 1])))) : L.formula(rows[ri][0], vs);
    est1 = est(t, cols[vc]);
    // 자료가 식 밖에 적어 둔 계산값과 같은지 대조(예: 호위 표의 "E2 8.4%")
    const lit = new RegExp('[A-Za-z]' + Object.keys(vars).map((k) => String(fmt(vars[k]))).join('') + '\\s+(\\d+(?:\\.\\d+)?)%').exec(t.notes || '');
    if (lit && pct) { const same = Q.dec(lit[1]).cmp(base.mul(HUNDRED)) === 0; if (same) t._check = true; }
  }

  if (missing) {
    status = 'partial';
    steps.push(step(L.stepMissing(missing), L.unknown, L.stepMissingNote, true));
    lead = L.unk(missing) + ' ' + lead;
  }
  const card = { chip: status === 'partial' ? L.chipPart : L.chip, title: plan.op === 'sum' ? L.sumLabel(cols[showCol[0]] || '') : rows[[...used][0]] ? rows[[...used][0]][0] : t.heading, steps: steps.slice(0, 12), table: tableView(t, [...used], [0].concat(showCol), L, missing || blank), source: source(t) };
  if (t._check) card.table.check = true;
  if (est1) card.est = L.est;
  if (t.total_hint != null && plan.op === 'chance' && card.table) card.table.foot = { label: L.total, v: String(t.total_hint), ok: true };
  return { status, lead, card };
}

function tableView(t, used, colIdx, L, missing) {
  const ci = colIdx.filter((v, i) => colIdx.indexOf(v) === i && v < t.cols.length).slice(0, 5);
  const useSet = new Set(used), rows = [];
  const idx = t.rows.map((r, i) => i);
  const pick = idx.length > MAX_ROWS_SHOWN ? idx.filter((i) => useSet.has(i)).slice(0, MAX_ROWS_SHOWN) : idx;
  pick.forEach((i) => rows.push({ c: ci.map((j) => String(t.rows[i][j] == null ? '' : t.rows[i][j]).slice(0, 60)), use: useSet.has(i) ? 1 : 0 }));
  const v = { cols: ci.map((j) => String(t.cols[j]).slice(0, 40)), rows, more: Math.max(0, t.rows.length - pick.length) };
  if (missing) v.miss = L.miss(String(missing).slice(0, 80));
  return v;
}
function source(t) {
  const code = (/\b[\w-]+\.(?:js|ts|py|html|json)(?::\d+)?/.exec(t.heading || '') || [])[0] || '';
  let head = String(t.heading || '').replace(/\s*\([^)]*\.(?:js|ts|py|html|json)[^)]*\)\s*/g, ' ').replace(/^\d+(?:-\d+)?\.\s*/, '').replace(/\s*\b[A-Z_]{3,}\b\s*$/, '').trim();
  const dt = String(t.doc_title || ''), game = dt.split(' 자료')[0];
  if (!head) head = (/ 자료:\s*(.+)$/.exec(dt) || [])[1] || '';   // 소제목이 없으면 글 제목의 절 이름("3. 강화(재료)와 레시피")
  head = head.replace(/^\d+(?:-\d+)?\.\s*/, '').slice(0, 60);
  const o = { title: (game ? game + ' 자료' : '') + (head ? ' › ' + head : '') || dt.slice(0, 80), url: String(t.doc_url || '') };
  if (code) o.code = code;
  return o;
}

// ───────── AI 에게 보낼 계획 요청 글 ─────────
export function planPrompt(q, tables) {
  const list = tables.map((t, i) => 'T' + (i + 1) + ' | ' + [t.doc_title, t.heading].filter(Boolean).join(' › ').slice(0, 100) + ' | 열: ' + t.cols.join(', ').slice(0, 120) + ' | 행 이름: ' + t.rows.slice(0, 14).map((r) => r[0]).join(', ').slice(0, 200) + (t.rows.length > 14 ? ' …(' + t.rows.length + '행)' : '') + (t.total_hint != null ? ' | 표기된 합: ' + t.total_hint : '')).join('\n');
  return [
    '질문의 숫자를 아래 표 중 하나로 계산하려고 해요. 숫자는 쓰지 말고, 어떤 표·행·열로 어떤 계산을 할지만 JSON 한 개로 답하세요. 설명이나 다른 글은 쓰지 마세요.',
    '',
    'op 종류:',
    '- "chance": 가중치(확률) 열에서 한 행이 나올 확률. 필드: table, rows:[행 이름 1개], col:가중치 열 이름, ask:["p","avg","atleast"] 중 필요한 것(p=확률, avg=평균 몇 번, atleast=n번 안에 한 번 이상), n:정수(atleast 일 때)',
    '- "sum": 한 열의 값을 더함(5/8/12 처럼 레벨별 목록이면 레벨을 다 더함). 필드: table, rows:[행 이름들] 또는 "all", col:열 이름, levels:정수(앞의 몇 레벨까지만, 선택)',
    '- "expected": 값 × 확률의 합(한 번당 기대값). 필드: table, col:값 열 이름, col2:확률(가중치) 열 이름',
    '- "formula": 표 칸에 식이 적힌 행에 값을 넣어 계산. 필드: table, rows:[행 이름 1개], col:식이 있는 열 이름, vars:{"E":2}, toggles:["짐이 없으면"] (식에 있는 조건 문구, 선택)',
    '공통 필드 missing: 질문에 답하려면 필요한데 표에 없는 값의 이름(예: "한 번에 걸리는 시간"). 모두 있으면 빼세요.',
    '맞는 표가 없거나 이 계산으로는 답할 수 없으면 {"op":"none"} 만 쓰세요.',
    '',
    '표 목록:', list, '',
    '질문: ' + String(q).slice(0, 300)
  ].join('\n');
}


// ───────── 표 없이 계산: 질문 안에 숫자가 다 있는 계산(곱셈, 퍼센트, 「n번 돌리면 한 번이라도」) ─────────
// 식은 코드가 질문 글에서 뽑거나(AI 없이), AI 가 식만 고른다. 숫자는 언제나 위의 분수 계산기(Q)가 계산하니 AI 가 숫자를 쓰지 못한다.
const PURE_MAX_DIGITS = 15;
const noCommas = (t) => { let o = String(t); for (let i = 0; i < 6; i++) o = o.replace(/(\d),(\d{3})(?!\d)/g, '$1$2'); return o; };
// 질문에서 식 글자를 뽑는다. 못 뽑으면 ''.
export function pureExprFromQ(q) {
  let t = noCommas(q).replace(/\s+/g, ' ');
  // 「n번 해서 한 번이라도 나올 확률」: p%, n 이 모두 질문에 있어야 한다
  if (/한\s*번\s*(?:이라도|이상)|적어도\s*한|하나\s*(?:라도|이상)|at\s*least\s*(?:once|one)|(?:one|once)\s*or\s*more/i.test(t)) {
    const pc = t.match(/(\d+(?:\.\d+)?)\s*%/g) || [];
    if (pc.length === 1) {
      const p = pc[0].replace(/\s+/g, ''), rest = t.replace(pc[0], ' ');
      const ns = [...rest.matchAll(/(\d+)\s*(?:번|회|연차|연뽑|연속|판|장|개|times|tries|rolls|pulls)/gi)];
      if (ns.length === 1 && ns[0][1].length <= 5) return '1-(1-' + p + ')^' + ns[0][1];
    }
  }
  // 「a 의 b%」
  const po = t.match(/(\d+(?:\.\d+)?)\s*(?:원|개|명|골드|마리)?\s*(?:의|에서|중)\s*(\d+(?:\.\d+)?)\s*%/);
  if (po && !/[+×÷*^]|곱|더하|빼|나누/.test(t)) return po[1] + '*' + po[2] + '%';
  t = t.replace(/\s*(?:곱하기|곱하면|곱한|곱셈)\s*/g, ' * ').replace(/\s*(?:더하기|더하면|플러스)\s*/g, ' + ').replace(/\s*(?:빼기|빼면|마이너스)\s*/g, ' - ').replace(/\s*(?:나누기|나누면|나눈|나눗셈)\s*/g, ' / ');
  t = t.replace(/(\d)\s*[x×]\s*(?=\d)/gi, '$1 * ');
  const m = t.match(/\d+(?:\.\d+)?%?(?:(?:\s*[*+×÷^]|\s+[-/](?=\s))\s*\(?\s*\d+(?:\.\d+)?%?\)?)+/);
  return m ? m[0].trim() : '';
}
// 식(글자)을 계산해 { lead, card, v } 로. 식 안에 질문에 없는 숫자가 있으면(1, 2, 100 말고) 거절한다. 못 하면 null.
export function pureCompute(expr, q, lang) {
  expr = String(expr || '').trim();
  if (!expr || expr.length > 120) return null;
  let node, v;
  try { node = parseExpr(expr); v = evalNode(node, {}); } catch (e) { return null; }
  const asked = new Set((noCommas(q).match(/\d+(?:\.\d+)?/g) || []).map((x) => String(Number(x))));
  const lits = expr.match(/\d+(?:\.\d+)?/g) || [];
  if (lits.some((x) => x.replace(/\d/g, '').length === 0 && x.length > PURE_MAX_DIGITS)) return null;
  for (const x of lits) { const k = String(Number(x)); if (!asked.has(k) && !['0', '1', '2', '100'].includes(k)) return null; }
  if (!lits.length) return null;
  const asPct = hasPct(node) || /확률|퍼센트|probab|chance|odds|percent/i.test(q);
  let shown, token;
  if (asPct && v.cmp(Z) >= 0 && v.cmp(ONE) <= 0) { shown = fmtPct(v); token = shown.replace(/%$/, ''); }
  else { token = fmt(v, 6); shown = withCommas(token); }
  if (token === '' || /NaN|Infinity/.test(token)) return null;
  const f = show(node, {}, false), ko = lang !== 'en';
  const lead = f + ' = ' + shown;
  const card = { chip: ko ? '계산' : 'Calc', title: ko ? '식으로 계산했어요' : 'Computed from the formula', steps: [{ f, r: shown }] };
  return { lead, card, v: token, shown };
}
