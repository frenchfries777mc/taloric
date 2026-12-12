-- API 키 SQL 시험. 실행: createdb apikeys; psql -v ON_ERROR_STOP=1 -q -d apikeys -f supabase/tests/auth_stub.sql -f supabase/migrations/20261130000000_taloric_apikeys.sql; psql -v ON_ERROR_STOP=1 -d apikeys -f supabase/tests/apikeys.test.sql
-- 한도가 자동으로 오르내리는지(최소 보장, 여유가 크면 최대), 세지 않고 보기, 관리자, 전체 상한, 직접 접근 막힘, 다시 실행해도 안전한지를 본다.
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin; end if;
end $$;

create or replace function pg_temp.check(ok boolean, msg text) returns void language plpgsql as $$
begin if not ok then raise exception '실패: %', msg; end if; end $$;

insert into auth.users (id) values ('11111111-1111-1111-1111-111111111111'), ('22222222-2222-2222-2222-222222222222') on conflict do nothing;
delete from public.taloric_api_usage;

do $$
declare
  a constant uuid := '11111111-1111-1111-1111-111111111111';
  b constant uuid := '22222222-2222-2222-2222-222222222222';
  r jsonb; i integer;
begin
  -- 아무도 안 썼을 때: 여유 1 → 최대 60
  r := public.taloric_api_hit(a, false, 20, 60, 2000, false);
  perform pg_temp.check((r->>'limit')::int = 60 and (r->>'user_n')::int = 0 and (r->>'ok')::boolean, '처음에는 한도 60: ' || r::text);
  -- 세지 않고 보기는 올리지 않는다
  perform public.taloric_api_hit(a, false, 20, 60, 2000, false);
  perform pg_temp.check((select coalesce(sum(n), 0) from public.taloric_api_usage) = 0, '보기만 하면 안 센다');
  -- 센다
  r := public.taloric_api_hit(a, true, 20, 60, 2000, false);
  perform pg_temp.check((r->>'user_n')::int = 1 and (r->>'ok')::boolean, '센다: ' || r::text);

  -- 전체 사용이 절반이면 한도는 중간(40)
  insert into public.taloric_api_usage (day, user_id, n) values ((now() at time zone 'Asia/Seoul')::date, b, 999)
    on conflict (day, user_id) do update set n = 999;
  r := public.taloric_api_hit(a, false, 20, 60, 2000, false);   -- 전체 1000 → 여유 0.5
  perform pg_temp.check((r->>'limit')::int = 40, '전체 절반 사용: 한도 40: ' || r::text);

  -- 전체가 거의 찼을 때도 최소(20)는 보장한다(전체 상한 전까지)
  update public.taloric_api_usage set n = 1990 where user_id = b;
  r := public.taloric_api_hit(a, false, 20, 60, 2000, false);
  perform pg_temp.check((r->>'limit')::int = 20 and (r->>'ok')::boolean, '거의 찼어도 최소 20: ' || r::text);

  -- 사람 한도에 닿으면 더 못 센다
  update public.taloric_api_usage set n = 1960 where user_id = b;
  update public.taloric_api_usage set n = 20 where user_id = a;
  r := public.taloric_api_hit(a, true, 20, 60, 2000, false);
  perform pg_temp.check(not (r->>'ok')::boolean and r->>'reason' = 'user' and (select n from public.taloric_api_usage where user_id = a) = 20, '한도에 닿으면 막히고 안 올라간다: ' || r::text);

  -- 전체 상한에 닿으면 모두 막힌다
  update public.taloric_api_usage set n = 2000 where user_id = b;
  r := public.taloric_api_hit(a, true, 20, 60, 2000, false);
  perform pg_temp.check(not (r->>'ok')::boolean and r->>'reason' = 'total', '전체 상한: ' || r::text);

  -- 관리자는 한도 없이 센다(전체 상한도 안 걸린다)
  r := public.taloric_api_hit(a, true, 20, 60, 2000, true);
  perform pg_temp.check((r->>'ok')::boolean and (r->>'limit')::int = 100000 and (r->>'user_n')::int = 21, '관리자: ' || r::text);
end $$;

-- 키 표: 해시가 같으면 둘 수 없고, 이름 길이를 지킨다
do $$
declare ok boolean := false; k uuid := '11111111-1111-1111-1111-111111111111';
begin
  insert into public.taloric_api_keys (user_id, name, prefix, key_hash) values (k, '내 스크립트', 'tlrc_8fK2', 'h1');
  begin insert into public.taloric_api_keys (user_id, name, prefix, key_hash) values (k, '다른', 'tlrc_zzzz', 'h1'); exception when unique_violation then ok := true; end;
  perform pg_temp.check(ok, '같은 해시는 둘 수 없다');
  ok := false;
  begin insert into public.taloric_api_keys (user_id, name, prefix, key_hash) values (k, '', 'tlrc_zzzz', 'h2'); exception when check_violation then ok := true; end;
  perform pg_temp.check(ok, '빈 이름은 안 된다');
  ok := false;
  begin insert into public.taloric_api_keys (user_id, name, prefix, key_hash) values (k, repeat('가', 41), 'tlrc_zzzz', 'h3'); exception when check_violation then ok := true; end;
  perform pg_temp.check(ok, '41자 이름은 안 된다');
  -- 사용자를 지우면 키도 사라진다
  delete from auth.users where id = k;
  perform pg_temp.check(not exists (select 1 from public.taloric_api_keys where user_id = k), '사용자 삭제 시 키도 삭제');
end $$;

-- 보안: 사이트(anon, 로그인한 사용자)는 두 표도 함수도 못 쓴다
do $$
declare ok boolean;
begin
  ok := false; set local role anon;
  begin perform 1 from public.taloric_api_keys limit 1; exception when insufficient_privilege then ok := true; end;
  reset role; perform pg_temp.check(ok, 'anon 은 키 표를 못 읽는다');
  ok := false; set local role authenticated;
  begin perform 1 from public.taloric_api_usage limit 1; exception when insufficient_privilege then ok := true; end;
  reset role; perform pg_temp.check(ok, '로그인한 사용자도 사용 표를 못 읽는다');
  ok := false; set local role authenticated;
  begin perform public.taloric_api_hit('11111111-1111-1111-1111-111111111111', true, 20, 60, 2000, true); exception when insufficient_privilege then ok := true; end;
  reset role; perform pg_temp.check(ok, '로그인한 사용자는 함수를 못 부른다(자기를 관리자로 세는 것 방지)');
  set local role service_role;
  perform public.taloric_api_hit('22222222-2222-2222-2222-222222222222', false, 20, 60, 2000, false);
  reset role;
end $$;

select 'apikeys sql ok' as result;
