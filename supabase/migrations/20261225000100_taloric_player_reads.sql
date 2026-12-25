-- Taloric: 다른 플레이어 정보 읽기 함수 둘.
-- (1) taloric_player_public: 로그인한 누구나. 플레이한 날 수·날짜(ff_play_days), 연속 출석·마지막 출석일(ff_coins 의 날짜 칸만, 코인 수는 주지 않음), Taloric 출석 일수. 사람을 안 주면 플레이 일수 많은 순 30명 요약.
--     이유: 출석·플레이 일수는 남이 봐도 되는 활동 기록이고, 원래 표(ff_play_days 등)는 정책이 없거나 본인 줄만이라 클라이언트가 못 읽는다.
-- (2) taloric_admin_player: 관리자(ff_admins)만. 코인 잔액·내역(60개)·그 사람이 들어 있는 챗방 목록(이름·마지막 글 한 줄·상대 이름).
--     방 안의 메시지, 쪽지(friend_messages), 게임 저장 파일, 이메일·토큰은 어느 쪽도 주지 않는다.
-- 안전: 둘 다 security definer 이고 anon 은 실행 못 한다. 관리자 함수는 ff_is_admin()(auth.uid() 가 ff_admins 에 있는지)을 먼저 확인하고 아니면 오류로 끝낸다.
-- 읽기만 한다(바꾸거나 지우는 문장 없음). 여러 번 실행해도 안전하다.

create or replace function public.taloric_player_public(p_user uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare out jsonb;
begin
  if auth.uid() is null then raise exception 'login required' using errcode = '42501'; end if;
  if p_user is null then
    select coalesce(jsonb_agg(x order by (x->>'days')::int desc), '[]'::jsonb) into out from (
      select jsonb_build_object(
        'uid', d.user_id, 'name', coalesce(nullif(pr.display_name, ''), pr.username),
        'days', d.days, 'last', d.last_day, 'streak', coalesce(c.streak, 0)) x
      from (select user_id, count(distinct day) as days, max(day) as last_day from public.ff_play_days group by user_id order by count(distinct day) desc limit 30) d
      left join public.profiles pr on pr.id = d.user_id
      left join public.ff_coins c on c.user_id = d.user_id
    ) t;
    return jsonb_build_object('summary', out);
  end if;
  return jsonb_build_object(
    'streak', (select c.streak from public.ff_coins c where c.user_id = p_user),
    'lastDay', (select c.last_day from public.ff_coins c where c.user_id = p_user),
    'attend', (select jsonb_build_object('days', a.days, 'streak', a.streak, 'last', a.last_day) from public.taloric_attendance a where a.user_id = p_user),
    'daysTotal', (select count(distinct day) from public.ff_play_days where user_id = p_user),
    'days', coalesce((select jsonb_agg(jsonb_build_object('game', g.game, 'day', g.day) order by g.day desc)
                      from (select game, day from public.ff_play_days where user_id = p_user order by day desc limit 120) g), '[]'::jsonb)
  );
end;
$$;

create or replace function public.taloric_admin_player(p_user uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or not public.ff_is_admin() then
    raise exception 'admin only' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'coins', (select jsonb_build_object('coins', c.coins, 'earned', c.earned, 'streak', c.streak, 'last_day', c.last_day) from public.ff_coins c where c.user_id = p_user),
    'log', coalesce((select jsonb_agg(jsonb_build_object('delta', l.delta, 'reason', l.reason, 'game', l.game, 'at', l.created_at) order by l.created_at desc)
                     from (select * from public.ff_coin_log where user_id = p_user order by created_at desc limit 60) l), '[]'::jsonb),
    'rooms', coalesce((select jsonb_agg(jsonb_build_object('kind', r.kind, 'name', r.name, 'last_at', r.last_at, 'last', left(coalesce(r.last_text, ''), 80),
                         'with', (select coalesce(jsonb_agg(coalesce(nullif(p2.display_name, ''), p2.username)), '[]'::jsonb)
                                  from public.ffc_members m2 join public.profiles p2 on p2.id = m2.user_id
                                  where m2.room_id = r.id and m2.user_id <> p_user)) order by r.last_at desc nulls last)
                       from public.ffc_rooms r join public.ffc_members m on m.room_id = r.id and m.user_id = p_user), '[]'::jsonb)
  );
end;
$$;

revoke all on function public.taloric_player_public(uuid) from public, anon;
grant execute on function public.taloric_player_public(uuid) to authenticated;
revoke all on function public.taloric_admin_player(uuid) from public, anon;
grant execute on function public.taloric_admin_player(uuid) to authenticated;
