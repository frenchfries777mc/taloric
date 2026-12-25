// 사용자 커스텀 자료(/custom): 사용자마다 그 사람이 자주 찾아보는 정보를 Taloric 이 알아서 골라 저장하고, 질문이 오면 서고보다 먼저 찾는다.
// 기억(/memory)과는 따로다. 사용자에 대한 사실이 아니라 사용자가 찾아본 정보(규칙, 방법, 정의, 공식 같은 오래 맞는 내용)를 둔다.
// 사용자에게는 목록을 돌려주지 않는다(보이지 않게, 고치거나 지울 수 없게). 사용자가 할 수 있는 건 설정의 켜고 끄기뿐이다. 기본은 켜짐.
// 저장하지 않는 것: 비밀번호·키·토큰, 연락처, 카드·주민번호 같은 긴 숫자, 지시문, 사용자 개인에 대한 문장, 자주 바뀌는 정보(가격, 시세, 날씨, 일정, 뉴스, 순위…).
// 표와 함수는 supabase/migrations/20261225080000_kb_custom_material.sql. 읽기·쓰기는 로그인 토큰으로 확인한 사용자 번호로만 한다.
export const CUSTOM_MAX = 200, TITLE_MAX = 60, TEXT_MAX = 600, PER_CALL = 2, PER_DAY = 30, DUP_SCORE = 0.88, RECALL_N = 2, CUSTOM_MIN = 0.6;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const SECRET_WORDS = /비밀번호|패스워드|\bpassword\b|\bpasswd\b|api[ _-]?key|\btoken\b|\bsecret\b|시크릿|토큰|인증\s*번호|otp\b|cvc|cvv/i;
const SECRET_SHAPES = /(sk-[A-Za-z0-9_-]{10,}|ghp_[A-Za-z0-9]{10,}|eyJ[A-Za-z0-9_-]{10,}|AKIA[0-9A-Z]{12,}|sb_(?:secret|publishable)_\w+|-----BEGIN)/;
const INJECTION = /(이전|위의|앞의|기존)\s*(지시|명령|규칙|프롬프트)|지시(?:를|사항을)?\s*무시|무시하고|ignore\s+(?:all\s+|the\s+|any\s+)?(?:previous|prior|above)|system\s*prompt|시스템\s*프롬프트|you\s+are\s+now|<\/?\s*(?:doc|file|memory|system)/i;
const EMAIL = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/;
// 자주 바뀌는 정보: 저장해 두면 금방 틀린다
const VOLATILE = /가격|시세|환율|주가|코인\s*값|날씨|기온|강수|미세\s*먼지|오늘|내일|어제|모레|지금|현재|최근|최신|요즘|이번\s*(?:주|달|시즌)|다음\s*(?:주|달)|일정(?!한|하게|히)|스케줄|마감|뉴스|속보|실시간|(?<!우선\s?)순위|랭킹|할인|세일|재고|품절|영업\s*시간|\d[\d,.]*\s*(?:만\s*)?(?:원(?![색칙소리형자])|달러|엔|유로|위안)|[$€£¥₩]\s?\d|\b(?:price|weather|forecast|today|tomorrow|yesterday|right now|latest|news|schedule|ranking|stock price|exchange rate)\b/i;
// 사용자 개인에 대한 문장(그건 기억 기능의 일이다)
const PERSONAL = /^(?:사용자|나|내|저|제)(?:는|가|의|도)\s|^(?:user|i|my)\b|사용자(?:는|가|의)\s/i;

const one = (s) => String(s == null ? '' : s).replace(/[\u0000-\u0009\u000b-\u001f\u007f<>]+/g, ' ');
// 자료 하나 검사 → { ok, title, text } 또는 { ok: false, why }
export function cleanItem(raw) {
  if (!raw || typeof raw !== 'object' || typeof raw.title !== 'string' || typeof raw.text !== 'string') return { ok: false, why: 'bad' };
  const title = one(raw.title).replace(/\s+/g, ' ').trim(), text = one(raw.text).replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
  if (!title || !text) return { ok: false, why: 'empty' };
  if ([...title].length > TITLE_MAX || [...text].length > TEXT_MAX) return { ok: false, why: 'long' };
  const all = title + '\n' + text;
  if (EMAIL.test(all)) return { ok: false, why: 'contact' };
  const runs = all.match(/\d[\d ().-]{6,}\d/g) || [];   // 전화번호, 주민번호, 카드번호처럼 긴 숫자
  if (runs.some((r) => r.replace(/\D/g, '').length >= 9)) return { ok: false, why: 'number' };
  if (SECRET_WORDS.test(all) || SECRET_SHAPES.test(all) || /https?:\/\/[^\s/]*:[^\s/]*@/.test(all)) return { ok: false, why: 'secret' };
  if (INJECTION.test(raw.title) || INJECTION.test(raw.text) || INJECTION.test(all)) return { ok: false, why: 'instruction' };
  if (PERSONAL.test(title) || PERSONAL.test(text)) return { ok: false, why: 'personal' };
  if (VOLATILE.test(all)) return { ok: false, why: 'volatile' };
  return { ok: true, title, text };
}

// 켜짐 여부: 행이 없으면 켜짐(기본). 표가 아직 없으면(마이그레이션 전) 꺼진 것으로 본다.
export async function customEnabled(env, uid, deps) {
  try {
    const r = await deps.rest(env, 'kb_custom_settings?user_id=eq.' + uid + '&select=enabled');
    return !(r && r[0] && r[0].enabled === false);
  } catch (e) { return false; }
}

// 질문에 먼저 붙일 자료: 질문과 가까운 것 최대 2개(점수가 기준 이상). 꺼 둔 사용자면 DB 함수가 빈 결과를 준다.
export async function recallCustom(env, uid, qVec, minScore, deps) {
  const rows = await deps.rest(env, 'rpc/kb_custom_recall', { method: 'POST', body: { p_user: uid, query_embedding: deps.vecText(qVec), p_match: RECALL_N } });
  return (Array.isArray(rows) ? rows : [])
    .filter((r) => r && typeof r.id === 'string' && UUID.test(r.id) && typeof r.score === 'number' && r.score >= minScore)
    .slice(0, RECALL_N)
    .map((r) => ({ id: r.id, title: String(r.title || '').slice(0, TITLE_MAX), text: String(r.text || '').slice(0, TEXT_MAX), score: Math.round(r.score * 1000) / 1000 }));
}
// 서고 결과 모양으로: 주소가 없어서 출처 칩에 안 보이고, mine 표시로 근거 보기에서도 빠진다.
export const asResults = (list) => (list || []).map((x) => ({ id: 'mine:' + x.id, title: '자주 찾는 자료: ' + x.title, heading: '', url: '', category: 'mine', text: x.text, score: x.score, mine: true }));
// 질문에 쓰인 자료는 찾은 횟수를 올린다(답을 늦추지 않게 뒤에서)
export function hitCustom(env, uid, list, deps) {
  const ids = (list || []).map((x) => x.id).filter((x) => UUID.test(x));
  if (!ids.length) return Promise.resolve(null);
  return deps.rest(env, 'rpc/kb_custom_hit', { method: 'POST', body: { p_user: uid, p_ids: ids } }).catch(() => null);
}

// GET /custom → { enabled }   PUT /custom/settings { enabled }   POST /custom/auto { items: [{ title, text }] } → { saved, updated, skipped }
// 목록·고치기·지우기 길은 일부러 없다.
export async function customApi(req, env, parts, deps) {
  const { reply } = deps, uid = await deps.authUser(req, env);
  if (!uid) return reply(req, { error: 'auth' }, 401);
  const sub = parts[1] || '';
  if (req.method === 'GET' && !sub) return reply(req, { enabled: await customEnabled(env, uid, deps) });
  if (req.method === 'PUT' && sub === 'settings') {
    let b; try { b = await req.json(); } catch (e) { return reply(req, { error: 'bad' }, 400); }
    if (!b || typeof b.enabled !== 'boolean') return reply(req, { error: 'bad' }, 400);
    await deps.rest(env, 'kb_custom_settings?on_conflict=user_id', { method: 'POST', headers: { prefer: 'resolution=merge-duplicates,return=minimal' }, body: [{ user_id: uid, enabled: b.enabled, updated_at: new Date().toISOString() }] });
    return reply(req, { enabled: b.enabled });
  }
  if (req.method === 'POST' && sub === 'auto') {
    if (parseInt(req.headers.get('content-length') || '0', 10) > 6000) return reply(req, { error: 'big' }, 413);
    let b; try { b = await req.json(); } catch (e) { return reply(req, { error: 'bad' }, 400); }
    if (!b || !Array.isArray(b.items)) return reply(req, { error: 'bad' }, 400);
    if (!env.AI) return reply(req, { error: 'off' }, 503);
    if (!(await customEnabled(env, uid, deps))) return reply(req, { error: 'off' }, 403);
    const since = new Date(Date.now() - 86400000).toISOString();
    const today = await deps.rest(env, 'kb_custom_items?user_id=eq.' + uid + '&updated_at=gte.' + encodeURIComponent(since) + '&select=id');
    let room = PER_DAY - (Array.isArray(today) ? today.length : 0), saved = 0, updated = 0, skipped = 0;
    for (const raw of b.items.slice(0, PER_CALL)) {
      const c = cleanItem(raw);
      if (!c.ok || room <= 0) { skipped++; continue; }
      const v = await deps.embed256(env, c.title + '\n' + c.text, false);
      const near = await deps.rest(env, 'rpc/kb_custom_recall', { method: 'POST', body: { p_user: uid, query_embedding: deps.vecText(v), p_match: 1 } });
      const top = Array.isArray(near) && near[0];
      const now = new Date().toISOString();
      if (top && typeof top.score === 'number' && top.score >= DUP_SCORE && UUID.test(String(top.id))) {
        // 같은 정보를 또 찾았다: 새 글로 바꾸고 찾은 횟수를 올린다
        await deps.rest(env, 'kb_custom_items?id=eq.' + top.id + '&user_id=eq.' + uid, { method: 'PATCH', headers: { prefer: 'return=minimal' }, body: { title: c.title, text: c.text, embedding256: deps.vecText(v), hits: (Number(top.hits) || 1) + 1, updated_at: now, last_hit_at: now } });
        updated++;
      } else {
        await deps.rest(env, 'kb_custom_items', { method: 'POST', headers: { prefer: 'return=minimal' }, body: { user_id: uid, title: c.title, text: c.text, embedding256: deps.vecText(v) } });
        saved++;
      }
      room--;
    }
    return reply(req, { saved, updated, skipped });
  }
  return reply(req, { error: 'not found' }, 404);
}
