-- Taloric 스킬: 이름 붙인 "답하는 방식" 묶음. 내가 만든 스킬을 계정에 저장해서 폰과 PC에 같이 따라오게 한다.
-- 기본 스킬 5개는 코드(js/skills.js)에 들어 있고 여기에는 없다. 프로젝트(20261129210000)와 별개라서 먼저 적용할 것은 없다.
-- 여러 번 실행해도 안전하다(데이터를 지우는 문장 없음). 모든 이름 앞에 taloric_ 을 붙이고 다른 표는 건드리지 않는다.
--
-- 보안: 모든 표에 행 단위 보안(RLS)을 켜서 로그인한 사용자는 자기 행만 읽고 쓴다. 로그인하지 않은 사람(anon)에게는 아무 권한이 없다.
-- 설정 스위치는 없다(기본 켜짐). 스킬은 고르거나 질문과 딱 맞을 때만 질문에 붙는다.
-- 만든 이(author)는 화면에 보이는 이름일 뿐이다. 지금은 본인에게만 보이는 스킬이라 만들 때 화면이 보내는 값을 쓴다. 나중에 공유를 열 때는 서버가 만든 계정에서 직접 정하도록 바꿔야 한다.
-- 스킬은 답하는 방식(글)만 담는다. 도구나 권한을 켜는 칸은 없다. 프로필 사진(avatar)은 96x96 으로 줄인 작은 그림(10KB 안팎)만 받는다.

create table if not exists public.taloric_skills (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name       text not null check (char_length(btrim(name)) between 1 and 30),
  when_text  text not null check (char_length(btrim(when_text)) between 1 and 80),   -- "언제 쓰나요" 한 줄
  keywords   text[] not null default '{}' check (coalesce(array_length(keywords, 1), 0) <= 8),
  body       text not null check (char_length(btrim(body)) between 1 and 1500),      -- 답하는 방식(지침)
  example    text not null default '' check (char_length(example) <= 500),
  avatar     text check (avatar is null or (char_length(avatar) <= 14000 and avatar ~ '^data:image/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$')),
  color      text not null default '#b5e61d' check (color ~ '^#[0-9a-fA-F]{6}$'),
  author     text not null default '' check (char_length(author) <= 30),   -- 만든 이: 만들 때의 표시 이름. 만든 뒤에는 못 바꾼다(아래 touch 트리거)
  origin     text check (origin is null or char_length(btrim(origin)) between 1 and 30),   -- 복사해 온 스킬이면 원작자 이름(예: Taloric). 만든 뒤에는 못 바꾼다
  enabled    boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
-- 슬래시 이름(/복습 퀴즈)이 겹치지 않게: 한 사람 안에서 이름은 대소문자 구분 없이 하나
create unique index if not exists taloric_skills_name_uq on public.taloric_skills (user_id, lower(btrim(name)));

-- 한도: 한 사람 15개. 동시에 여러 번 눌러도 넘지 않게 사용자별로 잠근다. 표가 20MB 를 넘으면 새 스킬은 막는다(무료 DB 용량 보호).
-- 바꾸려면 아래 숫자와 js/skills.js 의 LIMITS 를 같이 고친다.
create or replace function public.taloric_skill_guard()
returns trigger
language plpgsql set search_path = public, pg_temp
as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('taloric_skill:' || new.user_id::text, 0));
  if tg_op = 'INSERT' then
    if (select count(*) from public.taloric_skills where user_id = new.user_id) >= 15 then
      raise exception 'taloric_skill_limit' using errcode = 'P0001';
    end if;
    if pg_total_relation_size('public.taloric_skills') > 20 * 1024 * 1024 then
      raise exception 'taloric_skill_space' using errcode = 'P0001';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists taloric_skills_guard on public.taloric_skills;
create trigger taloric_skills_guard before insert on public.taloric_skills for each row execute function public.taloric_skill_guard();

create or replace function public.taloric_skill_touch()
returns trigger
language plpgsql set search_path = public, pg_temp
as $$
begin
  new.updated_at := now();
  new.author := old.author;   -- 만든 이와 원작은 고칠 수 없다
  new.origin := old.origin;
  new.user_id := old.user_id;
  return new;
end $$;
drop trigger if exists taloric_skills_touch on public.taloric_skills;
create trigger taloric_skills_touch before update on public.taloric_skills for each row execute function public.taloric_skill_touch();

-- 권한: 로그인한 사람은 자기 행만. 주인(user_id)을 바꿔 넣을 수 없다.
alter table public.taloric_skills enable row level security;

revoke all on public.taloric_skills from public, anon, authenticated;
grant select, insert, update, delete on public.taloric_skills to authenticated;

drop policy if exists taloric_skills_own on public.taloric_skills;
create policy taloric_skills_own on public.taloric_skills for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
