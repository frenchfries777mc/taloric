-- Taloric 「AI 회의 모드」(/panel) 하루 사용 횟수. 한 사람당 하루 몇 번, 서비스 전체 하루 몇 번까지만 돌게 세는 표와 함수.
-- 서비스 키를 가진 Worker(taloric-knowledge)만 쓴다(브라우저와 anon 은 못 부른다). 여러 번 실행해도 안전하고 기존 표는 건드리지 않는다.
-- 날짜는 UTC 기준이다(Cloudflare 무료 한도도 UTC 00:00 에 초기화된다).
create table if not exists public.taloric_panel_usage (
  day     date    not null,
  user_id uuid    not null references auth.users (id) on delete cascade,
  n       integer not null default 0 check (n >= 0),
  primary key (day, user_id)
);

alter table public.taloric_panel_usage enable row level security;
revoke all on public.taloric_panel_usage from public, anon, authenticated;
grant all on public.taloric_panel_usage to service_role;

-- 한 번 쓸 수 있으면 1 올리고 {ok:true, user_n, total_n}, 한도가 찼으면 {ok:false, reason:'user'|'total'} 만 돌려준다(올리지 않는다).
-- 동시에 여러 번 눌렀을 때 한두 번 더 허용될 수는 있다(돈이 크지 않아 잠금은 걸지 않았다).
create or replace function public.taloric_panel_hit(p_user uuid, p_user_max integer, p_total_max integer)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  d date := (now() at time zone 'utc')::date;
  u integer;
  t integer;
begin
  select coalesce(n, 0) into u from public.taloric_panel_usage where day = d and user_id = p_user;
  u := coalesce(u, 0);
  if u >= greatest(p_user_max, 0) then return jsonb_build_object('ok', false, 'reason', 'user'); end if;
  select coalesce(sum(n), 0) into t from public.taloric_panel_usage where day = d;
  if t >= greatest(p_total_max, 0) then return jsonb_build_object('ok', false, 'reason', 'total'); end if;
  insert into public.taloric_panel_usage (day, user_id, n) values (d, p_user, 1)
    on conflict (day, user_id) do update set n = public.taloric_panel_usage.n + 1;
  return jsonb_build_object('ok', true, 'user_n', u + 1, 'total_n', t + 1);
end;
$$;

revoke all on function public.taloric_panel_hit(uuid, integer, integer) from public, anon, authenticated;
grant execute on function public.taloric_panel_hit(uuid, integer, integer) to service_role;

-- 오래된 줄 정리(30일 지난 것). 필요할 때 직접 실행: delete from public.taloric_panel_usage where day < current_date - 30;
