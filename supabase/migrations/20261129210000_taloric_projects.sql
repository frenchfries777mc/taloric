-- Taloric 프로젝트: 지침 + 글자 자료를 한 칸(프로젝트)에 모아 두면, 그 프로젝트 안의 대화는 항상 그 맥락으로 답한다.
-- 목표(20261129020000_taloric_goals.sql)와 별개라서 먼저 적용할 것은 없다. 여러 번 실행해도 안전하다(데이터를 지우는 문장 없음).
-- 모든 이름 앞에 taloric_ 을 붙이고 다른 표는 건드리지 않는다.
--
-- 보안: 모든 표에 행 단위 보안(RLS)을 켜서 로그인한 사용자는 자기 행만 읽고 쓴다. 로그인하지 않은 사람(anon)에게는 아무 권한이 없다.
-- 기본은 꺼짐: taloric_project_settings.enabled 가 false 인 동안 화면은 프로젝트를 읽지도 쓰지도 않는다(스위치를 켜야 시작).
-- 대화 내용은 서버에 올리지 않는다(이 기기에만 있다). 여기에는 지침과 자료 글자만 저장한다.

-- ---------------------------------------------------------------------------------------------
-- 표
-- ---------------------------------------------------------------------------------------------
create table if not exists public.taloric_project_settings (
  user_id    uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  enabled    boolean not null default false,
  updated_at timestamptz not null default now()
);

create table if not exists public.taloric_projects (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name         text not null check (char_length(btrim(name)) between 1 and 60),
  instructions text not null default '' check (char_length(instructions) <= 1500),
  color        text not null default '#b5e61d' check (color ~ '^#[0-9a-fA-F]{6}$'),
  use_wiki     boolean not null default true,     -- 사이트 위키·위키백과도 같이 찾기
  use_memory   boolean not null default false,    -- 내 기억도 쓰기(기본 꺼짐: 맥락이 섞이지 않게)
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create index if not exists taloric_projects_user on public.taloric_projects (user_id, created_at desc);

create table if not exists public.taloric_project_items (
  id         uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.taloric_projects (id) on delete cascade,
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  kind       text not null default 'note' check (kind in ('note', 'file')),
  name       text not null check (char_length(btrim(name)) between 1 and 80),
  text       text not null check (char_length(text) between 1 and 12000),
  created_at timestamptz not null default now()
);
create index if not exists taloric_project_items_project on public.taloric_project_items (project_id, created_at);

-- ---------------------------------------------------------------------------------------------
-- 한도: 프로젝트 5개, 프로젝트당 자료 8개, 프로젝트당 자료 글자 합 12,000자.
-- 동시에 여러 번 눌러도 넘지 않게 사용자별로 잠근다. 표 전체가 20MB 를 넘으면 새 자료는 막는다(무료 DB 용량 보호).
-- 바꾸려면 아래 숫자와 js/projects.js 의 LIMITS 를 같이 고친다.
-- ---------------------------------------------------------------------------------------------
create or replace function public.taloric_project_guard()
returns trigger
language plpgsql set search_path = public, pg_temp
as $$
declare
  total integer;
begin
  perform pg_advisory_xact_lock(hashtextextended('taloric_project:' || new.user_id::text, 0));
  if tg_table_name = 'taloric_projects' then
    if tg_op = 'INSERT' and (select count(*) from public.taloric_projects where user_id = new.user_id) >= 5 then
      raise exception 'taloric_project_limit' using errcode = 'P0001';
    end if;
  elsif tg_table_name = 'taloric_project_items' then
    if tg_op = 'INSERT' then
      if (select count(*) from public.taloric_project_items where project_id = new.project_id) >= 8 then
        raise exception 'taloric_item_limit' using errcode = 'P0001';
      end if;
      if pg_total_relation_size('public.taloric_project_items') > 20 * 1024 * 1024 then
        raise exception 'taloric_project_space' using errcode = 'P0001';
      end if;
    end if;
    select coalesce(sum(char_length(text)), 0) into total from public.taloric_project_items
      where project_id = new.project_id and id <> new.id;
    if total + char_length(new.text) > 12000 then
      raise exception 'taloric_item_chars' using errcode = 'P0001';
    end if;
  end if;
  return new;
end $$;

drop trigger if exists taloric_projects_guard on public.taloric_projects;
create trigger taloric_projects_guard before insert on public.taloric_projects for each row execute function public.taloric_project_guard();
drop trigger if exists taloric_project_items_guard on public.taloric_project_items;
create trigger taloric_project_items_guard before insert or update of text on public.taloric_project_items for each row execute function public.taloric_project_guard();

create or replace function public.taloric_project_touch()
returns trigger
language plpgsql set search_path = public, pg_temp
as $$
begin
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists taloric_projects_touch on public.taloric_projects;
create trigger taloric_projects_touch before update on public.taloric_projects for each row execute function public.taloric_project_touch();

-- 자료가 바뀌면 프로젝트의 "마지막으로 바뀐 때"도 갱신(목록 정렬용)
create or replace function public.taloric_project_items_bump()
returns trigger
language plpgsql set search_path = public, pg_temp
as $$
begin
  update public.taloric_projects set updated_at = now() where id = coalesce(new.project_id, old.project_id);
  return null;
end $$;
drop trigger if exists taloric_project_items_bump on public.taloric_project_items;
create trigger taloric_project_items_bump after insert or update or delete on public.taloric_project_items for each row execute function public.taloric_project_items_bump();

-- ---------------------------------------------------------------------------------------------
-- 권한: 로그인한 사람은 자기 행만. 주인(user_id)이나 소속 프로젝트를 바꿔 넣을 수 없다.
-- ---------------------------------------------------------------------------------------------
alter table public.taloric_project_settings enable row level security;
alter table public.taloric_projects enable row level security;
alter table public.taloric_project_items enable row level security;

revoke all on public.taloric_project_settings, public.taloric_projects, public.taloric_project_items from public, anon, authenticated;
grant select, insert, update on public.taloric_project_settings to authenticated;
grant select, insert, update, delete on public.taloric_projects, public.taloric_project_items to authenticated;

drop policy if exists taloric_project_settings_own on public.taloric_project_settings;
create policy taloric_project_settings_own on public.taloric_project_settings for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

drop policy if exists taloric_projects_own on public.taloric_projects;
create policy taloric_projects_own on public.taloric_projects for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

drop policy if exists taloric_project_items_own on public.taloric_project_items;
create policy taloric_project_items_own on public.taloric_project_items for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()) and exists (select 1 from public.taloric_projects p where p.id = project_id and p.user_id = (select auth.uid())));

-- ---------------------------------------------------------------------------------------------
-- 프로젝트 기능 켜기/끄기 (기본은 꺼짐). 끄는 건 화면만 숨기고 데이터는 그대로 둔다(지우기는 화면의 "전부 지우기").
-- ---------------------------------------------------------------------------------------------
create or replace function public.taloric_project_set_enabled(p_on boolean)
returns void
language plpgsql set search_path = public, pg_temp
as $$
begin
  if auth.uid() is null then raise exception 'taloric_login' using errcode = 'P0001'; end if;
  insert into public.taloric_project_settings (user_id, enabled) values (auth.uid(), coalesce(p_on, false))
  on conflict (user_id) do update set enabled = excluded.enabled, updated_at = now();
end $$;

revoke execute on function public.taloric_project_set_enabled(boolean) from public, anon;
grant execute on function public.taloric_project_set_enabled(boolean) to authenticated;
