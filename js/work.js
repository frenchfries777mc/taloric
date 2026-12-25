/* 작업 진행기 (TaloricWork): "계산기 웹페이지를 알아서 만들어 놔", "이 스크립트 짜서 돌려 보고 고쳐서 파일로 줘"처럼 맡기면
   서버(Oracle 의 job 도구)가 혼자 계획 → 파일 쓰기 → 돌려 보기 → 고치기를 되풀이해서 파일로 남긴다. 탭을 닫아도 이어서 하고, 끝나면 웹 푸시와 이 대화로 알려 준다.
   - 무엇이 맡기는 말인지는 라우터(Metis·Fledge)가 정하고(js/router.js), 정규식은 후보만 모은다. 맞게 알아들었는지 "이렇게 이해했어요" 카드로 한 번 묻고 시작한다.
   - 첫 범위: 파일 하나짜리 웹 도구(html)나 스크립트(js·py)와 글·표 파일. 서버 한도: 한 번에 하나, 하루 3개, 25단계·15분. 쓰는 모델은 입력창에서 고른 Metis 나 Fledge 뿐이다.
   - 도는 일은 「맡긴 일」 카드(js/jobs.js)에 보이고, 새로고침하거나 다시 열어도 서버 목록에서 이어서 따라간다. 끝난 결과(요약과 파일)는 맡긴 대화에 한 번만 들어간다(받았다고 서버에 알림).
   - 프로젝트 안에서 맡겼으면 프로젝트 상태판(js/projstate.js)에 작업 기록과 파일 목록을 적는다.
   순수 함수(wanted, plan, resultText)는 Node 에서도 돈다(test/work.test.js). */
(function (root) {
  'use strict';
  var DKEY = 'taloric.v1.workDelivered', POLL_MS = 7000;
  var MAKE = /(만들어|만들|짜 ?줘|짜 ?놔|짜서|작성해|써 ?줘|써 ?놔|개발해|구현해)/;
  var THING = /(웹 ?페이지|웹 ?도구|웹 ?앱|계산기|스크립트|프로그램|도구|툴|코드|파일|페이지|시계|타이머|변환기|게임)/;
  var HAND = /(알아서|맡길게|맡겨|돌려 ?놓|돌려 ?봐|테스트해|고쳐서|끝나면|다 ?되면|완성해 ?놔|해 ?놔|백그라운드)/;
  function wanted(t) {
    var A = root.TaloricAuth; t = String(t == null ? '' : t);
    return t.length >= 6 && t.length <= 600 && MAKE.test(t) && THING.test(t) && HAND.test(t) && !!(A && A.state && A.state().signedIn);
  }
  function oneLine(s, n) { return String(s == null ? '' : s).replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n); }
  function plan(text) { return { kind: 'work', quote: oneLine(text, 120), desc: '혼자 만들고 돌려 보고 고쳐서 파일로 드려요. 탭을 닫아도 이어서 해요.' }; }
  var ERR = {
    user_busy: '지금 하는 작업이 있어요. 끝난 뒤에 맡겨 주세요.', limit: '오늘 맡길 수 있는 작업을 다 썼어요.', busy: '지금 작업 자리가 꽉 찼어요. 잠시 뒤에 다시 맡겨 주세요.',
    off: '작업을 지금은 쓸 수 없어요.', net: '작업을 지금은 쓸 수 없어요.', login: '로그인한 뒤에 맡길 수 있어요.', bad: '무엇을 만들지 조금 더 적어 주세요.'
  };
  var LANG = { html: 'html', js: 'js', mjs: 'js', py: 'python', css: 'css', json: 'json', md: 'md', csv: 'csv', txt: '' };
  var FILE_MAX = 6000, ALL_MAX = 14000;
  function fence(path, text, max) {
    max = max || FILE_MAX;
    var ext = (String(path).split('.').pop() || '').toLowerCase(), body = String(text == null ? '' : text), cut = body.length > max;
    if (cut) body = body.slice(0, max);
    var f = '```';
    while (body.indexOf(f) >= 0) f += '`';
    return '**' + oneLine(path, 80) + '**\n' + f + (LANG[ext] || '') + '\n' + body.replace(/\n+$/, '') + (cut ? '\n…' : '') + '\n' + f;
  }
  // 끝난 작업을 대화에 넣을 글. job: { goal, status, summary }, files: [{path, text}]
  function resultText(job, files) {
    var ok = job && job.status === 'done', goal = oneLine(job && job.goal, 60), out = [(ok ? '작업 끝: ' : '작업 못 끝냄: ') + goal, oneLine(job && job.summary, 300)].filter(Boolean).join('\n');
    var left = ALL_MAX;
    (files || []).slice(0, 6).forEach(function (f) { if (!f || typeof f.path !== 'string' || left < 200) return; var b = fence(f.path, f.text, Math.min(FILE_MAX, left - 120)); left -= b.length; out += '\n\n' + b; });
    return out;
  }

  // ---- 서버·화면 ----
  function Ops() { return root.TaloricOps; }
  function post(path, body) { var O = Ops(); if (!O) return Promise.reject(new Error('noops')); return O.post(path, body).then(function (r) { return r || { s: 0, j: {} }; }); }
  function seen() { try { return JSON.parse(root.localStorage.getItem(DKEY) || '[]'); } catch (e) { return []; } }
  function remember(id) { try { root.localStorage.setItem(DKEY, JSON.stringify(seen().concat([id]).slice(-60))); } catch (e) { /* 저장이 막혀도 서버의 받음 표시가 있다 */ } }
  var live = {};
  function activeConv() { var A = root.TaloricApp; return A && A.activeId ? A.activeId() : ''; }

  // 알림함에 쌓인 「작업 …」 알림(웹 푸시용)은 대화로 받았으니 읽음으로 돌린다
  function clearNotes() {
    var A = root.TaloricAuth; if (!A || !A.client) return Promise.resolve();
    return A.client().then(function (c) {
      return c.from('taloric_notifications').select('id,title').eq('kind', 'follow').is('read_at', null).like('title', /*i18n-skip*/'작업 %').limit(20).then(function (r) {
        var ids = (!r.error && r.data ? r.data : []).map(function (x) { return x.id; });
        return ids.length ? c.rpc('taloric_mark_read', { p_ids: ids }) : null;
      });
    }).catch(function () { return null; });
  }

  function finish(job, h) {
    var id = job.id;
    return post('jobfiles', { id: id }).then(function (r) { return r.s === 200 && r.j && Array.isArray(r.j.files) ? r.j.files : []; }, function () { return []; }).then(function (files) {
      var A = root.TaloricApp, ok = job.status === 'done', text = resultText(job, files);
      if (A && A.deliverBot) A.deliverBot({ convId: job.conv, projectId: job.project, title: (ok ? /*i18n-skip*/'작업 끝' : /*i18n-skip*/'작업 못 끝냄') + ': ' + oneLine(job.goal, 20), text: text });
      remember(id);
      if (h) h.finish(ok, oneLine(job.summary, 300), { persisted: true, visible: !!job.conv && activeConv() === job.conv });
      post('joback', { id: id }).catch(function () { /* 다음에 목록에서 다시 보고 받음 표시를 한다 */ });
      clearNotes();
      var PS = root.TaloricProjState;
      if (PS && PS.afterJob && job.project) PS.afterJob(job.project, (ok ? /*i18n-skip*/'작업: ' : /*i18n-skip*/'작업 못 끝냄: ') + oneLine(job.goal, 30), ok ? files.map(function (f) { return f.path; }) : null);
      delete live[id];
    });
  }
  function track(job) {
    if (!job || !job.id || live[job.id]) return;
    var J = root.TaloricJobs, id = job.id, h = J && J.start ? J.start({ kind: 'work', title: job.goal, convId: job.conv, prompt: job.goal, stop: function () { post('jobstop', { id: id }).catch(function () {}); } }) : null;
    live[id] = { h: h };
    (function tick() {
      root.setTimeout(function () {
        post('jobget', { id: id }).then(function (r) {
          var j = r.s === 200 && r.j && r.j.job;
          if (r.s === 404) { if (h) h.finish(false, '', { silent: true }); delete live[id]; return; }
          if (!j) { tick(); return; }
          if (j.status === 'run') { if (h) h.note(j.steps + '/' + j.max); tick(); return; }
          if (j.status === 'stop') { if (h) h.finish(false, '', { silent: true }); post('joback', { id: id }).catch(function () {}); delete live[id]; return; }
          finish(j, h);
        }, function () { tick(); });
      }, POLL_MS);
    })();
  }
  // 새 작업을 맡긴다. 돌려주는 값: 대화에 보여 줄 한 줄(약속 또는 이유)
  function start(c, text) {
    var MP = root.TaloricModelPick, body = { goal: oneLine(text, 600), conv: c && c.id ? c.id : '', project: c && c.projectId ? c.projectId : '', model: MP && MP.get && MP.get() === 'fledge' ? 'fledge' : 'metis' };
    return post('jobstart', body).then(function (r) {
      if (r.s === 200 && r.j && r.j.ok) { track({ id: r.j.id, goal: body.goal, conv: body.conv, project: body.project }); return '맡겼어요. 끝나면 알려 드릴게요.'; }
      return ERR[r.j && r.j.error] || '작업을 맡기지 못했어요.';
    }, function (e) { return e && e.code === 'login' ? ERR.login : ERR.net; });
  }
  // 다시 열었을 때: 도는 작업은 따라가고, 끝났는데 아직 못 받은 결과는 대화에 넣는다
  function resume() {
    var A = root.TaloricAuth; if (!A || !A.state || !A.state().signedIn) return Promise.resolve(0);
    return post('joblist', {}).then(function (r) {
      var jobs = r.s === 200 && r.j && Array.isArray(r.j.jobs) ? r.j.jobs : [], done = seen(), n = 0;
      jobs.forEach(function (j) {
        if (j.status === 'run') { track(j); n++; }
        else if ((j.status === 'done' || j.status === 'fail') && !j.delivered && done.indexOf(j.id) < 0 && !live[j.id]) { live[j.id] = {}; finish(j, null); n++; }
        else if (!j.delivered && done.indexOf(j.id) >= 0) post('joback', { id: j.id }).catch(function () {});
      });
      return n;
    }, function () { return 0; });
  }
  function boot() {
    var A = root.TaloricAuth; if (!A || !A.onChange) return;
    A.onChange(function () { if (A.state().signedIn) root.setTimeout(resume, 2500); });
    if (A.state && A.state().signedIn) root.setTimeout(resume, 2500);
  }

  var api = { wanted: wanted, plan: plan, resultText: resultText, fence: fence, start: start, resume: resume, track: track, ERR: ERR };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else { root.TaloricWork = api; boot(); }
})(typeof window !== 'undefined' ? window : globalThis);
