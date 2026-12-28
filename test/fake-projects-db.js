'use strict';
// 시험용 가짜 Supabase: 프로젝트 표 둘과 설정, 서버 함수 하나를 메모리에서 흉내 낸다(실제 서버의 한도와 같은 자료 8개, PDF 를 뺀 글자 12,000자, PDF 하나 40,000자. 프로젝트 개수 제한은 없다).
// Node 에서는 require 로, 브라우저 시험에서는 <script> 로 올려 쓴다(window.FakeProjectsDb).
(function (root) {
  function makeDb(opts) {
    opts = opts || {};
    const db = { missing: !!opts.missing, settings: opts.enabled === true ? { enabled: true } : opts.enabled === false ? { enabled: false } : null, projects: [], items: [], calls: [], bodies: [] };
    let seq = 0;
    const uuid = () => '00000000-0000-4000-9000-' + String(++seq).padStart(12, '0');
    const err = (m) => ({ message: m });
    const T = { taloric_projects: 'projects', taloric_project_items: 'items' };

    function builder(table) {
      const q = { op: 'select', filters: [], row: null, all: false, one: false };
      const rows = () => (table === 'taloric_project_settings' ? (db.settings ? [db.settings] : []) : db[T[table]]);
      const run = () => new Promise((resolve) => setTimeout(() => {
        db.calls.push(q.op + ':' + table);
        if (db.missing || (!T[table] && table !== 'taloric_project_settings')) return resolve({ data: null, error: err('relation does not exist') });
        const list = rows();
        const hit = (r) => q.filters.every((f) => f(r));
        if (q.op === 'select') return resolve({ data: list.filter(hit).map((r) => Object.assign({}, r)), error: null });
        if (q.op === 'insert') {
          const now = new Date().toISOString();
          const r = Object.assign({ id: uuid(), created_at: now, updated_at: now }, q.row);
          if (table === 'taloric_projects') {
            Object.assign(r, { instructions: '', use_wiki: true, use_memory: false, color: '#b5e61d' }, q.row, { id: r.id, created_at: now, updated_at: now });
          }
          if (table === 'taloric_project_items') {
            const mine = list.filter((x) => x.project_id === r.project_id);
            if (mine.length >= 8) return resolve({ data: null, error: err('taloric_item_limit') });
            if (r.kind === 'pdf') { if (r.text.length > 40000) return resolve({ data: null, error: err('taloric_pdf_chars') }); }
            else if (mine.filter((x) => x.kind !== 'pdf').reduce((n, x) => n + x.text.length, 0) + r.text.length > 12000) return resolve({ data: null, error: err('taloric_item_chars') });
          }
          db.bodies.push({ table, row: q.row });
          list.push(r); return resolve({ data: q.one ? { id: r.id } : r, error: null });
        }
        if (q.op === 'update') { db.bodies.push({ table, row: q.row }); list.filter(hit).forEach((r) => Object.assign(r, q.row, { updated_at: new Date().toISOString() })); return resolve({ data: null, error: null }); }
        if (q.op === 'delete') {
          const keep = list.filter((r) => !(q.all || hit(r)));
          list.length = 0; keep.forEach((r) => list.push(r));
          if (table === 'taloric_projects') db.items = db.items.filter((s) => db.projects.some((g) => g.id === s.project_id));
          return resolve({ data: null, error: null });
        }
        resolve({ data: null, error: null });
      }, 0));
      const b = {
        select() { return b; }, order() { return b; }, single() { q.one = true; return b; },
        eq(k, v) { q.filters.push((r) => r[k] === v); return b; },
        not() { q.all = true; return b; },
        insert(row) { q.op = 'insert'; q.row = row; return b; },
        update(row) { q.op = 'update'; q.row = row; return b; },
        delete() { q.op = 'delete'; return b; },
        maybeSingle() { return run().then((r) => ({ data: (r.data || [])[0] || null, error: r.error })); },
        then(res, rej) { return run().then((r) => (q.one && r.data && !Array.isArray(r.data) ? r : r), rej).then(res, rej); }
      };
      return b;
    }

    const client = {
      from: builder,
      rpc(name, args) {
        return new Promise((resolve) => setTimeout(() => {
          db.calls.push('rpc:' + name);
          if (db.missing) return resolve({ data: null, error: err('function does not exist') });
          if (name === 'taloric_project_set_enabled') { db.settings = { enabled: !!args.p_on }; return resolve({ data: null, error: null }); }
          resolve({ data: null, error: err('unknown rpc') });
        }, 0));
      }
    };
    return { db, client };
  }
  if (typeof module !== 'undefined' && module.exports) module.exports = { makeDb }; else root.FakeProjectsDb = { makeDb };
})(typeof window !== 'undefined' ? window : globalThis);
