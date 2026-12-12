'use strict';
// FF777 시험용 가짜 Supabase(표와 함수 몇 개만). Node(test/ff777.test.js)와 브라우저(test/ff777-browser.test.js)가 같이 쓴다.
(function (root) {
  root.makeFFClient = function (T, ME, flags, rpcLog) {
    var admin = function () { return !!flags.admin; }, nextId = 100;
function qb(table) {
  const st = { f: [], op: 'select', vals: null, count: false, head: false, one: false, single: false, sel: false };
  const rows = () => (T[table] || []).filter((r) => st.f.every((fn) => fn(r)));
  const q = {
    select(cols, o) { if (st.op === 'select') st.op = 'select'; st.sel = true; if (o && o.count) { st.count = true; st.head = !!o.head; } return q; },
    eq(c, v) { st.f.push((r) => r[c] === v); return q; }, neq(c, v) { st.f.push((r) => r[c] !== v); return q; }, gt(c, v) { st.f.push((r) => String(r[c]) > String(v)); return q; },
    in(c, a) { st.f.push((r) => a.includes(r[c])); return q; },
    ilike(c, v) { st.f.push((r) => String(r[c] || '').toLowerCase() === String(v).toLowerCase()); return q; },
    or(s) { const ps = s.split(',').map((x) => x.split('.')); st.f.push((r) => ps.some((p) => r[p[0]] === p[2])); return q; },
    order() { return q; }, limit() { return q; },
    maybeSingle() { st.one = true; return q; }, single() { st.single = true; return q; },
    insert(v) { st.op = 'insert'; st.vals = v; return q; }, update(v) { st.op = 'update'; st.vals = v; return q; }, delete() { st.op = 'delete'; return q; },
    then(res, rej) {
      let out;
      try {
        if (st.op === 'insert') { const row = Object.assign({ id: ++nextId }, st.vals); T[table].push(row); out = { data: st.single ? row : [row], error: null }; }
        else if (st.op === 'update') { const rs = rows(); rs.forEach((r) => Object.assign(r, st.vals)); out = { data: rs, error: null }; }
        else if (st.op === 'delete') { const rs = rows(); T[table] = T[table].filter((r) => !rs.includes(r)); out = { data: rs, error: null }; }
        else { const rs = rows(); out = st.count ? { count: rs.length, data: st.head ? null : rs, error: null } : { data: st.one ? rs[0] || null : rs, error: null }; }
      } catch (e) { out = { data: null, error: e }; }
      return Promise.resolve(out).then(res, rej);
    }
  };
  return q;
}
return {
  from: qb,
  auth: { getSession: () => Promise.resolve({ data: { session: { user: { id: ME } } } }) },
  rpc(name, args) {
    rpcLog.push([name, args]);
    if (name === 'ff_is_admin') return Promise.resolve({ data: admin(), error: null });
    if (name === 'ffc_open_dm') return Promise.resolve({ data: 'r1', error: null });
    if (name === 'ff_coin_give') return admin() ? Promise.resolve({ data: 77, error: null }) : Promise.resolve({ data: null, error: { message: 'denied' } });
    if (name === 'ff_coin_daily') return Promise.resolve({ data: [{ coins: 150, got: 30, streak: 7 }], error: null });
    if (name === 'ff_quest_claim') return Promise.resolve({ data: [{ coins: 130, got: args.p_qid === 'play' ? 5 : 2 }], error: null });
    if (name === 'ff_quest_status') return Promise.resolve({ data: flags.quests || [], error: null });
    if (name === 'ff_coin_gift') return Promise.resolve({ data: 90, error: null });
    return Promise.resolve({ data: 1, error: null });
  }
};
  };
})(typeof window !== 'undefined' ? window : globalThis);
if (typeof module !== 'undefined') module.exports = globalThis.makeFFClient;
