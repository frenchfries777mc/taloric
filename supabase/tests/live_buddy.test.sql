-- 실행: createdb t; psql -d t -f supabase/tests/auth_stub.sql -f supabase/tests/live.stub.sql -f supabase/migrations/20261208100000_taloric_live.sql -f supabase/migrations/20261217100000_taloric_live_buddy.sql -f 이 파일
-- 게임 곁이 켜져 있는 동안은 「내 활동」이 꺼져 있어도 판 기록을 받는다: 기본 꺼짐, 게임 곁 켜면 저장·읽기, 끄면 바로 닫힘, 본인 것만, 직접 쓰기 막힘, 다시 실행해도 같음.
\set ON_ERROR_STOP on
insert into auth.users values ('00000000-0000-0000-0000-0000000000c1'), ('00000000-0000-0000-0000-0000000000c2') on conflict do nothing;
\i supabase/migrations/20261217100000_taloric_live_buddy.sql

set role authenticated;
do $$
declare g jsonb;
begin
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000c1', false);
  assert public.taloric_live_ok() = false, 'default: not ok';
  assert public.taloric_live_push('tumblecrown', 'abc12345', '{"킬":1}', '{"kind":"start","label":"시작"}') = false, 'default: nothing saved';
  assert (public.taloric_live_get() ->> 'off')::boolean, 'default: get refuses';
  -- 게임 곁 켬
  assert public.taloric_live_buddy(true) = true;
  assert public.taloric_live_ok() = true, 'buddy: ok';
  assert public.taloric_live_push('tumblecrown', 'abc12345', '{"킬":1,"깃발":"2:1"}', '{"kind":"start","label":"시작"}') = true, 'buddy: saved';
  g := public.taloric_live_get();
  assert not coalesce((g ->> 'off')::boolean, false), 'buddy: get allowed';
  assert g -> 'now' -> 0 -> 'st' ->> '깃발' = '2:1', 'buddy: state kept';
  -- 다른 사람은 못 본다, 못 보낸다
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000c2', false);
  assert public.taloric_live_ok() = false and (public.taloric_live_get() ->> 'off')::boolean, 'other user: off';
  assert public.taloric_live_push('tumblecrown', 'abc12345', '{"킬":9}', null) = false, 'other user: not saved';
  -- 끄면 바로 닫힘
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000c1', false);
  assert public.taloric_live_buddy(false) = false;
  assert public.taloric_live_ok() = false, 'closed: not ok';
  assert public.taloric_live_push('tumblecrown', 'abc12345', '{"킬":2}', null) = false, 'closed: not saved';
  assert (public.taloric_live_get() ->> 'off')::boolean, 'closed: get refuses';
  -- 「내 활동」을 켜 두었다면 게임 곁과 상관없이 기존처럼 동작
  assert public.taloric_activity_set(true) = true;
  assert public.taloric_live_ok() = true, 'activity on: ok';
  assert public.taloric_live_buddy(false) = false and public.taloric_live_ok() = true, 'activity stays on after buddy off';
  assert public.taloric_activity_set(false) = false;
  assert public.taloric_live_ok() = false, 'both off: not ok';
  -- 비로그인
  perform set_config('request.jwt.claim.sub', '', false);
  assert public.taloric_live_buddy(true) = false and public.taloric_live_ok() = false, 'anonymous: nothing';
end $$;

-- 직접 쓰기·읽기 막힘
do $$ begin
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000c1', false);
  begin
    insert into public.taloric_live_buddy values ('00000000-0000-0000-0000-0000000000c1', now() + interval '1 day');
    assert false, 'direct insert must fail';
  exception when insufficient_privilege then null; end;
  begin
    perform 1 from public.taloric_live_buddy;
    assert false, 'direct select must fail';
  exception when insufficient_privilege then null; end;
end $$;
reset role;
-- 다시 실행해도 같음
\i supabase/migrations/20261217100000_taloric_live_buddy.sql
\echo ok live_buddy

-- 넓힌 한도(20261217110000): 상태 40개·이름 16자·글 24자까지, 41번째부터와 17자 이름은 버린다
\i supabase/migrations/20261217110000_taloric_live_wide.sql
set role authenticated;
do $$
declare g jsonb; s jsonb := '{}'::jsonb; i int;
begin
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000c1', false);
  assert public.taloric_live_buddy(true) = true;
  for i in 1..45 loop s := s || jsonb_build_object('항목' || i, i); end loop;
  s := s || '{"열일곱글자이름열일곱글자이름열일곱":1, "위치":"깃발 두 개 가운데 근처 밝은 곳"}';
  assert public.taloric_live_push('wideg', 'wide1234', s, '{"kind":"start","label":"시작","data":{"a":1,"b":2,"c":3,"d":4,"e":5,"f":6,"g":7,"h":8,"i":9,"j":10}}') = true, 'wide: saved';
  g := public.taloric_live_get();
  select x into g from (select elem as x from jsonb_array_elements(g -> 'now') elem where elem ->> 'g' = 'wideg') t;
  assert (select count(*) from jsonb_object_keys(g -> 'st')) <= 40, 'wide: at most 40';
  assert (select count(*) from jsonb_object_keys(g -> 'st')) >= 35, 'wide: many kept: ' || (select count(*) from jsonb_object_keys(g -> 'st'));
  assert not (g -> 'st') ? '열일곱글자이름열일곱글자이름열일곱', 'wide: 17-char key dropped';
  assert jsonb_array_length(public.taloric_live_get() -> 'ev') >= 1, 'wide: event kept';
end $$;
reset role;
\i supabase/migrations/20261217110000_taloric_live_wide.sql
\echo ok live_wide
