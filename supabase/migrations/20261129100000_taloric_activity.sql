-- Taloric 「내 활동으로 답하기」: 로그인한 사용자가 스위치를 켰을 때만, 그 사람 자신의 게임·교육 기록을 짧게 요약해 돌려준다.
-- 이 DB는 게임·사이트가 같이 쓴다. 여기서는 새 표 2개와 함수 4개만 만들고 기존 표는 읽기만 한다(고치지 않는다). 여러 번 실행해도 안전하다.
-- 설계: /taloric-knowledge/activity-design.md  — 핵심은 두 겹의 "내 것만":
--   (1) 함수는 인자가 없고 auth.uid() 만 쓴다(anon 은 실행 못 한다).  (2) 브라우저가 자기 로그인 토큰으로 직접 부르므로 서비스 키가 끼지 않는다.
-- 돌려주는 값은 숫자와 정해진 글자(게임 번호·도전과제 번호)뿐이다. 닉네임·글·대화는 넣지 않는다.

-- 1) 켜기 스위치(기본 꺼짐). 행이 없거나 enabled = false 면 아래 함수들이 아무것도 돌려주지도 저장하지도 않는다.
create table if not exists public.taloric_activity_optin (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  enabled    boolean not null default false,
  updated_at timestamptz not null default now()
);

-- 2) 교육 앱 진도(본인 것만, 앱마다 한 줄). 숫자만 들어간다(함수가 걸러 넣는다).
create table if not exists public.ff_edu_progress (
  user_id    uuid not null references auth.users (id) on delete cascade,
  app        text not null check (app in ('balance', 'proverb', 'speedcode', 'planetsearch', 'timeline', 'make')),
  data       jsonb not null default '{}'::jsonb check (jsonb_typeof(data) = 'object' and pg_column_size(data) <= 2000),
  updated_at timestamptz not null default now(),
  primary key (user_id, app)
);

alter table public.taloric_activity_optin enable row level security;
alter table public.ff_edu_progress        enable row level security;
revoke all on public.taloric_activity_optin, public.ff_edu_progress from public, anon, authenticated;
grant all on public.taloric_activity_optin, public.ff_edu_progress to service_role;
-- 로그인한 사용자: 자기 행 보기만(쓰기는 아래 함수로만, 그래야 값 검사와 켜기 확인이 지켜진다)
grant select on public.taloric_activity_optin, public.ff_edu_progress to authenticated;
drop policy if exists taloric_activity_optin_own on public.taloric_activity_optin;
drop policy if exists ff_edu_progress_own on public.ff_edu_progress;
create policy taloric_activity_optin_own on public.taloric_activity_optin for select to authenticated using (user_id = (select auth.uid()));
create policy ff_edu_progress_own on public.ff_edu_progress for select to authenticated using (user_id = (select auth.uid()));

-- 3) 켜기/끄기. 끄면 올라가 있던 교육 진도도 바로 지운다.
create or replace function public.taloric_activity_set(p_on boolean)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare uid uuid := auth.uid();
begin
  if uid is null then return false; end if;
  insert into taloric_activity_optin (user_id, enabled, updated_at) values (uid, coalesce(p_on, false), now())
  on conflict (user_id) do update set enabled = excluded.enabled, updated_at = now();
  if not coalesce(p_on, false) then delete from ff_edu_progress where user_id = uid; end if;
  return coalesce(p_on, false);
end;
$$;

create or replace function public.taloric_activity_get()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((select enabled from taloric_activity_optin where user_id = auth.uid()), false);
$$;

-- 4) 교육 앱이 진도를 올린다. 켜 둔 사람만 저장하고, 아니면 아무것도 하지 않고 false.
--    받는 값: 평평한 {이름: 숫자} 만. 이름은 영문·숫자·_.- 24자 이하, 키는 40개 이하, 숫자는 0 이상 1e9 이하. 나머지는 버린다.
--    같은 앱을 15초 안에 또 올리면 무시한다.
create or replace function public.ff_edu_progress_set(p_app text, p_data jsonb)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare uid uuid := auth.uid(); clean jsonb;
begin
  if uid is null or p_app is null or p_app not in ('balance', 'proverb', 'speedcode', 'planetsearch', 'timeline', 'make') then return false; end if;
  if p_data is null or jsonb_typeof(p_data) <> 'object' then return false; end if;
  if not coalesce((select enabled from taloric_activity_optin where user_id = uid), false) then return false; end if;
  select coalesce(jsonb_object_agg(k, v), '{}'::jsonb) into clean from (
    select e.key as k, to_jsonb(least(greatest((e.value #>> '{}')::numeric, 0), 1000000000)) as v
      from jsonb_each(p_data) e
     where e.key ~ '^[A-Za-z0-9_.-]{1,24}$' and jsonb_typeof(e.value) = 'number'
     limit 40
  ) s;
  insert into ff_edu_progress (user_id, app, data, updated_at) values (uid, p_app, clean, now())
  on conflict (user_id, app) do update set data = excluded.data, updated_at = now()
    where ff_edu_progress.updated_at < now() - interval '15 seconds';
  return true;
end;
$$;

-- 5) 요약본. 꺼져 있으면 {"v":1,"off":true} 만. 켜져 있으면 본인 행만 모은다(게임 8개, 도전과제 번호 40개, 최근 14일).
create or replace function public.taloric_my_activity()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();
  kst date := (now() at time zone 'Asia/Seoul')::date;
  cur_season text := to_char(now() at time zone 'Asia/Seoul', 'YYYY-MM');
  games jsonb; ranked jsonb; sa jsonb; coins jsonb; quests int; prof jsonb; edu jsonb;
begin
  if uid is null then return jsonb_build_object('v', 1, 'off', true); end if;
  if not coalesce((select enabled from taloric_activity_optin where user_id = uid), false) then
    return jsonb_build_object('v', 1, 'off', true);
  end if;

  select coalesce(jsonb_agg(g order by (g ->> 'last') desc nulls last), '[]'::jsonb) into games from (
    select jsonb_strip_nulls(jsonb_build_object(
      'g', p.game,
      'plays', p.plays,
      'hours', (select round(t.secs / 3600.0, 1) from ff_playtime t where t.user_id = uid and t.game = p.game),
      'first', to_char(p.first_at at time zone 'Asia/Seoul', 'YYYY-MM-DD'),
      'last', to_char(p.last_at at time zone 'Asia/Seoul', 'YYYY-MM-DD'),
      'days14', (select count(*) from ff_play_days d where d.user_id = uid and d.game = p.game and d.day > kst - 14),
      'rank', (select jsonb_build_object('pts', r.points, 'w', r.wins, 'n', r.games) from ff_rank r where r.user_id = uid and r.game = p.game),
      'ach', jsonb_build_object(
        'done', p.ach_done, 'total', p.ach_total,
        'ids', coalesce((select jsonb_agg(a.ach_id) from (
                  select ach_id from ff_ach x where x.user_id = uid and x.game = p.game and x.ach_id ~ '^[A-Za-z0-9_.:-]{1,64}$'
                  order by x.at desc limit 40) a), '[]'::jsonb))
    )) as g
    from ff_played p where p.user_id = uid order by p.last_at desc limit 8
  ) s;

  select jsonb_build_object('season', r.season, 'rating', r.rating, 'w', r.wins, 'l', r.losses) into ranked
    from ranked_ratings r where r.user_id = uid and r.season = cur_season;
  select jsonb_build_object('season', r.season, 'rp', r.rp, 'peak', r.peak, 'n', r.games, 'w', r.wins) into sa
    from seumarena_rank r where r.user_id = uid order by r.updated desc nulls last limit 1;
  select jsonb_build_object('bal', c.coins, 'streak', c.streak) into coins from ff_coins c where c.user_id = uid;
  select count(*) into quests from ff_quest_claims q where q.user_id = uid and q.day = kst;

  -- profiles.stats 는 게임이 올리는 값(본인이 쓰는 값)이라 믿지 않고, 숫자 항목만 꺼낸다.
  select coalesce(jsonb_object_agg(k, to_jsonb(least(greatest((s.stats ->> k)::numeric, 0), 1000000000))), '{}'::jsonb) into prof
    from profiles s, unnest(array['lv', 'xp', 'wins', 'kills', 'matches']) k
   where s.id = uid and jsonb_typeof(s.stats) = 'object' and jsonb_typeof(s.stats -> k) = 'number';

  select coalesce(jsonb_object_agg(e.app, e.data), '{}'::jsonb) into edu from ff_edu_progress e where e.user_id = uid;

  return jsonb_strip_nulls(jsonb_build_object(
    'v', 1,
    'games', games,
    'ranked', ranked,
    'seumarena', sa,
    'coins', coins,
    'quests_today', quests,
    'stickseum_profile', nullif(prof, '{}'::jsonb),
    'edu', nullif(edu, '{}'::jsonb)
  ));
end;
$$;

revoke execute on function public.taloric_activity_set(boolean), public.taloric_activity_get(), public.ff_edu_progress_set(text, jsonb), public.taloric_my_activity() from public, anon;
grant execute on function public.taloric_activity_set(boolean), public.taloric_activity_get(), public.ff_edu_progress_set(text, jsonb), public.taloric_my_activity() to authenticated;
