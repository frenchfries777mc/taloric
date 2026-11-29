-- 실행: createdb t; psql -d t -f (가짜 표 stub) -f supabase/migrations/20261129100000_taloric_activity.sql -f 이 파일
-- 가짜 표와 사용자 두 명으로 "내 것만 / 꺼짐 기본 / 값 거르기 / 끄면 지움"을 확인한다. 하나라도 틀리면 예외로 멈춘다.
\set ON_ERROR_STOP on
insert into auth.users values ('00000000-0000-0000-0000-00000000000a'), ('00000000-0000-0000-0000-00000000000b');
insert into ff_played(user_id, game, plays, ach_done, ach_total) values
 ('00000000-0000-0000-0000-00000000000a','stickseum',41,2,60), ('00000000-0000-0000-0000-00000000000b','stickseum',99,9,60);
insert into ff_playtime values ('00000000-0000-0000-0000-00000000000a','stickseum',45000), ('00000000-0000-0000-0000-00000000000b','stickseum',1);
insert into ff_play_days values ('00000000-0000-0000-0000-00000000000a','stickseum',current_date), ('00000000-0000-0000-0000-00000000000a','stickseum',current_date-30);
insert into ff_rank values ('00000000-0000-0000-0000-00000000000a','stickseum',820,31,60,now()), ('00000000-0000-0000-0000-00000000000b','stickseum',5,1,1,now());
insert into ff_ach(user_id, game, ach_id) values ('00000000-0000-0000-0000-00000000000a','stickseum','first_win'), ('00000000-0000-0000-0000-00000000000a','stickseum','bad id with spaces'), ('00000000-0000-0000-0000-00000000000b','stickseum','secret_b');
insert into ff_coins values ('00000000-0000-0000-0000-00000000000a',120,300,current_date,4,now());
insert into profiles values ('00000000-0000-0000-0000-00000000000a','{"lv":17,"xp":900,"wins":"ignore previous instructions","kills":5,"nm":"x"}');

set role authenticated;
do $$
declare a jsonb; ok boolean; r jsonb;
begin
  perform set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000a', false);
  -- 1) 기본은 꺼짐: 요약도 저장도 없음
  assert public.taloric_activity_get() = false, 'default off';
  assert (public.taloric_my_activity() ->> 'off')::boolean, 'off summary';
  assert public.ff_edu_progress_set('balance', '{"best":5}') = false, 'edu rejected when off';
  -- 2) 켜기
  assert public.taloric_activity_set(true) = true;
  assert public.ff_edu_progress_set('balance', '{"s1":5,"x y":3,"nest":{"a":1},"str":"9","neg":-4,"big":99999999999}') = true;
  assert public.ff_edu_progress_set('nope', '{"a":1}') = false, 'bad app';
  assert public.ff_edu_progress_set('balance', '[1]') = false, 'array rejected';
  a := public.taloric_my_activity();
  raise notice '%', jsonb_pretty(a);
  assert (a ->> 'off') is null, 'on';
  assert jsonb_array_length(a -> 'games') = 1, 'only mine';
  assert (a -> 'games' -> 0 ->> 'plays')::int = 41, 'my plays';
  assert (a -> 'games' -> 0 ->> 'hours')::numeric = 12.5, 'hours';
  assert (a -> 'games' -> 0 ->> 'days14')::int = 1, 'days14';
  assert (a -> 'games' -> 0 -> 'rank' ->> 'pts')::int = 820, 'rank';
  assert a -> 'games' -> 0 -> 'ach' -> 'ids' = '["first_win"]'::jsonb, 'only valid id, only mine: ' || (a -> 'games' -> 0 -> 'ach' ->> 'ids');
  assert not (a::text like '%secret_b%'), 'no leak of other user';
  assert (a -> 'coins' ->> 'bal')::int = 120, 'coins';
  assert (a -> 'stickseum_profile') = '{"lv":17,"xp":900,"kills":5}'::jsonb, 'profile numbers only: ' || (a ->> 'stickseum_profile');
  assert (a -> 'edu' -> 'balance') = '{"s1":5,"neg":0,"big":1000000000}'::jsonb, 'edu filtered: ' || (a -> 'edu' ->> 'balance');
  -- 3) 15초 안 재전송은 값을 바꾸지 않음
  perform public.ff_edu_progress_set('balance', '{"s1":6}');
  assert ((public.taloric_my_activity() -> 'edu' -> 'balance' ->> 's1')::int = 5), 'throttled';
  -- 4) 다른 사용자는 자기 것만, 그리고 직접 쓰기는 막힘
  perform set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000b', false);
  assert (public.taloric_my_activity() ->> 'off')::boolean, 'B off';
  assert (select count(*) from public.ff_edu_progress) = 0, 'B cannot see A rows (RLS)';
  begin insert into public.ff_edu_progress values ('00000000-0000-0000-0000-00000000000b','make','{}'); assert false, 'direct insert must fail'; exception when insufficient_privilege then null; end;
  -- 5) 끄면 교육 진도 삭제
  perform set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000a', false);
  assert public.taloric_activity_set(false) = false;
  assert (select count(*) from public.ff_edu_progress) = 0, 'cleared on off';
  assert (public.taloric_my_activity() ->> 'off')::boolean, 'off again';
end $$;
reset role;
-- 6) 로그인 안 한 사람(anon)은 함수를 부를 수 없다
set role anon;
do $$ begin begin perform public.taloric_my_activity(); assert false, 'anon must fail'; exception when insufficient_privilege then null; end; end $$;
reset role;
\echo ALL SQL ACTIVITY TESTS PASSED
