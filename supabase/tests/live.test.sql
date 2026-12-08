-- 실행: createdb t; psql -d t -f supabase/tests/auth_stub.sql -f supabase/tests/live.stub.sql -f supabase/migrations/20261208100000_taloric_live.sql -f 이 파일
-- 판 다시보기: 기본 꺼짐(저장도 읽기도 안 됨), 켜면 저장, 값 거르기, 본인 것만, 장면 60개 돌려 쓰기, 끝난 판은 더 안 받음, 끄면 지움, 직접 쓰기 막힘.
\set ON_ERROR_STOP on
insert into auth.users values ('00000000-0000-0000-0000-00000000000a'), ('00000000-0000-0000-0000-00000000000b');
\i supabase/migrations/20261208100000_taloric_live.sql

set role authenticated;
do $$
declare g jsonb;
begin
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', false);
  assert public.taloric_live_push('stickseum', 'abc12345', '{"킬":1}', '{"kind":"start","label":"시작"}') = false, 'off: nothing saved';
  assert (public.taloric_live_get() ->> 'off')::boolean, 'off: get refuses';
  assert public.taloric_activity_set(true) = true;
  assert public.taloric_live_push('stickseum', 'abc12345', '{"킬":1,"체력":"80%","x y z a b c d e f g":3,"nest":{"a":1},"big":99999999999,"글":"<b>hi</b>"}', '{"kind":"start","label":"시작 <b>"}') = true, 'on: saved';
  g := public.taloric_live_get();
  assert jsonb_array_length(g -> 'now') = 1 and jsonb_array_length(g -> 'ev') = 1, 'one now one event';
  assert g -> 'now' -> 0 -> 'st' ->> '킬' = '1' and g -> 'now' -> 0 -> 'st' ->> '체력' = '80%', 'state kept';
  assert not (g -> 'now' -> 0 -> 'st') ? 'nest', 'nested dropped';
  assert not (g -> 'now' -> 0 -> 'st') ? 'x y z a b c d e f g', 'long key dropped';
  assert (g -> 'now' -> 0 -> 'st' ->> 'big')::numeric = 1000000000, 'clamped';
  assert g -> 'now' -> 0 -> 'st' ->> '글' = 'bhi/b', 'tags stripped: ' || (g -> 'now' -> 0 -> 'st' ->> '글');
  assert g -> 'ev' -> 0 ->> 'l' = '시작 b', 'label cleaned: ' || (g -> 'ev' -> 0 ->> 'l');
  -- bad input
  assert public.taloric_live_push('Bad Game', 'abc12345') = false, 'bad game';
  assert public.taloric_live_push('stickseum', 'x') = false, 'bad session';
  -- 알 수 없는 kind 는 장면이 안 된다
  perform pg_sleep(1.1);
  perform public.taloric_live_push('stickseum', 'abc12345', null, '{"kind":"hack","label":"x"}');
  assert jsonb_array_length(public.taloric_live_get() -> 'ev') = 1, 'unknown kind ignored';
end $$;

-- 같은 순간 연타는 장면 1초 제한
do $$ begin
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', false);
  perform public.taloric_live_push('stickseum', 'abc12345', null, '{"kind":"kill","label":"킬"}');
  perform public.taloric_live_push('stickseum', 'abc12345', null, '{"kind":"kill","label":"킬2"}');
  assert jsonb_array_length(public.taloric_live_get() -> 'ev') = 2, 'rate limit 1/s: ' || jsonb_array_length(public.taloric_live_get() -> 'ev');
end $$;

-- 다른 사람은 내 것을 못 본다
do $$ declare g jsonb; begin
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000b', false);
  assert (public.taloric_live_get() ->> 'off')::boolean, 'b is off';
  assert (select count(*) from public.taloric_live_now) = 0 and (select count(*) from public.taloric_live_events) = 0, 'b sees nothing directly';
  perform public.taloric_activity_set(true);
  g := public.taloric_live_get();
  assert jsonb_array_length(g -> 'now') = 0 and jsonb_array_length(g -> 'ev') = 0, 'b sees nothing';
  -- 직접 쓰기 막힘
  begin insert into public.taloric_live_now(user_id, game, session) values ('00000000-0000-0000-0000-00000000000b', 'x1', 'abcd1234'); assert false, 'direct insert allowed';
  exception when insufficient_privilege then null; end;
end $$;

-- 장면 60개를 돌려 쓴다(오래된 것부터 덮어쓴다), end 이후엔 같은 판으로 더 못 올린다
reset role;
-- 시험에서는 1초 제한을 풀어 가며 70개를 넣는다
do $$ declare i int; begin
  for i in 1..70 loop
    update public.taloric_live_now set event_at = 'epoch' where user_id = '00000000-0000-0000-0000-00000000000a';
    perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', false);
    set local role authenticated;
    perform public.taloric_live_push('stickseum', 'abc12345', null, jsonb_build_object('kind', 'note', 'label', 'r' || i));
    reset role;
  end loop;
  assert (select count(*) from public.taloric_live_events where user_id = '00000000-0000-0000-0000-00000000000a') = 60, 'ring is 60';
end $$;
set role authenticated;
do $$ declare g jsonb; begin
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', false);
  g := public.taloric_live_get();
  assert jsonb_array_length(g -> 'ev') = 60, 'get returns 60';
  assert g -> 'ev' -> 59 ->> 'l' = 'r70', 'newest last: ' || (g -> 'ev' -> 59 ->> 'l');
  -- end
  perform public.taloric_live_push('stickseum', 'abc12345', null, '{"kind":"end","label":"끝"}');
  assert (public.taloric_live_get() -> 'now' -> 0 ->> 'e')::boolean, 'ended';
  assert public.taloric_live_push('stickseum', 'abc12345', '{"킬":9}') = false, 'ended session ignored';
  assert public.taloric_live_push('stickseum', 'newsess01', '{"킬":0}') = true, 'new session ok';
  assert not (public.taloric_live_get() -> 'now' -> 0 ->> 'e')::boolean, 'new session not ended';
  -- 끄면 지움
  assert public.taloric_activity_set(false) = false;
  assert (public.taloric_live_get() ->> 'off')::boolean, 'off again';
end $$;
reset role;
do $$ begin assert (select count(*) from public.taloric_live_events where user_id = '00000000-0000-0000-0000-00000000000a') = 0 and (select count(*) from public.taloric_live_now where user_id = '00000000-0000-0000-0000-00000000000a') = 0, 'cleared on off'; end $$;
-- 다시 실행해도 같다
\i supabase/migrations/20261208100000_taloric_live.sql
select 'live ok' as result;
