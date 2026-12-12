-- Taloric 같이 쓰기 방(대화 공유 2단계). 공유 링크(taloric_shares)에 mode 'room' 을 더한다.
-- 링크를 아는 로그인한 사람이 한 방에서 같이 글을 쓰고 AI 답을 같이 본다. 방은 만든 시점의 대화 사본에서 시작해 따로 자라며, 원래 대화와는 이어지지 않는다.
-- 여러 번 실행해도 안전하다(기존 데이터를 지우는 문장 없음). 모든 이름 앞에 taloric_ 을 붙이고 다른 표는 건드리지 않는다.
-- 18_sql_shares(20261129600000_taloric_shares.sql) 가 먼저 적용되어 있어야 한다.
--
-- 안전장치:
--  - 새 표는 직접 읽고 쓰기를 모두 막고, 아래 함수로만 다룬다(로그인 확인, 방 확인, 한도 확인은 모두 서버 함수 안에서).
--  - 방에 들어오는 모든 글은 저장 전에 서버가 다시 한 번 비밀처럼 생긴 값을 가린다(taloric_share_redact).
--  - 이름표는 방 안의 번호뿐이다(1 = 방장, 그 밖은 손님 N). 이메일·계정 이름은 어디에도 나가지 않는다.
--  - 한 방 5명(방장 포함), 글 300개, 256KB. 한 사람이 3초에 한 번만 보낸다. AI 는 한 번에 한 사람 질문에만 답한다(자리 잡기 120초, 끊기면 저절로 풀린다).
--  - AI 답 비용은 질문한 사람의 몫이다(브라우저가 그 사람의 로그인으로 AI 를 부른다). 방을 만든 사람에게 청구되지 않는다.
--  - 방 중지 = 공유 줄 삭제 → 글·참가자가 함께 끝난다(참조 연쇄). 내보낸 사람은 같은 링크로 다시 못 들어온다.

alter table public.taloric_shares drop constraint if exists taloric_shares_mode_check;
alter table public.taloric_shares add constraint taloric_shares_mode_check check (mode in ('view', 'room'));
alter table public.taloric_shares add column if not exists busy_member smallint;
alter table public.taloric_shares add column if not exists busy_until timestamptz;

create table if not exists public.taloric_share_members (
  token     text not null references public.taloric_shares (token) on delete cascade,
  user_id   uuid not null references auth.users (id) on delete cascade,
  idx       smallint not null check (idx between 1 and 99),
  kicked    boolean not null default false,
  joined_at timestamptz not null default now(),
  primary key (token, user_id),
  unique (token, idx)
);
create table if not exists public.taloric_share_msgs (
  id         bigint generated always as identity primary key,
  token      text not null references public.taloric_shares (token) on delete cascade,
  member     smallint not null,
  role       text not null check (role in ('user', 'bot')),
  text       text not null check (char_length(text) between 1 and 4000),
  sources    jsonb,
  created_at timestamptz not null default now()
);
create index if not exists taloric_share_msgs_token_id on public.taloric_share_msgs (token, id);
create index if not exists taloric_share_members_user on public.taloric_share_members (user_id);

alter table public.taloric_share_members enable row level security;
alter table public.taloric_share_msgs enable row level security;
revoke all on public.taloric_share_members from public, anon, authenticated;
revoke all on public.taloric_share_msgs from public, anon, authenticated;

-- 공유 만들기(mode 를 고르는 새 모양). 같은 대화를 다시 공유하면 링크는 그대로이고 보기 방식의 내용과 만료만 바뀐다.
-- 이미 같이 쓰기 방이면 만료만 바꾼다(방 안의 글은 그대로). 보기만으로 되돌리려면 먼저 공유를 중지해야 한다.
create or replace function public.taloric_share_create(p_chat text, p_updated bigint, p_ttl_days integer, p_skip text[], p_mode text)
returns text
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  uid uuid := auth.uid();
  c public.taloric_chats%rowtype;
  msgs jsonb;
  have boolean;
  cur text;
  tok text;
begin
  if uid is null then raise exception 'taloric_login' using errcode = 'P0001'; end if;
  if p_mode is null or p_mode not in ('view', 'room') then raise exception 'taloric_share_mode' using errcode = 'P0001'; end if;
  if p_ttl_days is not null and p_ttl_days not in (7, 30) then raise exception 'taloric_share_ttl' using errcode = 'P0001'; end if;
  perform pg_advisory_xact_lock(hashtextextended('taloric_share:' || uid::text, 0));

  select s.mode into cur from public.taloric_shares s where s.user_id = uid and s.chat_id = p_chat;
  if cur = 'room' then
    if p_mode <> 'room' then raise exception 'taloric_share_roomlive' using errcode = 'P0001'; end if;
    update public.taloric_shares s
       set expires_at = case when p_ttl_days is null then null else now() + make_interval(days => p_ttl_days) end, updated_at = now()
     where s.user_id = uid and s.chat_id = p_chat
    returning s.token into tok;
    return tok;
  end if;

  select * into c from public.taloric_chats where user_id = uid and id = p_chat;
  if not found then raise exception 'taloric_share_nochat' using errcode = 'P0001'; end if;
  if c.updated_ms is distinct from p_updated then raise exception 'taloric_share_unsynced' using errcode = 'P0001'; end if;

  update public.taloric_shares set messages = '[]'::jsonb, n_msgs = 0, bytes = 0 where expires_at is not null and expires_at < now() - interval '1 day' and n_msgs > 0 and mode = 'view';   -- 만료된 것은 내용을 비워 자리를 돌려받는다(줄은 남는다. 지우는 문장을 쓰지 않으려고)
  have := cur is not null;
  if not have then
    if (select count(*) from public.taloric_shares where user_id = uid and (expires_at is null or expires_at > now())) >= 20 then raise exception 'taloric_share_max' using errcode = 'P0001'; end if;
    if (select count(*) from public.taloric_shares where user_id = uid and created_at > now() - interval '1 hour') >= 10 then raise exception 'taloric_share_rate' using errcode = 'P0001'; end if;
    if pg_total_relation_size('public.taloric_shares') > 20 * 1024 * 1024 then raise exception 'taloric_share_space' using errcode = 'P0001'; end if;
  end if;

  select coalesce(jsonb_agg(x.m order by x.ord), '[]'::jsonb) into msgs from (
    select t.ord,
      jsonb_strip_nulls(jsonb_build_object(
        'role', case when t.e->>'role' = 'bot' then 'bot' else 'user' end,
        'text', left(public.taloric_share_redact(t.e->>'text'), 4000),
        'ts', case when t.e->>'ts' ~ '^[0-9]{1,15}$' then (t.e->>'ts')::bigint else 0 end,
        'sources', case when jsonb_typeof(t.e->'sources') = 'array' then (
          select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('title', left(s->>'title', 120), 'url', left(s->>'url', 300), 'license', left(s->>'license', 40), 'kind', left(s->>'kind', 8))))
          from (select s from jsonb_array_elements(t.e->'sources') s where jsonb_typeof(s) = 'object' limit 5) q) end
      )) as m
    from jsonb_array_elements(c.messages) with ordinality as t(e, ord)
    where jsonb_typeof(t.e) = 'object'
      and not ((case when t.e->>'role' = 'bot' then 'bot' else 'user' end) || '|' || coalesce(t.e->>'ts', '0') = any (coalesce(p_skip, '{}'::text[])))
      and coalesce(t.e->>'text', '') <> ''
  ) x;
  if jsonb_array_length(msgs) = 0 then raise exception 'taloric_share_empty' using errcode = 'P0001'; end if;
  if octet_length(msgs::text) > 262144 then raise exception 'taloric_share_size' using errcode = 'P0001'; end if;

  tok := translate(rtrim(encode(uuid_send(gen_random_uuid()), 'base64'), '='), '+/', '-_');
  insert into public.taloric_shares as s (token, user_id, chat_id, mode, title, messages, n_msgs, bytes, expires_at)
  values (tok, uid, p_chat, p_mode, left(public.taloric_share_redact(c.title), 120), msgs, jsonb_array_length(msgs), octet_length(msgs::text),
          case when p_ttl_days is null then null else now() + make_interval(days => p_ttl_days) end)
  on conflict (user_id, chat_id) do update
    set mode = excluded.mode, title = excluded.title, messages = excluded.messages, n_msgs = excluded.n_msgs, bytes = excluded.bytes,
        updated_at = now(), expires_at = excluded.expires_at
  returning s.token into tok;
  return tok;
end $$;
revoke execute on function public.taloric_share_create(text, bigint, integer, text[], text) from public, anon;
grant execute on function public.taloric_share_create(text, bigint, integer, text[], text) to authenticated;

-- 예전 모양(보기만)은 새 함수로 넘긴다. 아직 옛 화면을 쓰는 브라우저도 그대로 동작한다.
create or replace function public.taloric_share_create(p_chat text, p_updated bigint, p_ttl_days integer, p_skip text[])
returns text
language sql security definer set search_path = public, pg_temp
as $$ select public.taloric_share_create(p_chat, p_updated, p_ttl_days, p_skip, 'view') $$;
revoke execute on function public.taloric_share_create(text, bigint, integer, text[]) from public, anon;
grant execute on function public.taloric_share_create(text, bigint, integer, text[]) to authenticated;

-- 링크 열기: 이제 mode 도 같이 알려 준다(같이 쓰기 방이면 화면이 방으로 바뀐다).
create or replace function public.taloric_share_open(p_token text)
returns jsonb
language sql stable security definer set search_path = public, pg_temp
as $$
  select jsonb_build_object('title', s.title, 'messages', s.messages, 'updated_at', s.updated_at, 'expires_at', s.expires_at, 'mode', s.mode)
  from public.taloric_shares s
  where p_token ~ '^[A-Za-z0-9_-]{22}$' and s.token = p_token and (s.expires_at is null or s.expires_at > now())
$$;
revoke execute on function public.taloric_share_open(text) from public;
grant execute on function public.taloric_share_open(text) to anon, authenticated;

-- 방 들어가기(로그인 필요). 방장은 1번, 그 밖은 2번부터. 방장 말고 최대 4명. 내보낸 사람은 못 들어온다.
create or replace function public.taloric_room_join(p_token text)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  uid uuid := auth.uid();
  s public.taloric_shares%rowtype;
  m public.taloric_share_members%rowtype;
  nxt smallint;
begin
  if uid is null then raise exception 'taloric_login' using errcode = 'P0001'; end if;
  select * into s from public.taloric_shares where p_token ~ '^[A-Za-z0-9_-]{22}$' and token = p_token and mode = 'room' and (expires_at is null or expires_at > now());
  if not found then raise exception 'taloric_room_gone' using errcode = 'P0001'; end if;
  perform pg_advisory_xact_lock(hashtextextended('taloric_room:' || p_token, 0));
  select * into m from public.taloric_share_members where token = p_token and user_id = uid;
  if found then
    if m.kicked then raise exception 'taloric_room_kicked' using errcode = 'P0001'; end if;
    return jsonb_build_object('me', m.idx);
  end if;
  if uid = s.user_id then
    nxt := 1;
  else
    if (select count(*) from public.taloric_share_members where token = p_token and not kicked and idx > 1) >= 4 then raise exception 'taloric_room_full' using errcode = 'P0001'; end if;
    select coalesce(max(idx), 1) + 1 into nxt from public.taloric_share_members where token = p_token;
    if nxt > 99 then raise exception 'taloric_room_full' using errcode = 'P0001'; end if;
  end if;
  insert into public.taloric_share_members (token, user_id, idx) values (p_token, uid, nxt);
  return jsonb_build_object('me', nxt);
end $$;
revoke execute on function public.taloric_room_join(text) from public, anon;
grant execute on function public.taloric_room_join(text) to authenticated;

-- 방 새로 보기(로그인 없이도 가능, 읽기만). p_after 보다 새 글만 최대 100개. 방이 없거나 끝났으면 null.
-- me: 내 번호(로그인했고 들어와 있을 때), kicked: 내보내진 사람인지, members: 지금 있는 번호들, busy: AI 가 누구 질문에 답하는 중인지.
create or replace function public.taloric_room_poll(p_token text, p_after bigint)
returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp
as $$
declare
  uid uuid := auth.uid();
  s public.taloric_shares%rowtype;
  m public.taloric_share_members%rowtype;
begin
  select * into s from public.taloric_shares where p_token ~ '^[A-Za-z0-9_-]{22}$' and token = p_token and mode = 'room' and (expires_at is null or expires_at > now());
  if not found then return null; end if;
  if uid is not null then select * into m from public.taloric_share_members where token = p_token and user_id = uid; end if;
  return jsonb_build_object(
    'me', case when m.user_id is not null and not m.kicked then m.idx end,
    'kicked', coalesce(m.kicked, false),
    'owner', uid is not null and uid = s.user_id,
    'members', coalesce((select jsonb_agg(x.idx order by x.idx) from public.taloric_share_members x where x.token = p_token and not x.kicked), '[]'::jsonb),
    'busy', case when s.busy_until is not null and s.busy_until > now() then s.busy_member end,
    'msgs', coalesce((select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id', q.id, 'member', q.member, 'role', q.role, 'text', q.text, 'sources', q.sources,
                 'ts', (extract(epoch from q.created_at) * 1000)::bigint)) order by q.id)
               from (select * from public.taloric_share_msgs g where g.token = p_token and g.id > coalesce(p_after, 0) order by g.id limit 100) q), '[]'::jsonb)
  );
end $$;
revoke execute on function public.taloric_room_poll(text, bigint) from public;
grant execute on function public.taloric_room_poll(text, bigint) to anon, authenticated;

-- 말 보내기(로그인, 방에 들어와 있어야 함). 글을 가려서 저장하고, AI 자리가 비어 있으면 이 사람이 AI 자리를 잡는다(ai = true).
-- ai = false 면 다른 사람 질문에 AI 가 답하는 중이라 글만 남은 것이다.
create or replace function public.taloric_room_say(p_token text, p_text text)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  uid uuid := auth.uid();
  s public.taloric_shares%rowtype;
  m public.taloric_share_members%rowtype;
  t text;
  nid bigint;
  free boolean;
begin
  if uid is null then raise exception 'taloric_login' using errcode = 'P0001'; end if;
  select * into s from public.taloric_shares where p_token ~ '^[A-Za-z0-9_-]{22}$' and token = p_token and mode = 'room' and (expires_at is null or expires_at > now());
  if not found then raise exception 'taloric_room_gone' using errcode = 'P0001'; end if;
  perform pg_advisory_xact_lock(hashtextextended('taloric_room:' || p_token, 0));
  select * into m from public.taloric_share_members where token = p_token and user_id = uid;
  if not found then raise exception 'taloric_room_join' using errcode = 'P0001'; end if;
  if m.kicked then raise exception 'taloric_room_kicked' using errcode = 'P0001'; end if;
  t := left(btrim(public.taloric_share_redact(p_text)), 4000);
  if t = '' then raise exception 'taloric_room_empty' using errcode = 'P0001'; end if;
  if exists (select 1 from public.taloric_share_msgs where token = p_token and member = m.idx and role = 'user' and created_at > now() - interval '3 seconds') then raise exception 'taloric_room_rate' using errcode = 'P0001'; end if;
  if (select count(*) from public.taloric_share_msgs where token = p_token) >= 300 then raise exception 'taloric_room_msgs' using errcode = 'P0001'; end if;
  if (select coalesce(sum(octet_length(text)), 0) from public.taloric_share_msgs where token = p_token) + octet_length(t) > 262144 then raise exception 'taloric_room_size' using errcode = 'P0001'; end if;
  if pg_total_relation_size('public.taloric_share_msgs') > 20 * 1024 * 1024 then raise exception 'taloric_share_space' using errcode = 'P0001'; end if;
  insert into public.taloric_share_msgs (token, member, role, text) values (p_token, m.idx, 'user', t) returning id into nid;
  free := s.busy_until is null or s.busy_until <= now();
  if free then update public.taloric_shares set busy_member = m.idx, busy_until = now() + interval '120 seconds' where token = p_token; end if;
  return jsonb_build_object('id', nid, 'ai', free, 'text', t, 'me', m.idx);
end $$;
revoke execute on function public.taloric_room_say(text, text) from public, anon;
grant execute on function public.taloric_room_say(text, text) to authenticated;

-- AI 답 올리기(자리를 잡은 사람만). p_ok = false 거나 글이 비면 자리만 푼다. 답은 질문한 사람 번호로 저장된다.
create or replace function public.taloric_room_answer(p_token text, p_text text, p_sources jsonb, p_ok boolean)
returns bigint
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  uid uuid := auth.uid();
  s public.taloric_shares%rowtype;
  m public.taloric_share_members%rowtype;
  t text;
  nid bigint := null;
  src jsonb := null;
begin
  if uid is null then raise exception 'taloric_login' using errcode = 'P0001'; end if;
  select * into s from public.taloric_shares where p_token ~ '^[A-Za-z0-9_-]{22}$' and token = p_token and mode = 'room';
  if not found then raise exception 'taloric_room_gone' using errcode = 'P0001'; end if;
  perform pg_advisory_xact_lock(hashtextextended('taloric_room:' || p_token, 0));
  select * into m from public.taloric_share_members where token = p_token and user_id = uid and not kicked;
  if not found then raise exception 'taloric_room_join' using errcode = 'P0001'; end if;
  if s.busy_member is distinct from m.idx then raise exception 'taloric_room_nolock' using errcode = 'P0001'; end if;
  t := left(btrim(public.taloric_share_redact(p_text)), 4000);
  if coalesce(p_ok, false) and t <> '' then
    if jsonb_typeof(p_sources) = 'array' then
      select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('title', left(x->>'title', 120), 'url', left(x->>'url', 300), 'license', left(x->>'license', 40), 'kind', left(x->>'kind', 8))))
        into src from (select x from jsonb_array_elements(p_sources) x where jsonb_typeof(x) = 'object' limit 5) q;
    end if;
    insert into public.taloric_share_msgs (token, member, role, text, sources) values (p_token, m.idx, 'bot', t, src) returning id into nid;
  end if;
  update public.taloric_shares set busy_member = null, busy_until = null where token = p_token;
  return nid;
end $$;
revoke execute on function public.taloric_room_answer(text, text, jsonb, boolean) from public, anon;
grant execute on function public.taloric_room_answer(text, text, jsonb, boolean) to authenticated;

-- 내보내기(방장만). 그 사람은 같은 링크로 다시 못 들어온다.
create or replace function public.taloric_room_kick(p_token text, p_member smallint)
returns boolean
language plpgsql security definer set search_path = public, pg_temp
as $$
declare uid uuid := auth.uid(); n integer;
begin
  if uid is null then raise exception 'taloric_login' using errcode = 'P0001'; end if;
  if p_member is null or p_member <= 1 then return false; end if;
  perform pg_advisory_xact_lock(hashtextextended('taloric_room:' || p_token, 0));
  if not exists (select 1 from public.taloric_shares where token = p_token and user_id = uid and mode = 'room') then raise exception 'taloric_room_gone' using errcode = 'P0001'; end if;
  update public.taloric_share_members set kicked = true where token = p_token and idx = p_member and not kicked;
  get diagnostics n = row_count;
  update public.taloric_shares set busy_member = null, busy_until = null where token = p_token and busy_member = p_member;
  return n > 0;
end $$;
revoke execute on function public.taloric_room_kick(text, smallint) from public, anon;
grant execute on function public.taloric_room_kick(text, smallint) to authenticated;
