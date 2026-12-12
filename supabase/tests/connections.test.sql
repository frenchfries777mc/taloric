-- 연결 표 SQL 시험. 실행: createdb conn; psql -v ON_ERROR_STOP=1 -q -d conn -f supabase/tests/auth_stub.sql -f supabase/migrations/20261201000000_taloric_connections.sql; psql -v ON_ERROR_STOP=1 -d conn -f supabase/tests/connections.test.sql
-- 로그인한 사람(anon, authenticated)은 세 표 모두 읽기·쓰기가 막히고, 서버(service_role)만 쓸 수 있는지 본다.
create or replace function pg_temp.check(ok boolean, msg text) returns void language plpgsql as $$
begin if not ok then raise exception '실패: %', msg; end if; end $$;

insert into auth.users (id) values ('11111111-1111-1111-1111-111111111111') on conflict do nothing;

do $$
declare t text; r text;
begin
  foreach t in array array['taloric_connections', 'taloric_plans', 'taloric_conn_log'] loop
    perform pg_temp.check((select relrowsecurity from pg_class where oid = ('public.' || t)::regclass), t || ': RLS 켜짐');
    foreach r in array array['anon', 'authenticated'] loop
      perform pg_temp.check(not has_table_privilege(r, 'public.' || t, 'select') and not has_table_privilege(r, 'public.' || t, 'insert')
        and not has_table_privilege(r, 'public.' || t, 'update') and not has_table_privilege(r, 'public.' || t, 'delete'), t || ': ' || r || ' 권한 없음');
    end loop;
    perform pg_temp.check(has_table_privilege('service_role', 'public.' || t, 'select') and has_table_privilege('service_role', 'public.' || t, 'insert'), t || ': 서버는 쓸 수 있음');
  end loop;
end $$;

insert into public.taloric_connections (user_id, service, tok_enc) values ('11111111-1111-1111-1111-111111111111', 'cloudflare', 'v1.x.y');
insert into public.taloric_plans (user_id, service, kind, payload) values ('11111111-1111-1111-1111-111111111111', 'supabase', 'sql.write', '{}');
do $$ begin
  perform pg_temp.check((select expires_at - created_at from public.taloric_plans limit 1) = interval '30 minutes', '계획은 30분');
  begin insert into public.taloric_connections (user_id, service, tok_enc) values ('11111111-1111-1111-1111-111111111111', 'cloudflare', 'again'); perform pg_temp.check(false, '한 사람 한 서비스에 하나'); exception when unique_violation then null; end;
  begin insert into public.taloric_connections (user_id, service, tok_enc) values ('11111111-1111-1111-1111-111111111111', 'Bad Name!', 'x'); perform pg_temp.check(false, '잘못된 서비스 이름 막힘'); exception when check_violation then null; end;
  begin insert into public.taloric_plans (user_id, service, kind, payload, status) values ('11111111-1111-1111-1111-111111111111', 'supabase', 'sql.write', '{}', 'weird'); perform pg_temp.check(false, '잘못된 상태 막힘'); exception when check_violation then null; end;
  begin insert into public.taloric_conn_log (user_id, service, kind) values ('11111111-1111-1111-1111-111111111111', 'cloudflare', 'Bad Kind!'); perform pg_temp.check(false, '잘못된 log kind 막힘'); exception when check_violation then null; end;
end $$;

-- 사용자를 지우면 연결·계획·기록도 같이 사라진다
delete from auth.users where id = '11111111-1111-1111-1111-111111111111';
do $$ begin perform pg_temp.check((select count(*) from public.taloric_connections) + (select count(*) from public.taloric_plans) = 0, '사용자와 함께 지워짐'); end $$;
select 'connections.test.sql OK' as result;
