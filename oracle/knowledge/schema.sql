-- Oracle 서고 스키마: Supabase 의 kb_docs / kb_chunks 와 같은 모양(검색 결과 열이 같아야 Worker 가 그대로 섞는다).
create extension if not exists vector;

create table if not exists kb_docs (
  id text primary key,
  title text not null,
  url text,
  category text not null,
  lang text not null default 'ko',
  license text,
  content_hash text not null,
  updated_at timestamptz not null default now()
);

create table if not exists kb_chunks (
  id bigserial primary key,
  doc_id text not null references kb_docs(id) on delete cascade,
  idx int not null,
  heading text not null default '',
  text text not null,
  embedding256 vector(256),
  unique (doc_id, idx)
);
create index if not exists kb_chunks_doc on kb_chunks(doc_id);
create index if not exists kb_chunks_hnsw on kb_chunks using hnsw (embedding256 vector_cosine_ops);

-- Supabase 의 kb_match256 과 같은 열을 돌려준다.
create or replace function kb_match256(q vector(256), n int default 8)
returns table (chunk_id bigint, doc_id text, idx int, heading text, text text, title text, url text, category text, lang text, score float)
language sql stable as $$
  select c.id, c.doc_id, c.idx, c.heading, c.text, d.title, d.url, d.category, d.lang,
         (1 - (c.embedding256 <=> q))::float
  from kb_chunks c join kb_docs d on d.id = c.doc_id
  where c.embedding256 is not null
  order by c.embedding256 <=> q
  limit least(greatest(n, 1), 50);
$$;

-- 한 글을 통째로 바꾼다(조각까지). 중간에 끊겨도 반쪽 글이 남지 않는다.
create or replace function kb_upsert_doc(d jsonb, chunks jsonb)
returns void language plpgsql as $$
begin
  insert into kb_docs(id, title, url, category, lang, license, content_hash, updated_at)
  values (d->>'id', d->>'title', d->>'url', d->>'category', coalesce(d->>'lang','ko'), d->>'license', d->>'content_hash', now())
  on conflict (id) do update set title = excluded.title, url = excluded.url, category = excluded.category, lang = excluded.lang,
    license = excluded.license, content_hash = excluded.content_hash, updated_at = now();
  delete from kb_chunks where doc_id = d->>'id';
  insert into kb_chunks(doc_id, idx, heading, text, embedding256)
  select d->>'id', (e->>'idx')::int, coalesce(e->>'heading',''), e->>'text', (e->>'embedding')::vector
  from jsonb_array_elements(chunks) e;
end $$;
