-- 로컬 Postgres 시험용 가짜 Supabase 바탕: auth.users, auth.uid(), 역할(anon, authenticated).
-- 실행: createdb t; psql -d t -f supabase/tests/auth_stub.sql -f supabase/migrations/<마이그레이션>.sql -f supabase/tests/<시험>.sql
create schema if not exists auth;
create table if not exists auth.users (id uuid primary key);
create or replace function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
$$;
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin; end if;   -- 서비스 키를 쓰는 Worker 용(API 키 SQL 이 권한을 준다)
end $$;
grant usage on schema auth, public to anon, authenticated;
grant execute on function auth.uid() to anon, authenticated;
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin; end if;
end $$;
