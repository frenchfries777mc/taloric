-- Taloric 감시(watcher): "이 페이지를 지켜보다가 내가 말한 조건에 맞는 변화가 있으면 알려줘"
-- 이 프로젝트의 DB는 다른 사이트와 게임이 같이 쓰므로, 모든 이름 앞에 taloric_ 을 붙이고 다른 표는 건드리지 않는다.
-- 적용은 Frenchfries777가 직접 한다 (supabase/README.md 참고). 여러 번 실행해도 안전하게 만들었다.

-- ---------------------------------------------------------------------------------------------
-- 표
-- ---------------------------------------------------------------------------------------------

-- 주소별 최근 내용 (여러 사람이 같은 주소를 감시해도 한 번만 가져오기 위한 공용 저장소). 서버(service_role)만 읽고 쓴다.
create table if not exists public.taloric_pages (
  url_key       text primary key,
  url           text not null,
  etag          text,
  last_modified text,
  content_hash  text,
  text          text,
  title         text,
  status        text not null default 'ok' check (status in ('ok', 'bad')),
  reason        text,
  fetched_at    timestamptz not null default now()
);

create table if not exists public.taloric_watches (
  id                uuid primary key default gen_random_uuid(),
  user_id           uuid not null references auth.users (id) on delete cascade,
  url               text not null check (char_length(url) <= 2048),
  intent            text not null check (char_length(intent) between 1 and 300),
  interval_min      integer not null default 360 check (interval_min >= 60),
  status            text not null default 'active' check (status in ('active', 'paused', 'unreadable')),
  unreadable_reason text,
  quiet_streak      integer not null default 0,
  fail_count        integer not null default 0,
  baseline_text     text,
  baseline_hash     text,
  last_checked_at   timestamptz,
  last_change_at    timestamptz,
  next_check_at     timestamptz not null default now(),
  created_at        timestamptz not null default now()
);
create index if not exists taloric_watches_due on public.taloric_watches (next_check_at) where status = 'active';
create index if not exists taloric_watches_user on public.taloric_watches (user_id);

create table if not exists public.taloric_notifications (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references auth.users (id) on delete cascade,
  watch_id   uuid not null references public.taloric_watches (id) on delete cascade,
  kind       text not null check (kind in ('created', 'change', 'unreadable')),
  title      text not null,
  body       text not null default '',
  url        text,
  created_at timestamptz not null default now(),
  read_at    timestamptz
);
create index if not exists taloric_notifications_user on public.taloric_notifications (user_id, created_at desc);
create index if not exists taloric_notifications_unread on public.taloric_notifications (user_id) where read_at is null;
create index if not exists taloric_notifications_watch on public.taloric_notifications (watch_id);

-- 사람별 설정. 먼저 말 걸기(proactive)는 기본 꺼짐.
create table if not exists public.taloric_settings (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  proactive  boolean not null default false,
  updated_at timestamptz not null default now()
);

-- AI 판단 사용량 (하루). user_id 가 전부 0인 줄은 전체 합계다.
create table if not exists public.taloric_usage (
  day     date not null,
  user_id uuid not null,
  calls   integer not null default 0,
  micro   bigint not null default 0,
  primary key (day, user_id)
);

-- ---------------------------------------------------------------------------------------------
-- 권한: 로그인한 사람은 자기 것을 읽기만 하고, 쓰기는 아래 함수(RPC)로만 한다. 기본 권한은 먼저 모두 거둔다.
-- ---------------------------------------------------------------------------------------------
alter table public.taloric_pages enable row level security;
alter table public.taloric_watches enable row level security;
alter table public.taloric_notifications enable row level security;
alter table public.taloric_settings enable row level security;
alter table public.taloric_usage enable row level security;

revoke all on public.taloric_pages, public.taloric_watches, public.taloric_notifications, public.taloric_settings, public.taloric_usage from public, anon, authenticated;

-- baseline_text 는 서버 전용이라 열 단위로 읽기를 허용한다 (select * 가 아니라 열 이름을 써야 한다)
grant select (id, user_id, url, intent, interval_min, status, unreadable_reason, last_checked_at, last_change_at, next_check_at, created_at) on public.taloric_watches to authenticated;
grant select on public.taloric_notifications to authenticated;
grant select on public.taloric_settings to authenticated;

drop policy if exists taloric_watches_own on public.taloric_watches;
create policy taloric_watches_own on public.taloric_watches for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists taloric_notifications_own on public.taloric_notifications;
create policy taloric_notifications_own on public.taloric_notifications for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists taloric_settings_own on public.taloric_settings;
create policy taloric_settings_own on public.taloric_settings for select to authenticated using (user_id = (select auth.uid()));
-- taloric_pages, taloric_usage 에는 정책이 없다: service_role(RLS 우회)만 쓴다.

-- ---------------------------------------------------------------------------------------------
-- 사용자용 함수 (로그인 필요)
-- ---------------------------------------------------------------------------------------------

-- 한 사람이 가질 수 있는 감시 수. 나중에 등급별로 바꾸려면 이 함수만 고치면 된다.
create or replace function public.taloric_watch_limit()
returns integer language sql immutable as $$ select 5 $$;

create or replace function public.taloric_create_watch(p_url text, p_intent text)
returns uuid
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  uid uuid := auth.uid();
  u text := btrim(coalesce(p_url, ''));
  i text := btrim(coalesce(p_intent, ''));
  new_id uuid;
begin
  if uid is null then raise exception 'taloric_login' using errcode = 'P0001'; end if;
  if char_length(u) < 10 or char_length(u) > 2048 or u !~* '^https?://[^[:space:]]+$' then
    raise exception 'taloric_bad_url' using errcode = 'P0001';
  end if;
  if char_length(i) < 1 or char_length(i) > 300 then
    raise exception 'taloric_bad_intent' using errcode = 'P0001';
  end if;
  -- 같은 사람이 동시에 여러 개를 만들어 한도를 넘지 못하게 사람별로 잠근다
  perform pg_advisory_xact_lock(hashtextextended('taloric_watch:' || uid::text, 0));
  if (select count(*) from public.taloric_watches where user_id = uid) >= public.taloric_watch_limit() then
    raise exception 'taloric_limit' using errcode = 'P0001';
  end if;
  insert into public.taloric_watches (user_id, url, intent) values (uid, u, i) returning id into new_id;
  return new_id;
end $$;

create or replace function public.taloric_delete_watch(p_id uuid)
returns void
language sql security definer set search_path = public, pg_temp
as $$ delete from public.taloric_watches where id = p_id and user_id = auth.uid() $$;

-- 'pause' 일시정지, 'resume' 다시 시작, 'recheck' 읽을 수 없어 멈춘 감시를 지금 다시 확인
create or replace function public.taloric_set_watch_state(p_id uuid, p_action text)
returns void
language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  if auth.uid() is null then raise exception 'taloric_login' using errcode = 'P0001'; end if;
  if p_action = 'pause' then
    update public.taloric_watches set status = 'paused' where id = p_id and user_id = auth.uid() and status = 'active';
  elsif p_action in ('resume', 'recheck') then
    update public.taloric_watches
       set status = 'active', fail_count = 0, unreadable_reason = null, next_check_at = now()
     where id = p_id and user_id = auth.uid() and status in ('paused', 'unreadable');
  else
    raise exception 'taloric_bad_action' using errcode = 'P0001';
  end if;
end $$;

-- p_ids 가 null 이면 내 알림 전부를 읽음으로
create or replace function public.taloric_mark_read(p_ids uuid[] default null)
returns void
language sql security definer set search_path = public, pg_temp
as $$
  update public.taloric_notifications set read_at = now()
   where user_id = auth.uid() and read_at is null and (p_ids is null or id = any (p_ids))
$$;

create or replace function public.taloric_set_proactive(p_on boolean)
returns void
language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  if auth.uid() is null then raise exception 'taloric_login' using errcode = 'P0001'; end if;
  insert into public.taloric_settings (user_id, proactive, updated_at) values (auth.uid(), coalesce(p_on, false), now())
  on conflict (user_id) do update set proactive = excluded.proactive, updated_at = now();
end $$;

-- ---------------------------------------------------------------------------------------------
-- 서버용 함수 (service_role 만)
-- ---------------------------------------------------------------------------------------------

-- 확인할 때가 된 감시를 꺼내고, 처리가 끊겨도 겹치지 않게 20분 동안 예약해 둔다.
create or replace function public.taloric_claim_due(p_limit integer default 20)
returns setof public.taloric_watches
language sql security definer set search_path = public, pg_temp
as $$
  with c as (
    select id from public.taloric_watches
     where status = 'active' and next_check_at <= now()
     order by next_check_at
     limit greatest(1, least(coalesce(p_limit, 20), 100))
     for update skip locked
  )
  update public.taloric_watches w set next_check_at = now() + interval '20 minutes'
    from c where w.id = c.id
  returning w.*
$$;

create or replace function public.taloric_usage_add(p_day date, p_user uuid, p_calls integer, p_micro bigint)
returns void
language sql security definer set search_path = public, pg_temp
as $$
  insert into public.taloric_usage (day, user_id, calls, micro) values (p_day, p_user, p_calls, p_micro)
  on conflict (day, user_id) do update set calls = public.taloric_usage.calls + excluded.calls, micro = public.taloric_usage.micro + excluded.micro
$$;

-- 오래된 것 정리 (하루 한 번 크론으로)
create or replace function public.taloric_cleanup()
returns void
language sql security definer set search_path = public, pg_temp
as $$
  delete from public.taloric_notifications where read_at is not null and created_at < now() - interval '60 days';
  delete from public.taloric_notifications where created_at < now() - interval '180 days';
  delete from public.taloric_usage where day < current_date - 35;
  delete from public.taloric_pages p where p.fetched_at < now() - interval '30 days';
$$;

revoke execute on function public.taloric_create_watch(text, text), public.taloric_delete_watch(uuid), public.taloric_set_watch_state(uuid, text),
  public.taloric_mark_read(uuid[]), public.taloric_set_proactive(boolean), public.taloric_watch_limit() from public, anon;
grant execute on function public.taloric_create_watch(text, text), public.taloric_delete_watch(uuid), public.taloric_set_watch_state(uuid, text),
  public.taloric_mark_read(uuid[]), public.taloric_set_proactive(boolean) to authenticated;

revoke execute on function public.taloric_claim_due(integer), public.taloric_usage_add(date, uuid, integer, bigint), public.taloric_cleanup() from public, anon, authenticated;
grant execute on function public.taloric_claim_due(integer), public.taloric_usage_add(date, uuid, integer, bigint), public.taloric_cleanup() to service_role;
grant select, insert, update, delete on public.taloric_pages, public.taloric_watches, public.taloric_notifications, public.taloric_settings, public.taloric_usage to service_role;
