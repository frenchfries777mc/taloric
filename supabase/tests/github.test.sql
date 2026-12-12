-- GitHub 표 SQL 시험. 실행: createdb ghub; psql -v ON_ERROR_STOP=1 -q -d ghub -f supabase/tests/auth_stub.sql -f supabase/migrations/20261130400000_taloric_github.sql; psql -v ON_ERROR_STOP=1 -d ghub -f supabase/tests/github.test.sql
-- 로그인한 사람(anon, authenticated)은 다섯 표 모두 읽기·쓰기가 막히고, 서버(service_role)만 쓸 수 있는지 본다.
create or replace function pg_temp.check(ok boolean, msg text) returns void language plpgsql as $$
begin if not ok then raise exception '실패: %', msg; end if; end $$;

insert into auth.users (id) values ('11111111-1111-1111-1111-111111111111') on conflict do nothing;

do $$
declare t text; r text; denied boolean;
begin
  foreach t in array array['taloric_github_app', 'taloric_github_links', 'taloric_github_pending', 'taloric_github_plans', 'taloric_github_log'] loop
    perform pg_temp.check((select relrowsecurity from pg_class where oid = ('public.' || t)::regclass), t || ': RLS 켜짐');
    foreach r in array array['anon', 'authenticated'] loop
      perform pg_temp.check(not has_table_privilege(r, 'public.' || t, 'select') and not has_table_privilege(r, 'public.' || t, 'insert')
        and not has_table_privilege(r, 'public.' || t, 'update') and not has_table_privilege(r, 'public.' || t, 'delete'), t || ': ' || r || ' 권한 없음');
    end loop;
    perform pg_temp.check(has_table_privilege('service_role', 'public.' || t, 'select') and has_table_privilege('service_role', 'public.' || t, 'insert'), t || ': 서버는 쓸 수 있음');
  end loop;
end $$;

-- 계획: 30분 만료 기본값, 잘못된 종류·상태는 막힘
insert into public.taloric_github_plans (user_id, kind, repo, payload) values ('11111111-1111-1111-1111-111111111111', 'pr', 'a/b', '{}');
do $$ begin
  perform pg_temp.check((select expires_at - created_at from public.taloric_github_plans limit 1) = interval '30 minutes', '계획은 30분');
  begin insert into public.taloric_github_plans (user_id, kind, repo, payload) values ('11111111-1111-1111-1111-111111111111', 'x', 'a/b', '{}'); perform pg_temp.check(false, '잘못된 kind 막힘'); exception when check_violation then null; end;
  begin insert into public.taloric_github_log (user_id, kind) values ('11111111-1111-1111-1111-111111111111', 'Bad Kind!'); perform pg_temp.check(false, '잘못된 log kind 막힘'); exception when check_violation then null; end;
  begin insert into public.taloric_github_app (id, slug, client_id, client_secret_enc) values (2, 's', 'c', 'e'); perform pg_temp.check(false, '앱 설정은 한 줄만'); exception when check_violation then null; end;
end $$;

-- 사용자를 지우면 연결·계획·기록도 같이 사라진다(삭제는 시험 안에서 auth.users 한 줄뿐)
delete from auth.users where id = '11111111-1111-1111-1111-111111111111';
do $$ begin perform pg_temp.check((select count(*) from public.taloric_github_plans) = 0, '사용자와 함께 지워짐'); end $$;
select 'github.test.sql OK' as result;
