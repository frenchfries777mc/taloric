-- Taloric 내 별자리: 답 아래 별 단추를 누르면 그 질문의 주제가 별 하나로 저장된다. 비슷한 주제는 같은 별이 되어 질문 횟수만 늘고,
-- 이웃한 별(임베딩이 가까운 별)끼리 선으로 이어진다. 쓰기는 taloric-knowledge Worker(서비스 키)만 한다.
-- 저장하는 것: 주제 이름(40자), 묶음 이름(게임, 코딩 ...), 질문 횟수, 마지막으로 물은 때, 질문 한 줄 3개(80자, 연락처·번호·비밀 값은 서버가 뺀다), 주제 임베딩(256차원).
-- 로그인한 사용자는 자기 별을 읽고 지울 수만 있다(own-rows RLS). 계정을 지우면 별도 같이 지워진다. 여러 번 실행해도 안전하고 지우는 문장은 없다.

create table if not exists public.kb_stars (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references auth.users (id) on delete cascade,
  topic        text not null check (char_length(topic) between 1 and 40),
  grp          text not null default '기타' check (char_length(grp) between 1 and 8),
  cnt          int not null default 1 check (cnt between 1 and 9999),
  questions    jsonb not null default '[]'::jsonb check (jsonb_typeof(questions) = 'array' and jsonb_array_length(questions) <= 3),
  embedding256 extensions.halfvec(256),
  last_at      timestamptz not null default now(),
  created_at   timestamptz not null default now(),
  unique (user_id, topic)
);
create index if not exists kb_stars_user_idx on public.kb_stars (user_id, last_at desc);

alter table public.kb_stars enable row level security;
revoke all on public.kb_stars from public, anon, authenticated;
grant all on public.kb_stars to service_role;
grant select, delete on public.kb_stars to authenticated;   -- 만들기·고치기는 Worker 를 거친다
drop policy if exists kb_stars_own_select on public.kb_stars;
drop policy if exists kb_stars_own_delete on public.kb_stars;
create policy kb_stars_own_select on public.kb_stars for select to authenticated using (user_id = (select auth.uid()));
create policy kb_stars_own_delete on public.kb_stars for delete to authenticated using (user_id = (select auth.uid()));

-- 가장 가까운 별 n개(점수 = 1 - 코사인 거리)
create or replace function public.kb_star_near(p_user uuid, query_embedding extensions.halfvec(256), p_match int default 4)
returns table (id uuid, topic text, grp text, cnt int, score float)
language sql
stable
set search_path = public, extensions
as $$
  select s.id, s.topic, s.grp, s.cnt, (1 - (s.embedding256 <=> query_embedding))::float
    from kb_stars s
   where s.user_id = p_user and s.embedding256 is not null
   order by s.embedding256 <=> query_embedding
   limit least(greatest(p_match, 0), 10);
$$;
revoke execute on function public.kb_star_near(uuid, extensions.halfvec, int) from public, anon, authenticated;
grant execute on function public.kb_star_near(uuid, extensions.halfvec, int) to service_role;

-- 별마다 가장 가까운 별 둘(점수 0.55 이상)을 선으로 돌려준다. 한 사람 별은 200개까지라 가볍다.
create or replace function public.kb_star_edges(p_user uuid)
returns table (a uuid, b uuid, score float)
language sql
stable
set search_path = public, extensions
as $$
  select s.id, n.id, n.score
    from kb_stars s
    cross join lateral (
      select t.id, (1 - (t.embedding256 <=> s.embedding256))::float as score
        from kb_stars t
       where t.user_id = p_user and t.id <> s.id and t.embedding256 is not null
       order by t.embedding256 <=> s.embedding256
       limit 2) n
   where s.user_id = p_user and s.embedding256 is not null and n.score >= 0.55;
$$;
revoke execute on function public.kb_star_edges(uuid) from public, anon, authenticated;
grant execute on function public.kb_star_edges(uuid) to service_role;
