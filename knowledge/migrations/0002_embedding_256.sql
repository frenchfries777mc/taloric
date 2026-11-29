-- Taloric 지식 라이브러리 (조각 2): embeddinggemma-2 256차원 열을 "옆에" 추가한다.
-- 기존 bge-m3 1024차원 열(embedding)과 kb_match 는 그대로 둬서 검색이 멈추지 않는다.
-- 순서: 이 SQL 실행 → knowledge-backfill 로 기존 조각 채우기 → (다음 PR) Worker 를 kb_match256 으로 전환 → 확인 뒤 1024 열 삭제(0003).
-- 모델 점검: 평가 결과 gemma 256 은 5등 안 79%(bge 81%), "자료 없음" 구분 AUC 0.93(bge 0.82), 용량은 1/4.

alter table public.kb_chunks add column if not exists embedding256 extensions.halfvec(256);

create index if not exists kb_chunks_embedding256_idx on public.kb_chunks using hnsw (embedding256 extensions.halfvec_cosine_ops);

-- 글 하나를 통째로 바꿔 넣는다. 조각마다 embedding256 이 있으면 같이 저장한다(없으면 비워 둔다: 채우기 전의 호환).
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
  insert into kb_chunks (doc_id, idx, heading, text, embedding, embedding_model, embedding256)
  select p_doc->>'id', (c->>'idx')::int, coalesce(c->>'heading', ''), c->>'text', (c->>'embedding')::halfvec, c->>'model',
         nullif(c->>'embedding256', '')::halfvec
  from jsonb_array_elements(p_chunks) as c;
end;
$$;

-- 기존 조각의 256차원 벡터를 채운다. p: [{"id": 조각번호, "embedding": "[...]"}]. 바꾼 줄 수를 돌려준다.
create or replace function public.kb_set_embeddings256(p jsonb)
returns int
language plpgsql
set search_path = public, extensions
as $$
declare n int;
begin
  if jsonb_typeof(p) <> 'array' then raise exception 'kb_set_embeddings256: array required'; end if;
  update kb_chunks c set embedding256 = (x->>'embedding')::halfvec
  from jsonb_array_elements(p) as x
  where c.id = (x->>'id')::bigint;
  get diagnostics n = row_count;
  return n;
end;
$$;

-- 256차원 의미 검색. kb_match 와 같은 모양(score = 1 - 코사인 거리). 256 벡터가 아직 없는 조각은 건너뛴다.
create or replace function public.kb_match256(
  query_embedding extensions.halfvec(256),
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
         (1 - (c.embedding256 <=> query_embedding))::float as score
  from kb_chunks c
  join kb_docs d on d.id = c.doc_id
  where c.embedding256 is not null
    and (p_include_private or d.visibility = 'public')
    and (p_categories is null or d.category = any (p_categories))
    and (p_lang is null or d.lang = p_lang)
  order by c.embedding256 <=> query_embedding
  limit least(greatest(match_count, 1), 50);
$$;

revoke execute on function public.kb_set_embeddings256(jsonb), public.kb_match256(extensions.halfvec, int, text[], text, boolean) from public, anon, authenticated;
grant execute on function public.kb_set_embeddings256(jsonb), public.kb_match256(extensions.halfvec, int, text[], text, boolean) to service_role;
