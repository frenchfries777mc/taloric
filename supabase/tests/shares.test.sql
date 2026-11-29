-- 실행: createdb t; psql -d t -f supabase/tests/auth_stub.sql -f supabase/migrations/20261129500000_taloric_chats.sql -f supabase/migrations/20261129600000_taloric_shares.sql -f 이 파일
-- 공유 링크: 가리기 / 내 대화만 / 빼기 / 사본 / 로그인 없이 열기 / 만료 / 한도 / 원본 삭제 / 직접 접근 막힘.
\set ON_ERROR_STOP on
insert into auth.users values ('00000000-0000-0000-0000-00000000000a'), ('00000000-0000-0000-0000-00000000000b');

set role authenticated;
do $$
declare tok text; tok2 text; o jsonb; n integer; r text; i integer;
  m1 jsonb := '[{"role":"user","text":"내 키 sk-ant-api03-abcdefghijklmnopqrstuvwx 로 연결해도 돼? 메일 a.b@example.com 전화 010-1234-5678","ts":1},
                {"role":"bot","text":"키는 붙여 넣지 마세요. password: hunter2hunter2","ts":2,"goalId":"11111111-1111-4111-8111-111111111111","sources":[{"title":"가이드","url":"https://frenchfries777.com/x","license":"CC BY-SA 4.0","kind":"site","extra":"zzz"}]},
                {"role":"user","text":"빼 줘","ts":3},
                {"role":"bot","text":"평범한 답 https://ko.wikipedia.org/wiki/Example 와 2026-11-29 12:00","ts":4}]';
begin
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', false);
  assert public.taloric_chat_put('conv-aaaa-0001', 'chat', null, '첫 대화', 1000, m1) = 'ok', 'put';

  -- 1) 만들기: 가려지고, 빼기가 먹고, 모르는 칸은 버려진다
  tok := public.taloric_share_create('conv-aaaa-0001', 1000, 30, array['user|3']);
  assert length(tok) = 22 and tok ~ '^[A-Za-z0-9_-]{22}$', 'token shape ' || tok;
  select jsonb_build_object('t', title, 'm', messages) into o from public.taloric_shares where token = tok;
  assert jsonb_array_length(o->'m') = 3, 'skip removed one';
  assert (o->'m'->0->>'text') !~ 'sk-ant' and (o->'m'->0->>'text') !~ 'example.com' and (o->'m'->0->>'text') !~ '1234-5678', 'secrets masked: ' || (o->'m'->0->>'text');
  assert (o->'m'->0->>'text') like '%[비밀 값]%' and (o->'m'->0->>'text') like '%[이메일]%' and (o->'m'->0->>'text') like '%[번호]%', 'markers';
  assert (o->'m'->1->>'text') !~ 'hunter2' and (o->'m'->1->>'text') like '%password: [비밀 값]%', 'password masked';
  assert o->'m'->1 ? 'goalId' is false, 'goalId dropped';
  assert not ((o->'m'->1->'sources'->0) ? 'extra'), 'unknown source key dropped';
  assert (o->'m'->2->>'text') like '%https://ko.wikipedia.org/wiki/Example%' and (o->'m'->2->>'text') like '%2026-11-29 12:00%', 'plain text untouched: ' || (o->'m'->2->>'text');
  assert (select expires_at from public.taloric_shares where token = tok) between now() + interval '29 days' and now() + interval '31 days', 'ttl 30';

  -- 1b) 한글에 붙어 있어도 가려진다 / 평범한 숫자는 그대로
  assert public.taloric_chat_put('conv-aaaa-0002', 'chat', null, 'k', 5, replace('[{"role":"user","text":"키는sk-ant-api03-abcdefghijklmnopqrstuvwx입니다 번호는010-1234-5678이고 합계 1234567890123 원, 날짜 2026-11-29, 코드 @CODE@","ts":1}]', '@CODE@', 'abcdefghijklmnopqrstuvwxyz' || '0123456789ABCD')::jsonb) = 'ok', 'put korean';
  perform public.taloric_share_create('conv-aaaa-0002', 5, 7, null);
  assert (select messages->0->>'text' from public.taloric_shares where chat_id = 'conv-aaaa-0002') = '키는[비밀 값]입니다 번호는[번호]이고 합계 1234567890123 원, 날짜 2026-11-29, 코드 [비밀 값]', 'korean adjacent: ' || (select messages->0->>'text' from public.taloric_shares where chat_id = 'conv-aaaa-0002');
  delete from public.taloric_shares where chat_id = 'conv-aaaa-0002';
  -- 2) 내 것만 읽고 지운다. 남의 대화는 못 만든다. 저장이 덜 끝났으면 거절.
  begin perform public.taloric_share_create('conv-aaaa-0001', 999, 30, null); assert false, 'unsynced must fail'; exception when others then assert sqlerrm = 'taloric_share_unsynced', sqlerrm; end;
  begin perform public.taloric_share_create('nope-aaaaaa', 1, 30, null); assert false, 'nochat must fail'; exception when others then assert sqlerrm = 'taloric_share_nochat', sqlerrm; end;
  begin perform public.taloric_share_create('conv-aaaa-0001', 1000, 14, null); assert false, 'bad ttl must fail'; exception when others then assert sqlerrm = 'taloric_share_ttl', sqlerrm; end;

  -- 3) 같은 대화를 다시 공유하면 링크는 그대로, 내용과 만료만 바뀐다
  assert public.taloric_chat_put('conv-aaaa-0001', 'chat', null, '바뀐 제목', 2000, m1 || '[{"role":"user","text":"새 말","ts":5}]') = 'ok', 'put newer';
  tok2 := public.taloric_share_create('conv-aaaa-0001', 2000, null, null);
  assert tok2 = tok, 'same link on refresh';
  assert (select count(*) from public.taloric_shares) = 1, 'one row per chat';
  assert (select expires_at from public.taloric_shares) is null and (select n_msgs from public.taloric_shares) = 5 and (select title from public.taloric_shares) = '바뀐 제목', 'refreshed';
  -- 비워진 대화는 공유 못 함
  assert public.taloric_chat_put('conv-aaaa-0009', 'chat', null, 'x', 10, '[{"role":"user","text":"","ts":1}]') = 'ok', 'empty-text chat';
  begin perform public.taloric_share_create('conv-aaaa-0009', 10, 7, null); assert false, 'empty must fail'; exception when others then assert sqlerrm = 'taloric_share_empty', sqlerrm; end;
end $$;

-- 4) 다른 사람은 내 공유를 목록으로도, 지우기로도 못 본다
do $$
begin
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000b', false);
  assert (select count(*) from public.taloric_shares) = 0, 'b sees none';
  delete from public.taloric_shares;
  begin insert into public.taloric_shares (token, chat_id, messages) values ('aaaaaaaaaaaaaaaaaaaaaa', 'x', '[]'); assert false, 'direct insert blocked'; exception when insufficient_privilege then null; end;
  begin perform public.taloric_share_create('conv-aaaa-0001', 2000, 7, null); assert false, 'not b chat'; exception when others then assert sqlerrm = 'taloric_share_nochat', sqlerrm; end;
end $$;
reset role;
select count(*) = 1 as still_there from public.taloric_shares \gset
\if :still_there \else \echo 'FAIL: b deleted a share' \quit \endif

-- 5) 로그인 없이 열기
select token as tok from public.taloric_shares \gset
set role anon;
select public.taloric_share_open(:'tok') is not null as opened \gset
select public.taloric_share_open('zzzzzzzzzzzzzzzzzzzzzz') is null as wrong_null, public.taloric_share_open('짧음') is null as bad_null, public.taloric_share_open(null) is null as null_null \gset
\if :opened \else \echo 'FAIL: open by token' \quit \endif
\if :wrong_null \else \echo 'FAIL: wrong token must be null' \quit \endif
\if :bad_null \else \echo 'FAIL: bad shape must be null' \quit \endif
\if :null_null \else \echo 'FAIL: null token must be null' \quit \endif
select (public.taloric_share_open(:'tok')->'messages'->0->>'text') like '%[비밀 값]%' as opened_masked \gset
\if :opened_masked \else \echo 'FAIL: opened text must be masked' \quit \endif
do $$ begin perform public.taloric_share_create('conv-aaaa-0001', 2000, 7, null); assert false, 'anon create'; exception when others then assert sqlerrm like '%permission denied%' or sqlerrm = 'taloric_login', sqlerrm; end $$;
do $$ begin perform count(*) from public.taloric_shares; assert false, 'anon table read'; exception when insufficient_privilege then null; end $$;
do $$ begin perform public.taloric_share_redact('x'); assert false, 'anon redact'; exception when insufficient_privilege then null; end $$;
reset role;

-- 6) 만료는 없는 것과 같다
update public.taloric_shares set expires_at = now() - interval '1 minute';
set role anon;
select public.taloric_share_open(:'tok') is null as expired_null \gset
reset role;
\if :expired_null \else \echo 'FAIL: expired must be null' \quit \endif

-- 7) 한도: 한 시간에 10개
update public.taloric_shares set expires_at = null;
set role authenticated;
do $$
declare i integer;
begin
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', false);
  for i in 2..10 loop
    perform public.taloric_chat_put('conv-limit-' || lpad(i::text, 3, '0'), 'chat', null, 't', 10, '[{"role":"user","text":"hi","ts":1}]');
    perform public.taloric_share_create('conv-limit-' || lpad(i::text, 3, '0'), 10, 7, null);
  end loop;
  assert (select count(*) from public.taloric_shares) = 10, 'ten shares';
  perform public.taloric_chat_put('conv-limit-011', 'chat', null, 't', 10, '[{"role":"user","text":"hi","ts":1}]');
  begin perform public.taloric_share_create('conv-limit-011', 10, 7, null); assert false, 'rate must fail'; exception when others then assert sqlerrm = 'taloric_share_rate', sqlerrm; end;
  -- 이미 있는 것을 다시 공유하는 건 한도에 걸리지 않는다
  perform public.taloric_share_create('conv-limit-002', 10, 30, null);
end $$;

-- 8) 원본 대화를 지우면 공유도 끝난다
do $$
begin
  assert (select count(*) from public.taloric_shares where chat_id = 'conv-limit-002') = 1, 'exists';
  delete from public.taloric_chats where id = 'conv-limit-002';
  assert (select count(*) from public.taloric_shares where chat_id = 'conv-limit-002') = 0, 'share follows chat delete';
  delete from public.taloric_shares where chat_id = 'conv-limit-003';   -- 내가 직접 중지
  assert (select count(*) from public.taloric_shares where chat_id = 'conv-limit-003') = 0, 'stop works';
end $$;
reset role;

-- 9) 계정이 지워지면 공유도 같이 지워진다
delete from auth.users where id = '00000000-0000-0000-0000-00000000000a';
select count(*) = 0 as all_gone from public.taloric_shares \gset
\if :all_gone \else \echo 'FAIL: cascade' \quit \endif
\echo shares.test.sql OK
