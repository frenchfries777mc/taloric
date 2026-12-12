// 서고에 이미 있는 위키백과·위키미디어 제목을 모아 have-titles.json 으로 쓴다(겹치는 후보를 빼는 데 쓴다).
// 이 자료는 Supabase 와 Oracle 서고에 나뉘어 있을 수 있어서 둘 다 읽어 합친다(Oracle 은 ORACLE_WRITE_TOKEN 이 있을 때).
'use strict';
const fs = require('fs');
async function collect(sources, cats) {
  const all = new Set();
  for (const s of sources) for (const c of cats) (await s.listTitles(c)).forEach((t) => all.add(t));
  return all;
}
module.exports = { collect };
if (require.main === module) {
  (async () => {
    const env = process.env, sources = [];
    sources.push(require('../lib/supabase').client({ url: env.SUPABASE_URL, key: env.SUPABASE_SERVICE_KEY }));
    if (env.ORACLE_WRITE_TOKEN) sources.push(require('../lib/oracle').client({ url: env.ORACLE_URL || 'https://kb.frenchfries777.com', token: env.ORACLE_WRITE_TOKEN }));
    const all = await collect(sources, ['wikipedia', 'wikimedia']);
    fs.writeFileSync('have-titles.json', JSON.stringify([...all]));
    console.log('서고에 있는 제목 ' + all.size + '개 (' + sources.length + '곳)');
  })().catch((e) => { console.error('::error::' + String(e.message).replace(/Bearer\s+\S+/g, 'Bearer ***')); process.exit(1); });
}
