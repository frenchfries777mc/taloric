-- Taloric API 키: 로그인한 사용자가 만든 키로 자기 앱에서 Taloric 를 부른다(Worker 의 /apikeys 가 만들고 지우고, /v1/* 가 쓴다).
-- 키 원문은 저장하지 않는다: 만들 때 한 번 보여 주고, 표에는 SHA-256 해시와 앞 몇 글자(prefix)만 둔다.
-- 보안: 행 단위 보안(RLS)을 켜고 정책을 만들지 않았고 권한도 걷었다. 사이트(anon, 로그인한 사용자)는 읽지도 쓰지도 못하고 서비스 키를 쓰는 Worker 만 다룬다.
-- 여러 번 실행해도 안전하고 기존 표는 건드리지 않는다.

create table if not exists public.taloric_api_keys (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references auth.users (id) on delete cascade,
  name         text not null check (char_length(name) between 1 and 40),
  prefix       text not null,
  key_hash     text not null unique,
  created_at   timestamptz not null default now(),
  expires_at   timestamptz,
  last_used_at timestamptz,
  revoked_at   timestamptz
);
create index if not exists taloric_api_keys_user_idx on public.taloric_api_keys (user_id) where revoked_at is null;

alter table public.taloric_api_keys enable row level security;
revoke all on public.taloric_api_keys from public, anon, authenticated;
grant all on public.taloric_api_keys to service_role;

-- 하루 사용 횟수(사람 단위, 키가 여러 개여도 합산). 날짜는 한국 시간 00:00 에 바뀐다.
create table if not exists public.taloric_api_usage (
  day     date    not null,
  user_id uuid    not null references auth.users (id) on delete cascade,
  n       integer not null default 0 check (n >= 0),
  primary key (day, user_id)
);
alter table public.taloric_api_usage enable row level security;
revoke all on public.taloric_api_usage from public, anon, authenticated;
grant all on public.taloric_api_usage to service_role;

-- 한도는 자동이다: 오늘 API 전체 사용이 적으면 한 사람당 최대(p_max)까지, 많아지면 최소(p_min)까지 줄어든다(최소는 항상 보장).
--   한도 = p_min + floor((p_max - p_min) * 여유),  여유 = max(0, 1 - 오늘 전체 사용 / p_total_max)
-- p_count 가 false 면 세지 않고 지금 상태만 돌려준다. true 면 한도 안에서 1 올린다.
-- p_unlimited(관리자)는 한도 없이 센다. 전체 사용이 p_total_max 에 닿으면 관리자가 아닌 사람은 모두 막힌다(reason 'total').
-- 돌려주는 값: {ok, user_n, limit, free, total_n} 또는 {ok:false, reason:'user'|'total', ...}
create or replace function public.taloric_api_hit(p_user uuid, p_count boolean, p_min integer, p_max integer, p_total_max integer, p_unlimited boolean)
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
  select coalesce(n, 0) into u from public.taloric_api_usage where day = d and user_id = p_user;
  u := coalesce(u, 0);
  select coalesce(sum(n), 0) into t from public.taloric_api_usage where day = d;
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
  insert into public.taloric_api_usage (day, user_id, n) values (d, p_user, 1)
    on conflict (day, user_id) do update set n = public.taloric_api_usage.n + 1;
  return jsonb_build_object('ok', true, 'user_n', u + 1, 'limit', lim, 'free', f, 'total_n', t + 1);
end;
$$;

revoke all on function public.taloric_api_hit(uuid, boolean, integer, integer, integer, boolean) from public, anon, authenticated;
grant execute on function public.taloric_api_hit(uuid, boolean, integer, integer, integer, boolean) to service_role;

-- 오래된 사용 줄 정리(30일 지난 것). 필요할 때 직접 실행: delete from public.taloric_api_usage where day < current_date - 30;
