-- Taloric 이 Notepia 메모를 연결한 사람 대신 고치고 휴지통에 넣을 때 쓰는 함수 둘. 서비스 키(Worker)만 부른다.
-- 여러 번 실행해도 안전하다. Notepia 의 커넥터 틀(notepia_apps, notepia_api_*)을 그대로 쓴다: 잠긴 메모, 남의 메모, 읽기만 되는 메모는 DB 가 똑같이 막는다.
-- notepia_taloric_token: 앱 「taloric」(없으면 만든다)이 이 사람에게서 받은 10분짜리 토큰을 돌려준다. 사람은 Taloric 의 확인 카드를 눌러야만 이 토큰이 쓰인다.
-- notepia_api_trash: 휴지통으로만 보낸다(주인만 된다). 완전히 지우는 길은 없고, Notepia 의 휴지통에서 되살릴 수 있다.

create or replace function public.notepia_taloric_token(p_user uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare tok text := public.notepia_app_random('nta_'); boss uuid;
begin
  if p_user is null or not exists (select 1 from auth.users where id = p_user) then raise exception 'notepia_token'; end if;
  select user_id into boss from public.taloric_admins order by added_at limit 1;
  if boss is null then raise exception 'notepia_token'; end if;
  insert into public.notepia_apps (id, owner_id, name, about, home, redirects, can_write)
    values ('taloric', boss, 'Taloric', 'Taloric 채팅에서 메모 고치기', 'https://taloric.frenchfries777.com/', array['https://taloric.frenchfries777.com/'], true)
    on conflict (id) do nothing;
  insert into public.notepia_app_grants (app_id, user_id, can_write) values ('taloric', p_user, true) on conflict (app_id, user_id) do update set can_write = true;
  delete from public.notepia_app_tokens where app_id = 'taloric' and user_id = p_user and expires_at < now();
  insert into public.notepia_app_tokens (hash, kind, app_id, user_id, line, expires_at)
    values (public.notepia_app_hash(tok), 'access', 'taloric', p_user, gen_random_uuid(), now() + interval '10 minutes');
  return tok;
end $$;

create or replace function public.notepia_api_trash(p_token text, p_note uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform public.notepia_api_enter(p_token, true);
  if not public.notepia_api_has(p_note) then raise exception 'notepia_not_found'; end if;
  perform public.notepia_trash(p_note, true);
  return jsonb_build_object('id', p_note, 'trashed', true);
end $$;

revoke execute on function public.notepia_taloric_token(uuid), public.notepia_api_trash(text, uuid) from public, anon, authenticated;
grant execute on function public.notepia_taloric_token(uuid), public.notepia_api_trash(text, uuid) to service_role;
notify pgrst, 'reload schema';
