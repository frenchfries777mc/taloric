-- Taloric 기억 자동 정리: 60개가 가득 찬 사용자의 오래된 기억을 합쳐 줄이고, 합치기 전 원본을 30일 동안 보관해 되돌릴 수 있게 한다.
-- 0005(대화 기억)가 먼저 적용돼 있어야 한다. 여러 번 실행해도 안전하다(if not exists, create or replace). 지우는 문장은 없다.
-- 합치는 일은 Worker 가 서비스 키로만 한다. 로그인한 사용자는 이 표들을 직접 읽거나 쓰지 못한다(모든 권한을 막았다).
-- 고정(pinned)했거나 사용자가 고친(user_edited) 기억은 합치지 않는다: 함수가 한 번 더 확인하고, 하나라도 어긋나면 전체를 취소한다.
-- 사용자가 합쳐진 기억을 지우거나 "전체 지우기"를 하면 그 원본도 같이 지워진다(on delete cascade). 계정을 지워도 같다.

-- 사용자별 스위치: 기본 켜짐(정리 1번에 AI를 1번 부르는 비용이 $0.001 안쪽이라서). 기억 자체가 꺼져 있으면 아무것도 하지 않는다.
alter table public.kb_memory_settings add column if not exists compact boolean not null default true;

-- 정리 1번의 기록(숫자만, 기억 내용은 없다)
create table if not exists public.kb_mem_compactions (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  merged     int  not null check (merged >= 2),   -- 합쳐진 원래 항목 수
  made       int  not null check (made >= 1),     -- 새로 만든 항목 수
  est_micro  int  not null default 0 check (est_micro between 0 and 100000),   -- AI 비용 추정(백만분의 1 달러)
  undone_at  timestamptz
);
create index if not exists kb_mem_compactions_user_idx on public.kb_mem_compactions (user_id, created_at desc);

-- 합치기 전 원본. id 는 원래 항목 번호 그대로라서 되돌리면 같은 번호로 돌아온다.
create table if not exists public.kb_memories_archive (
  id           uuid primary key,
  user_id      uuid not null references auth.users (id) on delete cascade,
  text         text not null,
  kind         text not null,
  source       text not null,
  embedding256 extensions.halfvec(256),
  created_at   timestamptz not null,
  updated_at   timestamptz not null,
  batch_id     uuid not null references public.kb_mem_compactions (id) on delete cascade,
  -- 합쳐서 만든 새 항목. 그 항목이 지워지면 원본도 같이 지워진다. 같은 트랜잭션 안에서 새 항목을 나중에 넣으므로 검사를 미룬다.
  merged_into  uuid not null references public.kb_memories (id) on delete cascade deferrable initially deferred,
  archived_at  timestamptz not null default now(),
  expires_at   timestamptz not null default now() + interval '30 days'
);
create index if not exists kb_memories_archive_batch_idx on public.kb_memories_archive (batch_id);
create index if not exists kb_memories_archive_merged_idx on public.kb_memories_archive (merged_into);
create index if not exists kb_memories_archive_expiry_idx on public.kb_memories_archive (expires_at);

alter table public.kb_mem_compactions enable row level security;
alter table public.kb_memories_archive enable row level security;
revoke all on public.kb_mem_compactions, public.kb_memories_archive from public, anon, authenticated;
grant all on public.kb_mem_compactions, public.kb_memories_archive to service_role;
-- 정책을 만들지 않는다: service_role(RLS 우회)만 쓴다.

-- 합치기. p_groups = [{"ids":[uuid,...2~8개], "text":"합친 글", "kind":"fact", "embedding256":"[...]"}, ...] (최대 12묶음)
-- 한 트랜잭션 안에서: 원본을 보관함으로 옮기고 → 새 항목을 넣는다. 어긋나면(고정·고침·없는 번호·겹침) 전부 취소하고 오류를 낸다.
create or replace function public.kb_mem_compact(p_user uuid, p_groups jsonb, p_est int default 0)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  batch uuid := gen_random_uuid();
  g jsonb;
  ids uuid[];
  raw_n int;
  new_id uuid;
  c int;
  n_from int := 0;
  n_to int := 0;
  made uuid[] := '{}';
begin
  if p_user is null or p_groups is null or jsonb_typeof(p_groups) <> 'array' or jsonb_array_length(p_groups) not between 1 and 12 then
    raise exception 'compact_bad' using errcode = 'P0001';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('kbmem:' || p_user::text, 0));
  delete from kb_memories_archive where user_id = p_user and expires_at < now();
  if (select count(*) from kb_mem_compactions where user_id = p_user and created_at > now() - interval '1 day') >= 3 then
    raise exception 'compact_rate' using errcode = 'P0001';
  end if;
  insert into kb_mem_compactions (id, user_id, merged, made, est_micro) values (batch, p_user, 2, 1, least(greatest(coalesce(p_est, 0), 0), 100000));

  for g in select value from jsonb_array_elements(p_groups) loop
    raw_n := jsonb_array_length(g->'ids');
    ids := array(select distinct x::uuid from jsonb_array_elements_text(g->'ids') x);
    if cardinality(ids) <> raw_n or cardinality(ids) not between 2 and 8 then
      raise exception 'compact_bad' using errcode = 'P0001';
    end if;
    new_id := gen_random_uuid();
    with del as (
      delete from kb_memories m
       where m.user_id = p_user and m.id = any(ids) and not m.pinned and not m.user_edited
      returning m.*
    ), arch as (
      insert into kb_memories_archive (id, user_id, text, kind, source, embedding256, created_at, updated_at, batch_id, merged_into)
      select d.id, d.user_id, d.text, d.kind, d.source, d.embedding256, d.created_at, d.updated_at, batch, new_id from del d
      returning 1
    )
    select count(*) into c from arch;
    if c <> cardinality(ids) then
      raise exception 'compact_not_eligible' using errcode = 'P0001';
    end if;
    insert into kb_memories (id, user_id, text, kind, source, user_edited, pinned, embedding256, created_at, updated_at)
    select new_id, p_user, g->>'text',
           case when g->>'kind' in ('preference', 'fact', 'goal') then g->>'kind' else 'fact' end,
           'auto', false, false,
           case when g->>'embedding256' is null then null else (g->>'embedding256')::extensions.halfvec(256) end,
           (select min(a.created_at) from kb_memories_archive a where a.batch_id = batch and a.merged_into = new_id),
           now();
    n_from := n_from + c;
    n_to := n_to + 1;
    made := made || new_id;
  end loop;

  update kb_mem_compactions set merged = n_from, made = n_to where id = batch;
  return jsonb_build_object('batch', batch, 'from', n_from, 'to', n_to, 'ids', to_jsonb(made));
end;
$$;

-- 되돌리기: 합쳐서 만든 항목을 지우고 원본을 같은 번호로 되돌려 놓는다.
-- 그 사이 합친 항목을 고치거나 고정했거나 지웠으면(또는 30일이 지났으면) 되돌리지 않는다. 자리가 모자라도(60개 상한) 되돌리지 않는다.
create or replace function public.kb_mem_uncompact(p_user uuid, p_batch uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  b kb_mem_compactions;
  saved kb_memories_archive[];
  n_orig int;
  merged_ids uuid[];
  cnt int;
begin
  perform pg_advisory_xact_lock(hashtextextended('kbmem:' || p_user::text, 0));
  select * into b from kb_mem_compactions where id = p_batch and user_id = p_user and undone_at is null for update;
  if not found then raise exception 'compact_not_found' using errcode = 'P0001'; end if;
  select array_agg(a), count(*) into saved, n_orig
    from kb_memories_archive a where a.batch_id = p_batch and a.user_id = p_user and a.expires_at >= now();
  if n_orig is distinct from b.merged then raise exception 'compact_gone' using errcode = 'P0001'; end if;
  select array_agg(distinct a.merged_into) into merged_ids from kb_memories_archive a where a.batch_id = p_batch;
  select count(*) into cnt from kb_memories m where m.user_id = p_user and m.id = any(merged_ids) and not m.pinned and not m.user_edited;
  if cnt <> cardinality(merged_ids) then raise exception 'compact_changed' using errcode = 'P0001'; end if;
  if (select count(*) from kb_memories where user_id = p_user) - cnt + n_orig > 60 then
    raise exception 'memory_full' using errcode = 'P0001';
  end if;
  delete from kb_memories where user_id = p_user and id = any(merged_ids);   -- 보관함의 같은 묶음 줄은 cascade 로 같이 사라진다(위에서 saved 에 복사해 뒀다)
  insert into kb_memories (id, user_id, text, kind, source, user_edited, pinned, embedding256, created_at, updated_at)
  select r.id, r.user_id, r.text, r.kind, r.source, false, false, r.embedding256, r.created_at, r.updated_at from unnest(saved) r;
  update kb_mem_compactions set undone_at = now() where id = p_batch;
  return jsonb_build_object('restored', n_orig);
end;
$$;

-- 되돌릴 수 있는 최근 정리 목록(최대 5개). 열 때마다 이 사용자의 만료분을 치운다.
create or replace function public.kb_mem_compaction_list(p_user uuid)
returns table (batch uuid, at timestamptz, merged_n int, made_n int)
language plpgsql
security definer
set search_path = public, extensions
as $$
begin
  delete from kb_memories_archive where user_id = p_user and expires_at < now();
  delete from kb_mem_compactions where user_id = p_user and created_at < now() - interval '60 days';
  return query
    select c.id, c.created_at, c.merged, c.made
      from kb_mem_compactions c
     where c.user_id = p_user and c.undone_at is null
       and (select count(*) from kb_memories_archive a where a.batch_id = c.id) = c.merged
     order by c.created_at desc
     limit 5;
end;
$$;

-- 만료분을 한꺼번에 치우는 함수(선택: pg_cron 을 켰다면 하루 한 번 `select public.kb_mem_archive_cleanup();`). 안 돌려도 되돌리기는 30일 뒤 막히고, 그 사용자가 다음에 정리하거나 화면을 열 때 지워진다.
create or replace function public.kb_mem_archive_cleanup()
returns int
language plpgsql
security definer
set search_path = public, extensions
as $$
declare n int;
begin
  delete from kb_memories_archive where expires_at < now();
  get diagnostics n = row_count;
  delete from kb_mem_compactions where created_at < now() - interval '60 days';
  return n;
end;
$$;

revoke execute on function public.kb_mem_compact(uuid, jsonb, int), public.kb_mem_uncompact(uuid, uuid), public.kb_mem_compaction_list(uuid), public.kb_mem_archive_cleanup() from public, anon, authenticated;
grant execute on function public.kb_mem_compact(uuid, jsonb, int), public.kb_mem_uncompact(uuid, uuid), public.kb_mem_compaction_list(uuid), public.kb_mem_archive_cleanup() to service_role;
