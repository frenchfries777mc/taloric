-- Taloric 대화 기억 (조각 3): 사용자마다 따로 저장하는 짧은 사실(한 줄 120자 이하, 사람당 60개).
-- 공개 지식 서고(kb_docs, kb_chunks)와 완전히 따로 둔다. 이 파일은 kb_chunks 를 건드리지 않는다.
-- 읽기·쓰기는 taloric-knowledge Worker(서비스 키)가 로그인 토큰으로 확인한 사용자 번호로만 한다.
-- 로그인한 사용자는 자기 기억을 읽고 지울 수만 있고(만들기·고치기는 Worker 를 거쳐야 임베딩과 개수 상한이 지켜진다), 익명은 아무것도 못 한다.
-- 임베딩: embeddinggemma-2 256차원(kb_chunks.embedding256 과 같은 모델이라 질문 임베딩을 그대로 쓴다).
-- 기본값은 꺼짐이다: kb_memory_settings 에 행이 없거나 enabled = false 면 검색에도 저장에도 쓰지 않는다.

create table if not exists public.kb_memory_settings (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  enabled    boolean not null default false,
  updated_at timestamptz not null default now()
);

create table if not exists public.kb_memories (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references auth.users (id) on delete cascade,   -- 계정을 지우면 기억도 같이 지워진다
  text         text not null check (char_length(text) between 1 and 120),
  kind         text not null default 'fact' check (kind in ('preference', 'fact', 'goal')),
  pinned       boolean not null default false,                               -- 고정: 질문과 상관없이 늘 붙인다(최대 3개)
  user_edited  boolean not null default false,                               -- 사용자가 직접 고친 항목: AI가 자동으로 덮어쓰지 않는다
  source       text not null default 'user' check (source in ('user', 'auto')),
  embedding256 extensions.halfvec(256),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

create index if not exists kb_memories_user_idx on public.kb_memories (user_id, pinned, updated_at desc);
-- 사람당 60개뿐이라 벡터 인덱스는 만들지 않는다(그 사람 행만 훑는다).

-- 사람당 60개 상한(Worker 도 확인하지만 DB 가 마지막으로 막는다)
create or replace function public.kb_mem_cap() returns trigger
language plpgsql
set search_path = public
as $$
begin
  if (select count(*) from kb_memories where user_id = new.user_id) >= 60 then
    raise exception 'memory_full' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
drop trigger if exists kb_mem_cap_trg on public.kb_memories;
create trigger kb_mem_cap_trg before insert on public.kb_memories for each row execute function public.kb_mem_cap();

alter table public.kb_memory_settings enable row level security;
alter table public.kb_memories        enable row level security;
revoke all on public.kb_memory_settings, public.kb_memories from public, anon, authenticated;
grant all on public.kb_memory_settings, public.kb_memories to service_role;
-- 로그인한 사용자: 자기 행 보기와 지우기만
grant select, delete on public.kb_memories to authenticated;
grant select on public.kb_memory_settings to authenticated;
drop policy if exists kb_memories_own_select on public.kb_memories;
drop policy if exists kb_memories_own_delete on public.kb_memories;
drop policy if exists kb_memory_settings_own_select on public.kb_memory_settings;
create policy kb_memories_own_select on public.kb_memories for select to authenticated using (user_id = (select auth.uid()));
create policy kb_memories_own_delete on public.kb_memories for delete to authenticated using (user_id = (select auth.uid()));
create policy kb_memory_settings_own_select on public.kb_memory_settings for select to authenticated using (user_id = (select auth.uid()));

-- 질문에 붙일 기억을 고른다: 고정된 것 p_pinned 개 + 질문과 가장 가까운 p_match 개. 사용자가 기억을 켜 두지 않았으면 빈 결과.
-- score = 1 - 코사인 거리(고정 항목은 1). 같은 항목이 두 번 나올 수 있어 Worker 가 id 로 합친다.
create or replace function public.kb_mem_recall(
  p_user uuid,
  query_embedding extensions.halfvec(256),
  p_match int default 3,
  p_pinned int default 3
)
returns table (id uuid, text text, kind text, pinned boolean, user_edited boolean, score float)
language sql
stable
set search_path = public, extensions
as $$
  select x.* from (
    (select m.id, m.text, m.kind, m.pinned, m.user_edited, 1::float as score
       from kb_memories m where m.user_id = p_user and m.pinned
       order by m.updated_at desc limit least(greatest(p_pinned, 0), 10))
    union all
    (select m.id, m.text, m.kind, m.pinned, m.user_edited, (1 - (m.embedding256 <=> query_embedding))::float
       from kb_memories m where m.user_id = p_user and m.embedding256 is not null
       order by m.embedding256 <=> query_embedding limit least(greatest(p_match, 0), 10))
  ) x
  where exists (select 1 from kb_memory_settings s where s.user_id = p_user and s.enabled);
$$;

revoke execute on function public.kb_mem_recall(uuid, extensions.halfvec, int, int) from public, anon, authenticated;
grant execute on function public.kb_mem_recall(uuid, extensions.halfvec, int, int) to service_role;
