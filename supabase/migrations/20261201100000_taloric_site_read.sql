-- Taloric 전용 읽기 통로: FF777 사이트 데이터를 "내 것만" 묶어서 돌려주는 함수 하나. 여러 번 실행해도 안전하다. DELETE 문은 없다.
-- 사이트(hub)는 정적 페이지라 서버가 따로 없고 같은 Supabase 위에 있다. 그래서 사이트 쪽 통로는 이 함수다.
--  · 로그인한 사람(anon, authenticated)은 이 함수를 부를 수 없다. 서비스 키를 가진 Taloric Worker 만 부른다(권한을 모두 뺐고, 함수 안에서도 service_role 이 아니면 거절한다).
--    그래서 사이트에 로그인한 토큰을 다른 AI 나 앱에 줘도 이 묶음 정보는 받을 수 없다.
--  · Worker 는 먼저 로그인 토큰으로 "누구인지"를 확인하고 그 id 만 넘긴다. 남의 id 를 넘길 길이 없다.
--  · 읽기만 한다. 사이트의 표를 바꾸지 않는다. 비밀번호, 2단계 인증, 신고·제재 기록, 남의 채팅 글, 푸시 구독은 여기에 없다.
-- kind: today(오늘 할 일과 이번 주 요약), coins(최근 30일 코인 흐름), apps(내가 올린 앱 심사와 이용 현황), live(지금 접속자, 소식·투표, 랭킹 상위)

create or replace function public.taloric_site_read(p_uid uuid, p_kind text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  today date := (now() at time zone 'Asia/Seoul')::date;
  w public.ff_coins;
  nxt int;
  out jsonb;
begin
  if coalesce(auth.role(), '') <> 'service_role' then raise exception 'denied'; end if;
  if p_uid is null or not exists (select 1 from public.profiles where id = p_uid) then return null; end if;

  if p_kind = 'today' then
    select * into w from public.ff_coins where user_id = p_uid;
    nxt := case when w.last_day in (today, today - 1) then coalesce(w.streak, 0) + 1 else 1 end;   -- 오늘 받았으면 내일 받을 값
    out := jsonb_build_object(
      'coins', coalesce(w.coins, 0),
      'streak', coalesce(w.streak, 0),
      'claimed', w.last_day is not distinct from today,
      'daily_next', 10 + case when nxt % 7 = 0 then 20 else 0 end,
      'quests', coalesce((select jsonb_agg(jsonb_build_object(
          'qid', q,
          'done', public.ff_quest_done(p_uid, q),
          'claimed', exists (select 1 from public.ff_quest_claims c where c.user_id = p_uid and c.day = today and c.qid = q),
          'reward', public.ff_quest_reward(q)))
        from unnest(public.ff_quest_list()) q), '[]'::jsonb),
      'notes', coalesce((select jsonb_object_agg(kind, n) from (select kind, count(*) n from public.ff_notes where user_id = p_uid and not read group by kind) s), '{}'::jsonb),
      'friend_requests', (select count(*) from public.friendships where addressee_id = p_uid and status = 'pending'),
      'grants', (select count(*) from public.ff_coin_grants where user_id = p_uid and not seen),
      'coin_out', coalesce((select jsonb_object_agg(game, s) from (select game, sum(amount) s from public.ff_coin_out where user_id = p_uid and not claimed group by game) s), '{}'::jsonb),
      'play_days', coalesce((select jsonb_object_agg(game, d) from (select game, count(distinct day) d from public.ff_play_days where user_id = p_uid and day > today - 7 group by game) s), '{}'::jsonb),
      'playtime', coalesce((select jsonb_object_agg(game, secs) from (select game, secs from public.ff_playtime where user_id = p_uid order by secs desc limit 6) s), '{}'::jsonb),
      'ach', coalesce((select jsonb_object_agg(game, jsonb_build_array(ach_done, ach_total)) from public.ff_played where user_id = p_uid and coalesce(ach_total, 0) > 0), '{}'::jsonb),
      'rank', coalesce((select jsonb_object_agg(game, jsonb_build_object('points', points, 'wins', wins, 'games', games)) from public.ff_rank where user_id = p_uid), '{}'::jsonb));
    return out;
  end if;

  if p_kind = 'coins' then
    select * into w from public.ff_coins where user_id = p_uid;
    return jsonb_build_object(
      'coins', coalesce(w.coins, 0),
      'earned', coalesce(w.earned, 0),
      'by_reason', coalesce((select jsonb_agg(jsonb_build_object('reason', reason, 'n', n, 'sum', s, 'sum7', s7) order by abs(s) desc)
        from (select reason, count(*) n, sum(delta) s, coalesce(sum(delta) filter (where created_at > now() - interval '7 days'), 0) s7
                from public.ff_coin_log where user_id = p_uid and created_at > now() - interval '30 days' group by reason) t), '[]'::jsonb),
      'in30', coalesce((select sum(delta) from public.ff_coin_log where user_id = p_uid and created_at > now() - interval '30 days' and delta > 0), 0),
      'out30', coalesce((select sum(delta) from public.ff_coin_log where user_id = p_uid and created_at > now() - interval '30 days' and delta < 0), 0));
  end if;

  if p_kind = 'apps' then
    return jsonb_build_object('apps', coalesce((select jsonb_agg(jsonb_build_object(
        'name', s.name, 'status', s.status, 'reason', s.reject_reason,
        'sent', s.created_at, 'reviewed', s.reviewed_at, 'has_edit', s.pending_edit is not null,
        'stats', coalesce((select jsonb_object_agg(kind, jsonb_build_object('total', t, 'last7', l)) from (
            select d.kind, sum(d.n) t, coalesce(sum(d.n) filter (where d.day > today - 7), 0) l from public.app_stat_daily d where d.app_id = s.id group by d.kind) x), '{}'::jsonb),
        'rating', (select round(avg(r.rating)::numeric, 1) from public.app_reviews r where r.app_id = s.id::text and not r.hidden),
        'reviews', (select count(*) from public.app_reviews r where r.app_id = s.id::text and not r.hidden))
        order by s.created_at desc)
      from (select * from public.app_submissions where user_id = p_uid order by created_at desc limit 20) s), '[]'::jsonb));
  end if;

  if p_kind = 'live' then
    -- 지금 사이트 모습: 접속자, 켜진 소식·투표, 게임별 랭킹 상위 3. 누구에게나 보이는 것들을 한 번에 묶는다(점검 여부를 담은 표는 사이트에 없다).
    return jsonb_build_object(
      'online', coalesce((select jsonb_object_agg(place, people) from public.ff_online()), '{}'::jsonb),
      'announce', coalesce((select jsonb_agg(jsonb_build_object('kind', kind, 'body', left(body, 200), 'ends', ends_at) order by id desc)
        from public.ff_announce where active and (ends_at is null or ends_at > now())), '[]'::jsonb),
      'polls', coalesce((select jsonb_agg(jsonb_build_object('q', left(question, 120), 'ends', ends_at) order by id desc)
        from public.ff_polls where active and (ends_at is null or ends_at > now())), '[]'::jsonb),
      'top', coalesce((select jsonb_object_agg(game, names) from (
          select game, jsonb_agg(jsonb_build_object('name', coalesce(display_name, username, '?'), 'points', points) order by points desc) names
            from (select r.game, r.points, pr.display_name, pr.username, row_number() over (partition by r.game order by r.points desc) rn
                    from public.ff_rank r join public.profiles pr on pr.id = r.user_id) z where rn <= 3 group by game) g), '{}'::jsonb));
  end if;

  return null;
end $$;

revoke all on function public.taloric_site_read(uuid, text) from public, anon, authenticated;
grant execute on function public.taloric_site_read(uuid, text) to service_role;
