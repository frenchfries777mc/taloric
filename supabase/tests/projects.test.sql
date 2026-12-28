-- 실행: createdb t; psql -d t -f supabase/tests/auth_stub.sql -f supabase/migrations/20261129210000_taloric_projects.sql -f supabase/migrations/20261225100000_taloric_project_files.sql -f 이 파일
-- 사용자 두 명으로 "내 것만 / 꺼짐 기본 / 한도(프로젝트 개수 없음, 자료 8, 글자 12,000, PDF 하나 40,000) / 지우면 같이 지워짐 / 로그인 없이는 못 씀"을 확인한다. 하나라도 틀리면 예외로 멈춘다.
\set ON_ERROR_STOP on
insert into auth.users values ('00000000-0000-0000-0000-00000000000a'), ('00000000-0000-0000-0000-00000000000b');

set role authenticated;
do $$
declare pid uuid; pid2 uuid; n integer; ok boolean;
begin
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', false);
  -- 1) 기본은 꺼짐(설정 행이 없다)
  assert (select count(*) from public.taloric_project_settings) = 0, 'default off: no row';
  perform public.taloric_project_set_enabled(true);
  assert (select enabled from public.taloric_project_settings) = true, 'enabled';
  perform public.taloric_project_set_enabled(false);
  assert (select enabled from public.taloric_project_settings) = false, 'disabled again';

  -- 2) 프로젝트 만들기, 기본값
  insert into public.taloric_projects (name, instructions) values ('영어 공부', '쉬운 한국어로 답해요') returning id into pid;
  assert (select use_wiki from public.taloric_projects where id = pid) = true, 'wiki default on';
  assert (select use_memory from public.taloric_projects where id = pid) = false, 'memory default off';
  assert (select user_id from public.taloric_projects where id = pid) = auth.uid(), 'owner is me';
  -- 값 거르기
  begin insert into public.taloric_projects (name) values ('   '); assert false, 'blank name must fail'; exception when check_violation then null; end;
  begin insert into public.taloric_projects (name) values (repeat('가', 61)); assert false, 'long name must fail'; exception when check_violation then null; end;
  begin insert into public.taloric_projects (name, instructions) values ('x', repeat('가', 1501)); assert false, 'long instructions must fail'; exception when check_violation then null; end;
  begin insert into public.taloric_projects (name, color) values ('x', 'red'); assert false, 'bad color must fail'; exception when check_violation then null; end;
  -- 남의 이름으로 못 만든다
  begin insert into public.taloric_projects (user_id, name) values ('00000000-0000-0000-0000-00000000000b', 'x'); assert false, 'foreign owner must fail'; exception when insufficient_privilege then null; end;

  -- 3) 프로젝트 개수 제한은 없다(예전 한도 5개를 넘어 12개)
  for n in 2..12 loop insert into public.taloric_projects (name) values ('p' || n); end loop;
  assert (select count(*) from public.taloric_projects) = 12, 'no project limit';

  -- 4) 자료: 글자 합 12,000자, 8개까지
  insert into public.taloric_project_items (project_id, name, text) values (pid, '단어장.md', repeat('가', 5000));
  insert into public.taloric_project_items (project_id, name, text) values (pid, '메모', repeat('나', 6000));
  begin insert into public.taloric_project_items (project_id, name, text) values (pid, '넘침', repeat('다', 1001)); assert false, 'over 12000 must fail'; exception when sqlstate 'P0001' then assert sqlerrm = 'taloric_item_chars', sqlerrm; end;
  insert into public.taloric_project_items (project_id, name, text) values (pid, '딱 맞음', repeat('다', 1000));
  assert (select sum(char_length(text)) from public.taloric_project_items where project_id = pid) = 12000, 'exactly 12000';
  -- 고쳐 쓸 때도 합이 넘으면 막고, 줄이는 건 된다
  begin update public.taloric_project_items set text = repeat('나', 7000) where name = '메모'; assert false, 'update over limit must fail'; exception when sqlstate 'P0001' then assert sqlerrm = 'taloric_item_chars', sqlerrm; end;
  update public.taloric_project_items set text = repeat('나', 3000) where name = '메모';
  assert (select char_length(text) from public.taloric_project_items where name = '메모') = 3000, 'shrink ok';
  -- 개수 8개
  delete from public.taloric_project_items where project_id = pid;
  for n in 1..8 loop insert into public.taloric_project_items (project_id, name, text) values (pid, 'i' || n, '가'); end loop;
  begin insert into public.taloric_project_items (project_id, name, text) values (pid, 'i9', '가'); assert false, 'ninth item must fail'; exception when sqlstate 'P0001' then assert sqlerrm = 'taloric_item_limit', sqlerrm; end;
  begin insert into public.taloric_project_items (project_id, kind, name, text) values (pid, 'x', 'bad', '가'); assert false, 'bad kind must fail'; exception when check_violation or sqlstate 'P0001' then null; end;
  -- PDF 와 사진: PDF 는 12,000자 합과 따로 하나 40,000자까지, 사진 글은 12,000자 합에 든다
  delete from public.taloric_project_items where project_id = pid;
  insert into public.taloric_project_items (project_id, name, text) values (pid, '메모', repeat('가', 11000));
  insert into public.taloric_project_items (project_id, kind, name, text) values (pid, 'pdf', '책.pdf', repeat('나', 40000));
  insert into public.taloric_project_items (project_id, kind, name, text) values (pid, 'pdf', '책2.pdf', repeat('나', 30000));
  begin insert into public.taloric_project_items (project_id, kind, name, text) values (pid, 'pdf', '큰.pdf', repeat('다', 40001)); assert false, 'pdf over 40000 must fail'; exception when check_violation or sqlstate 'P0001' then null; end;
  begin insert into public.taloric_project_items (project_id, kind, name, text) values (pid, 'photo', '사진', repeat('라', 1001)); assert false, 'photo text counts in 12000'; exception when sqlstate 'P0001' then assert sqlerrm = 'taloric_item_chars', sqlerrm; end;
  insert into public.taloric_project_items (project_id, kind, name, text) values (pid, 'photo', '사진', repeat('라', 1000));
  -- PDF 를 메모로 바꿔 12,000자 합을 넘기지 못한다
  begin update public.taloric_project_items set kind = 'note' where name = '책2.pdf'; assert false, 'pdf to note over limit must fail'; exception when sqlstate 'P0001' then assert sqlerrm = 'taloric_item_chars', sqlerrm; end;
  assert (select count(*) from public.taloric_project_items where project_id = pid) = 4, 'pdf and photo items';
  delete from public.taloric_project_items where project_id = pid;
  begin insert into public.taloric_project_items (project_id, name, text) values (pid, 'empty', ''); assert false, 'empty text must fail'; exception when check_violation or sqlstate 'P0001' then null; end;

  -- 5) 다른 사용자는 내 것을 못 보고, 못 고치고, 내 프로젝트에 자료를 못 붙인다
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000b', false);
  assert (select count(*) from public.taloric_projects) = 0, 'B sees none of A projects';
  assert (select count(*) from public.taloric_project_items) = 0, 'B sees none of A items';
  update public.taloric_projects set name = 'hacked' where id = pid; get diagnostics n = row_count; assert n = 0, 'B cannot update A';
  delete from public.taloric_projects where id = pid; get diagnostics n = row_count; assert n = 0, 'B cannot delete A';
  begin insert into public.taloric_project_items (project_id, name, text) values (pid, 'x', 'y'); assert false, 'B cannot add to A project'; exception when insufficient_privilege then null; end;
  insert into public.taloric_projects (name) values ('B의 것') returning id into pid2;
  assert (select count(*) from public.taloric_projects) = 1, 'B has own';

  -- 6) 프로젝트를 지우면 자료도 같이 지워진다
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', false);
  delete from public.taloric_projects where id = pid;
  assert (select count(*) from public.taloric_project_items where project_id = pid) = 0, 'items cascade';
  assert (select count(*) from public.taloric_projects) = 11, 'A has 11 left';
  -- 전부 지우기(화면의 "전부 지우기")
  delete from public.taloric_projects where id is not null;
  assert (select count(*) from public.taloric_projects) = 0, 'wipe';
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000b', false);
  assert (select count(*) from public.taloric_projects) = 1, 'B untouched by A wipe';

  -- 7) 로그인 없이는 못 쓴다
  perform set_config('request.jwt.claim.sub', '', false);
  begin perform public.taloric_project_set_enabled(true); assert false, 'no login must fail'; exception when sqlstate 'P0001' then assert sqlerrm = 'taloric_login', sqlerrm; end;
  assert (select count(*) from public.taloric_projects) = 0, 'no login sees nothing';
  begin insert into public.taloric_projects (name) values ('x'); assert false, 'no login insert must fail'; exception when others then null; end;
end $$;

-- 8) anon(로그인 안 한 사람)에게는 표 권한이 아예 없다
reset role;
set role anon;
do $$
begin
  begin perform count(*) from public.taloric_projects; assert false, 'anon select must fail'; exception when insufficient_privilege then null; end;
  begin perform public.taloric_project_set_enabled(true); assert false, 'anon rpc must fail'; exception when insufficient_privilege then null; end;
end $$;
reset role;

-- 9) 다시 실행해도 안전: 마이그레이션을 한 번 더 돌려도 오류 없이 지나간다(데이터는 그대로)
\i supabase/migrations/20261129210000_taloric_projects.sql
\i supabase/migrations/20261225100000_taloric_project_files.sql
do $$ begin
  -- 두 파일을 차례로 다시 돌린 뒤에도 프로젝트 개수 제한이 돌아오지 않는다
  assert not exists (select 1 from pg_trigger where tgname = 'taloric_projects_guard'), 'project limit trigger stays gone';
end $$;
select 'ok: taloric projects' as result;
