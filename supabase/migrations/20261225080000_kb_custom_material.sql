-- Taloric 사용자 커스텀 자료(자주 찾는 자료): 사용자마다 그 사람이 자주 찾아보는 정보를 Taloric 이 알아서 골라 저장하고,
-- 질문이 오면 공개 서고보다 이것부터 먼저 찾는다. 기억 기능(kb_memories)과는 완전히 따로다. 사용자에 대한 사실이 아니라 찾아본 정보를 둔다.
-- 사용자 화면에는 보이지 않고, 사용자가 고치거나 지울 수 없다(로그인한 사용자 권한으로는 표를 아예 못 읽는다). 읽기·쓰기는 taloric-knowledge Worker(서비스 키)만 한다.
-- 기본값은 켜짐이다: kb_custom_settings 에 행이 없으면 켜진 것으로 본다. 설정에서 끄면 저장도 검색도 멈춘다(저장된 자료는 남는다).
-- 계정을 지우면 자료도 같이 지워진다(on delete cascade). 운영자가 한 사람 것을 지울 때는 select public.kb_custom_forget('사용자 번호');
-- 임베딩: embeddinggemma-2 256차원(기억과 같은 모델이라 질문 벡터를 그대로 쓴다). 여러 번 실행해도 안전하다.

create table if not exists public.kb_custom_settings (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  enabled    boolean not null default true,
  updated_at timestamptz not null default now()
);

create table if not exists public.kb_custom_items (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references auth.users (id) on delete cascade,
  title        text not null check (char_length(title) between 1 and 60),
  text         text not null check (char_length(text) between 1 and 600),
  hits         integer not null default 1 check (hits >= 1),   -- 이 정보를 찾은 횟수(다시 저장되거나 질문에 쓰일 때마다 1 씩 오른다)
  embedding256 extensions.halfvec(256),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  last_hit_at  timestamptz not null default now()
);

create index if not exists kb_custom_items_user_idx on public.kb_custom_items (user_id, hits, last_hit_at);
-- 사람당 200개뿐이라 벡터 인덱스는 만들지 않는다(그 사람 행만 훑는다).

-- 사람당 200개 상한: 넘으면 가장 덜 찾은(같으면 가장 오래 안 찾은) 자료부터 지우고 넣는다.
create or replace function public.kb_custom_cap() returns trigger
language plpgsql
set search_path = public
as $$
begin
  delete from kb_custom_items where id in (
    select c.id from kb_custom_items c where c.user_id = new.user_id
    order by c.hits asc, c.last_hit_at asc
    offset 199
  );
  return new;
end;
$$;
drop trigger if exists kb_custom_cap_trg on public.kb_custom_items;
create trigger kb_custom_cap_trg before insert on public.kb_custom_items for each row execute function public.kb_custom_cap();

alter table public.kb_custom_settings enable row level security;
alter table public.kb_custom_items    enable row level security;
revoke all on public.kb_custom_settings, public.kb_custom_items from public, anon, authenticated;
grant all on public.kb_custom_settings, public.kb_custom_items to service_role;
-- 로그인한 사용자 권한(authenticated)에는 아무 정책도 주지 않는다: 보이지 않게, 고치거나 지우지 못하게.

-- 질문과 가장 가까운 자료 p_match 개. 꺼 둔 사용자면 빈 결과(행이 없으면 켜짐).
create or replace function public.kb_custom_recall(
  p_user uuid,
  query_embedding extensions.halfvec(256),
  p_match int default 2
)
returns table (id uuid, title text, text text, hits int, score float)
language sql
stable
set search_path = public, extensions
as $$
  select c.id, c.title, c.text, c.hits, (1 - (c.embedding256 <=> query_embedding))::float as score
    from kb_custom_items c
   where c.user_id = p_user and c.embedding256 is not null
     and not exists (select 1 from kb_custom_settings s where s.user_id = p_user and not s.enabled)
   order by c.embedding256 <=> query_embedding
   limit least(greatest(p_match, 0), 10);
$$;

-- 질문에 쓰인 자료: 찾은 횟수를 올린다(같은 사용자 것만).
create or replace function public.kb_custom_hit(p_user uuid, p_ids uuid[])
returns void
language sql
set search_path = public
as $$
  update kb_custom_items set hits = hits + 1, last_hit_at = now()
   where user_id = p_user and id = any (p_ids);
$$;

-- 운영자용: 한 사용자의 커스텀 자료를 모두 지운다(개인정보 열람·삭제 요청을 받았을 때).
create or replace function public.kb_custom_forget(p_user uuid)
returns integer
language sql
set search_path = public
as $$
  with d as (delete from kb_custom_items where user_id = p_user returning 1) select count(*)::int from d;
$$;

revoke execute on function public.kb_custom_recall(uuid, extensions.halfvec, int) from public, anon, authenticated;
revoke execute on function public.kb_custom_hit(uuid, uuid[]) from public, anon, authenticated;
revoke execute on function public.kb_custom_forget(uuid) from public, anon, authenticated;
grant execute on function public.kb_custom_recall(uuid, extensions.halfvec, int) to service_role;
grant execute on function public.kb_custom_hit(uuid, uuid[]) to service_role;
grant execute on function public.kb_custom_forget(uuid) to service_role;
