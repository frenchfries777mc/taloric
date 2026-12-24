-- Taloric 실수 장부 + 확신 성적표 (운영자만 본다). 여러 번 실행해도 안전, 이미 있는 표는 건드리지 않는다.
-- 1) 실수 장부(kb_mistakes): 사용자가 답 바로 다음에 "틀렸어"처럼 바로잡았거나 👎 를 누른 답을 적어 둔다.
--    질문 한 줄(300자), 틀린 답 앞부분(600자), 사용자가 바로잡은 말(300자), 질문 임베딩(embeddinggemma-2 256)만 저장한다.
--    답하기 전에 비슷한 질문의 실수를 찾아(kb_mistake_recall) AI 에게 "전에 이렇게 틀렸다"를 붙인다.
--    처음에는 적은 사람 본인의 답에만 쓰인다(open). 운영자가 「모두에게 적용」(shared)을 눌러야 다른 사람 답에도 쓰인다(장부를 일부러 더럽히는 걸 막는다).
--    운영자가 「오지적」(dismissed)을 누르면 장부에서 빠지고, 확신 성적표에서는 그 답을 맞은 답으로 센다.
-- 2) 확신 성적표(kb_confidence): 사실을 말하는 답마다 그 답이 맞을 확신(0~100)을 하나 적고, 나중에 맞음(👍)·틀림(👎, 바로잡음)을 붙인다.
--    운영자 화면에서 확신 구간마다 실제로 맞은 비율을 본다.
-- 읽기·쓰기는 taloric-knowledge Worker(서비스 키)만 한다. 일반 사용자(authenticated)는 두 표를 읽을 수 없다(자기 행도). 계정을 지우면 같이 지워진다.

create table if not exists public.kb_mistakes (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references auth.users (id) on delete cascade,
  answer_id    text not null check (answer_id ~ '^[A-Za-z0-9_-]{4,40}$'),
  question     text not null check (char_length(question) between 1 and 300),
  answer       text check (answer is null or char_length(answer) <= 600),        -- 틀린 답의 앞부분
  correction   text check (correction is null or char_length(correction) <= 300),   -- 사용자가 바로잡은 말(👎 만 누른 답은 없음)
  source       text not null check (source in ('correction', 'down')),
  status       text not null default 'open' check (status in ('open', 'shared', 'dismissed')),
  embedding256 extensions.halfvec(256),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  unique (user_id, answer_id)
);
create index if not exists kb_mistakes_created_idx on public.kb_mistakes (created_at desc);
create index if not exists kb_mistakes_user_idx on public.kb_mistakes (user_id, status);

create table if not exists public.kb_confidence (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users (id) on delete cascade,
  answer_id   text not null check (answer_id ~ '^[A-Za-z0-9_-]{4,40}$'),
  question    text check (question is null or char_length(question) <= 300),
  conf        smallint not null check (conf between 0 and 100),
  outcome     text check (outcome in ('right', 'wrong')),
  outcome_src text check (outcome_src in ('vote', 'correction', 'admin')),
  created_at  timestamptz not null default now(),
  decided_at  timestamptz,
  constraint kb_confidence_outcome_src check ((outcome is null) = (outcome_src is null)),
  unique (user_id, answer_id)
);
create index if not exists kb_confidence_created_idx on public.kb_confidence (created_at desc);

alter table public.kb_mistakes enable row level security;
alter table public.kb_confidence enable row level security;
revoke all on public.kb_mistakes, public.kb_confidence from public, anon, authenticated;
grant all on public.kb_mistakes, public.kb_confidence to service_role;
-- 정책을 하나도 두지 않는다: RLS 가 켜져 있으니 서비스 키 말고는 아무도 읽지 못한다.

-- 답하기 전에 붙일 지난 실수: 이 사용자의 open 실수와 운영자가 모두에게 적용한 shared 실수 중 질문이 가까운 것. score = 1 - 코사인 거리.
create or replace function public.kb_mistake_recall(
  p_user uuid,
  query_embedding extensions.halfvec(256),
  p_match int default 3,
  p_min float default 0.8
)
returns table (id uuid, question text, answer text, correction text, source text, score float)
language sql
stable
security definer
set search_path = public, extensions
as $$
  select x.id, x.question, x.answer, x.correction, x.source, x.score from (
    select m.id, m.question, m.answer, m.correction, m.source, (1 - (m.embedding256 <=> query_embedding))::float as score
      from kb_mistakes m
     where m.embedding256 is not null
       and (m.status = 'shared' or (m.status = 'open' and m.user_id = p_user))
     order by m.embedding256 <=> query_embedding
     limit least(greatest(coalesce(p_match, 3), 0), 5)
  ) x
  where x.score >= coalesce(p_min, 0.8);
$$;
revoke execute on function public.kb_mistake_recall(uuid, extensions.halfvec, int, float) from public, anon, authenticated;
grant execute on function public.kb_mistake_recall(uuid, extensions.halfvec, int, float) to service_role;

-- 운영자 결정 한 건: shared(모두에게 적용) | open(본인에게만, 되돌리기) | dismissed(오지적) | delete(지우기).
-- 오지적이면 그 답의 확신 성적을 맞음으로, 오지적을 되돌리면 다시 틀림으로 바꾼다.
create or replace function public.kb_mistake_decide(p_id uuid, p_status text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  m kb_mistakes%rowtype;
begin
  select * into m from kb_mistakes where id = p_id;
  if not found then return jsonb_build_object('status', null, 'changed', false); end if;
  if p_status = 'delete' then
    delete from kb_mistakes where id = p_id;
    return jsonb_build_object('status', 'deleted', 'changed', true);
  end if;
  if p_status not in ('open', 'shared', 'dismissed') then raise exception 'ledger_bad_status'; end if;
  update kb_mistakes set status = p_status, updated_at = now() where id = p_id;
  if p_status = 'dismissed' then
    update kb_confidence set outcome = 'right', outcome_src = 'admin', decided_at = now() where user_id = m.user_id and answer_id = m.answer_id;
  elsif m.status = 'dismissed' then
    update kb_confidence set outcome = 'wrong', outcome_src = 'admin', decided_at = now() where user_id = m.user_id and answer_id = m.answer_id;
  end if;
  return jsonb_build_object('status', p_status, 'changed', m.status is distinct from p_status);
end;
$$;
revoke execute on function public.kb_mistake_decide(uuid, text) from public, anon, authenticated;
grant execute on function public.kb_mistake_decide(uuid, text) to service_role;

-- 운영자 화면 묶음: 장부 목록(최근 순, 사용자 번호 없음), 상태별 개수, 확신 구간별 성적, 확신이 높았는데 틀린 답.
create or replace function public.kb_ledger_admin(p_limit int default 50)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  with b as (
    select lo, hi from (values (0, 49), (50, 59), (60, 69), (70, 79), (80, 89), (90, 100)) v(lo, hi)
  ), c as (
    select b.lo, b.hi,
           count(k.id) as n,
           count(k.outcome) as decided,
           count(*) filter (where k.outcome = 'right') as right_n,
           count(*) filter (where k.outcome = 'wrong') as wrong_n,
           avg(k.conf) filter (where k.outcome is not null) as avg_conf
      from b left join kb_confidence k on k.conf between b.lo and b.hi
     group by b.lo, b.hi
  )
  select jsonb_build_object(
    'ready', true,
    'counts', jsonb_build_object(
      'open', (select count(*) from kb_mistakes where status = 'open'),
      'shared', (select count(*) from kb_mistakes where status = 'shared'),
      'dismissed', (select count(*) from kb_mistakes where status = 'dismissed'),
      'correction', (select count(*) from kb_mistakes where source = 'correction'),
      'down', (select count(*) from kb_mistakes where source = 'down'),
      'week', (select count(*) from kb_mistakes where created_at >= now() - interval '7 days')),
    'ledger', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'at', created_at, 'question', question, 'answer', answer, 'correction', correction, 'source', source, 'status', status) order by created_at desc)
                          from (select * from kb_mistakes order by created_at desc limit greatest(1, least(coalesce(p_limit, 50), 200))) l), '[]'::jsonb),
    'calib', jsonb_build_object(
      'total', (select count(*) from kb_confidence),
      'decided', (select count(*) from kb_confidence where outcome is not null),
      'right', (select count(*) from kb_confidence where outcome = 'right'),
      'avg_conf', (select round(avg(conf)::numeric, 1) from kb_confidence where outcome is not null),
      'brier', (select round(avg(power(conf / 100.0 - case when outcome = 'right' then 1 else 0 end, 2))::numeric, 4) from kb_confidence where outcome is not null),
      'buckets', (select jsonb_agg(jsonb_build_object('lo', lo, 'hi', hi, 'n', n, 'decided', decided, 'right', right_n, 'wrong', wrong_n, 'avg_conf', round(avg_conf::numeric, 1)) order by lo) from c)),
    'misses', coalesce((select jsonb_agg(jsonb_build_object('question', question, 'conf', conf, 'at', created_at) order by conf desc, created_at desc)
                          from (select question, conf, created_at from kb_confidence where outcome = 'wrong' and conf >= 80 order by conf desc, created_at desc limit 10) w), '[]'::jsonb)
  );
$$;
revoke execute on function public.kb_ledger_admin(int) from public, anon, authenticated;
grant execute on function public.kb_ledger_admin(int) to service_role;
