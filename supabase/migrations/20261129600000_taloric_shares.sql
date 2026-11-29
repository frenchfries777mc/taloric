-- Taloric 대화 공유 링크(1단계: 보기만). 로그인한 사람이 계정에 저장된 대화(taloric_chats) 하나를 링크로 내보내고,
-- 링크를 아는 누구나(로그인 없이도) 읽을 수 있다. 읽은 사람은 자기 브라우저 안에 복사해서 이어 쓴다(서버에는 아무것도 안 쌓인다).
-- 여러 번 실행해도 안전하다(기존 데이터를 지우는 문장 없음). 모든 이름 앞에 taloric_ 을 붙이고 다른 표는 건드리지 않는다.
--
-- 안전장치:
--  - 공유 글은 브라우저가 보낸 글이 아니라 서버의 taloric_chats 내 행에서 직접 읽는다(남의 대화나 위조된 글을 공유할 수 없다).
--  - 읽은 글은 서버가 다시 한 번 비밀처럼 생긴 값(키·토큰·이메일·전화번호 등)을 가려서 사본으로 저장한다. 사진·파일·카드·근거·평가·기억은 원래 저장되지 않아서 공유에도 없다.
--  - 사본이라서 나중에 원본을 고쳐도 남이 보는 글은 안 바뀐다. 최신으로 바꾸려면 같은 대화를 다시 공유한다(링크는 그대로).
--  - 링크 = 추측할 수 없는 무작위 토큰. 표는 본인만 읽고 지운다. 읽는 길은 토큰을 정확히 아는 함수 하나뿐이다(목록 조회 없음).
--  - 원본 대화를 지우면 그 공유도 같이 끝난다. 만료된 공유는 읽히지 않고, 새로 만들 때 청소된다.
-- 한도: 한 사람 공유 20개(대화 하나에 링크 하나), 한 시간에 새 링크 10개, 공유 하나 256KB, 표 전체 20MB(무료 DB 용량 보호).

create table if not exists public.taloric_shares (
  token      text primary key check (token ~ '^[A-Za-z0-9_-]{22}$'),
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  chat_id    text not null,
  mode       text not null default 'view' check (mode = 'view'),
  title      text not null default '' check (char_length(title) <= 120),
  messages   jsonb not null check (jsonb_typeof(messages) = 'array'),
  n_msgs     integer not null default 0,
  bytes      integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  expires_at timestamptz,
  unique (user_id, chat_id)
);
create index if not exists taloric_shares_expires on public.taloric_shares (expires_at) where expires_at is not null;
create index if not exists taloric_shares_user_created on public.taloric_shares (user_id, created_at desc);

alter table public.taloric_shares enable row level security;
revoke all on public.taloric_shares from public, anon, authenticated;
grant select, delete on public.taloric_shares to authenticated;
drop policy if exists taloric_shares_select on public.taloric_shares;
create policy taloric_shares_select on public.taloric_shares for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists taloric_shares_delete on public.taloric_shares;
create policy taloric_shares_delete on public.taloric_shares for delete to authenticated using (user_id = (select auth.uid()));

-- 비밀처럼 생긴 값 가리기(js/share.js 의 redact 와 같은 규칙. 바꾸려면 둘을 같이 고친다)
create or replace function public.taloric_share_redact(p text)
returns text
language plpgsql immutable set search_path = public, pg_temp
as $$
declare t text := coalesce(p, '');
begin
  t := regexp_replace(t, '-----BEGIN [A-Z ]*PRIVATE KEY-----[^-]*(-----END [A-Z ]*PRIVATE KEY-----)?', '[비밀 값]', 'g');
  t := regexp_replace(t, '(sk|pk|ghp|gho|ghs|ghu|github_pat|xox[a-z]|AKIA|AIza)[-_A-Za-z0-9]{16,}', '[비밀 값]', 'g');
  t := regexp_replace(t, 'eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}', '[비밀 값]', 'g');
  t := regexp_replace(t, 'bearer\s+[A-Za-z0-9._~+/=-]{16,}', 'Bearer [비밀 값]', 'gi');
  t := regexp_replace(t, '(password|passwd|pwd|secret|token|api[_ -]?key|비밀번호|패스워드|암호)(\s*[:=]\s*)\S+', '\1\2[비밀 값]', 'gi');
  t := regexp_replace(t, '(^|[^A-Za-z0-9+/_-])(?=[A-Za-z_-]*[0-9])(?=[0-9_-]*[A-Za-z])[A-Za-z0-9+/_-]{32,}', '\1[비밀 값]', 'g');
  t := regexp_replace(t, '[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}', '[이메일]', 'g');
  t := regexp_replace(t, '(^|[^0-9])\d{6}[- ]?[1-4]\d{6}(?![0-9])', '\1[번호]', 'g');
  t := regexp_replace(t, '(^|[^0-9])\d{4}[ -]\d{4}[ -]\d{4}[ -]\d{3,4}(?![0-9])', '\1[번호]', 'g');
  t := regexp_replace(t, '\+\d{1,3}[- ]?\d{1,4}[- ]?\d{3,4}[- ]?\d{4}(?![0-9])', '[번호]', 'g');
  t := regexp_replace(t, '(^|[^0-9])0\d{1,2}[- .]?\d{3,4}[- .]?\d{4}(?![0-9])', '\1[번호]', 'g');
  return t;
end $$;
revoke execute on function public.taloric_share_redact(text) from public, anon, authenticated;

-- 공유 만들기(또는 같은 대화를 다시 공유해 최신으로 바꾸기). 돌려주는 값은 링크 토큰.
-- p_updated: 브라우저가 아는 대화의 마지막 수정 시각. 서버 것과 다르면 아직 저장이 덜 끝난 것이라 거절한다.
-- p_ttl_days: 7, 30, 또는 null(계속). p_skip: 빼고 싶은 메시지('역할|시각' 목록).
create or replace function public.taloric_share_create(p_chat text, p_updated bigint, p_ttl_days integer, p_skip text[])
returns text
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  uid uuid := auth.uid();
  c public.taloric_chats%rowtype;
  msgs jsonb;
  have boolean;
  tok text;
begin
  if uid is null then raise exception 'taloric_login' using errcode = 'P0001'; end if;
  if p_ttl_days is not null and p_ttl_days not in (7, 30) then raise exception 'taloric_share_ttl' using errcode = 'P0001'; end if;
  perform pg_advisory_xact_lock(hashtextextended('taloric_share:' || uid::text, 0));

  select * into c from public.taloric_chats where user_id = uid and id = p_chat;
  if not found then raise exception 'taloric_share_nochat' using errcode = 'P0001'; end if;
  if c.updated_ms is distinct from p_updated then raise exception 'taloric_share_unsynced' using errcode = 'P0001'; end if;

  delete from public.taloric_shares where expires_at is not null and expires_at < now() - interval '1 day';   -- 만료된 것 청소
  have := exists (select 1 from public.taloric_shares where user_id = uid and chat_id = p_chat);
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
  insert into public.taloric_shares as s (token, user_id, chat_id, title, messages, n_msgs, bytes, expires_at)
  values (tok, uid, p_chat, left(public.taloric_share_redact(c.title), 120), msgs, jsonb_array_length(msgs), octet_length(msgs::text),
          case when p_ttl_days is null then null else now() + make_interval(days => p_ttl_days) end)
  on conflict (user_id, chat_id) do update
    set title = excluded.title, messages = excluded.messages, n_msgs = excluded.n_msgs, bytes = excluded.bytes,
        updated_at = now(), expires_at = excluded.expires_at
  returning s.token into tok;
  return tok;
end $$;
revoke execute on function public.taloric_share_create(text, bigint, integer, text[]) from public, anon;
grant execute on function public.taloric_share_create(text, bigint, integer, text[]) to authenticated;

-- 링크 열기: 토큰을 정확히 알아야 하고, 없거나 만료되었거나 모양이 틀리면 모두 똑같이 null(있는지 없는지 알려 주지 않는다). 로그인 없이도 부를 수 있다.
create or replace function public.taloric_share_open(p_token text)
returns jsonb
language sql stable security definer set search_path = public, pg_temp
as $$
  select jsonb_build_object('title', s.title, 'messages', s.messages, 'updated_at', s.updated_at, 'expires_at', s.expires_at)
  from public.taloric_shares s
  where p_token ~ '^[A-Za-z0-9_-]{22}$' and s.token = p_token and (s.expires_at is null or s.expires_at > now())
$$;
revoke execute on function public.taloric_share_open(text) from public;
grant execute on function public.taloric_share_open(text) to anon, authenticated;

-- 원본 대화가 지워지면(내가 지웠거나 한도로 정리되었거나) 그 공유도 같이 끝난다.
create or replace function public.taloric_share_follow_chat()
returns trigger
language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  delete from public.taloric_shares where user_id = old.user_id and chat_id = old.id;
  return old;
end $$;
revoke execute on function public.taloric_share_follow_chat() from public, anon, authenticated;
drop trigger if exists taloric_chats_share_follow on public.taloric_chats;
create trigger taloric_chats_share_follow after delete on public.taloric_chats
  for each row execute function public.taloric_share_follow_chat();
