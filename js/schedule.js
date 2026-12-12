/* 프롬프트 예약 (「감시와 예약」 화면의 예약 탭)
   - 내가 적어 둔 프롬프트를 정한 시간(매일·평일·매주·한 번만)에 Taloric이 대신 물어보고, 결과를 알림함과 대화로 알려 준다.
   - 서버(Supabase)에 예약 표(20261129700000_taloric_schedules.sql)가 있을 때만 쓸 수 있고, 로그인이 필요하다.
   - 실행은 서버(taloric-watch 함수)가 5분마다 한다. 이 파일은 만들기·고치기·쉬기·지우기·기록 보기·「지금 한 번 해 보기」만 맡는다.
   - 프로필 사진 고르기 줄은 스킬과 같은 것을 쓴다(TaloricSkillsUI.avatarPicker). 화면에 넣는 글은 전부 textContent 로만 넣는다.
   순수 함수(whenText, nextText, runText, errText, toArgs, validate)는 Node 에서도 돈다(test/schedule.test.js). */
(function (root) {
  'use strict';

  var LIMIT = 3;                 // 서버가 지키는 값과 같게 (taloric_sched_limit)
  var DOW = ['일', '월', '화', '수', '목', '금', '토'];
  var KINDS = [['daily', '매일'], ['weekdays', '평일(월~금)'], ['weekly', '매주'], ['once', '한 번만']];
  var SKILL_REF = /^(b:[a-z0-9_-]{1,20}|[0-9a-fA-F-]{36})$/;
  var COLS = 'id,name,prompt,kind,at_hour,dow,once_at,tz,urls,use_wiki,skill_ref,avatar,color,enabled,paused_reason,next_run_at,last_run_at,fail_streak,created_at';

  // ---- 순수 함수 ----
  function hourText(h) { h = Number(h); var x = h % 12; if (x === 0) x = 12; return (h < 12 ? '오전 ' : '오후 ') + x + '시'; }
  function dayHour(iso) {
    var d = new Date(iso); if (isNaN(d.getTime())) return '';
    return (d.getMonth() + 1) + '월 ' + d.getDate() + '일 ' + DOW[d.getDay()] + ' ' + hourText(d.getHours());
  }
  function whenText(s) {
    if (!s) return '';
    if (s.kind === 'once') return s.once_at ? dayHour(s.once_at) + ' 한 번' : '한 번';
    var h = hourText(s.at_hour);
    if (s.kind === 'daily') return '매일 ' + h;
    if (s.kind === 'weekdays') return '평일 ' + h;
    if (s.kind === 'weekly') return '매주 ' + (DOW[s.dow] || '?') + '요일 ' + h;
    return '';
  }
  var PAUSED = { failed: '3번 연속 실패해서 쉬는 중이에요', unread: '안 읽은 결과가 쌓여서 쉬는 중이에요', done: '끝났어요', user: '쉬는 중이에요' };
  function nextText(s) {
    if (!s) return '';
    if (!s.enabled) return PAUSED[s.paused_reason] || '쉬는 중이에요';
    return s.next_run_at ? '다음 ' + dayHour(s.next_run_at) : '';
  }
  var RUN = { ok: '결과', same: '전과 같음', failed: '실패', skipped: '건너뜀', retry: '다시 시도 기다리는 중', running: '실행 중', preview: '해 보기' };
  function runText(r) { return (RUN[r && r.status] || '') + (r && r.status === 'failed' && r.error ? ': ' + r.error : ''); }
  function errText(e) {
    var m = String((e && (e.message || e.details)) || e || '');
    if (m.indexOf('taloric_sched_limit') >= 0) return '예약은 ' + LIMIT + '개까지 만들 수 있어요. 안 쓰는 예약을 지우고 다시 해 주세요.';
    if (m.indexOf('taloric_bad_name') >= 0) return '이름을 30자 안으로 적어 주세요.';
    if (m.indexOf('taloric_bad_prompt') >= 0) return '시킬 일을 1,000자 안으로 적어 주세요.';
    if (m.indexOf('taloric_bad_url') >= 0) return '페이지 주소는 http나 https로 시작하는 주소만 넣을 수 있어요(2개까지).';
    if (m.indexOf('taloric_bad_when') >= 0) return '언제 실행할지 다시 골라 주세요.';
    if (m.indexOf('taloric_once_past') >= 0) return '한 번만 실행은 앞으로의 시각으로 정해 주세요.';
    if (m.indexOf('taloric_bad_skill') >= 0) return '고른 스킬을 쓸 수 없어요. 다른 스킬로 바꿔 주세요.';
    if (m.indexOf('taloric_unread') >= 0) return '안 읽은 예약 결과가 많아요. 알림에서 읽음으로 한 뒤 다시 켜 주세요.';
    if (m.indexOf('taloric_paused') >= 0) return '쉬는 중인 예약은 먼저 다시 켜 주세요.';
    if (m.indexOf('taloric_login') >= 0) return '로그인이 필요해요.';
    return '지금은 처리하지 못했어요. 잠시 뒤에 다시 해 주세요.';
  }
  function okUrl(u) { try { var p = new URL(u); return p.protocol === 'http:' || p.protocol === 'https:'; } catch (e) { return false; } }
  // 입력창의 값 → 검사한 값. 잘못이면 {error}
  function validate(f) {
    var name = String(f.name || '').trim(), prompt = String(f.prompt || '').trim();
    if (!name || name.length > 30) return { error: '이름을 30자 안으로 적어 주세요.' };
    if (!prompt || prompt.length > 1000) return { error: '시킬 일을 1,000자 안으로 적어 주세요.' };
    var urls = (f.urls || []).map(function (u) { return String(u || '').trim(); }).filter(Boolean);
    if (urls.length > 2 || !urls.every(okUrl)) return { error: errText('taloric_bad_url') };
    var kind = f.kind;
    if (!KINDS.some(function (k) { return k[0] === kind; })) return { error: errText('taloric_bad_when') };
    var out = { name: name, prompt: prompt, kind: kind, at_hour: null, dow: null, once_at: null, urls: urls, use_wiki: !!f.use_wiki,
      skill_ref: f.skill_ref && SKILL_REF.test(f.skill_ref) ? f.skill_ref : null, avatar: f.avatar || null, color: f.color || null, tz: f.tz || 'Asia/Seoul' };
    if (kind === 'once') {
      var t = new Date(f.once_at); if (isNaN(t.getTime())) return { error: errText('taloric_bad_when') };
      t.setMinutes(0, 0, 0);   // 시각은 정각 단위
      if (t.getTime() <= (f.now || Date.now())) return { error: errText('taloric_once_past') };
      out.once_at = t.toISOString();
    } else {
      var h = Number(f.at_hour); if (!(h >= 0 && h <= 23) || h % 1) return { error: errText('taloric_bad_when') };
      out.at_hour = h;
      if (kind === 'weekly') { var d = Number(f.dow); if (!(d >= 0 && d <= 6) || d % 1) return { error: errText('taloric_bad_when') }; out.dow = d; }
    }
    return { value: out };
  }
  function toArgs(id, v) {
    return { p_id: id || null, p_name: v.name, p_prompt: v.prompt, p_kind: v.kind, p_hour: v.at_hour, p_dow: v.dow, p_once: v.once_at, p_tz: v.tz,
      p_urls: v.urls, p_wiki: !!v.use_wiki, p_skill: v.skill_ref, p_avatar: v.avatar, p_color: v.color };
  }
  function fromRow(r) {
    return { name: r.name, prompt: r.prompt, kind: r.kind, at_hour: r.at_hour, dow: r.dow, once_at: r.once_at, urls: r.urls || [], use_wiki: !!r.use_wiki,
      skill_ref: r.skill_ref || null, avatar: r.avatar || null, color: r.color || null, tz: r.tz || 'Asia/Seoul' };
  }
  var pure = { hourText: hourText, whenText: whenText, nextText: nextText, runText: runText, errText: errText, validate: validate, toArgs: toArgs, fromRow: fromRow, LIMIT: LIMIT, KINDS: KINDS };
  if (typeof module !== 'undefined' && module.exports) module.exports = pure;
  if (typeof document === 'undefined') return;

  // ================================ 화면 ================================
  var A = root.TaloricAuth, Act = root.TaloricActions, S = root.TaloricSkills;
  function SUI() { return root.TaloricSkillsUI; }   // skills-ui.js 는 이 파일보다 늦게 불러와서, 쓸 때 찾는다
  var $ = function (id) { return document.getElementById(id); };
  var sec = $('wSched'), listEl = $('wSchedList'), newBtn = $('wSchedNew'), countEl = $('wSchedCount'), msgEl = $('wSchedMsg');
  if (!A || !Act || !sec || !listEl) return;

  var items = [], ready = true, openRuns = {}, tabNow = '';
  function db() { return A.client(); }
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function say(t, bad) { msgEl.textContent = t || ''; msgEl.classList.toggle('bad', !!bad); }
  function check(r) { if (r && r.error) throw r.error; return r; }
  function mkBtn(label, fn, cls) { var b = el('button', 'wp-btn' + (cls ? ' ' + cls : ''), label); b.type = 'button'; b.addEventListener('click', fn); return b; }
  function avatar(s, big) {
    if (SUI() && SUI().avatarEl) return SUI().avatarEl({ name: s.name, avatar: s.avatar, color: s.color || '#b5e61d' }, big);
    return el('span', 'sk-av' + (big ? ' big' : ''), String(s.name || '?').slice(0, 1));
  }
  function skillName(ref) {
    if (!ref) return '';
    var k = S && S.find ? S.find(ref) : null;
    return k ? k.name : '스킬 없음';
  }

  // ---- 불러오기 ----
  function load() {
    return db().then(function (c) { return c.from('taloric_schedules').select(COLS).order('created_at', { ascending: false }); }).then(function (r) {
      if (r.error) { ready = false; items = []; render(); say('예약을 아직 쓸 수 없어요. 잠시 뒤에 다시 열어 주세요.', true); return; }
      ready = true; items = r.data || []; render();
    }).catch(function () { say('목록을 불러오지 못했어요. 잠시 뒤에 다시 열어 주세요.', true); });
  }
  function after() { return load(); }

  // ---- 활동 기록에서 되돌리기 ----
  function rpcErr(r) { if (r && r.error) throw new Error(errText(r.error)); return r; }
  function save(id, v) { return db().then(function (c) { return c.rpc('taloric_sched_save', toArgs(id, v)); }).then(rpcErr); }
  function setState(id, action) { return db().then(function (c) { return c.rpc('taloric_sched_set_state', { p_id: id, p_action: action }); }).then(rpcErr); }
  Act.register('sched.create', { undo: function (e) {
    return db().then(function (c) { return c.rpc('taloric_sched_delete', { p_id: e.after && e.after.id }); }).then(rpcErr).then(after);
  } });
  Act.register('sched.update', { undo: function (e) {
    var b = e.before; if (!b || !b.id || !b.form) return Promise.reject(new Error('되돌릴 내용이 없어요.'));
    return save(b.id, b.form).then(after);
  } });
  Act.register('sched.delete', { undo: function (e) {
    var b = e.before && e.before.form; if (!b) return Promise.reject(new Error('되돌릴 내용이 없어요.'));
    return save(null, b).then(function (r) { return e.before.paused && r.data ? setState(r.data, 'pause') : r; }).then(after);
  } });
  Act.register('sched.state', { undo: function (e) {
    var a = e.after || {}; if (!a.id || (a.action !== 'pause' && a.action !== 'resume')) return Promise.reject(new Error('되돌릴 내용이 없어요.'));
    return setState(a.id, a.action === 'pause' ? 'resume' : 'pause').then(after);
  } });

  // ---- 목록 ----
  function render() {
    listEl.textContent = '';
    countEl.textContent = items.length + ' / ' + LIMIT;
    newBtn.disabled = !ready;
    if (!items.length) { listEl.appendChild(el('li', 'wp-empty', '아직 만든 예약이 없어요.')); return; }
    items.forEach(function (s) {
      var li = el('li', 'wp-item sc-item' + (s.enabled ? '' : ' off'));
      var head = el('div', 'sc-head'); head.appendChild(avatar(s, true));
      var tx = el('div', 'sc-tx'); tx.appendChild(el('p', 'wp-title', s.name));
      tx.appendChild(el('p', 'wp-meta', whenText(s) + (s.skill_ref ? ' · /' + skillName(s.skill_ref) : '')));
      head.appendChild(tx); li.appendChild(head);
      li.appendChild(el('p', 'wp-body sc-prompt', s.prompt));
      li.appendChild(el('p', 'wp-meta', nextText(s) + (s.last_run_at ? ' · 마지막 실행 ' + dayHour(s.last_run_at) : '')));
      var row = el('div', 'wp-actions');
      if (s.enabled) {
        row.appendChild(mkBtn('지금 실행', function () {
          setState(s.id, 'run_now').then(function () { say('5분 안에 실행하고 결과를 알려 드려요.'); return load(); }, function (e) { say(errText(e), true); });
        }));
        row.appendChild(mkBtn('쉬기', function () { toggle(s, 'pause'); }));
      } else {
        row.appendChild(mkBtn('다시 켜기', function () { toggle(s, 'resume'); }));
      }
      row.appendChild(mkBtn(openRuns[s.id] ? '기록 닫기' : '기록', function () { toggleRuns(s); }));
      row.appendChild(mkBtn('고치기', function () { openEditor(s); }));
      row.appendChild(mkBtn('삭제', function () { remove(s); }, 'danger'));
      li.appendChild(row);
      if (openRuns[s.id]) li.appendChild(runsEl(s));
      listEl.appendChild(li);
    });
  }
  function toggle(s, action) {
    Act.run({ kind: 'sched.state', label: (action === 'pause' ? '예약을 쉬게 했어요: ' : '예약을 다시 켰어요: ') + s.name,
      before: { id: s.id, action: action === 'pause' ? 'resume' : 'pause' }, after: { id: s.id, action: action },
      act: function () { return setState(s.id, action); } }).then(function () { say(''); return load(); }, function (e) { say(errText(e), true); });
  }
  function remove(s) {
    Act.run({ kind: 'sched.delete', label: '예약을 지웠어요: ' + s.name, before: { form: fromRow(s), paused: !s.enabled },
      preview: { title: '이 예약을 지울까요?', rows: [['이름', s.name], ['언제', whenText(s)], ['시킬 일', s.prompt]],
        note: '이 예약의 기록과 받은 알림도 함께 사라져요. 되돌리면 같은 내용으로 새로 만들어요(지난 기록은 돌아오지 않고, 예약이 ' + LIMIT + '개로 꽉 차 있으면 만들 수 없어요).', okLabel: '지우기' },
      act: function () { return db().then(function (c) { return c.rpc('taloric_sched_delete', { p_id: s.id }); }).then(check); } })
      .then(function (r) { if (r.ok) say('지웠어요.'); delete openRuns[s.id]; return load(); }, function (e) { say(errText(e), true); });
  }

  // ---- 기록 ----
  function toggleRuns(s) {
    if (openRuns[s.id]) { delete openRuns[s.id]; render(); return; }
    openRuns[s.id] = { loading: true, list: [] }; render();
    db().then(function (c) { return c.from('taloric_sched_runs').select('id,status,slot,result,sources,error,created_at').eq('schedule_id', s.id).order('slot', { ascending: false }).limit(30); }).then(function (r) {
      if (r.error) throw r.error;
      if (openRuns[s.id]) { openRuns[s.id] = { loading: false, list: r.data || [] }; render(); }
    }).catch(function () { if (openRuns[s.id]) { openRuns[s.id] = { loading: false, list: [], bad: true }; render(); } });
  }
  function runsEl(s) {
    var st = openRuns[s.id], ul = el('ul', 'sc-runs');
    if (st.loading) { ul.appendChild(el('li', 'wp-empty', '불러오는 중…')); return ul; }
    if (st.bad) { ul.appendChild(el('li', 'wp-empty', '기록을 불러오지 못했어요.')); return ul; }
    if (!st.list.length) { ul.appendChild(el('li', 'wp-empty', '아직 실행한 기록이 없어요.')); return ul; }
    st.list.forEach(function (r) {
      var li = el('li', 'sc-run ' + r.status);
      li.appendChild(el('p', 'wp-meta', dayHour(r.slot) + ' · ' + runText(r)));
      if (r.result) {
        li.appendChild(el('p', 'wp-body sc-result', r.result.length > 200 ? r.result.slice(0, 200) + '…' : r.result));
        var b = mkBtn('대화로 열기', function () { openRun(r.id, s.name, r).then(function (done) { if (done && root.TaloricWatch) root.TaloricWatch.close(); }); });
        li.appendChild(b);
      }
      ul.appendChild(li);
    });
    return ul;
  }

  // 결과를 대화로 연다. 같은 실행 번호의 대화는 한 번만 만든다(TaloricChat.openResult).
  function openRun(runId, title, row) {
    var T = root.TaloricChat; if (!T || !T.openResult) return Promise.resolve(false);
    var get = row && row.result ? Promise.resolve(row) : db().then(function (c) { return c.from('taloric_sched_runs').select('id,result,sources').eq('id', runId).limit(1); }).then(function (r) { return r.error || !r.data || !r.data[0] ? null : r.data[0]; });
    return get.then(function (r) {
      if (!r || !r.result) return false;
      var src = (Array.isArray(r.sources) ? r.sources : []).filter(function (x) { return x && x.u && x.t && x.ok !== false; }).map(function (x) { return { title: String(x.t), url: String(x.u) }; });
      return !!T.openResult({ key: runId, title: '⏰ ' + (title || '예약'), text: r.result, sources: src });
    }).catch(function () { return false; });
  }

  // ---- 만들기·고치기 창 ----
  var modal = null, lastFocus = null;
  function closeEditor() { if (!modal) return; modal.remove(); modal = null; document.removeEventListener('keydown', trap, true); if (lastFocus && document.contains(lastFocus)) lastFocus.focus({ preventScroll: true }); }
  function trap(e) {
    if (!modal || modal.hidden) return;
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeEditor(); return; }
    if (e.key !== 'Tab') return;
    var f = Array.prototype.filter.call(modal.querySelectorAll('button, input, textarea, select'), function (x) { return !x.disabled && x.getClientRects().length; });
    if (!f.length) return;
    var first = f[0], last = f[f.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  }
  function field(dlg, label, node, id) { var l = el('label', null, label); if (id) { l.setAttribute('for', id); node.id = id; } dlg.appendChild(l); dlg.appendChild(node); return node; }
  function select(opts, val) { var s = el('select', 'mem-input'); opts.forEach(function (o) { var op = el('option', null, o[1]); op.value = String(o[0]); s.appendChild(op); }); s.value = String(val); return s; }
  function localInput(iso) {
    var d = iso ? new Date(iso) : new Date(Date.now() + 3600000 * 3); d.setMinutes(0, 0, 0);
    function p(n) { return (n < 10 ? '0' : '') + n; }
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + 'T' + p(d.getHours()) + ':00';
  }
  function colors() { return S && S.COLORS ? S.COLORS : ['#b5e61d', '#22b14c', '#e8b04a', '#7fd1e8', '#e88fb0']; }

  function openEditor(s, seed) {
    if (modal) return;
    if (!s && items.length >= LIMIT) { say(errText('taloric_sched_limit'), true); return; }
    lastFocus = document.activeElement;
    var cur = s ? fromRow(s) : { name: '', prompt: (seed && seed.prompt) || '', kind: 'daily', at_hour: 9, dow: 1, once_at: null, urls: [], use_wiki: false, skill_ref: null, avatar: null, color: colors()[0], tz: 'Asia/Seoul' };
    var color = cur.color || colors()[0], av = cur.avatar;
    try { cur.tz = (Intl.DateTimeFormat().resolvedOptions().timeZone) || cur.tz; } catch (e) { /* 한국 시간으로 */ }
    modal = el('div', 'pj-modal');
    var dlg = el('div', 'pj-dlg sc-dlg'); dlg.setAttribute('role', 'dialog'); dlg.setAttribute('aria-modal', 'true'); dlg.setAttribute('aria-label', s ? '예약 고치기' : '새 예약');
    dlg.appendChild(el('h2', null, s ? '예약 고치기' : '새 예약'));
    dlg.appendChild(el('label', null, '프로필 사진 (선택)'));
    var nameIn;
    var picker = SUI() && SUI().avatarPicker ? SUI().avatarPicker({ avatar: av, getName: function () { return (nameIn && nameIn.value) || cur.name || '?'; }, getColor: function () { return color; }, onChange: function (u) { av = u; } }) : null;
    if (picker) picker.nodes.forEach(function (n) { dlg.appendChild(n); });
    dlg.appendChild(el('label', null, '색(사진이 없을 때)'));
    var swc = el('div', 'pj-sw'); swc.setAttribute('role', 'radiogroup'); swc.setAttribute('aria-label', '예약 색');
    var swb = colors().map(function (c) {
      var b = el('button', 'pj-swb'); b.type = 'button'; b.style.background = c; b.setAttribute('role', 'radio'); b.setAttribute('aria-label', c); b.setAttribute('aria-checked', String(c === color));
      b.addEventListener('click', function () { color = c; swb.forEach(function (x) { x.setAttribute('aria-checked', String(x === b)); }); if (picker) picker.paint(); }); swc.appendChild(b); return b;
    });
    dlg.appendChild(swc);
    nameIn = el('input', 'mem-input'); nameIn.type = 'text'; nameIn.maxLength = 30; nameIn.value = cur.name; nameIn.placeholder = '예: 아침 게임 소식';
    nameIn.addEventListener('input', function () { if (picker) picker.paint(); });
    field(dlg, '이름 (30자까지)', nameIn, 'scName');
    var prIn = el('textarea', 'mem-input'); prIn.rows = 4; prIn.maxLength = 1000; prIn.value = cur.prompt; prIn.placeholder = '예: 어제 바뀐 게임 소식을 세 줄로 알려줘';
    field(dlg, '시킬 일 (1,000자까지)', prIn, 'scPrompt');
    var kindIn = select(KINDS, cur.kind);
    var hours = []; for (var h = 0; h < 24; h++) hours.push([h, hourText(h)]);
    var hourIn = select(hours, cur.at_hour == null ? 9 : cur.at_hour), dowIn = select(DOW.map(function (d, i) { return [i, d + '요일']; }), cur.dow == null ? 1 : cur.dow);
    var onceIn = el('input', 'mem-input'); onceIn.type = 'datetime-local'; onceIn.step = '3600'; onceIn.value = localInput(cur.once_at);
    dlg.appendChild(el('label', null, '언제'));
    var when = el('div', 'sc-when'); when.appendChild(kindIn); when.appendChild(dowIn); when.appendChild(hourIn); when.appendChild(onceIn); dlg.appendChild(when);
    kindIn.setAttribute('aria-label', '반복'); dowIn.setAttribute('aria-label', '요일'); hourIn.setAttribute('aria-label', '시각'); onceIn.setAttribute('aria-label', '날짜와 시각');
    function sync() { var k = kindIn.value; dowIn.hidden = k !== 'weekly'; hourIn.hidden = k === 'once'; onceIn.hidden = k !== 'once'; }
    kindIn.addEventListener('change', sync); sync();
    var u1 = el('input', 'mem-input'), u2 = el('input', 'mem-input');
    [u1, u2].forEach(function (u, i) { u.type = 'url'; u.maxLength = 2048; u.placeholder = 'https://'; u.value = cur.urls[i] || ''; });
    dlg.appendChild(el('label', null, '읽을 페이지 주소 (선택, 2개까지)')); dlg.appendChild(u1); dlg.appendChild(u2);
    var wikiL = el('label', 'sc-check'), wiki = el('input'); wiki.type = 'checkbox'; wiki.checked = cur.use_wiki; wikiL.appendChild(wiki); wikiL.appendChild(el('span', null, '허브 위키도 찾아서 읽기')); dlg.appendChild(wikiL);
    var skills = [['', '없음']].concat(((S && S.usable ? S.usable() : []).filter(function (k) { return SKILL_REF.test(k.id); })).map(function (k) { return [k.id, '/' + k.name]; }));
    if (cur.skill_ref && !skills.some(function (x) { return x[0] === cur.skill_ref; })) skills.push([cur.skill_ref, '/' + skillName(cur.skill_ref)]);
    var skIn = select(skills, cur.skill_ref || ''); field(dlg, '스킬 (선택)', skIn, 'scSkill');

    var prev = el('div', 'sc-prev'); prev.hidden = true; prev.setAttribute('aria-live', 'polite');
    var err = el('p', 'pj-sub bad'); err.setAttribute('role', 'alert'); err.hidden = true;
    dlg.appendChild(prev); dlg.appendChild(err);
    function read() {
      return validate({ name: nameIn.value, prompt: prIn.value, kind: kindIn.value, at_hour: hourIn.value, dow: dowIn.value, once_at: onceIn.value, urls: [u1.value, u2.value],
        use_wiki: wiki.checked, skill_ref: skIn.value, avatar: av, color: color, tz: cur.tz });
    }
    function fail(t) { err.textContent = t; err.hidden = !t; }
    var tryBtn = mkBtn('지금 한 번 해 보기', function () {
      var p = String(prIn.value).trim();
      if (!p || p.length > 1000) { fail('시킬 일을 1,000자 안으로 적어 주세요.'); return; }
      var urls = [u1.value, u2.value].map(function (u) { return u.trim(); }).filter(Boolean);
      if (!urls.every(okUrl)) { fail(errText('taloric_bad_url')); return; }
      fail(''); tryBtn.disabled = true; prev.hidden = false; prev.textContent = '해 보는 중…';
      A.token().then(function (tok) {
        if (!tok) throw new Error('taloric_login');
        return root.fetch(A.fnUrl('taloric-watch'), { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + tok }, body: JSON.stringify({ preview: { prompt: p, urls: urls, use_wiki: wiki.checked, skill_ref: skIn.value || null } }) });
      }).then(function (r) { return r.json(); }).then(function (j) {
        tryBtn.disabled = false; prev.textContent = '';
        if (!j || !j.ok) { prev.hidden = true; fail((j && j.error) || errText(null)); return; }
        prev.appendChild(el('p', 'wp-body sc-result', j.text));
        var names = (j.sources || []).map(function (x) { return x && x.t; }).filter(Boolean);
        if (names.length) prev.appendChild(el('p', 'wp-meta', '읽은 곳: ' + names.slice(0, 5).join(', ')));
      }).catch(function (e) { tryBtn.disabled = false; prev.hidden = true; fail(errText(e)); });
    });
    var acts = el('div', 'pj-acts end');
    var go = el('button', 'btn pri', s ? '저장' : '만들기'); go.type = 'button';
    go.addEventListener('click', function () {
      var v = read(); if (v.error) { fail(v.error); return; }
      fail(''); go.disabled = true; modal.hidden = true;
      var done = function () { go.disabled = false; };
      if (s) {
        Act.run({ kind: 'sched.update', label: '예약을 고쳤어요: ' + v.value.name, before: { id: s.id, form: fromRow(s) }, after: { id: s.id },
          act: function () { return save(s.id, v.value); } }).then(function (r) { done(); if (r && r.cancelled) { modal.hidden = false; return; } closeEditor(); say('저장했어요.'); return load(); }, function (e) { done(); modal.hidden = false; fail(errText(e)); });
      } else {
        Act.run({ kind: 'sched.create', label: '예약을 만들었어요: ' + v.value.name,
          preview: { title: '이 예약을 만들까요?', rows: [['이름', v.value.name], ['언제', whenText(v.value)], ['시킬 일', v.value.prompt], ['개수', (items.length + 1) + ' / ' + LIMIT]],
            note: '정한 시간에 Taloric이 AI를 불러서 비용이 조금 들어요(하루 5번까지). 결과는 알림함과 대화로 와요.', okLabel: '만들기' },
          act: function () { return save(null, v.value).then(function (r) { return { after: { id: r.data, name: v.value.name } }; }); } })
          .then(function (r) { done(); if (r && r.cancelled) { modal.hidden = false; return; } closeEditor(); say('만들었어요. 정한 시간에 결과를 알려 드려요.'); if (root.TaloricPush) root.TaloricPush.ensure(); return load(); }, function (e) { done(); modal.hidden = false; fail(errText(e)); });
      }
    });
    acts.appendChild(tryBtn); acts.appendChild(mkBtn('취소', closeEditor, '')); acts.appendChild(go); dlg.appendChild(acts);
    modal.appendChild(dlg);
    if (picker) picker.paint();
    modal.addEventListener('mousedown', function (e) { if (e.target === modal) closeEditor(); });
    document.body.appendChild(modal); document.addEventListener('keydown', trap, true);
    nameIn.focus();
  }

  newBtn.addEventListener('click', function () { openEditor(null); });
  document.addEventListener('watch:tab', function (e) { tabNow = e.detail && e.detail.tab; if (tabNow === 'sched' && A.state().signedIn) load(); });
  document.addEventListener('watch:loaded', function () { if (tabNow === 'sched' && !modal) load(); });
  A.onChange(function (st) { if (!st.signedIn) { items = []; openRuns = {}; closeEditor(); render(); say(''); } });
  render();

  root.TaloricSched = { openRun: openRun, openNew: function (seed) { if (root.TaloricWatch && root.TaloricWatch.open('sched')) openEditor(null, seed || {}); }, pure: pure };
})(typeof window !== 'undefined' ? window : globalThis);
