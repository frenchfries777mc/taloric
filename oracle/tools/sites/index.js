// 전용 계정이 있는 사이트 목록. 사이트 하나 = sites/<이름>.js 파일 하나(ff777.js 가 틀) + 아래 SITES 에 한 줄.
// 레시피 모양:
//   id, label        이름(화면에 보임)
//   hosts            이 사이트의 이름들(하위 이름 포함). 전용 계정 세션은 이 밖으로 문서를 못 연다.
//   start            처음 열 주소
//   login.url        로그인 화면 주소
//   login.steps      [{ fill:'선택자', as:'user'|'pass' }, { click:'선택자' }, { press:'Enter' }] 순서대로
//   login.ok         로그인이 됐는지: { eval:'참이면 됨' } 또는 { gone:'사라지면 됨' }
//   login.otp        (선택) 2단계 인증 칸 선택자. 보이면 못 한다고 알린다
//   create           (선택) 있으면 관리자가 「연결」만 눌러도 서버가 계정을 만들어 금고에 넣는다(check 와 같이 필요)
//   readPost         읽기용 POST 로 허용할 주소(정규식 글). 나머지 바꾸는 요청은 관리자 말고는 막힌다
//   deny             어떤 요청이든 막을 주소 조각(정규식 글). 예: 로그아웃
import ff777 from './ff777.js';

export const SITES = { ff777 };

export const hostIn = (recipe, host) => { const h = String(host || '').toLowerCase(); return recipe.hosts.some((x) => h === x || h.endsWith('.' + x)); };

// Worker 에 알려 주는 부분(비밀번호는 여기 없다)
export const publicPolicy = (r) => ({ id: r.id, label: r.label, hosts: r.hosts.slice(), start: r.start, readPost: (r.readPost || []).slice(), deny: (r.deny || []).slice(), create: !!r.create });

// 레시피가 규칙에 맞는지(시험이 부른다): 틀리면 이유를 돌려준다
export function checkRecipe(r) {
  if (!r || !/^[a-z][a-z0-9-]{1,23}$/.test(r.id || '')) return 'id';
  if (!r.label || !Array.isArray(r.hosts) || !r.hosts.length) return 'hosts';
  for (const h of r.hosts) if (!/^[a-z0-9.-]+\.[a-z]{2,}$/.test(h)) return 'host ' + h;
  for (const u of [r.start, r.login && r.login.url]) {
    let x; try { x = new URL(u); } catch (e) { return 'url'; }
    if (x.protocol !== 'https:' || x.port || x.username || !hostIn(r, x.hostname)) return 'url ' + u;
  }
  const st = r.login && r.login.steps;
  if (!Array.isArray(st) || !st.some((s) => s.fill && s.as === 'user') || !st.some((s) => s.fill && s.as === 'pass')) return 'steps';
  if (!r.login.ok || (!r.login.ok.eval && !r.login.ok.gone)) return 'ok';
  for (const p of [...(r.readPost || []), ...(r.deny || [])]) { try { new RegExp(p); } catch (e) { return 'regex ' + p; } }
  return '';
}
