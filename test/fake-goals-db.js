'use strict';
// 시험용 가짜 Supabase: 목표 표 세 개와 설정, 서버 함수 두 개를 메모리에서 흉내 낸다(실제 서버의 한도와 같은 12, 12, 8).
// Node 에서는 require 로, 브라우저 시험에서는 <script> 로 올려 쓴다(window.FakeGoalsDb).
(function (root) {
  function makeDb(opts) {
    opts = opts || {};
    const db = { missing: !!opts.missing, settings: null, goals: [], steps: [], links: [], watches: opts.watches || [], subs: opts.subs || [], topics: opts.topics || [], calls: [] };
    let seq = 0;
    const uuid = () => '00000000-0000-4000-8000-' + String(++seq).padStart(12, '0');
    const err = (m) => ({ message: m });
    const T = { taloric_goals: 'goals', taloric_goal_steps: 'steps', taloric_goal_links: 'links', taloric_watches: 'watches', taloric_site_subs: 'subs', taloric_site_topics: 'topics' };

    function builder(table) {
      const q = { op: 'select', filters: [], row: null, all: false };
      const rows = () => (table === 'taloric_goal_settings' ? (db.settings ? [db.settings] : []) : (db[T[table]] || []));
      const run = () => new Promise((resolve) => setTimeout(() => {
        db.calls.push(q.op + ':' + table);
        if (db.missing && /goal/.test(table)) return resolve({ data: null, error: err('relation does not exist') });
        const list = rows();
        const hit = (r) => q.filters.every((f) => f(r));
        if (q.op === 'select') return resolve({ data: list.filter(hit).map((r) => Object.assign({}, r)), error: null });
        if (q.op === 'insert') {
          const r = Object.assign({ id: uuid(), done: false, created_at: new Date().toISOString() }, q.row);
          if (table === 'taloric_goal_steps' && list.filter((x) => x.goal_id === r.goal_id).length >= 12) return resolve({ data: null, error: err('taloric_step_limit') });
          if (table === 'taloric_goal_links' && list.filter((x) => x.goal_id === r.goal_id).length >= 8) return resolve({ data: null, error: err('taloric_link_limit') });
          list.push(r); return resolve({ data: r, error: null });
        }
        if (q.op === 'update') { list.filter(hit).forEach((r) => Object.assign(r, q.row)); return resolve({ data: null, error: null }); }
        if (q.op === 'delete') {
          const keep = list.filter((r) => !(q.all || hit(r)));
          list.length = 0; keep.forEach((r) => list.push(r));
          if (table === 'taloric_goals') { db.steps = db.steps.filter((s) => db.goals.some((g) => g.id === s.goal_id)); db.links = db.links.filter((s) => db.goals.some((g) => g.id === s.goal_id)); }
          return resolve({ data: null, error: null });
        }
        resolve({ data: null, error: null });
      }, 0));
      const b = {
        select() { return b; }, order() { return b; },
        eq(k, v) { q.filters.push((r) => r[k] === v); return b; },
        not() { q.all = true; return b; },
        insert(row) { q.op = 'insert'; q.row = row; return b; },
        update(row) { q.op = 'update'; q.row = row; return b; },
        delete() { q.op = 'delete'; return b; },
        maybeSingle() { return run().then((r) => ({ data: (r.data || [])[0] || null, error: r.error })); },
        then(res, rej) { return run().then(res, rej); }
      };
      return b;
    }

    const client = {
      from: builder,
      rpc(name, args) {
        return new Promise((resolve) => setTimeout(() => {
          db.calls.push('rpc:' + name);
          if (db.missing) return resolve({ data: null, error: err('function does not exist') });
          if (name === 'taloric_goal_set_enabled') { db.settings = { enabled: !!args.p_on }; return resolve({ data: null, error: null }); }
          if (name === 'taloric_goal_create') {
            if (db.goals.length >= 12) return resolve({ data: null, error: err('taloric_goal_limit') });
            const g = { id: uuid(), title: String(args.p_title).trim().slice(0, 120), note: null, kind: 'general', status: 'active', created_at: new Date().toISOString(), done_at: null };
            db.goals.unshift(g);
            (Array.isArray(args.p_steps) ? args.p_steps : []).slice(0, 12).forEach((t, i) => db.steps.push({ id: uuid(), goal_id: g.id, position: i + 1, text: String(t).slice(0, 200), done: false }));
            return resolve({ data: g.id, error: null });
          }
          resolve({ data: null, error: err('unknown rpc') });
        }, 0));
      }
    };
    return { db, client };
  }
  if (typeof module !== 'undefined' && module.exports) module.exports = { makeDb }; else root.FakeGoalsDb = { makeDb };
})(typeof window !== 'undefined' ? window : globalThis);
