-- Taloric 활동 기록: "방금 한 일"을 사람별로 짧게 남겨 두고 되돌리기에 쓴다.
-- 여러 번 실행해도 안전하다(데이터를 지우는 문장 없음). 다른 표는 건드리지 않는다. 이름은 모두 taloric_ 로 시작한다.
-- 감시 마이그레이션(20261129000000_taloric_watcher.sql)과 상관없이 따로 실행해도 된다(이 표는 다른 표를 참조하지 않는다).
--
-- 규칙
--  - 읽기: 로그인한 사람은 자기 줄만 본다(RLS). 쓰기는 아래 함수로만 한다(표에 직접 쓰기 권한 없음).
--  - 한 사람당 최대 100줄, 줄마다 되돌리기 전/후 내용(before/after)은 12,000자까지.
--  - 보관: 기본 30일. memory.* (기억을 지우거나 고친 기록)은 개인 정보가 들어 있으니 7일만 보관한다.
--  - 되돌리기 자체(실제로 지운 걸 다시 만드는 일)는 화면(js/actions.js)이 기존 함수로 한다. 여기서는 기록과 "되돌림" 표시만 한다.

create table if not exists public.taloric_actions (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references auth.users (id) on delete cascade,
  kind       text not null check (kind ~ '^[a-z]{2,12}\.[a-z_]{2,20}$'),
  label      text not null check (char_length(label) between 1 and 200),
  before     jsonb,
  after      jsonb,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  undone_at  timestamptz
);
create index if not exists taloric_actions_user_time on public.taloric_actions (user_id, created_at desc);

alter table public.taloric_actions enable row level security;
drop policy if exists taloric_actions_own on public.taloric_actions;
create policy taloric_actions_own on public.taloric_actions for select to authenticated using (user_id = (select auth.uid()));

revoke all on public.taloric_actions from anon, authenticated;
grant select on public.taloric_actions to authenticated;
grant select, insert, update, delete on public.taloric_actions to service_role;

-- 기록 남기기: 만료된 줄과 100줄을 넘는 오래된 줄을 먼저 치우고 새 줄을 넣는다. 새 줄의 id 를 돌려준다.
create or replace function public.taloric_action_log(p_kind text, p_label text, p_before jsonb default null, p_after jsonb default null)
returns uuid
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  uid uuid := auth.uid();
  k text := btrim(coalesce(p_kind, ''));
  l text := left(btrim(coalesce(p_label, '')), 200);
  new_id uuid;
  keep_days integer;
begin
  if uid is null then raise exception 'taloric_login' using errcode = 'P0001'; end if;
  if k !~ '^[a-z]{2,12}\.[a-z_]{2,20}$' or char_length(l) < 1 then raise exception 'taloric_bad_action' using errcode = 'P0001'; end if;
  if octet_length(coalesce(p_before::text, '')) > 12000 or octet_length(coalesce(p_after::text, '')) > 12000 then
    raise exception 'taloric_too_big' using errcode = 'P0001';
  end if;
  keep_days := case when k like 'memory.%' then 7 else 30 end;
  perform pg_advisory_xact_lock(hashtextextended('taloric_actions:' || uid::text, 0));
  delete from public.taloric_actions where user_id = uid and expires_at < now();
  delete from public.taloric_actions where user_id = uid and id in (
    select id from public.taloric_actions where user_id = uid order by created_at desc offset 99
  );
  insert into public.taloric_actions (user_id, kind, label, before, after, expires_at)
    values (uid, k, l, p_before, p_after, now() + make_interval(days => keep_days))
    returning id into new_id;
  return new_id;
end $$;

-- "되돌렸어요" 표시 (한 번만)
create or replace function public.taloric_action_undone(p_id uuid)
returns void
language sql security definer set search_path = public, pg_temp
as $$ update public.taloric_actions set undone_at = now() where id = p_id and user_id = auth.uid() and undone_at is null $$;

-- 내 활동 기록 모두 지우기 (보관된 되돌리기 내용도 함께 사라진다)
create or replace function public.taloric_action_clear()
returns integer
language plpgsql security definer set search_path = public, pg_temp
as $$
declare n integer;
begin
  if auth.uid() is null then raise exception 'taloric_login' using errcode = 'P0001'; end if;
  delete from public.taloric_actions where user_id = auth.uid();
  get diagnostics n = row_count;
  return n;
end $$;

revoke execute on function public.taloric_action_log(text, text, jsonb, jsonb), public.taloric_action_undone(uuid), public.taloric_action_clear() from public, anon;
grant execute on function public.taloric_action_log(text, text, jsonb, jsonb), public.taloric_action_undone(uuid), public.taloric_action_clear() to authenticated;
