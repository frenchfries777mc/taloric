-- Taloric 프로젝트 상태판: 프로젝트마다 "지금 어디까지 했나"(목표, 완성한 것, 못 푼 문제, 결정, 다음 할 일, 파일 목록)를 한 칸에 적어 둔다.
-- 여러 번 실행해도 안전하다(데이터를 지우는 문장 없음, 이미 있는 표는 건드리지 않는다). 프로젝트(20261129210000_taloric_projects.sql)가 먼저 있어야 한다.
-- 한도: 상태판 한 칸 24,000자 이하. 고칠 때마다 이전 판을 남기고 프로젝트당 최근 10판만 둔다.
-- 보안: 두 표 모두 행 단위 보안(RLS)으로 로그인한 사용자가 자기 행만 읽는다. 이전 판 표는 읽기만 되고, 쓰기는 트리거만 한다.

create table if not exists public.taloric_project_state (
  project_id uuid primary key references public.taloric_projects (id) on delete cascade,
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  rev        integer not null default 1,
  state      jsonb not null check (jsonb_typeof(state) = 'object' and octet_length(state::text) <= 24000),
  updated_at timestamptz not null default now()
);

create table if not exists public.taloric_project_state_hist (
  id         bigint generated always as identity primary key,
  project_id uuid not null references public.taloric_projects (id) on delete cascade,
  user_id    uuid not null references auth.users (id) on delete cascade,
  rev        integer not null,
  state      jsonb not null,
  created_at timestamptz not null default now()
);
create index if not exists taloric_project_state_hist_project on public.taloric_project_state_hist (project_id, id desc);

-- 고칠 때마다: 판 번호를 올리고, 새 판을 이전 판 표에 남기고, 10판을 넘으면 오래된 것부터 지운다.
create or replace function public.taloric_project_state_bump()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'UPDATE' then
    new.rev := old.rev + 1;
    new.user_id := old.user_id;
  end if;
  new.updated_at := now();
  return new;
end;
$$;

create or replace function public.taloric_project_state_keep()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.taloric_project_state_hist (project_id, user_id, rev, state) values (new.project_id, new.user_id, new.rev, new.state);
  delete from public.taloric_project_state_hist h
   where h.project_id = new.project_id
     and h.id not in (select id from public.taloric_project_state_hist where project_id = new.project_id order by id desc limit 10);
  return null;
end;
$$;

drop trigger if exists taloric_project_state_bump on public.taloric_project_state;
create trigger taloric_project_state_bump before insert or update on public.taloric_project_state for each row execute function public.taloric_project_state_bump();
drop trigger if exists taloric_project_state_keep on public.taloric_project_state;
create trigger taloric_project_state_keep after insert or update on public.taloric_project_state for each row execute function public.taloric_project_state_keep();

alter table public.taloric_project_state enable row level security;
alter table public.taloric_project_state_hist enable row level security;
revoke all on public.taloric_project_state, public.taloric_project_state_hist from public, anon, authenticated;
grant select, insert, update on public.taloric_project_state to authenticated;
grant select on public.taloric_project_state_hist to authenticated;

drop policy if exists taloric_project_state_own on public.taloric_project_state;
create policy taloric_project_state_own on public.taloric_project_state for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()) and exists (select 1 from public.taloric_projects p where p.id = project_id and p.user_id = (select auth.uid())));

drop policy if exists taloric_project_state_hist_own on public.taloric_project_state_hist;
create policy taloric_project_state_hist_own on public.taloric_project_state_hist for select to authenticated
  using (user_id = (select auth.uid()));
