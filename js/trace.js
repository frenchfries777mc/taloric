/* 실시간 보기 (TaloricTrace): 설정 > 답변 > 「실시간 보기」를 켜면, 답이 만들어지는 동안 AI 가 내보내는 출력(글)이 작은 창에 그대로 올라오고, 그 아래 한 줄에 작게 시간·모델·글자·AI 호출·크레딧이 붙는다.
   (옛 설명) 걸린 시간 등:
   걸린 시간, 자료 검색 건수, 모델 이름, 지금까지 나온 글자 수, 부른 도구, AI 를 부른 횟수, 쓴 크레딧, 남은 양.
   - 값은 js/agent.js 가 document 로 보내는 'taloric:trace' 신호(서버가 스트림에 실어 준 것)만 쓴다. 비용은 서버가 한 번의 AI 호출이 끝날 때 알려 주는 값(q.cost, 달러)이라, 끝난 호출의 합계를 보인다(짐작해서 채우지 않는다).
   - 크레딧은 이 질문의 합계와 이 기기에서 오늘(UTC, 서버 한도가 새로 시작하는 때) 쓴 합계. 남은 양은 서버가 알려 준 내 오늘 몫의 남은 비율(q.left).
   - 기본은 꺼짐이고, 꺼져 있으면 신호를 받아도 아무것도 안 한다. 글 내용은 저장하지도 보내지도 않는다(숫자만).
   순수 함수(reduce, rows, money, percent)는 Node 에서도 돌아간다(test/trace.test.js). */
(function (root) {
  'use strict';
  var KEY = 'taloric.v1.trace', DAY = 'taloric.v1.trace.day';

  // ---- 순수 함수 ----
  function fresh(t0) { return { running: false, t0: t0 || 0, t1: 0, chars: 0, text: '', think: '', log: [], seen: {}, calls: 0, model: '', tools: [], search: null, cost: 0, costSeen: false, left: null, ok: true }; }
  function reduce(s, e, now) {
    if (!e || typeof e.kind !== 'string') return s;
    switch (e.kind) {
      case 'start': return Object.assign(fresh(now), { running: true });
      case 'search': {   // 읽는 자료: 새로 나온 것만 줄로 더한다(같은 제목은 한 번)
        var seen = Object.assign({}, s.seen), add = [];
        (Array.isArray(e.items) ? e.items : []).forEach(function (it) {
          var t = it && typeof it.title === 'string' ? it.title.slice(0, 80) : ''; if (!t) return;
          var h = typeof it.heading === 'string' && it.heading ? ' › ' + it.heading.slice(0, 60) : '', c = typeof it.category === 'string' && it.category ? ' (' + it.category.slice(0, 30) + ')' : '', k = t + h;
          if (!seen[k] && add.length + s.log.length < 200) { seen[k] = 1; add.push(/*i18n-skip*/'읽는 자료 · ' + t + h + c); }
        });
        return Object.assign({}, s, { search: Math.max(0, Math.floor(Number(e.n) || 0)), seen: seen, log: s.log.concat(add) });
      }
      case 'model': return typeof e.model === 'string' && e.model ? Object.assign({}, s, { model: e.model.slice(0, 40) }) : s;
      case 'text': return Object.assign({}, s, { chars: Math.max(s.chars, Math.floor(Number(e.chars) || 0)), text: typeof e.text === 'string' ? e.text.slice(-6000) : s.text });
      case 'think': return typeof e.text === 'string' && e.text ? Object.assign({}, s, { think: (s.think + e.text).slice(-12000) }) : s;
      case 'step': return typeof e.text === 'string' && e.text && s.log.length < 200 ? Object.assign({}, s, { log: s.log.concat([e.text.slice(0, 240)]) }) : s;   // 앱이 한 판단(질문 종류, 검색어)
      case 'tool': {
        var n = String(e.name || '').slice(0, 40); if (!n) return s;
        var inp = ''; try { inp = e.input && typeof e.input === 'object' ? JSON.stringify(e.input).slice(0, 200) : ''; } catch (x) { inp = ''; }
        return Object.assign({}, s, { tools: s.tools.concat([n]).slice(-8), log: s.log.length < 200 ? s.log.concat([/*i18n-skip*/'도구 · ' + n + (inp && inp !== '{}' ? ' ' + inp : '')]) : s.log });
      }
      case 'done': {
        var c = typeof e.cost === 'number' && e.cost >= 0 && e.cost < 10 ? e.cost : 0;
        var add = (s.think ? [/*i18n-skip*/'AI 생각 ' + (s.calls + 1) + '\n' + s.think] : []).concat(s.text ? [/*i18n-skip*/'AI 출력 ' + (s.calls + 1) + '\n' + s.text] : []), fin = s.log.length < 200 ? s.log.concat(add) : s.log;
        return Object.assign({}, s, { log: fin, text: '', think: '', calls: s.calls + 1, cost: s.cost + c, costSeen: true, left: typeof e.left === 'number' && e.left >= 0 && e.left <= 1 ? e.left : s.left });
      }
      case 'end': return Object.assign({}, s, { running: false, t1: now || s.t0, ok: e.ok !== false });
      default: return s;
    }
  }
  // 반올림하지 않고 잰 값 그대로 보인다. 12자리 아래는 소수 계산에서 생기는 찌꺼기(0.30000000000000004)라 버린다.
  function dec(n) { var t = Number(n).toFixed(12).replace(/0+$/, '').replace(/\.$/, ''); return t === '-0' ? '0' : t; }
  function money(v) { var n = Number(v); if (!isFinite(n) || n < 0) return '-'; return '$' + dec(n); }
  function percent(left) { var n = Number(left); if (left == null || !isFinite(n)) return ''; if (n <= 0) return '0%'; return dec(Math.min(1, n) * 100) + '%'; }
  function secs(ms) { return dec(Math.max(0, ms) / 1000) + '초'; }
  // 화면에 올릴 줄들: [이름, 값]. 아직 모르는 값은 줄을 만들지 않는다(크레딧만 AI 를 부른 뒤에도 값이 안 오면 끝난 뒤 $0 이 아니라 "-").
  function rows(s, now, dayTotal) {
    var out = [['시간', secs((s.running ? now : s.t1 || now) - s.t0)]];
    if (s.search != null) out.push(['자료 검색', s.search + '건']);
    if (s.model) out.push(['모델', s.model]);
    out.push(['글자', s.chars + '자']);
    if (s.tools.length) out.push(['도구', s.tools.join(', ')]);
    if (s.calls || !s.running) out.push(['AI 호출', s.calls + '번']);
    out.push(['크레딧', s.costSeen ? money(s.cost) : '$0']);   // 끝난 호출의 합계(서버가 호출이 끝날 때마다 알려 준다). 진행 중인 호출 몫은 끝나면 더해진다
    var l = percent(s.left); if (l) out.push(['남은 양', l]);
    if (typeof dayTotal === 'number' && dayTotal > 0) out.push(['오늘 합계', money(dayTotal)]);
    return out;
  }

  // ---- 기기에 남기는 값(숫자만) ----
  function ls() { try { return root.localStorage; } catch (e) { return null; } }
  function enabled() { var s = ls(); try { return !!s && s.getItem(KEY) === '1'; } catch (e) { return false; } }
  function setEnabled(v) { var s = ls(); try { if (s) s.setItem(KEY, v ? '1' : '0'); } catch (e) { /* 이 탭에서는 동작 */ } }
  function today() { return new Date().toISOString().slice(0, 10); }
  function dayTotal() { var s = ls(); try { var o = JSON.parse(s && s.getItem(DAY) || 'null'); return o && o.d === today() && typeof o.v === 'number' ? o.v : 0; } catch (e) { return 0; } }
  function addDay(c) { var s = ls(); if (!s || !(c > 0)) return; try { s.setItem(DAY, JSON.stringify({ d: today(), v: dayTotal() + c })); } catch (e) { /* 보기용 */ } }

  // ---- 화면 ----
  var st = fresh(0), box = null, timer = 0, pending = 0;
  function el(tag, cls, text) { var e = root.document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function paint() {
    pending = 0;
    if (!box) return;
    place();
    var sm = box.querySelector('summary'), line = rows(st, Date.now(), dayTotal()).filter(function (r) { return r[0] !== '자료 검색' && r[0] !== '남은 양' && r[0] !== '도구'; }).map(function (r) { return r[0] + ' ' + r[1]; }).join(' · ');
    sm.textContent = st.running ? /*i18n-skip*/'출력 · 만드는 중 ' + secs(Date.now() - st.t0) : /*i18n-skip*/'출력 · ' + secs(st.t1 - st.t0) + ' · ' + money(st.cost);
    var out = box.querySelector('pre'), near = out.scrollHeight - out.scrollTop - out.clientHeight < 24;
    var shown = st.log.concat(st.think ? [/*i18n-skip*/'AI 생각 ' + (st.calls + 1) + '\n' + st.think] : []).concat(st.text ? [/*i18n-skip*/'AI 출력 ' + (st.calls + 1) + (st.running ? /*i18n-skip*/' (만드는 중)' : '') + '\n' + st.text] : []).join('\n').replace(/\n(?=AI (?:출력|생각) \d)/g, '\n\n');
    if (out.textContent !== shown) { out.textContent = shown; if (near) out.scrollTop = out.scrollHeight; }
    out.hidden = !shown;
    box.querySelector('p').textContent = line;
  }
  function schedule() { if (pending) return; pending = 1; (root.requestAnimationFrame || function (f) { return setTimeout(f, 50); })(paint); }
  // 출력 블록: 새 답(봇 말풍선) 안에 들어가 화면에서 답 글 위에 보인다(CSS order). 일하는 동안 열려서 출력이 흘러 올라오고, 끝나면 한 줄로 접힌다(눌러서 다시 연다).
  // 떠 있지 않고 대화 흐름 안에 있어서 아무것도 가리지 않고 가려지지도 않는다.
  function place() {
    if (!box) return;
    var t = root.document.getElementById('thread'), m = t && t.lastElementChild;
    if (!m || !m.classList || !m.classList.contains('bot')) { box.hidden = true; return; }
    if (box.parentNode !== m) m.appendChild(box);   // 앱 곳곳이 msg.firstChild 를 말풍선으로 써서 맨 앞에 넣으면 답 글이 이 창 안에 써진다. 맨 뒤에 두고 CSS order 로 위에 보인다.
    box.hidden = !enabled();
  }
  function ensureBox() {
    if (box) return box;
    box = el('details', 'live-trace'); box.setAttribute('aria-label', '출력');
    var sm = el('summary', null, '출력'); box.appendChild(sm); box.appendChild(el('pre')); box.appendChild(el('p'));
    return box;
  }
  function onEvent(ev) {
    if (!enabled()) return;
    var d = ev && ev.detail; if (!d) return;
    var was = st;
    st = reduce(st, d, Date.now());
    if (d.kind === 'start') { ensureBox(); box.hidden = true; box.open = true; if (box.parentNode) box.remove(); clearInterval(timer); timer = setInterval(schedule, 200); }
    if (d.kind === 'done' && typeof d.cost === 'number') addDay(d.cost);
    if (d.kind === 'end') { clearInterval(timer); timer = 0; if (box) { paint(); box.open = false; } }
    if (box) schedule();
    return was;
  }
  function mount() {
    var doc = root.document, S = root.TaloricSettings;
    if (!doc) return;
    doc.addEventListener('taloric:trace', onEvent);
    if (!S) return;
    var pane = S.addSection('실시간 보기', 'answer');
    var row = el('div', 'row'), t = el('div', 't'), b = el('b', null, '실시간 출력과 크레딧');
    var sw = el('button', 'sw'); sw.type = 'button'; sw.setAttribute('role', 'switch'); sw.setAttribute('aria-label', '실시간 출력과 크레딧');
    t.appendChild(b); row.appendChild(t); row.appendChild(sw); pane.appendChild(row);
    function paintSw() { sw.setAttribute('aria-checked', String(enabled())); if (box && !enabled()) box.hidden = true; }
    sw.addEventListener('click', function () { setEnabled(!enabled()); paintSw(); });
    paintSw();
  }

  var api = { fresh: fresh, reduce: reduce, rows: rows, money: money, percent: percent, secs: secs, enabled: enabled, setEnabled: setEnabled, mount: mount };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else { root.TaloricTrace = api; if (root.document) root.document.addEventListener('DOMContentLoaded', mount); }
})(typeof window !== 'undefined' ? window : globalThis);
