-- Taloric 스킬 자료: 스킬 편집 창에서 폴더로 올린 글 파일을 스킬별로 저장한다(파일 하나 = 한 줄).
-- 스킬 표(20261129400000_taloric_skills.sql) 뒤에 실행한다. 여러 번 실행해도 안전하다(데이터를 지우는 문장 없음).
-- 보안: 행 단위 보안(RLS)으로 로그인한 사용자는 자기 행만 읽고 쓴다. 로그인하지 않은 사람(anon)에게는 아무 권한이 없다.
-- 스킬을 지우면 자료도 함께 지워진다(on delete cascade). 이 표가 없으면 앱이 자료를 이 기기에만 저장한다.
-- 한도(js/skills.js 의 MAT 와 같다): 스킬 하나에 파일 40개·합쳐 4만 자, 한 사람 12만 자. 표가 20MB 를 넘으면 새 자료는 막는다.

create table if not exists public.taloric_skill_items (
  id         uuid primary key default gen_random_uuid(),
  skill_id   uuid not null references public.taloric_skills (id) on delete cascade,
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name       text not null check (char_length(btrim(name)) between 1 and 80),
  text       text not null check (char_length(btrim(text)) between 1 and 40000),
  created_at timestamptz not null default now()
);
create index if not exists taloric_skill_items_skill_idx on public.taloric_skill_items (skill_id);
create index if not exists taloric_skill_items_user_idx on public.taloric_skill_items (user_id);

create or replace function public.taloric_skill_item_guard()
returns trigger
language plpgsql set search_path = public, pg_temp
as $$
declare owner_ok boolean;
begin
  -- 남의 스킬에 자료를 붙일 수 없다(주인이 같은 스킬만)
  select exists (select 1 from public.taloric_skills s where s.id = new.skill_id and s.user_id = new.user_id) into owner_ok;
  if not owner_ok then raise exception 'taloric_skill_item_owner' using errcode = 'P0001'; end if;
  perform pg_advisory_xact_lock(hashtextextended('taloric_skill_item:' || new.user_id::text, 0));
  if (select count(*) from public.taloric_skill_items where skill_id = new.skill_id) >= 40 then
    raise exception 'taloric_skill_items_limit' using errcode = 'P0001';
  end if;
  if coalesce((select sum(char_length(text)) from public.taloric_skill_items where skill_id = new.skill_id), 0) + char_length(new.text) > 40000 then
    raise exception 'taloric_skill_items_chars' using errcode = 'P0001';
  end if;
  if coalesce((select sum(char_length(text)) from public.taloric_skill_items where user_id = new.user_id), 0) + char_length(new.text) > 120000 then
    raise exception 'taloric_skill_items_user_chars' using errcode = 'P0001';
  end if;
  if pg_total_relation_size('public.taloric_skill_items') > 20 * 1024 * 1024 then
    raise exception 'taloric_skill_items_space' using errcode = 'P0001';
  end if;
  return new;
end $$;
drop trigger if exists taloric_skill_items_guard on public.taloric_skill_items;
create trigger taloric_skill_items_guard before insert on public.taloric_skill_items for each row execute function public.taloric_skill_item_guard();

alter table public.taloric_skill_items enable row level security;
revoke all on public.taloric_skill_items from public, anon, authenticated;
grant select, insert, update, delete on public.taloric_skill_items to authenticated;

drop policy if exists taloric_skill_items_own on public.taloric_skill_items;
create policy taloric_skill_items_own on public.taloric_skill_items for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
