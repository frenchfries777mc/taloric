-- Taloric 「내 기록 포스터」용 읽기 통로: 정한 기간(1~365일, 0은 전체) 동안 내가 사이트에서 한 일을 묶어서 돌려주는 함수 하나.
-- 여러 번 실행해도 안전하다. DELETE 문은 없다. 기존 함수(taloric_site_read)는 건드리지 않는다.
--  · 읽기만 한다. 사이트의 표를 바꾸지 않는다. 비밀번호, 신고·제재 기록, 남의 채팅 글, 푸시 구독은 여기에 없다.
--  · 로그인한 사람(anon, authenticated)은 이 함수를 부를 수 없다. 서비스 키를 가진 Taloric Worker 만 부른다(권한을 모두 뺐고, 함수 안에서도 service_role 이 아니면 거절한다).
--    Worker 는 로그인 토큰으로 "누구인지"를 확인하고 그 id 만 넘긴다. 남의 id 를 넘길 길이 없다.
--  · 날짜는 한국 시간(Asia/Seoul) 기준이다.

create or replace function public.taloric_site_recap(p_uid uuid, p_days integer)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  today date := (now() at time zone 'Asia/Seoul')::date;
  d integer := least(greatest(coalesce(p_days, 30), 0), 365);
  first_day date;
  since date;
  w public.ff_coins;
begin
  if coalesce(auth.role(), '') <> 'service_role' then raise exception 'denied'; end if;
  if p_uid is null or not exists (select 1 from public.profiles where id = p_uid) then return null; end if;

  select min(x) into first_day from (
    select min(day) x from public.ff_play_days where user_id = p_uid
    union all select min(day) from public.ff_match_log where user_id = p_uid) s;
  since := case when d = 0 then coalesce(first_day, today) else today - (d - 1) end;
  select * into w from public.ff_coins where user_id = p_uid;

  return jsonb_build_object(
    'since', since,
    'today', today,
    'days', (today - since) + 1,
    'streak', coalesce(w.streak, 0),
    'play_days', coalesce((select jsonb_agg(day order by day) from (
        select distinct day from public.ff_play_days where user_id = p_uid and day >= since) s), '[]'::jsonb),
    'by_game', coalesce((select jsonb_object_agg(game, n) from (
        select game, count(distinct day) n from public.ff_play_days where user_id = p_uid and day >= since group by game) s), '{}'::jsonb),
    'matches', coalesce((select jsonb_object_agg(game, n) from (
        select game, sum(n) n from public.ff_match_log where user_id = p_uid and day >= since group by game) s), '{}'::jsonb),
    'coins_in', coalesce((select sum(delta) from public.ff_coin_log
        where user_id = p_uid and delta > 0 and created_at >= (since::timestamp at time zone 'Asia/Seoul')), 0),
    'coins_out', coalesce((select -sum(delta) from public.ff_coin_log
        where user_id = p_uid and delta < 0 and created_at >= (since::timestamp at time zone 'Asia/Seoul')), 0),
    'quests', (select count(*) from public.ff_quest_claims where user_id = p_uid and day >= since),
    'rank', coalesce((select jsonb_object_agg(game, jsonb_build_object('points', points, 'wins', wins, 'games', games))
        from public.ff_rank where user_id = p_uid), '{}'::jsonb));
end $$;

revoke all on function public.taloric_site_recap(uuid, integer) from public, anon, authenticated;
grant execute on function public.taloric_site_recap(uuid, integer) to service_role;
