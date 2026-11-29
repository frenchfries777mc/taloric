-- 실행: createdb t; psql -d t -f supabase/tests/auth_stub.sql -f supabase/migrations/20261129500000_taloric_chats.sql -f 이 파일
-- 사용자 두 명으로 "내 것만 / 직접 쓰기 막힘 / 더 새로운 쪽이 이김 / 한도(100개, 256KB, 5MB, 메시지 200개) / 지운 뒤 / 로그인 없이는 못 씀"을 확인한다.
\set ON_ERROR_STOP on
insert into auth.users values ('00000000-0000-0000-0000-00000000000a'), ('00000000-0000-0000-0000-00000000000b');

set role authenticated;
do $$
declare r text; n integer; big jsonb; i integer;
  m1 jsonb := '[{"role":"user","text":"안녕","ts":1},{"role":"bot","text":"안녕하세요","ts":2,"sources":[{"title":"t","url":"https://frenchfries777.com/"}]}]';
begin
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', false);
  -- 1) 올리고 읽기
  r := public.taloric_chat_put('conv-aaaa-0001', 'chat', null, '첫 대화', 1000, m1);
  assert r = 'ok', 'first put: ' || r;
  assert (select count(*) from public.taloric_chats) = 1, 'one row';
  assert (select n_msgs from public.taloric_chats) = 2, 'n_msgs';
  assert (select bytes from public.taloric_chats) > 0, 'bytes';
  assert (select user_id from public.taloric_chats) = auth.uid(), 'owner is me';
  -- 2) 더 새로운 쪽이 이긴다: 오래된 것은 stale, 같은 시각은 다시 올려도 ok, 새로운 것은 덮어쓴다
  assert public.taloric_chat_put('conv-aaaa-0001', 'chat', null, '옛 제목', 500, '[{"role":"user","text":"x","ts":1}]') = 'stale', 'older is stale';
  assert (select title from public.taloric_chats) = '첫 대화', 'stale did not overwrite';
  assert public.taloric_chat_put('conv-aaaa-0001', 'chat', null, '첫 대화', 1000, m1) = 'ok', 'same time ok (idempotent)';
  assert public.taloric_chat_put('conv-aaaa-0001', 'chat', null, '바뀐 제목', 2000, m1) = 'ok', 'newer ok';
  assert (select title from public.taloric_chats) = '바뀐 제목' and (select updated_ms from public.taloric_chats) = 2000, 'newer overwrote';
  -- 3) 종류와 프로젝트
  assert public.taloric_chat_put('conv-aaaa-0002', 'project', '11111111-1111-4111-8111-111111111111', 'p', 10, m1) = 'ok', 'project chat';
  assert public.taloric_chat_put('conv-aaaa-0003', 'meeting', null, 'm', 11, m1) = 'ok', 'meeting chat';
  assert (select kind from public.taloric_chats where id = 'conv-aaaa-0002') = 'project', 'kind kept';
  begin perform public.taloric_chat_put('conv-aaaa-0004', 'weird', null, 'x', 1, m1); assert false, 'bad kind must fail'; exception when check_violation then null; end;
  -- 4) 모양과 크기 검사
  begin perform public.taloric_chat_put('short', 'chat', null, 'x', 1, m1); assert false, 'short id must fail'; exception when check_violation then null; end;
  begin perform public.taloric_chat_put('bad id with space', 'chat', null, 'x', 1, m1); assert false, 'bad id must fail'; exception when check_violation then null; end;
  begin perform public.taloric_chat_put('conv-aaaa-0005', 'chat', null, repeat('가', 121), 1, m1); assert false, 'long title must fail'; exception when check_violation then null; end;
  begin perform public.taloric_chat_put('conv-aaaa-0005', 'chat', null, 'x', 0, m1); assert false, 'zero time must fail'; exception when check_violation then null; end;
  begin perform public.taloric_chat_put('conv-aaaa-0005', 'chat', null, 'x', 1, '{"a":1}'::jsonb); assert false, 'object messages must fail'; exception when sqlstate 'P0001' then assert sqlerrm = 'taloric_chat_shape', sqlerrm; end;
  begin perform public.taloric_chat_put('conv-aaaa-0005', 'chat', null, 'x', 1, '["abc"]'::jsonb); assert false, 'non-object message must fail'; exception when sqlstate 'P0001' then assert sqlerrm = 'taloric_chat_shape', sqlerrm; end;
  begin perform public.taloric_chat_put('conv-aaaa-0005', 'chat', null, 'x', 1, '[{"role":"admin","text":"x"}]'::jsonb); assert false, 'bad role must fail'; exception when sqlstate 'P0001' then assert sqlerrm = 'taloric_chat_shape', sqlerrm; end;
  begin perform public.taloric_chat_put('conv-aaaa-0005', 'chat', null, 'x', 1, '[{"role":"user","text":5}]'::jsonb); assert false, 'non-string text must fail'; exception when sqlstate 'P0001' then assert sqlerrm = 'taloric_chat_shape', sqlerrm; end;
  begin perform public.taloric_chat_put('conv-aaaa-0005', 'chat', null, 'x', 1, '[{"role":"user"}]'::jsonb); assert false, 'missing text must fail'; exception when sqlstate 'P0001' then assert sqlerrm = 'taloric_chat_shape', sqlerrm; end;
  select jsonb_agg(jsonb_build_object('role', 'user', 'text', 'a', 'ts', g)) into big from generate_series(1, 201) g;
  begin perform public.taloric_chat_put('conv-aaaa-0005', 'chat', null, 'x', 1, big); assert false, '201 messages must fail'; exception when sqlstate 'P0001' then assert sqlerrm = 'taloric_chat_msgs', sqlerrm; end;
  select jsonb_agg(jsonb_build_object('role', 'user', 'text', repeat('가', 4000), 'ts', g)) into big from generate_series(1, 40) g;   -- 한글은 3바이트: 약 480KB
  begin perform public.taloric_chat_put('conv-aaaa-0005', 'chat', null, 'x', 1, big); assert false, 'over 256KB must fail'; exception when sqlstate 'P0001' then assert sqlerrm = 'taloric_chat_size', sqlerrm; end;
  select jsonb_agg(jsonb_build_object('role', 'user', 'text', repeat('a', 4000), 'ts', g)) into big from generate_series(1, 60) g;     -- 약 240KB: 들어간다
  assert public.taloric_chat_put('conv-aaaa-0005', 'chat', null, 'x', 1, big) = 'ok', '240KB ok';
  assert (select count(*) from public.taloric_chats where id = 'conv-aaaa-0005') = 1, 'big stored';
  delete from public.taloric_chats where id = 'conv-aaaa-0005';

  -- 5) 직접 쓰기는 막혀 있다(함수로만 쓴다)
  begin insert into public.taloric_chats (id, updated_ms, messages) values ('conv-direct-1', 1, '[]'); assert false, 'direct insert must fail'; exception when insufficient_privilege then null; end;
  begin update public.taloric_chats set title = 'hacked'; assert false, 'direct update must fail'; exception when insufficient_privilege then null; end;

  -- 6) 다른 사용자는 내 것을 못 보고 못 지운다. 같은 번호를 써도 서로 섞이지 않는다
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000b', false);
  assert (select count(*) from public.taloric_chats) = 0, 'B sees none of A chats';
  delete from public.taloric_chats; get diagnostics n = row_count; assert n = 0, 'B cannot delete A';
  assert public.taloric_chat_put('conv-aaaa-0001', 'chat', null, 'B의 것', 1, m1) = 'ok', 'B same id is its own row';
  assert (select title from public.taloric_chats) = 'B의 것', 'B row';
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', false);
  assert (select title from public.taloric_chats where id = 'conv-aaaa-0001') = '바뀐 제목', 'A row untouched by B';

  -- 7) 100개 한도: 101번째를 올리면 가장 오래 고친 것이 지워진다
  delete from public.taloric_chats;
  for i in 1..100 loop perform public.taloric_chat_put('conv-fill-' || lpad(i::text, 3, '0'), 'chat', null, 't' || i, 1000 + i, m1); end loop;
  assert (select count(*) from public.taloric_chats) = 100, '100 rows';
  assert public.taloric_chat_put('conv-fill-101', 'chat', null, 't101', 2000, m1) = 'ok', '101st ok';
  assert (select count(*) from public.taloric_chats) = 100, 'still 100';
  assert not exists (select 1 from public.taloric_chats where id = 'conv-fill-001'), 'oldest pruned';
  assert exists (select 1 from public.taloric_chats where id = 'conv-fill-101'), 'newest kept';
  -- 가장 오래된 것보다 더 오래된 대화를 올리면 그 대화 자신이 지워진다('pruned')
  assert public.taloric_chat_put('conv-ancient-1', 'chat', null, 'old', 5, m1) = 'pruned', 'older than all is pruned';
  assert (select count(*) from public.taloric_chats) = 100, 'count after pruned';
  -- B 는 A 가 꽉 차도 자기 한도가 따로다
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000b', false);
  assert (select count(*) from public.taloric_chats) = 1, 'B own count';

  -- 8) 5MB 한도: 큰 대화를 여러 개 올리면 가장 오래된 것부터 지운다
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', false);
  delete from public.taloric_chats;
  select jsonb_agg(jsonb_build_object('role', 'user', 'text', repeat('a', 4000), 'ts', g)) into big from generate_series(1, 60) g;   -- 약 240KB
  for i in 1..25 loop perform public.taloric_chat_put('conv-big-' || lpad(i::text, 3, '0'), 'chat', null, 'b' || i, 100 + i, big); end loop;
  assert (select sum(bytes) from public.taloric_chats) <= 5 * 1024 * 1024, 'under 5MB: ' || (select sum(bytes) from public.taloric_chats);
  assert (select count(*) from public.taloric_chats) between 18 and 22, 'about 21 big ones: ' || (select count(*) from public.taloric_chats);
  assert exists (select 1 from public.taloric_chats where id = 'conv-big-025') and not exists (select 1 from public.taloric_chats where id = 'conv-big-001'), 'oldest dropped first';

  -- 9) 지우기: 하나(시각 조건 포함)와 전부(시각 이전 것만)
  delete from public.taloric_chats;
  perform public.taloric_chat_put('conv-del-0001', 'chat', null, 'a', 100, m1);
  perform public.taloric_chat_put('conv-del-0002', 'chat', null, 'b', 300, m1);
  delete from public.taloric_chats where id = 'conv-del-0001' and updated_ms <= 50; get diagnostics n = row_count; assert n = 0, 'edited-after-delete survives';
  delete from public.taloric_chats where id = 'conv-del-0001' and updated_ms <= 100; get diagnostics n = row_count; assert n = 1, 'delete one';
  delete from public.taloric_chats where updated_ms <= 200; get diagnostics n = row_count; assert n = 0, 'clear keeps newer';
  delete from public.taloric_chats where updated_ms <= 300; get diagnostics n = row_count; assert n = 1, 'clear all up to time';
  assert (select count(*) from public.taloric_chats) = 0, 'empty';

  -- 10) 로그인 없이는 못 쓴다
  perform set_config('request.jwt.claim.sub', '', false);
  begin perform public.taloric_chat_put('conv-nologin-1', 'chat', null, 'x', 1, m1); assert false, 'no login must fail'; exception when sqlstate 'P0001' then assert sqlerrm = 'taloric_login', sqlerrm; end;
  assert (select count(*) from public.taloric_chats) = 0, 'no login sees nothing';
end $$;

-- 11) anon(로그인 안 한 사람)에게는 표와 함수 권한이 아예 없다
reset role;
set role anon;
do $$
begin
  begin perform count(*) from public.taloric_chats; assert false, 'anon select must fail'; exception when insufficient_privilege then null; end;
  begin perform public.taloric_chat_put('conv-anon-001', 'chat', null, 'x', 1, '[]'); assert false, 'anon rpc must fail'; exception when insufficient_privilege then null; end;
end $$;
reset role;

-- 12) 사용자를 지우면 대화도 같이 지워진다
insert into auth.users values ('00000000-0000-0000-0000-00000000000c');
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000c', false) \gset
select public.taloric_chat_put('conv-cascade-1', 'chat', null, 'x', 1, '[]') \gset
reset role;
delete from auth.users where id = '00000000-0000-0000-0000-00000000000c';
do $$ begin assert (select count(*) from public.taloric_chats where user_id = '00000000-0000-0000-0000-00000000000c') = 0, 'cascade'; end $$;

-- 13) 다시 실행해도 안전: 마이그레이션을 한 번 더 돌려도 오류 없이 지나간다
\i supabase/migrations/20261129500000_taloric_chats.sql
select 'ok: taloric chats' as result;
