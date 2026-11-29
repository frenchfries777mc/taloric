-- Taloric 지식 라이브러리 (조각 3): 위키백과를 넣을 준비. 새 열과 함수만 더하고 지우는 건 없다(kb_match256 은 모양이 바뀌어 다시 만든다).
-- 1) 글에 라이선스와 판 번호를 적는 칸  2) 1024 벡터가 없는 조각 허용(위키백과는 256 만)  3) DB 크기를 재는 함수(넣기 도중 멈춤선 확인용)
-- 4) kb_match256 이 license 도 돌려줌(답 아래 출처에 "CC BY-SA 4.0" 표기용)

alter table public.kb_docs add column if not exists license text;
alter table public.kb_docs add column if not exists revision bigint;

alter table public.kb_chunks alter column embedding drop not null;

create or replace function public.kb_upsert_doc(p_doc jsonb, p_chunks jsonb)
returns void
language plpgsql
set search_path = public, extensions
as $$
begin
  if jsonb_typeof(p_chunks) <> 'array' or jsonb_array_length(p_chunks) = 0 then
    raise exception 'kb_upsert_doc: chunks must be a non-empty array';
  end if;
  insert into kb_docs (id, category, title, url, lang, visibility, topic, content_hash, doc_updated, chunk_count, synced_at, license, revision)
  values (p_doc->>'id', p_doc->>'category', p_doc->>'title', p_doc->>'url', p_doc->>'lang',
          coalesce(p_doc->>'visibility', 'public'), p_doc->>'topic', p_doc->>'content_hash',
          nullif(p_doc->>'updated', '')::date, jsonb_array_length(p_chunks), now(),
          nullif(p_doc->>'license', ''), nullif(p_doc->>'revision', '')::bigint)
  on conflict (id) do update set
    category = excluded.category, title = excluded.title, url = excluded.url, lang = excluded.lang,
    visibility = excluded.visibility, topic = excluded.topic, content_hash = excluded.content_hash,
    doc_updated = excluded.doc_updated, chunk_count = excluded.chunk_count, synced_at = now(),
    license = excluded.license, revision = excluded.revision;
  delete from kb_chunks where doc_id = p_doc->>'id';
  insert into kb_chunks (doc_id, idx, heading, text, embedding, embedding_model, embedding256)
  select p_doc->>'id', (c->>'idx')::int, coalesce(c->>'heading', ''), c->>'text',
         nullif(c->>'embedding', '')::halfvec, c->>'model', nullif(c->>'embedding256', '')::halfvec
  from jsonb_array_elements(p_chunks) as c;
end;
$$;

-- 1024 검색은 1024 벡터가 있는 조각만 본다(위키백과 조각은 건너뛴다)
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
  where c.embedding is not null
    and (p_include_private or d.visibility = 'public')
    and (p_categories is null or d.category = any (p_categories))
    and (p_lang is null or d.lang = p_lang)
  order by c.embedding <=> query_embedding
  limit least(greatest(match_count, 1), 50);
$$;

-- 256 검색: license 를 더해서 돌려준다(반환 모양이 바뀌므로 지우고 다시 만든다)
drop function if exists public.kb_match256(extensions.halfvec, int, text[], text, boolean);
create function public.kb_match256(
  query_embedding extensions.halfvec(256),
  match_count int default 8,
  p_categories text[] default null,
  p_lang text default null,
  p_include_private boolean default false
)
returns table (chunk_id bigint, doc_id text, idx int, heading text, text text, title text, url text, category text, lang text, score float, license text)
language sql
stable
set search_path = public, extensions
as $$
  select c.id, c.doc_id, c.idx, c.heading, c.text, d.title, d.url, d.category, d.lang,
         (1 - (c.embedding256 <=> query_embedding))::float as score, d.license
  from kb_chunks c
  join kb_docs d on d.id = c.doc_id
  where c.embedding256 is not null
    and (p_include_private or d.visibility = 'public')
    and (p_categories is null or d.category = any (p_categories))
    and (p_lang is null or d.lang = p_lang)
  order by c.embedding256 <=> query_embedding
  limit least(greatest(match_count, 1), 50);
$$;

-- DB 전체 크기(바이트). 위키백과 넣기가 크기 한도를 지키는 데 쓴다.
create or replace function public.kb_db_size()
returns bigint
language sql
stable
as $$ select pg_database_size(current_database()); $$;

revoke execute on function public.kb_match256(extensions.halfvec, int, text[], text, boolean), public.kb_db_size() from public, anon, authenticated;
grant execute on function public.kb_match256(extensions.halfvec, int, text[], text, boolean), public.kb_db_size() to service_role;
