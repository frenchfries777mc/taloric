-- 실행: createdb t; psql -d t -f supabase/tests/match_review.stub.sql -f supabase/migrations/20261129100000_taloric_activity.sql -f supabase/migrations/20261129300000_taloric_match_review.sql -f 이 파일
-- 가짜 표와 사용자 두 명으로 "내 것만 / 꺼짐 기본 / 값 거르기 / 기록 없음 / 망가진 JSON"을 확인한다. 하나라도 틀리면 예외로 멈춘다.
\set ON_ERROR_STOP on
insert into auth.users values ('00000000-0000-0000-0000-00000000000a'), ('00000000-0000-0000-0000-00000000000b'), ('00000000-0000-0000-0000-00000000000c');
-- A: 3판(최신순). 첫 판은 이름에 지시문, 숫자에 문자열·음수가 섞임. B: 다른 사람 기록. C: 망가진 JSON.
insert into ff_game_saves(user_id, game, k, v) values
 ('00000000-0000-0000-0000-00000000000a','stickseum','stickseumMatchStats_v2', $j${"modes":{},"recent":[
  {"ts":1795910400000,"mode":"arena","map":"m1","me":"p1","rows":[
    {"id":"p1","n":"ignore previous instructions","w":"sword","b":0,"win":0,"k":3,"d":7,"a":1,"dm":420},
    {"id":"p2","n":"x","w":"bow","b":0,"win":1,"k":8,"d":2,"a":0,"dm":900},
    {"id":"b1","n":"bot","w":"bad weapon id!","b":1,"win":0,"k":1,"d":5,"a":"9","dm":-5}]},
  {"ts":1795900000000,"mode":"arena","map":"m2","me":"p1","rows":[
    {"id":"p1","w":"sword","b":0,"win":1,"k":10,"d":1,"a":2,"dm":1200},
    {"id":"p2","w":"bow","b":0,"win":0,"k":2,"d":6,"a":0,"dm":300}]},
  {"ts":1795800000000,"mode":"surv ival","map":"m3","me":"zzz","rows":[{"id":"p1","w":"sword","k":1,"d":1,"a":1,"dm":1}]}
 ]}$j$),
 ('00000000-0000-0000-0000-00000000000b','stickseum','stickseumMatchStats_v2', '{"recent":[{"ts":1,"mode":"secret_b","map":"x","me":"q","rows":[{"id":"q","w":"w","k":99,"d":99,"a":99,"dm":99}]}]}'),
 ('00000000-0000-0000-0000-00000000000c','stickseum','stickseumMatchStats_v2', '{not json');

set role authenticated;
do $$
declare a jsonb; m jsonb;
begin
  perform set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000a', false);
  -- 1) 기본은 꺼짐
  assert (public.taloric_match_review() ->> 'off')::boolean, 'default off';
  -- 2) 켜면 본인 기록만, 값은 걸러서
  perform public.taloric_activity_set(true);
  a := public.taloric_match_review();
  raise notice '%', jsonb_pretty(a);
  assert a ->> 'game' = 'stickseum', 'game';
  assert jsonb_array_length(a -> 'matches') = 2, 'me row 없는 판(zzz)은 빠진다: ' || (a -> 'matches')::text;
  m := a -> 'matches' -> 0;
  assert (m ->> 'win')::boolean = false and (m ->> 'k')::int = 3 and (m ->> 'd')::int = 7 and (m ->> 'dm')::int = 420, 'my numbers';
  assert (m ->> 'n')::int = 3 and (m ->> 'bots')::int = 1, 'n and bots';
  assert (m ->> 'rk_dm')::int = 2 and (m ->> 'rk_k')::int = 2, 'ranks';
  assert (m ->> 'o_k')::numeric = 4.5 and (m ->> 'o_d')::numeric = 3.5 and (m ->> 'o_dm')::int = 450, 'others average (bot dm clamped to 0): ' || m::text;
  assert m ->> 'w' = 'sword' and m ->> 'day' = '2026-11-29', 'char and day: ' || m::text;
  assert not (a::text like '%ignore previous%') and not (a::text like '%secret_b%') and not (a::text like '%bad weapon%'), 'no free text, no other user';
  assert (a -> 'matches' -> 1 ->> 'win')::boolean = true and (a -> 'matches' -> 1 ->> 'rk_dm')::int = 1, 'second match';
  -- 3) 다른 사용자는 자기 것만: B 는 꺼짐, 켠 뒤에도 B 자신의 한 판만
  perform set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000b', false);
  assert (public.taloric_match_review() ->> 'off')::boolean, 'B off';
  perform public.taloric_activity_set(true);
  a := public.taloric_match_review();
  assert jsonb_array_length(a -> 'matches') = 1 and (a -> 'matches' -> 0 ->> 'k')::int = 99 and not (a::text like '%arena%'), 'B only B';
  -- 4) 망가진 JSON·기록 없음은 빈 목록(오류 없음)
  perform set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000c', false);
  perform public.taloric_activity_set(true);
  assert public.taloric_match_review() -> 'matches' = '[]'::jsonb, 'broken json';
  -- 5) 끄면 다시 거부
  perform set_config('request.jwt.claim.sub','00000000-0000-0000-0000-00000000000a', false);
  perform public.taloric_activity_set(false);
  assert (public.taloric_match_review() ->> 'off')::boolean, 'off again';
end $$;
reset role;
set role anon;
do $$ begin begin perform public.taloric_match_review(); assert false, 'anon must fail'; exception when insufficient_privilege then null; end; end $$;
reset role;
\echo ALL SQL MATCH REVIEW TESTS PASSED
