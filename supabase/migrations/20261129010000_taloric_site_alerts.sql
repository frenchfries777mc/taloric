-- Taloric 사이트 소식: "이 게임에 업데이트가 있거나 새 글이 올라오면 알려줘"
-- 감시(20261129000000_taloric_watcher.sql)를 먼저 적용한 뒤에 실행한다. 여러 번 실행해도 안전하다(데이터를 지우는 문장 없음).
-- 모든 이름 앞에 taloric_ 을 붙이고 다른 표는 건드리지 않는다. 알림은 감시와 같은 알림함(taloric_notifications)에 들어간다.

-- ---------------------------------------------------------------------------------------------
-- 표
-- ---------------------------------------------------------------------------------------------

-- 허브 파일을 마지막으로 확인한 상태 (한 줄, key='hub')
create table if not exists public.taloric_site_state (
  key           text primary key,
  etag          text,
  last_modified text,
  last_check_at timestamptz,
  last_ok_at    timestamptz,
  last_error    text,
  doc_count     integer
);

-- 한국어 글 하나당 한 줄: 다음에 바뀐 곳을 찾기 위한 지난 모습 (한국어 글만, 약 3MB)
create table if not exists public.taloric_site_docs (
  id      text primary key,
  topic   text not null,
  title   text not null,
  url     text not null,
  hash    text not null,
  text    text not null,
  seen_at timestamptz not null default now()
);
create index if not exists taloric_site_docs_topic on public.taloric_site_docs (topic);

-- 구독할 수 있는 주제 (게임 이름, 도구, 교육 ...). 서버가 허브 파일에서 만든다.
create table if not exists public.taloric_site_topics (
  topic          text primary key check (topic ~ '^[a-z0-9_-]{1,40}$'),
  label          text not null,
  doc_count      integer not null default 0,
  last_digest_at timestamptz,
  updated_at     timestamptz not null default now()
);
insert into public.taloric_site_topics (topic, label) values ('new-games', '새 게임 공개') on conflict (topic) do nothing;

create table if not exists public.taloric_site_subs (
  user_id    uuid not null references auth.users (id) on delete cascade,
  topic      text not null references public.taloric_site_topics (topic) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, topic)
);
create index if not exists taloric_site_subs_topic on public.taloric_site_subs (topic);

-- 찾아낸 변화 (구독자가 있는 주제만 쌓는다). 요약해서 알림으로 보내면 published_at 이 찍힌다.
create table if not exists public.taloric_site_changes (
  id           bigint generated always as identity primary key,
  topic        text not null,
  kind         text not null check (kind in ('new', 'changed', 'removed')),
  doc_id       text not null,
  title        text not null,
  url          text,
  hash         text not null,
  added        jsonb not null default '[]'::jsonb,
  removed      jsonb not null default '[]'::jsonb,
  detected_at  timestamptz not null default now(),
  published_at timestamptz,
  unique (doc_id, hash, topic)
);
create index if not exists taloric_site_changes_pending on public.taloric_site_changes (topic, detected_at) where published_at is null;

-- 감시 알림함에 사이트 소식도 담는다: 소식은 감시(watch)에 속하지 않으니 watch_id 를 비울 수 있게 하고 종류에 'site' 를 더한다.
alter table public.taloric_notifications alter column watch_id drop not null;
alter table public.taloric_notifications drop constraint if exists taloric_notifications_kind_check;
alter table public.taloric_notifications add constraint taloric_notifications_kind_check check (kind in ('created', 'change', 'unreadable', 'site'));

-- ---------------------------------------------------------------------------------------------
-- 권한: 로그인한 사람은 주제 목록과 자기 구독만 읽고, 구독 바꾸기는 함수로만 한다.
-- ---------------------------------------------------------------------------------------------
alter table public.taloric_site_state enable row level security;
alter table public.taloric_site_docs enable row level security;
alter table public.taloric_site_topics enable row level security;
alter table public.taloric_site_subs enable row level security;
alter table public.taloric_site_changes enable row level security;

revoke all on public.taloric_site_state, public.taloric_site_docs, public.taloric_site_topics, public.taloric_site_subs, public.taloric_site_changes from public, anon, authenticated;
grant select (topic, label, doc_count) on public.taloric_site_topics to authenticated;
grant select on public.taloric_site_subs to authenticated;

drop policy if exists taloric_site_topics_read on public.taloric_site_topics;
create policy taloric_site_topics_read on public.taloric_site_topics for select to authenticated using (true);
drop policy if exists taloric_site_subs_own on public.taloric_site_subs;
create policy taloric_site_subs_own on public.taloric_site_subs for select to authenticated using (user_id = (select auth.uid()));
-- taloric_site_state, taloric_site_docs, taloric_site_changes 에는 정책이 없다: service_role(RLS 우회)만 쓴다.

-- ---------------------------------------------------------------------------------------------
-- 사용자용 함수 (로그인 필요)
-- ---------------------------------------------------------------------------------------------

-- 한 사람이 구독할 수 있는 주제 수. 바꾸려면 이 함수만 고친다.
create or replace function public.taloric_site_sub_limit()
returns integer language sql immutable as $$ select 8 $$;

create or replace function public.taloric_site_subscribe(p_topic text, p_on boolean)
returns void
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  uid uuid := auth.uid();
  t text := btrim(coalesce(p_topic, ''));
begin
  if uid is null then raise exception 'taloric_login' using errcode = 'P0001'; end if;
  if not coalesce(p_on, false) then
    delete from public.taloric_site_subs where user_id = uid and topic = t;
    return;
  end if;
  if not exists (select 1 from public.taloric_site_topics where topic = t) then
    raise exception 'taloric_bad_topic' using errcode = 'P0001';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('taloric_site_sub:' || uid::text, 0));
  if exists (select 1 from public.taloric_site_subs where user_id = uid and topic = t) then return; end if;
  if (select count(*) from public.taloric_site_subs where user_id = uid) >= public.taloric_site_sub_limit() then
    raise exception 'taloric_limit' using errcode = 'P0001';
  end if;
  insert into public.taloric_site_subs (user_id, topic) values (uid, t);
end $$;

-- ---------------------------------------------------------------------------------------------
-- 서버용 함수 (service_role 만)
-- ---------------------------------------------------------------------------------------------

-- 구독자가 한 명이라도 있는 주제 (변화를 쌓을 주제)
create or replace function public.taloric_site_active_topics()
returns setof text
language sql stable security definer set search_path = public, pg_temp
as $$ select distinct topic from public.taloric_site_subs $$;

-- 요약 한 건을 그 주제 구독자 모두의 알림함에 넣고 변화를 "알림 보냄"으로 표시한다. 한 번에 하나의 트랜잭션이라 두 번 보내지 않는다.
-- 돌려주는 값: 알림을 받은 사람 수
create or replace function public.taloric_site_publish(p_topic text, p_title text, p_body text, p_url text, p_ids bigint[])
returns integer
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  marked integer;
  sent integer := 0;
begin
  update public.taloric_site_changes set published_at = now()
   where id = any (p_ids) and topic = p_topic and published_at is null;
  get diagnostics marked = row_count;
  if marked = 0 then return 0; end if;   -- 이미 다른 실행이 보냈다
  insert into public.taloric_notifications (user_id, watch_id, kind, title, body, url)
  select s.user_id, null, 'site', left(p_title, 120), left(coalesce(p_body, ''), 600), case when p_url ~* '^https?://' then left(p_url, 500) else null end
    from public.taloric_site_subs s where s.topic = p_topic;
  get diagnostics sent = row_count;
  update public.taloric_site_topics set last_digest_at = now() where topic = p_topic;
  return sent;
end $$;

-- 오래된 것 정리 (하루 한 번 크론으로). 감시 쪽 정리에 사이트 소식 정리를 더했다.
create or replace function public.taloric_cleanup()
returns void
language sql security definer set search_path = public, pg_temp
as $$
  delete from public.taloric_notifications where read_at is not null and created_at < now() - interval '60 days';
  delete from public.taloric_notifications where created_at < now() - interval '180 days';
  delete from public.taloric_usage where day < current_date - 35;
  delete from public.taloric_pages p where p.fetched_at < now() - interval '30 days';
  delete from public.taloric_site_changes where published_at is not null and published_at < now() - interval '30 days';
  delete from public.taloric_site_changes where published_at is null and detected_at < now() - interval '5 days';
$$;

revoke execute on function public.taloric_site_subscribe(text, boolean), public.taloric_site_sub_limit() from public, anon;
grant execute on function public.taloric_site_subscribe(text, boolean) to authenticated;

revoke execute on function public.taloric_site_active_topics(), public.taloric_site_publish(text, text, text, text, bigint[]), public.taloric_cleanup() from public, anon, authenticated;
grant execute on function public.taloric_site_active_topics(), public.taloric_site_publish(text, text, text, text, bigint[]), public.taloric_cleanup() to service_role;
grant select, insert, update, delete on public.taloric_site_state, public.taloric_site_docs, public.taloric_site_topics, public.taloric_site_subs, public.taloric_site_changes to service_role;
