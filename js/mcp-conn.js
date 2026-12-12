/* 연결 화면의 「내 MCP 서버」 줄 (TaloricMcpConn): 서버 주소(와 필요하면 토큰)를 붙이면 서버가 그 MCP 서버에 붙어 보고 도구 목록을 읽어 온다. 서버는 3개까지.
   줄은 다른 연결과 같은 모양이다(이름, 상태 한 줄, 단추 하나). 붙인 서버마다 한 줄이 생기고, 비어 있는 줄은 맨 위 하나만 「연결 안 됨」으로 보인다.
   주소와 토큰은 입력 칸 밖에 보이지 않고 서버에만 암호문으로 저장된다. 서버: worker/knowledge/mcpconn.js. 쓰는 쪽: js/mcp.js. */
(function (root) {
  'use strict';
  var C = root.TaloricConnect;
  if (!C) return;
  var SLOTS = ['mcp1', 'mcp2', 'mcp3'], memo = null;
  var MSG = {
    url: '주소를 쓸 수 없어요. https 로 시작하는 공개 주소만 돼요.', token: '토큰 모양이 맞지 않아요.', denied: '서버가 이 토큰을 받아 주지 않아요.', proto: 'MCP 서버로 응답하지 않아요.',
    full: 'MCP 서버는 3개까지 붙일 수 있어요.', empty: '서버에 쓸 수 있는 도구가 없어요.', limit: '잠시 뒤에 다시 해 주세요.', net: '서버에 닿지 못했어요.', timeout: '서버가 제때 응답하지 않았어요.',
    redirect: '서버가 다른 주소로 보내요. 최종 주소를 붙여 주세요.', big: '서버 응답이 너무 커요.', upstream: '서버가 응답하지 않아요.', fail: '연결하지 못했어요. 잠시 뒤에 다시 해 주세요.'
  };
  // 한 번 그릴 때 줄 셋이 같은 목록을 쓰도록 잠깐 기억한다
  function items() {
    if (memo && Date.now() - memo.at < 800) return memo.p;
    var p = C.call('list', {}).then(function (r) { return r.s === 200 && Array.isArray(r.j.items) ? r.j.items : []; }, function () { return []; });
    memo = { at: Date.now(), p: p }; return p;
  }
  SLOTS.forEach(function (id, i) {
    C.register({
      id: id, name: '내 MCP 서버', order: 60 + i, needLogin: true,
      status: function () {
        return items().then(function (list) {
          var mine = {}; list.forEach(function (x) { if (SLOTS.indexOf(x.service) >= 0) mine[x.service] = x; });
          var it = mine[id];
          if (it) { var m = it.meta || {}; return { linked: true, name: it.label || 'MCP 서버', sub: '연결됨 · 도구 ' + (m.tools || 0) + '개' + (m.host ? ' · ' + m.host : '') }; }
          var free = SLOTS.filter(function (s) { return !mine[s]; })[0];
          return id === free ? { linked: false, sub: '연결 안 됨' } : { hidden: true };
        });
      },
      connect: function () {
        C.openDialog({
          title: 'MCP 서버 연결', plain: true, keyLabel: '서버 주소 (https://…)', needModel: true, optional2: true, emptyKey: '서버 주소를 붙여 넣어 주세요.', model: '', model2: { label: '토큰 (없으면 비워 두세요)', secret: true },
          submit: function (v) {
            memo = null;
            return C.call('mcpadd', { url: v.key, token: v.model }).then(function (r) { return r.s === 200 && r.j.ok ? { ok: true } : { error: MSG[r.j && r.j.error] || MSG.fail }; });
          }
        });
      },
      disconnect: function () { memo = null; return C.call('remove', { service: id }).then(function (x) { if (x.s !== 200) throw new Error('http'); }); }
    });
  });
  root.TaloricMcpConn = { SLOTS: SLOTS, MSG: MSG };
})(typeof window !== 'undefined' ? window : globalThis);
