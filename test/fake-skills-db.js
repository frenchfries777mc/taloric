'use strict';
// 시험용 가짜 Supabase: 스킬 표와 설정, 서버 함수 하나를 메모리에서 흉내 낸다(실제 서버의 한도와 같은 15개, 이름 겹침 금지).
// Node 에서는 require 로 쓴다.
function makeDb(opts) {
  opts = opts || {};
  const db = { missing: !!opts.missing, noItems: !!opts.noItems, skills: [], items: [], calls: [], bodies: [] };
  let seq = 0;
  const uuid = () => '00000000-0000-4000-8000-' + String(++seq).padStart(12, '0');
  const err = (m, code) => ({ message: m, code });
  function builder(table) {
    const q = { op: 'select', filters: [], row: null, all: false, one: false };
    const rows = () => (table === 'taloric_skill_items' ? db.items : db.skills);
    const run = () => new Promise((resolve) => setTimeout(() => {
      db.calls.push(q.op + ':' + table);
      if (db.missing || (table !== 'taloric_skills' && table !== 'taloric_skill_items') || (table === 'taloric_skill_items' && db.noItems)) return resolve({ data: null, error: err('relation does not exist') });
      const list = rows(), hit = (r) => q.filters.every((f) => f(r));
      if (q.op === 'select') return resolve({ data: list.filter(hit).map((r) => Object.assign({}, r)), error: null });
      if (table === 'taloric_skill_items' && q.op === 'insert') {
        const add = [].concat(q.row);
        for (const x of add) { if (!db.skills.some((k) => k.id === x.skill_id) || x.name.length > 80 || x.text.length > 40000) return resolve({ data: null, error: err('check constraint items') }); }
        if (list.length + add.length > 40) return resolve({ data: null, error: err('taloric_skill_items_limit') });
        add.forEach((x) => list.push(Object.assign({ id: uuid(), created_at: new Date().toISOString() }, x)));
        return resolve({ data: null, error: null });
      }
      if (q.op === 'insert') {
        const now = new Date().toISOString();
        const r = Object.assign({ id: uuid(), created_at: now, updated_at: now, enabled: true }, q.row);
        if (list.length >= 15) return resolve({ data: null, error: err('taloric_skill_limit') });
        if (list.some((x) => x.name.trim().toLowerCase() === r.name.trim().toLowerCase())) return resolve({ data: null, error: err('duplicate key value violates unique constraint "taloric_skills_name_uq"', '23505') });
        if (r.avatar && (r.avatar.length > 14000 || !/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+\/=]+$/.test(r.avatar))) return resolve({ data: null, error: err('check constraint avatar') });
        if (r.body.length > 1500 || r.name.length > 30) return resolve({ data: null, error: err('check constraint') });
        db.bodies.push({ table, row: q.row }); list.push(r);
        return resolve({ data: q.one ? { id: r.id } : r, error: null });
      }
      if (q.op === 'update') {
        const mine = list.filter(hit);
        if (q.row.name && list.some((x) => !mine.includes(x) && x.name.trim().toLowerCase() === q.row.name.trim().toLowerCase())) return resolve({ data: null, error: err('dup "taloric_skills_name_uq"', '23505') });
        db.bodies.push({ table, row: q.row }); mine.forEach((r) => { const a = r.author, o = r.origin; Object.assign(r, q.row, { updated_at: new Date().toISOString(), author: a, origin: o }); }); return resolve({ data: null, error: null });
      }
      if (q.op === 'delete') { const keep = list.filter((r) => !(q.all || hit(r))); list.length = 0; keep.forEach((r) => list.push(r)); if (table === 'taloric_skills') { const ids = new Set(db.skills.map((k) => k.id)); db.items = db.items.filter((x) => ids.has(x.skill_id)); } return resolve({ data: null, error: null }); }
      resolve({ data: null, error: null });
    }, 0));
    const b = {
      select() { return b; }, order() { return b; }, limit() { return b; }, single() { q.one = true; return b; },
      eq(k, v) { q.filters.push((r) => r[k] === v); return b; }, not() { q.all = true; return b; },
      insert(row) { q.op = 'insert'; q.row = row; return b; }, update(row) { q.op = 'update'; q.row = row; return b; }, delete() { q.op = 'delete'; return b; },
      maybeSingle() { return run().then((r) => ({ data: (r.data || [])[0] || null, error: r.error })); },
      then(res, rej) { return run().then(res, rej); }
    };
    return b;
  }
  const client = { from: builder };
  return { db, client };
}
if (typeof module !== 'undefined' && module.exports) module.exports = { makeDb }; else window.FakeSkillsDb = { makeDb };
