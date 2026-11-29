-- Taloric 지식 라이브러리 (조각 1): 허브 위키·게임·사이트 설명을 조각으로 나눠 저장하고 의미 검색한다.
-- 서비스 키(Worker, GitHub Actions)만 읽고 쓴다. 로그인한 사용자와 익명 접근은 모두 막는다(RLS 켜고 정책을 만들지 않음 + 권한 회수).
-- 임베딩: Cloudflare @cf/baai/bge-m3 (1024차원). halfvec(반정밀)로 저장해 크기를 절반으로 줄인다. pgvector 0.7 이상 필요(Supabase는 0.8.2).

create extension if not exists vector with schema extensions;

create table if not exists public.kb_docs (
  id           text primary key,                       -- 글 고유 이름 (예: wiki/stickseum/all-characters@en)
  category     text not null check (category ~ '^[a-z_]{2,20}$'),   -- wiki, site, game, ... 나중에 늘어난다
  title        text not null,
  url          text not null,                          -- 답 아래에 보여 줄 출처 주소
  lang         text not null check (lang ~ '^[a-z]{2,3}$'),
  visibility   text not null default 'public' check (visibility in ('public', 'private')),
  topic        text,                                   -- 위키백과 주제 칸용 (허브 글은 비워 둔다)
  content_hash text not null,                          -- 제목+본문+주소+분류+언어의 지문. 바뀐 글만 다시 올리는 데 쓴다
  doc_updated  date,
  chunk_count  int  not null default 0,
  synced_at    timestamptz not null default now()
);

create table if not exists public.kb_chunks (
  id              bigint generated always as identity primary key,
  doc_id          text not null references public.kb_docs (id) on delete cascade,
  idx             int  not null,
  heading         text not null default '',
  text            text not null,
  embedding       extensions.halfvec(1024) not null,
  embedding_model text not null,
  unique (doc_id, idx)
);

create index if not exists kb_chunks_embedding_idx on public.kb_chunks using hnsw (embedding extensions.halfvec_cosine_ops);
create index if not exists kb_docs_category_lang_idx on public.kb_docs (category, lang);

create table if not exists public.kb_sync_runs (
  id         bigint generated always as identity primary key,
  started_at timestamptz not null default now(),
  source     text,
  summary    jsonb not null
);

alter table public.kb_docs      enable row level security;
alter table public.kb_chunks    enable row level security;
alter table public.kb_sync_runs enable row level security;
revoke all on public.kb_docs, public.kb_chunks, public.kb_sync_runs from public, anon, authenticated;
grant all on public.kb_docs, public.kb_chunks, public.kb_sync_runs to service_role;

-- 글 하나를 통째로 바꿔 넣는다(글 정보 + 조각). 한 번에 하나의 트랜잭션이라 중간에 끊겨도 반쪽 글이 남지 않는다.
create or replace function public.kb_upsert_doc(p_doc jsonb, p_chunks jsonb)
returns void
language plpgsql
set search_path = public, extensions
as $$
begin
  if jsonb_typeof(p_chunks) <> 'array' or jsonb_array_length(p_chunks) = 0 then
    raise exception 'kb_upsert_doc: chunks must be a non-empty array';
  end if;
  insert into kb_docs (id, category, title, url, lang, visibility, topic, content_hash, doc_updated, chunk_count, synced_at)
  values (p_doc->>'id', p_doc->>'category', p_doc->>'title', p_doc->>'url', p_doc->>'lang',
          coalesce(p_doc->>'visibility', 'public'), p_doc->>'topic', p_doc->>'content_hash',
          nullif(p_doc->>'updated', '')::date, jsonb_array_length(p_chunks), now())
  on conflict (id) do update set
    category = excluded.category, title = excluded.title, url = excluded.url, lang = excluded.lang,
    visibility = excluded.visibility, topic = excluded.topic, content_hash = excluded.content_hash,
    doc_updated = excluded.doc_updated, chunk_count = excluded.chunk_count, synced_at = now();
  delete from kb_chunks where doc_id = p_doc->>'id';
  insert into kb_chunks (doc_id, idx, heading, text, embedding, embedding_model)
  select p_doc->>'id', (c->>'idx')::int, coalesce(c->>'heading', ''), c->>'text', (c->>'embedding')::halfvec, c->>'model'
  from jsonb_array_elements(p_chunks) as c;
end;
$$;

-- 파일에서 사라진 글을 조각까지 같이 지운다. 지운 글 수를 돌려준다.
create or replace function public.kb_delete_docs(p_ids text[])
returns int
language plpgsql
set search_path = public
as $$
declare n int;
begin
  delete from kb_docs where id = any (p_ids);
  get diagnostics n = row_count;
  return n;
end;
$$;

-- 의미 검색. 공개 글만 돌려준다(p_include_private = true 는 사장님·관리자용 Worker만 쓴다).
-- score 는 1 - 코사인 거리(높을수록 비슷). 기준선 필터는 부르는 쪽(Worker)이 한다.
create or replace function public.kb_match(
  query_embedding extensions.halfvec(1024),
  match_count int default 8,
  p_categories text[] default null,
  p_lang text default null,
  p_include_private boolean default false
)
returns table (chunk_id bigint, doc_id text, idx int, heading text, text text, title text, url text, category text, lang text, score float)
language sql
stable
set search_path = public, extensions
as $$
  select c.id, c.doc_id, c.idx, c.heading, c.text, d.title, d.url, d.category, d.lang,
         (1 - (c.embedding <=> query_embedding))::float as score
  from kb_chunks c
  join kb_docs d on d.id = c.doc_id
  where (p_include_private or d.visibility = 'public')
    and (p_categories is null or d.category = any (p_categories))
    and (p_lang is null or d.lang = p_lang)
  order by c.embedding <=> query_embedding
  limit least(greatest(match_count, 1), 50);
$$;

revoke execute on function public.kb_upsert_doc(jsonb, jsonb), public.kb_delete_docs(text[]),
  public.kb_match(extensions.halfvec, int, text[], text, boolean) from public, anon, authenticated;
grant execute on function public.kb_upsert_doc(jsonb, jsonb), public.kb_delete_docs(text[]),
  public.kb_match(extensions.halfvec, int, text[], text, boolean) to service_role;
