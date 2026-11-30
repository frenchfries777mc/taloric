-- Taloric 계산 답변(조각 12): 글 안의 표를 구조로 저장한다. 계산 답변(worker/knowledge/calc.js)이 읽는다.
-- 새 표 하나와 함수 하나만 만든다. 이미 있는 표와 함수는 건드리지 않는다. 서비스 키만 읽고 쓴다(RLS + 권한 회수).
create table if not exists public.kb_tables (
  id          bigint generated always as identity primary key,
  doc_id      text not null references public.kb_docs (id) on delete cascade,
  idx         int  not null,
  game        text,                              -- gamesrc/<game>/… 글이면 게임 이름(없으면 null)
  heading     text not null default '',          -- 표 바로 위 소제목
  caption     text not null default '',          -- 표 바로 앞 한 줄
  notes       text not null default '',          -- 표 바로 뒤 몇 줄(각주)
  cols        jsonb not null,                    -- ["이름","가격(원)","가중치(%)"]
  rows        jsonb not null,                    -- [["멸치","35","38"], …] 칸은 원문 글자 그대로
  total_hint  numeric,                           -- 글에 "합 100" 처럼 적힌 합(없으면 null)
  unique (doc_id, idx)
);
create index if not exists kb_tables_game_idx on public.kb_tables (game) where game is not null;

alter table public.kb_tables enable row level security;
revoke all on public.kb_tables from public, anon, authenticated;
grant all on public.kb_tables to service_role;

-- 글 하나의 표를 맞춰 넣는다(같은 idx 는 덮어쓴다). 넣은 표 수를 돌려준다.
-- 글에서 표가 줄어 뒤쪽 idx 가 남는 경우의 정리는 이 함수가 아니라 로더(knowledge/lib/supabase.js setTables)가 REST 로 한다.
create or replace function public.kb_tables_set(p_doc text, p_tables jsonb)
returns int
language plpgsql
set search_path = public
as $$
declare n int;
begin
  if jsonb_typeof(p_tables) <> 'array' then raise exception 'kb_tables_set: tables must be an array'; end if;
  n := jsonb_array_length(p_tables);
  insert into kb_tables (doc_id, idx, game, heading, caption, notes, cols, rows, total_hint)
  select p_doc, (t->>'idx')::int, nullif(t->>'game', ''), coalesce(t->>'heading', ''), coalesce(t->>'caption', ''), coalesce(t->>'notes', ''),
         t->'cols', t->'rows', nullif(t->>'total_hint', '')::numeric
  from jsonb_array_elements(p_tables) as t
  on conflict (doc_id, idx) do update set
    game = excluded.game, heading = excluded.heading, caption = excluded.caption, notes = excluded.notes,
    cols = excluded.cols, rows = excluded.rows, total_hint = excluded.total_hint;
  return n;
end;
$$;
revoke all on function public.kb_tables_set(text, jsonb) from public, anon, authenticated;
grant execute on function public.kb_tables_set(text, jsonb) to service_role;
