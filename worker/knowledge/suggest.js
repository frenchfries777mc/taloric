// 서고 자동완성(/suggest): 입력창에 몇 글자 치면 서고 글 제목을 찾아 돌려준다. AI 를 부르지 않고 제목 글자 일치만 쓴다(돈이 안 든다).
// POST {q} → {items:[{title, group, label, cat}]}. 공개 글(visibility=public)만, 한국어 글 위주.
const MIN_HANGUL = 2, MIN_LATIN = 3, MAX_Q = 30, SHOW = 4, FETCH = 30;
// 보여 주는 순서: 게임·사이트 자료 먼저, 위키백과는 맨 뒤
const CAT_RANK = { game: 0, gamesrc: 1, wiki: 2, site: 3, help: 4, facts: 5, code: 6, wikimedia: 7, wikipedia: 8 };
const OWN_CATS = 'game,gamesrc,wiki,site,help,facts,code,wikimedia';

// PostgREST 필터에 넣어도 안전한 글자만 남긴다(* % , ( ) 등 제거)
export function suggestTerm(q) {
  return String(q == null ? '' : q).normalize('NFC').replace(/[^\p{L}\p{N} ·\-]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, MAX_Q);
}
const hasHangul = (s) => /[ㄱ-ㆎ가-힣]/.test(s);
export function longEnough(t) { return hasHangul(t) ? t.replace(/\s/g, '').length >= MIN_HANGUL : t.replace(/\s/g, '').length >= MIN_LATIN; }

// 제목 → 화면에 보일 글자. "비콘폴(Beaconfall) 자료: 6. 몬스터" → group "비콘폴(Beaconfall)", label "6. 몬스터"
export function splitTitle(title) {
  const t = String(title || '').replace(/\s+/g, ' ').trim();
  const m = /^(.{1,60}?) 자료: (.+)$/.exec(t);
  const group = m ? m[1] : t, label = m ? m[2].split(' › ')[0] : '';
  return { group: group.slice(0, 60), label: label.slice(0, 50) };
}

// 후보 → 보여 줄 SHOW 개: 앞 글자가 맞는 것 먼저, 같은 묶음(게임 하나)은 처음에 하나씩만 보이고 나머지로 채운다
export function rankItems(rows, term) {
  const low = term.toLowerCase();
  const seen = new Set(), list = [];
  for (const r of rows || []) {
    const title = String(r && r.title || '').trim();
    if (!title || seen.has(title) || !r.id) continue;
    seen.add(title);
    const { group, label } = splitTitle(title);
    const cat = String(r.category || '');
    const starts = title.toLowerCase().startsWith(low) ? 0 : 1;
    list.push({ title, group, label, cat, key: [starts, cat in CAT_RANK ? CAT_RANK[cat] : 9, title.length] });
  }
  list.sort((a, b) => a.key[0] - b.key[0] || a.key[1] - b.key[1] || a.key[2] - b.key[2]);
  const out = [], used = new Set(), rest = [];
  for (const it of list) { if (used.has(it.group)) { rest.push(it); continue; } used.add(it.group); out.push(it); }
  for (const it of rest) out.push(it);
  return out.slice(0, SHOW).map((it) => ({ title: it.title, group: it.group, label: it.label, cat: it.cat }));
}

async function find(env, term, rest) {
  const e = encodeURIComponent(term);
  const base = 'kb_docs?select=id,title,category&visibility=eq.public&lang=eq.ko&limit=' + FETCH + '&title=';
  const [a, b] = await Promise.all([
    rest(env, base + 'ilike.' + e + '*'),                                                    // 앞 글자가 맞는 글(위키백과 포함)
    rest(env, base + 'ilike.*' + e + '*&category=in.(' + OWN_CATS + ')')                   // 가운데 들어 있는 글(우리 자료만)
  ]);
  return (a || []).concat(b || []);
}

// 한 번에 한 입력: 전체 글자로 못 찾으면 끝말(마지막 한두 낱말)로 다시 찾는다(예: "비콘폴 몬스터 약점" → "몬스터 약점" → "약점")
export async function suggestApi(req, env, deps) {
  const reply = deps.reply, rest = deps.rest;
  if (req.method !== 'POST') return reply(req, { error: 'method' }, 405);
  if (parseInt(req.headers.get('content-length') || '0', 10) > 600) return reply(req, { error: 'big' }, 413);
  let b; try { b = await req.json(); } catch (e) { return reply(req, { error: 'bad' }, 400); }
  const full = suggestTerm(b && b.q);
  if (!full) return reply(req, { error: 'bad' }, 400);
  const words = full.split(' ');
  const tries = [full];
  if (words.length > 1) { tries.push(words.slice(-2).join(' ')); tries.push(words[words.length - 1]); }
  try {
    for (const t of tries.filter((x, i) => tries.indexOf(x) === i)) {
      if (!longEnough(t)) continue;
      const items = rankItems(await find(env, t, rest), t);
      if (items.length) return reply(req, { items, term: t });
    }
  } catch (e) { return reply(req, { items: [] }); }
  return reply(req, { items: [] });
}
