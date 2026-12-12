-- Taloric 「지켜보기」: 채팅에서 "Steam 찜한 게임 세일하면 알려줘" 처럼 말하면 연결된 서비스를 주기적으로 확인해 바뀐 것만 알린다.
-- 여러 번 실행해도 안전하다. DELETE 문은 없다. 모든 이름 앞에 taloric_ 을 붙이고 다른 표는 건드리지 않는다.
--  · 표는 서버(Worker, 서비스 키)만 쓴다. 로그인한 사람은 자기 줄을 읽기만 한다.
--  · 알림은 기존 알림함(taloric_notifications)에 kind 'follow' 로 들어가서 종·띵 알림과 같은 길로 보인다.

create table if not exists public.taloric_follows (
  id               uuid primary key default gen_random_uuid(),
  user_id          uuid not null references auth.users (id) on delete cascade,
  feed             text not null check (feed ~ '^[a-z][a-z0-9_]{1,29}$'),
  params           jsonb not null default '{}'::jsonb,
  note             text not null default '' check (char_length(note) <= 200),   -- 사용자가 한 말(알림에 "전에 말씀하신 …"으로 붙는다)
  project_id       uuid references public.taloric_projects (id) on delete set null,   -- 이 지켜보기가 속한 프로젝트(없으면 일반 대화 것)
  conv_id          text check (conv_id is null or char_length(conv_id) <= 64),        -- 알림을 넣을 대화(브라우저의 대화 번호). 없으면 프로젝트의 최근 대화, 그것도 없으면 새 대화
  status           text not null default 'active' check (status in ('active', 'stopped', 'paused')),
  state            jsonb not null default '{}'::jsonb,
  interval_min     integer not null default 360 check (interval_min >= 60),
  fail_count       integer not null default 0,
  next_check_at    timestamptz not null default now(),
  last_checked_at  timestamptz,
  last_notified_at timestamptz,
  created_at       timestamptz not null default now()
);
create index if not exists taloric_follows_due on public.taloric_follows (next_check_at) where status = 'active';
create index if not exists taloric_follows_user on public.taloric_follows (user_id, created_at desc);
create index if not exists taloric_follows_project on public.taloric_follows (project_id) where project_id is not null;

alter table public.taloric_follows enable row level security;
revoke all on public.taloric_follows from public, anon, authenticated;
grant select (id, user_id, feed, params, note, project_id, conv_id, status, last_checked_at, last_notified_at, created_at) on public.taloric_follows to authenticated;
drop policy if exists taloric_follows_own on public.taloric_follows;
create policy taloric_follows_own on public.taloric_follows for select to authenticated using (user_id = (select auth.uid()));
grant all on public.taloric_follows to service_role;

-- 알림함에 지켜보기 알림을 담는다
alter table public.taloric_notifications add column if not exists follow_id uuid references public.taloric_follows (id) on delete cascade;
create index if not exists taloric_notifications_follow on public.taloric_notifications (follow_id) where follow_id is not null;
alter table public.taloric_notifications drop constraint if exists taloric_notifications_kind_check;
alter table public.taloric_notifications add constraint taloric_notifications_kind_check check (kind in ('created', 'change', 'unreadable', 'site', 'follow'));
