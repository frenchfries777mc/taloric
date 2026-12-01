-- 실행: createdb t; psql -d t -f supabase/tests/auth_stub.sql -f supabase/migrations/20261129500000_taloric_chats.sql -f supabase/migrations/20261129600000_taloric_shares.sql -f supabase/migrations/20261201100000_taloric_rooms.sql -f 이 파일
-- 같이 쓰기 방: 만들기 / 들어가기 / 5명 한도 / 말 보내기와 가리기 / AI 자리 / 내보내기 / 읽기만 / 중지 / 직접 접근 막힘 / 다시 실행.
\set ON_ERROR_STOP on
insert into auth.users values ('00000000-0000-0000-0000-00000000000a'), ('00000000-0000-0000-0000-00000000000b'), ('00000000-0000-0000-0000-00000000000c'),
  ('00000000-0000-0000-0000-00000000000d'), ('00000000-0000-0000-0000-00000000000e'), ('00000000-0000-0000-0000-00000000000f');

-- 마이그레이션은 다시 실행해도 같아야 한다
\i supabase/migrations/20261201100000_taloric_rooms.sql

set role authenticated;
do $$
declare tok text; o jsonb; r jsonb; r2 jsonb; i integer; nid bigint;
  m1 jsonb := '[{"role":"user","text":"안녕","ts":1},{"role":"bot","text":"반가워요","ts":2}]';
begin
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', false);
  assert public.taloric_chat_put('room-aaaa-0001', 'chat', null, '방 시험', 1000, m1) = 'ok', 'put';

  -- 1) 보기만은 예전 그대로(네 인자 함수도 동작) / 모드 검사
  tok := public.taloric_share_create('room-aaaa-0001', 1000, 30, null);
  assert (select mode from public.taloric_shares where token = tok) = 'view', 'old signature stays view';
  begin perform public.taloric_share_create('room-aaaa-0001', 1000, 30, null, 'edit'); assert false, 'bad mode'; exception when others then assert sqlerrm = 'taloric_share_mode', sqlerrm; end;
  begin perform public.taloric_room_join(tok); assert false, 'view link is not a room'; exception when others then assert sqlerrm = 'taloric_room_gone', sqlerrm; end;
  assert public.taloric_room_poll(tok, 0) is null, 'poll on a view link is null';

  -- 2) 같은 링크를 같이 쓰기로 바꾼다(링크 그대로)
  assert public.taloric_share_create('room-aaaa-0001', 1000, 30, null, 'room') = tok, 'same link when switching to room';
  assert (select mode from public.taloric_shares where token = tok) = 'room', 'now room';
  assert public.taloric_share_open(tok)->>'mode' = 'room', 'open tells the mode';
  -- 방이 된 뒤에는 보기만으로 못 되돌린다(먼저 중지)
  begin perform public.taloric_share_create('room-aaaa-0001', 1000, 30, null, 'view'); assert false, 'roomlive'; exception when others then assert sqlerrm = 'taloric_share_roomlive', sqlerrm; end;
  -- 방 새로고침은 만료만 바꾼다
  assert public.taloric_share_create('room-aaaa-0001', 12345, null, null, 'room') = tok, 'room refresh keeps link even if chat changed';
  assert (select expires_at from public.taloric_shares where token = tok) is null, 'ttl updated';

  -- 3) 방장 들어가기 = 1번. 두 번 불러도 같다
  r := public.taloric_room_join(tok);
  assert (r->>'me')::int = 1 and (public.taloric_room_join(tok)->>'me')::int = 1, 'owner is 1';

  -- 4) 손님: 로그인 필요, 2~5번, 방장 말고 4명까지
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000b', false);
  assert (public.taloric_room_join(tok)->>'me')::int = 2, 'guest b is 2';
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000c', false);
  assert (public.taloric_room_join(tok)->>'me')::int = 3, 'guest c is 3';
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000d', false);
  assert (public.taloric_room_join(tok)->>'me')::int = 4, 'guest d is 4';
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000e', false);
  assert (public.taloric_room_join(tok)->>'me')::int = 5, 'guest e is 5';
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000f', false);
  begin perform public.taloric_room_join(tok); assert false, 'room is full'; exception when others then assert sqlerrm = 'taloric_room_full', sqlerrm; end;
  begin perform public.taloric_room_say(tok, '들어가도 되나요'); assert false, 'say before join'; exception when others then assert sqlerrm = 'taloric_room_join', sqlerrm; end;
  -- 로그인 안 한 사람은 들어가지도 말하지도 못한다
  perform set_config('request.jwt.claim.sub', '', false);
  begin perform public.taloric_room_join(tok); assert false, 'anon join'; exception when others then assert sqlerrm = 'taloric_login', sqlerrm; end;
  begin perform public.taloric_room_say(tok, 'x'); assert false, 'anon say'; exception when others then assert sqlerrm = 'taloric_login', sqlerrm; end;

  -- 5) 말하기: 가려지고, 빈 글·너무 잦은 글은 거절, 첫 사람이 AI 자리를 잡는다
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000b', false);
  r := public.taloric_room_say(tok, '메일은 a.b@example.com 이고 키는 sk-ant-api03-abcdefghijklmnopqrstuvwx 예요');
  assert (r->>'ai')::boolean and (r->>'text') not like '%example.com%' and (r->>'text') not like '%sk-ant%' and (r->>'text') like '%[이메일]%' and (r->>'text') like '%[비밀 값]%', 'masked + lock taken: ' || (r->>'text');
  assert (r->>'me')::int = 2, 'speaker is 2';
  begin perform public.taloric_room_say(tok, '또'); assert false, 'rate'; exception when others then assert sqlerrm = 'taloric_room_rate', sqlerrm; end;
  begin perform public.taloric_room_say(tok, '   '); assert false, 'empty'; exception when others then assert sqlerrm in ('taloric_room_empty', 'taloric_room_rate'), sqlerrm; end;
  -- 다른 사람은 글만 남고 AI 자리는 못 잡는다
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000c', false);
  r2 := public.taloric_room_say(tok, '저도 있어요');
  assert not (r2->>'ai')::boolean, 'second speaker does not get the AI while busy';
  -- 자리를 안 잡은 사람은 AI 답을 올릴 수 없다
  begin perform public.taloric_room_answer(tok, '가짜 답', null, true); assert false, 'no lock'; exception when others then assert sqlerrm = 'taloric_room_nolock', sqlerrm; end;

  -- 6) 새로 보기: 로그인 없이 읽는다 / busy / 번호
  perform set_config('request.jwt.claim.sub', '', false);
  o := public.taloric_room_poll(tok, 0);
  assert jsonb_array_length(o->'msgs') = 2 and (o->>'busy')::int = 2 and o->>'me' is null and (o->>'kicked')::boolean is false and jsonb_array_length(o->'members') = 5, 'anon poll: ' || o::text;
  assert (public.taloric_room_poll(tok, (o->'msgs'->0->>'id')::bigint)->'msgs'->0->>'id')::bigint = (o->'msgs'->1->>'id')::bigint, 'after cursor';
  assert not exists (select 1 from jsonb_array_elements(o->'msgs') x where x ? 'user_id' or x ? 'token'), 'no ids leak';
  assert public.taloric_room_poll('abcdefghijklmnopqrstuv', 0) is null and public.taloric_room_poll('짧음', 0) is null, 'unknown token is null';

  -- 7) 자리를 잡은 사람이 답을 올린다(가려지고, 질문한 사람 번호로 저장되고, 자리가 풀린다)
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000b', false);
  nid := public.taloric_room_answer(tok, '답이에요 연락은 010-1234-5678', '[{"title":"가이드","url":"https://frenchfries777.com/x","extra":"z"},"zzz"]'::jsonb, true);
  assert nid is not null, 'answer saved';
  reset role;
  assert (select member from public.taloric_share_msgs where id = nid) = 2 and (select role from public.taloric_share_msgs where id = nid) = 'bot', 'bot message under asker';
  set role authenticated;
  reset role;
  assert (select text from public.taloric_share_msgs where id = nid) like '%[번호]%', 'answer masked';
  set role authenticated;
  reset role;
  assert not ((select sources->0 from public.taloric_share_msgs where id = nid) ? 'extra') and jsonb_array_length((select sources from public.taloric_share_msgs where id = nid)) = 1, 'sources cleaned';
  set role authenticated;
  reset role;
  assert (select busy_member from public.taloric_shares where token = tok) is null, 'lock released';
  set role authenticated;
  begin perform public.taloric_room_answer(tok, '두 번째', null, true); assert false, 'one answer per lock'; exception when others then assert sqlerrm = 'taloric_room_nolock', sqlerrm; end;

  -- 8) 실패한 답은 자리만 푼다 / 오래 걸려 끊긴 자리는 저절로 풀린다
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000c', false);
  reset role; update public.taloric_share_msgs set created_at = created_at - interval '1 minute'; set role authenticated;   -- (시험: 한 트랜잭션이라 now() 가 안 흘러서 글 시각을 뒤로 민다)
  r := public.taloric_room_say(tok, '이번엔 내 차례');
  assert (r->>'ai')::boolean, 'lock free again';
  reset role;
  assert public.taloric_room_answer(tok, '', null, false) is null, 'failed answer saves nothing';
  assert (select busy_member from public.taloric_shares where token = tok) is null, 'failed answer just releases';
  set role authenticated;
  reset role; update public.taloric_share_msgs set created_at = created_at - interval '1 minute'; set role authenticated;   -- (시험: 한 트랜잭션이라 now() 가 안 흘러서 글 시각을 뒤로 민다)
  r := public.taloric_room_say(tok, '자리 잡고 사라질게요');
  reset role; update public.taloric_shares set busy_until = now() - interval '1 second' where token = tok; set role authenticated;
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000b', false);
  
  r := public.taloric_room_say(tok, '내가 이어서 물어볼게요');
  assert (r->>'ai')::boolean, 'expired lock can be taken';

  -- 9) 내보내기: 방장만, 방장 자신은 못 내보냄, 내보내면 다시 못 들어오고 글도 못 씀
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000b', false);
  begin perform public.taloric_room_kick(tok, 3::smallint); assert false, 'guest cannot kick'; exception when others then assert sqlerrm = 'taloric_room_gone', sqlerrm; end;
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', false);
  assert public.taloric_room_kick(tok, 1::smallint) is false, 'cannot kick the owner';
  assert public.taloric_room_kick(tok, 3::smallint) is true and public.taloric_room_kick(tok, 3::smallint) is false, 'kick once';
  assert jsonb_array_length(public.taloric_room_poll(tok, 0)->'members') = 4 and (public.taloric_room_poll(tok, 0)->>'owner')::boolean, 'members shrink; owner flag';
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000c', false);
  assert (public.taloric_room_poll(tok, 0)->>'kicked')::boolean and public.taloric_room_poll(tok, 0)->>'me' is null, 'kicked sees it';
  begin perform public.taloric_room_join(tok); assert false, 'kicked cannot return'; exception when others then assert sqlerrm = 'taloric_room_kicked', sqlerrm; end;
  begin perform public.taloric_room_say(tok, '들어가요'); assert false, 'kicked cannot talk'; exception when others then assert sqlerrm = 'taloric_room_kicked', sqlerrm; end;
  -- 내보낸 자리 덕에 새 손님이 들어올 수 있다
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000f', false);
  assert (public.taloric_room_join(tok)->>'me')::int = 6, 'free seat after kick, number not reused';

  -- 10) 글 개수 한도(300)
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', false);
  reset role;
  insert into public.taloric_share_msgs (token, member, role, text) select tok, 1, 'user', 'x' from generate_series(1, 300 - (select count(*) from public.taloric_share_msgs where token = tok)::int);
  set role authenticated;
  reset role; update public.taloric_share_msgs set created_at = created_at - interval '1 minute'; set role authenticated;   -- (시험: 한 트랜잭션이라 now() 가 안 흘러서 글 시각을 뒤로 민다)
  begin perform public.taloric_room_say(tok, '301번째'); assert false, 'msg cap'; exception when others then assert sqlerrm = 'taloric_room_msgs', sqlerrm; end;

  -- 11) 직접 접근은 모두 막힘
  begin perform count(*) from public.taloric_share_msgs; assert false, 'direct msgs read'; exception when insufficient_privilege then null; end;
  begin perform count(*) from public.taloric_share_members; assert false, 'direct members read'; exception when insufficient_privilege then null; end;
  begin insert into public.taloric_share_msgs (token, member, role, text) values (tok, 1, 'bot', 'x'); assert false, 'direct msgs write'; exception when insufficient_privilege then null; end;
  begin update public.taloric_shares set mode = 'view' where token = tok; assert false, 'direct mode write'; exception when insufficient_privilege then null; end;

  -- 12) 중지 = 공유 줄 삭제 → 글과 참가자가 함께 끝난다. 열어도 같은 null
  delete from public.taloric_shares where chat_id = 'room-aaaa-0001';
  assert public.taloric_room_poll(tok, 0) is null and public.taloric_share_open(tok) is null, 'stopped room is gone';
  reset role;
  assert (select count(*) from public.taloric_share_msgs) = 0 and (select count(*) from public.taloric_share_members) = 0, 'cascade';
  set role authenticated;

  -- 13) 원본 대화를 지우면 방도 같이 끝난다
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', false);
  assert public.taloric_chat_put('room-aaaa-0002', 'chat', null, '둘째', 2000, m1) = 'ok', 'put 2';
  tok := public.taloric_share_create('room-aaaa-0002', 2000, 7, null, 'room');
  perform public.taloric_room_join(tok);
  perform public.taloric_room_say(tok, '하나');
  delete from public.taloric_chats where id = 'room-aaaa-0002';
  assert public.taloric_room_poll(tok, 0) is null, 'room follows deleted chat';
  reset role;
  assert (select count(*) from public.taloric_share_msgs) = 0, 'msgs cascade on chat delete';
  set role authenticated;

  -- 14) 만료된 방은 열리지도 말하지도 못한다
  assert public.taloric_chat_put('room-aaaa-0003', 'chat', null, '셋째', 3000, m1) = 'ok', 'put 3';
  tok := public.taloric_share_create('room-aaaa-0003', 3000, 7, null, 'room');
  perform public.taloric_room_join(tok);
  reset role; update public.taloric_shares set expires_at = now() - interval '1 minute' where token = tok; set role authenticated;
  assert public.taloric_room_poll(tok, 0) is null, 'expired poll';
  begin perform public.taloric_room_say(tok, '늦었어요'); assert false, 'expired say'; exception when others then assert sqlerrm = 'taloric_room_gone', sqlerrm; end;
end $$;
reset role;
\echo rooms.test.sql OK
