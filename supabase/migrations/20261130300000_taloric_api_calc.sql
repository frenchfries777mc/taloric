-- Taloric API 계산(POST /v1/calc): 질문(ask)과 따로 세고 한도도 따로 넉넉하게 둔다. 계산은 코드가 하기 때문이다.
-- 기존 사용 표에 칸 하나(calc_n)만 더하고, taloric_api_hit 과 같은 규칙의 함수 하나(taloric_api_calc_hit)를 만든다. 기존 함수와 데이터는 건드리지 않는다.
-- 여러 번 실행해도 안전하다(삭제 문 없음).

alter table public.taloric_api_usage add column if not exists calc_n integer not null default 0 check (calc_n >= 0);

-- 규칙은 taloric_api_hit 과 같다: 한도 = p_min + floor((p_max - p_min) * 여유), 여유 = max(0, 1 - 오늘 계산 전체 / p_total_max).
-- 관리자(p_unlimited)는 한도 없이 센다. 전체가 p_total_max 에 닿으면 관리자가 아닌 사람은 모두 막힌다(reason 'total').
create or replace function public.taloric_api_calc_hit(p_user uuid, p_count boolean, p_min integer, p_max integer, p_total_max integer, p_unlimited boolean)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  d date := (now() at time zone 'Asia/Seoul')::date;
  u integer;
  t integer;
  f numeric;
  lim integer;
begin
  select coalesce(calc_n, 0) into u from public.taloric_api_usage where day = d and user_id = p_user;
  u := coalesce(u, 0);
  select coalesce(sum(calc_n), 0) into t from public.taloric_api_usage where day = d;
  f := case when p_total_max > 0 then greatest(0, 1 - t::numeric / p_total_max) else 0 end;
  lim := case when p_unlimited then 100000 else greatest(p_min, 0) + floor(greatest(p_max - p_min, 0) * f)::integer end;
  if not p_unlimited and t >= greatest(p_total_max, 0) then
    return jsonb_build_object('ok', false, 'reason', 'total', 'user_n', u, 'limit', lim, 'free', f, 'total_n', t);
  end if;
  if not p_count then
    return jsonb_build_object('ok', u < lim, 'reason', case when u < lim then null else 'user' end, 'user_n', u, 'limit', lim, 'free', f, 'total_n', t);
  end if;
  if u >= lim then
    return jsonb_build_object('ok', false, 'reason', 'user', 'user_n', u, 'limit', lim, 'free', f, 'total_n', t);
  end if;
  insert into public.taloric_api_usage (day, user_id, n, calc_n) values (d, p_user, 0, 1)
    on conflict (day, user_id) do update set calc_n = public.taloric_api_usage.calc_n + 1;
  return jsonb_build_object('ok', true, 'user_n', u + 1, 'limit', lim, 'free', f, 'total_n', t + 1);
end;
$$;

revoke all on function public.taloric_api_calc_hit(uuid, boolean, integer, integer, integer, boolean) from public, anon, authenticated;
grant execute on function public.taloric_api_calc_hit(uuid, boolean, integer, integer, integer, boolean) to service_role;
