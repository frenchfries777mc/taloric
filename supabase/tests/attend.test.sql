-- 실행: createdb t; psql -d t -f supabase/tests/auth_stub.sql -f supabase/tests/attend.stub.sql -f supabase/migrations/20261202000000_taloric_attend.sql -f 이 파일
-- 출석 보상: 첫날 10, 같은 날 다시는 0, 연속 7일째 25, 14일째 25, 건너뛰면 1일째부터, 허브 로그 한 줄씩, 직접 쓰기·비로그인 막힘, 다시 실행.
\set ON_ERROR_STOP on
insert into auth.users values ('00000000-0000-0000-0000-00000000000a'), ('00000000-0000-0000-0000-00000000000b');
\i supabase/migrations/20261202000000_taloric_attend.sql

set role authenticated;
do $$
declare r record; today date := (now() at time zone 'Asia/Seoul')::date;
begin
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', false);
  -- 첫 출석
  select * into r from public.taloric_attend(); assert r.got = 10 and r.streak = 1 and r.coins = 10, 'first ' || r::text;
  -- 같은 날 다시: 안 줌
  select * into r from public.taloric_attend(); assert r.got = 0 and r.streak = 1 and r.coins = 10, 'same day ' || r::text;
  select * into r from public.taloric_attend(); assert r.got = 0 and r.coins = 10, 'same day again';
  assert (select count(*) from public.taloric_attendance) = 1, 'only my row visible';
end $$;

-- 날짜 옮기기(시험용): 슈퍼유저로 어제 받은 것처럼
reset role;
update public.taloric_attendance set last_day = (now() at time zone 'Asia/Seoul')::date - 1, streak = 6, days = 6 where user_id = '00000000-0000-0000-0000-00000000000a';
set role authenticated;
do $$ declare r record; begin
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', false);
  select * into r from public.taloric_attend(); assert r.got = 25 and r.streak = 7 and r.coins = 35, '7th ' || r::text;
  select * into r from public.taloric_attend(); assert r.got = 0 and r.coins = 35, '7th once only';
end $$;

reset role;
update public.taloric_attendance set last_day = (now() at time zone 'Asia/Seoul')::date - 1 where user_id = '00000000-0000-0000-0000-00000000000a';
set role authenticated;
do $$ declare r record; begin
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', false);
  select * into r from public.taloric_attend(); assert r.got = 10 and r.streak = 8 and r.coins = 45, '8th ' || r::text;
end $$;

reset role;
update public.taloric_attendance set last_day = (now() at time zone 'Asia/Seoul')::date - 1, streak = 13 where user_id = '00000000-0000-0000-0000-00000000000a';
set role authenticated;
do $$ declare r record; begin
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', false);
  select * into r from public.taloric_attend(); assert r.got = 25 and r.streak = 14, '14th ' || r::text;
end $$;

-- 하루 건너뛰면 1일째부터
reset role;
update public.taloric_attendance set last_day = (now() at time zone 'Asia/Seoul')::date - 2, streak = 20 where user_id = '00000000-0000-0000-0000-00000000000a';
set role authenticated;
do $$ declare r record; begin
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', false);
  select * into r from public.taloric_attend(); assert r.got = 10 and r.streak = 1, 'reset ' || r::text;
end $$;

-- 한국 시간 날짜: 자정(KST)이 지나야 새 날. 서버 시각으로 만든 날짜와 같은지 확인
reset role;
do $$ begin
  assert (select last_day from public.taloric_attendance where user_id = '00000000-0000-0000-0000-00000000000a') = (now() at time zone 'Asia/Seoul')::date, 'kst day';
  -- 허브 로그: 받은 횟수만큼 한 줄씩, 이유 quest, game taloric
  assert (select count(*) from public.ff_coin_log where user_id = '00000000-0000-0000-0000-00000000000a' and reason = 'quest' and game = 'taloric') = 5, 'log rows';
  assert (select sum(delta) from public.ff_coin_log where user_id = '00000000-0000-0000-0000-00000000000a') = 10 + 25 + 10 + 25 + 10, 'log sum';
  assert (select earned from public.ff_coins where user_id = '00000000-0000-0000-0000-00000000000a') = 80, 'earned';
end $$;

-- 다른 사람은 따로
set role authenticated;
do $$ declare r record; begin
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000b', false);
  select * into r from public.taloric_attend(); assert r.got = 10 and r.streak = 1 and r.coins = 10, 'other user ' || r::text;
  assert (select count(*) from public.taloric_attendance) = 1, 'only mine';
  -- 직접 쓰기 막힘
  begin update public.taloric_attendance set streak = 99; assert false, 'direct update'; exception when insufficient_privilege then null; end;
  begin insert into public.taloric_attendance values ('00000000-0000-0000-0000-00000000000b', current_date, 1, 1); assert false, 'direct insert'; exception when insufficient_privilege then null; end;
  begin delete from public.taloric_attendance; assert false, 'direct delete'; exception when insufficient_privilege then null; end;
end $$;

-- 비로그인
do $$ begin
  perform set_config('request.jwt.claim.sub', '', false);
  begin perform public.taloric_attend(); assert false, 'no login'; exception when others then assert sqlerrm = 'login required', sqlerrm; end;
end $$;
reset role;
set role anon;
do $$ begin
  begin perform public.taloric_attend(); assert false, 'anon'; exception when insufficient_privilege then null; end;
  begin perform 1 from public.taloric_attendance; assert false, 'anon read'; exception when insufficient_privilege then null; end;
end $$;
reset role;
select 'attend sql ok' as result;
