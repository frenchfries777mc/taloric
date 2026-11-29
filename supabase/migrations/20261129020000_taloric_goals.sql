-- Taloric 목표 프로젝트: "시험 합격", "게임 X 랭크 올리기" 같은 목표를 단계(체크리스트)로 나눠 두고 진행을 챙긴다.
-- 감시(20261129000000_taloric_watcher.sql)와 별개라서 먼저 적용할 것은 없다. 여러 번 실행해도 안전하다(데이터를 지우는 문장 없음).
-- 모든 이름 앞에 taloric_ 을 붙이고 다른 표는 건드리지 않는다.
--
-- 보안: 모든 표에 행 단위 보안(RLS)을 켜서 로그인한 사용자는 자기 행만 읽고 쓴다. 로그인하지 않은 사람(anon)에게는 아무 권한이 없다.
-- 기본은 꺼짐: taloric_goal_settings.enabled 가 false 인 동안 화면은 목표를 읽지도 쓰지도 않는다(스위치를 켜야 시작).
-- 일반적인 모양: 목표 하나(taloric_goals)에 단계(taloric_goal_steps)와 "연결"(taloric_goal_links: kind + ref + label)이 붙는다.
--   연결 종류(kind)는 지금 watch(감시), site_topic(사이트 소식), memory(기억)이고, 나중에 activity(사이트 활동) 같은 종류를 표를 바꾸지 않고 더할 수 있다.

-- ---------------------------------------------------------------------------------------------
-- 표
-- ---------------------------------------------------------------------------------------------
create table if not exists public.taloric_goal_settings (
  user_id    uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  enabled    boolean not null default false,
  updated_at timestamptz not null default now()
);

create table if not exists public.taloric_goals (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  title      text not null check (char_length(btrim(title)) between 1 and 120),
  note       text check (note is null or char_length(note) <= 500),
  kind       text not null default 'general' check (kind ~ '^[a-z0-9_-]{1,24}$'),   -- 자유로운 분류표(general, game, study ...)
  status     text not null default 'active' check (status in ('active', 'done')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  done_at    timestamptz
);
create index if not exists taloric_goals_user on public.taloric_goals (user_id, created_at desc);

create table if not exists public.taloric_goal_steps (
  id         uuid primary key default gen_random_uuid(),
  goal_id    uuid not null references public.taloric_goals (id) on delete cascade,
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  position   integer not null default 0,
  text       text not null check (char_length(btrim(text)) between 1 and 200),
  done       boolean not null default false,
  done_at    timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists taloric_goal_steps_goal on public.taloric_goal_steps (goal_id, position);

create table if not exists public.taloric_goal_links (
  id         uuid primary key default gen_random_uuid(),
  goal_id    uuid not null references public.taloric_goals (id) on delete cascade,
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  kind       text not null check (kind ~ '^[a-z0-9_]{1,24}$'),
  ref        text not null check (char_length(ref) between 1 and 200),
  label      text check (label is null or char_length(label) <= 120),
  created_at timestamptz not null default now(),
  unique (goal_id, kind, ref)
);
create index if not exists taloric_goal_links_goal on public.taloric_goal_links (goal_id);

-- ---------------------------------------------------------------------------------------------
-- 개수 제한: 목표 12개, 목표당 단계 12개와 연결 8개. 동시에 여러 번 눌러도 넘지 않게 사용자별로 잠근다.
-- 바꾸려면 아래 숫자와 js/goals.js 의 LIMITS 를 같이 고친다.
-- ---------------------------------------------------------------------------------------------
create or replace function public.taloric_goal_guard()
returns trigger
language plpgsql set search_path = public, pg_temp
as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('taloric_goal:' || new.user_id::text, 0));
  if tg_table_name = 'taloric_goals' then
    if (select count(*) from public.taloric_goals where user_id = new.user_id) >= 12 then raise exception 'taloric_goal_limit' using errcode = 'P0001'; end if;
  elsif tg_table_name = 'taloric_goal_steps' then
    if (select count(*) from public.taloric_goal_steps where goal_id = new.goal_id) >= 12 then raise exception 'taloric_step_limit' using errcode = 'P0001'; end if;
  elsif tg_table_name = 'taloric_goal_links' then
    if (select count(*) from public.taloric_goal_links where goal_id = new.goal_id) >= 8 then raise exception 'taloric_link_limit' using errcode = 'P0001'; end if;
  end if;
  return new;
end $$;

drop trigger if exists taloric_goals_guard on public.taloric_goals;
create trigger taloric_goals_guard before insert on public.taloric_goals for each row execute function public.taloric_goal_guard();
drop trigger if exists taloric_goal_steps_guard on public.taloric_goal_steps;
create trigger taloric_goal_steps_guard before insert on public.taloric_goal_steps for each row execute function public.taloric_goal_guard();
drop trigger if exists taloric_goal_links_guard on public.taloric_goal_links;
create trigger taloric_goal_links_guard before insert on public.taloric_goal_links for each row execute function public.taloric_goal_guard();

create or replace function public.taloric_goal_touch()
returns trigger
language plpgsql set search_path = public, pg_temp
as $$
begin
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists taloric_goals_touch on public.taloric_goals;
create trigger taloric_goals_touch before update on public.taloric_goals for each row execute function public.taloric_goal_touch();

-- ---------------------------------------------------------------------------------------------
-- 권한: 로그인한 사람은 자기 행만. 주인(user_id)이나 소속 목표를 바꿔 넣을 수 없다.
-- ---------------------------------------------------------------------------------------------
alter table public.taloric_goal_settings enable row level security;
alter table public.taloric_goals enable row level security;
alter table public.taloric_goal_steps enable row level security;
alter table public.taloric_goal_links enable row level security;

revoke all on public.taloric_goal_settings, public.taloric_goals, public.taloric_goal_steps, public.taloric_goal_links from public, anon, authenticated;
grant select, insert, update on public.taloric_goal_settings to authenticated;
grant select, insert, update, delete on public.taloric_goals, public.taloric_goal_steps, public.taloric_goal_links to authenticated;

drop policy if exists taloric_goal_settings_own on public.taloric_goal_settings;
create policy taloric_goal_settings_own on public.taloric_goal_settings for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

drop policy if exists taloric_goals_own on public.taloric_goals;
create policy taloric_goals_own on public.taloric_goals for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

drop policy if exists taloric_goal_steps_own on public.taloric_goal_steps;
create policy taloric_goal_steps_own on public.taloric_goal_steps for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()) and exists (select 1 from public.taloric_goals g where g.id = goal_id and g.user_id = (select auth.uid())));

drop policy if exists taloric_goal_links_own on public.taloric_goal_links;
create policy taloric_goal_links_own on public.taloric_goal_links for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()) and exists (select 1 from public.taloric_goals g where g.id = goal_id and g.user_id = (select auth.uid())));

-- ---------------------------------------------------------------------------------------------
-- 사용자용 함수 (로그인 필요). 호출한 사람의 권한으로 돌아가므로 위 행 단위 보안이 그대로 적용된다.
-- ---------------------------------------------------------------------------------------------

-- 목표 기능 켜기/끄기 (기본은 꺼짐)
create or replace function public.taloric_goal_set_enabled(p_on boolean)
returns void
language plpgsql set search_path = public, pg_temp
as $$
begin
  if auth.uid() is null then raise exception 'taloric_login' using errcode = 'P0001'; end if;
  insert into public.taloric_goal_settings (user_id, enabled) values (auth.uid(), coalesce(p_on, false))
  on conflict (user_id) do update set enabled = excluded.enabled, updated_at = now();
end $$;

-- 목표와 단계를 한 번에 만든다(한 트랜잭션). 단계는 글자 배열(jsonb)이고 앞의 12개만 쓴다. 돌려주는 값: 새 목표의 id
create or replace function public.taloric_goal_create(p_title text, p_steps jsonb default '[]'::jsonb)
returns uuid
language plpgsql set search_path = public, pg_temp
as $$
declare
  gid uuid;
  s text;
  n integer := 0;
begin
  if auth.uid() is null then raise exception 'taloric_login' using errcode = 'P0001'; end if;
  insert into public.taloric_goals (title) values (left(btrim(coalesce(p_title, '')), 120)) returning id into gid;
  if jsonb_typeof(coalesce(p_steps, '[]'::jsonb)) = 'array' then
    for s in select jsonb_array_elements_text(p_steps) loop
      s := left(btrim(s), 200);
      continue when s = '';
      n := n + 1;
      exit when n > 12;
      insert into public.taloric_goal_steps (goal_id, position, text) values (gid, n, s);
    end loop;
  end if;
  return gid;
end $$;

revoke execute on function public.taloric_goal_set_enabled(boolean), public.taloric_goal_create(text, jsonb) from public, anon;
grant execute on function public.taloric_goal_set_enabled(boolean), public.taloric_goal_create(text, jsonb) to authenticated;
