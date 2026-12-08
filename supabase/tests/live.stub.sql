-- live.test.sql 을 돌리기 위한 가짜 표(실제 DB 의 08 활동 SQL 이 만드는 것과 같은 모양).
create table if not exists public.taloric_activity_optin (user_id uuid primary key references auth.users (id) on delete cascade, enabled boolean not null default false, updated_at timestamptz not null default now());
create table if not exists public.ff_edu_progress (user_id uuid not null references auth.users (id) on delete cascade, app text not null, data jsonb not null default '{}'::jsonb, updated_at timestamptz not null default now(), primary key (user_id, app));
alter table public.taloric_activity_optin enable row level security;
revoke all on public.taloric_activity_optin, public.ff_edu_progress from public, anon, authenticated;
