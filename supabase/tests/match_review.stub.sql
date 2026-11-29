-- match_review.test.sql 을 돌리기 위한 가짜 표(실제 DB 대신). 실행 순서는 test 파일 맨 위 설명 참고.
create schema if not exists auth;
create table if not exists auth.users (id uuid primary key);
create or replace function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role; end if;
end $$;
grant usage on schema public, auth to anon, authenticated, service_role;
grant execute on function auth.uid() to anon, authenticated, service_role;
create table if not exists public.ff_game_saves (user_id uuid not null references auth.users(id) on delete cascade, game text not null, k text not null, v text not null, t timestamptz not null default now(), primary key (user_id, game, k));
alter table public.ff_game_saves enable row level security;
create policy ff_game_saves_sel on public.ff_game_saves for select to authenticated using (auth.uid() = user_id);
grant select on public.ff_game_saves to authenticated;
-- 08_sql_activity 가 읽는 표(여기서는 비어 있어도 됨)
create table if not exists public.ff_played (user_id uuid, game text, plays int, first_at timestamptz, last_at timestamptz, ach_done int, ach_total int);
create table if not exists public.ff_playtime (user_id uuid, game text, secs int);
create table if not exists public.ff_play_days (user_id uuid, game text, day date);
create table if not exists public.ff_rank (user_id uuid, game text, points int, wins int, games int, updated_at timestamptz);
create table if not exists public.ff_ach (user_id uuid, game text, ach_id text, at timestamptz);
create table if not exists public.ranked_ratings (user_id uuid, season text, rating int, wins int, losses int);
create table if not exists public.seumarena_rank (user_id uuid, season text, rp int, peak int, games int, wins int, updated timestamptz);
create table if not exists public.ff_coins (user_id uuid, coins int, total int, day date, streak int, at timestamptz);
create table if not exists public.ff_quest_claims (user_id uuid, day date);
create table if not exists public.profiles (id uuid, stats jsonb);
