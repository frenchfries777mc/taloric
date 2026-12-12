-- 「내 기록 포스터」함수 시험. 사이트 표는 시험용 가짜(필요한 열만). 실행:
--   createdb t; psql -d t -v ON_ERROR_STOP=1 -f supabase/tests/auth_stub.sql -f supabase/tests/site_recap.test.sql
-- (이 파일이 가짜 표를 만든 뒤 마이그레이션을 불러온다)
-- auth.role(): 진짜 Supabase 는 로그인 토큰의 역할을 돌려준다. 여기서는 시험용 설정값(test.role)으로 흉내 낸다.
create or replace function auth.role() returns text language sql stable as $$ select coalesce(current_setting('test.role', true), 'anon') $$;
grant execute on function auth.role() to anon, authenticated, service_role;
create table public.profiles (id uuid primary key);
create table public.ff_coins (user_id uuid primary key, coins int, earned int, last_day date, streak int);
create table public.ff_play_days (user_id uuid, game text, day date);
create table public.ff_match_log (user_id uuid, day date, game text, n int, last_at timestamptz);
create table public.ff_coin_log (id bigserial, user_id uuid, delta int, reason text, game text, created_at timestamptz default now(), other_id uuid);
create table public.ff_quest_claims (user_id uuid, day date, qid text);
create table public.ff_rank (user_id uuid, game text, points int, wins int, games int);
\i supabase/migrations/20261201200000_taloric_site_recap.sql

do $$
declare
  a uuid := '00000000-0000-4000-8000-0000000000aa'; b uuid := '00000000-0000-4000-8000-0000000000bb';
  kst date := (now() at time zone 'Asia/Seoul')::date; r jsonb;
begin
  insert into profiles values (a), (b);
  insert into ff_coins values (a, 120, 300, kst, 6);
  insert into ff_play_days values (a, 'stickseum', kst), (a, 'stickseum', kst - 1), (a, 'beaconfall', kst - 1), (a, 'stickseum', kst - 40), (b, 'stickseum', kst);
  insert into ff_match_log values (a, kst, 'stickseum', 5, now()), (a, kst - 40, 'stickseum', 9, now()), (b, kst, 'stickseum', 7, now());
  insert into ff_coin_log (user_id, delta, reason, created_at) values (a, 10, 'daily', now()), (a, -3, 'bet_out', now()), (a, 50, 'quest', now() - interval '40 days');
  insert into ff_quest_claims values (a, kst, 'play'), (a, kst - 40, 'post');
  insert into ff_rank values (a, 'stickseum', 1200, 4, 9);

  perform set_config('test.role', 'service_role', true);
  set local role service_role;
  r := taloric_site_recap(a, 7);
  assert jsonb_array_length(r->'play_days') = 2, '7일에는 어제·오늘 2일만';
  assert (r->'by_game'->>'stickseum')::int = 2 and (r->'by_game'->>'beaconfall')::int = 1, '게임별 논 날';
  assert (r->'matches'->>'stickseum')::int = 5, '기간 안 판 수만(남의 것·옛것 제외)';
  assert (r->>'coins_in')::int = 10 and (r->>'coins_out')::int = 3, '코인은 기간 안만';
  assert (r->>'quests')::int = 1 and (r->>'streak')::int = 6, '퀘스트·연속 출석';
  assert (r->'rank'->'stickseum'->>'points')::int = 1200, '랭크';
  assert (r->>'days')::int = 7, '기간 일수';
  r := taloric_site_recap(a, 0);
  assert jsonb_array_length(r->'play_days') = 3 and (r->>'days')::int = 41, '전체는 첫 기록 날부터: ' || r::text;
  assert (r->>'coins_in')::int = 60, '전체 코인';
  r := taloric_site_recap(a, 99999);
  assert (r->>'days')::int = 365, '최대 365일';
  assert taloric_site_recap('00000000-0000-4000-8000-0000000000cc', 7) is null, '사이트 계정이 아니면 null';
  reset role;

  -- 로그인한 사람은 못 부른다
  begin
    perform set_config('test.role', 'authenticated', true);
    set local role authenticated;
    perform taloric_site_recap(a, 7);
    assert false, 'authenticated 가 불렀는데 거절되지 않았다';
  exception when insufficient_privilege then null;
  end;
  reset role;
  raise notice 'site_recap ok';
end $$;
