-- 실행: createdb t; psql -d t -f supabase/tests/auth_stub.sql -f supabase/migrations/20261129210000_taloric_projects.sql -f supabase/migrations/20261224200000_taloric_project_state.sql -f 이 파일
-- 프로젝트 상태판: 내 것만 / 24,000자 한도 / 고칠 때마다 판 번호 +1 / 이전 판 10개만 / 남의 프로젝트에 못 씀 / 지우면 같이 지워짐
\set ON_ERROR_STOP on
insert into auth.users values ('00000000-0000-0000-0000-00000000000a'), ('00000000-0000-0000-0000-00000000000b');

set role authenticated;
do $$
declare pid uuid; pidb uuid; i integer;
begin
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', false);
  insert into public.taloric_projects (name) values ('내 프로젝트') returning id into pid;
  insert into public.taloric_project_state (project_id, state) values (pid, '{"goal":"계산기 만들기"}');
  assert (select rev from public.taloric_project_state where project_id = pid) = 1, 'first rev is 1';
  assert (select user_id from public.taloric_project_state where project_id = pid) = auth.uid(), 'owner is me';
  -- 모양과 크기
  begin update public.taloric_project_state set state = '[]' where project_id = pid; assert false, 'array must fail'; exception when check_violation then null; end;
  begin update public.taloric_project_state set state = jsonb_build_object('goal', repeat('가', 9000)) where project_id = pid; assert false, 'over 24000 bytes must fail'; exception when check_violation then null; end;
  -- 고칠 때마다 판 번호가 오른다. 주인은 못 바꾼다.
  for i in 2..13 loop update public.taloric_project_state set state = jsonb_build_object('goal', 'v' || i) where project_id = pid; end loop;
  assert (select rev from public.taloric_project_state where project_id = pid) = 13, 'rev counts up';
  assert (select count(*) from public.taloric_project_state_hist where project_id = pid) = 10, 'only last 10 kept';
  assert (select min(rev) from public.taloric_project_state_hist where project_id = pid) = 4, 'oldest kept is rev 4';
  begin update public.taloric_project_state set user_id = '00000000-0000-0000-0000-00000000000b' where project_id = pid; assert (select user_id from public.taloric_project_state where project_id = pid) = auth.uid(), 'owner stays'; exception when others then null; end;
  -- 이전 판 표는 읽기만
  begin insert into public.taloric_project_state_hist (project_id, slot, user_id, rev, state) values (pid, 0, auth.uid(), 99, '{}'); assert false, 'hist insert must fail'; exception when insufficient_privilege then null; end;

  -- 남은 못 본다, 남의 프로젝트에 못 쓴다
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000b', false);
  assert (select count(*) from public.taloric_project_state) = 0, 'b sees none';
  assert (select count(*) from public.taloric_project_state_hist) = 0, 'b sees no hist';
  begin insert into public.taloric_project_state (project_id, state) values (pid, '{}'); assert false, 'foreign project must fail'; exception when insufficient_privilege or foreign_key_violation then null; end;
  update public.taloric_project_state set state = '{"goal":"해킹"}' where project_id = pid;
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', false);
  assert (select state->>'goal' from public.taloric_project_state where project_id = pid) = 'v13', 'a unchanged';

  -- 로그인 없이는 못 본다
  reset role; set role anon;
  begin perform count(*) from public.taloric_project_state; assert false, 'anon must fail'; exception when insufficient_privilege then null; end;
  reset role; set role authenticated;
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', false);

  -- 프로젝트를 지우면 같이 지워진다
  delete from public.taloric_projects where id = pid;
  assert (select count(*) from public.taloric_project_state) = 0, 'cascade state';
  assert (select count(*) from public.taloric_project_state_hist) = 0, 'cascade hist';
  raise notice 'project_state ok';
end $$;
reset role;
