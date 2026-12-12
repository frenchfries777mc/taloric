-- 실행: createdb t
--   psql -d t -f supabase/tests/auth_stub.sql -f supabase/migrations/20261129000000_taloric_watcher.sql -f supabase/migrations/20261129010000_taloric_site_alerts.sql -f supabase/migrations/20261129700000_taloric_schedules.sql -f 이 파일
-- 확인: 다음 실행 시각(매일·평일·매주·한 번만, 한국 시간), 만들기 검사와 3개 한도, 내 것만 / 직접 쓰기 막힘 / 서버 함수는 일반 사용자가 못 부름,
--   때가 된 것만 꺼내기와 겹치지 않기, 결과 저장(알림 1개, 같은 결과는 조용히), 실패 재시도와 3번 연속 실패로 쉬기, 6시간 넘게 밀리면 건너뛰기,
--   안 읽은 결과 14개면 쉬기, 한 번만은 끝나면 쉬기, 정리, 다시 실행 안전.
\set ON_ERROR_STOP on
insert into auth.users values ('00000000-0000-0000-0000-00000000000a'), ('00000000-0000-0000-0000-00000000000b');

-- 1) 다음 실행 시각 (함수 하나만 따로)
do $$
declare t timestamptz;
begin
  -- 매일 8시: 7시 30분이면 그날 8시, 8시 정각이면 다음 날 8시
  t := public.taloric_sched_next('daily', 8, null, null, 'Asia/Seoul', '2026-12-01 07:30+09');
  assert t = '2026-12-01 08:00+09', 'daily before: ' || t;
  t := public.taloric_sched_next('daily', 8, null, null, 'Asia/Seoul', '2026-12-01 08:00+09');
  assert t = '2026-12-02 08:00+09', 'daily at: ' || t;
  -- 평일: 금요일 9시 뒤에는 월요일 8시 (2026-12-04 는 금요일)
  t := public.taloric_sched_next('weekdays', 8, null, null, 'Asia/Seoul', '2026-12-04 09:00+09');
  assert t = '2026-12-07 08:00+09', 'weekdays skip weekend: ' || t;
  assert public.taloric_sched_next('weekdays', 8, null, null, 'Asia/Seoul', '2026-12-03 09:00+09') = '2026-12-04 08:00+09', 'weekdays weekday';
  -- 매주 월요일(1): 화요일 12-01 이후 → 12-07
  t := public.taloric_sched_next('weekly', 10, 1, null, 'Asia/Seoul', '2026-12-01 12:00+09');
  assert t = '2026-12-07 10:00+09', 'weekly: ' || t;
  -- 한 번만: 앞이면 그 시각, 지났으면 null
  assert public.taloric_sched_next('once', null, null, '2026-12-24 09:00+09', 'Asia/Seoul', '2026-12-01 00:00+09') = '2026-12-24 09:00+09', 'once future';
  assert public.taloric_sched_next('once', null, null, '2026-12-24 09:00+09', 'Asia/Seoul', '2026-12-25 00:00+09') is null, 'once past';
  -- 다른 시간대(뉴욕 오전 8시 = 한국 밤 22시, 겨울)
  t := public.taloric_sched_next('daily', 8, null, null, 'America/New_York', '2026-12-01 00:00+00');
  assert t = '2026-12-01 13:00+00', 'ny: ' || t;
end $$;

-- 2) 만들기와 검사 (사용자 A)
set role authenticated;
do $$
declare id1 uuid; id2 uuid; id3 uuid; n integer; nx timestamptz;
begin
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', false);
  id1 := public.taloric_sched_save(null, '아침 요약', '어제 바뀐 소식을 세 줄로 요약해 줘', 'daily', 8, null, null, 'Asia/Seoul', array['https://frenchfries777.com/games'], true, 'b:sum', null, '#7fd1e8');
  assert id1 is not null, 'created';
  select next_run_at into nx from public.taloric_schedules where id = id1;
  assert nx > now() and nx <= now() + interval '25 hours', 'next within a day';
  assert (select enabled from public.taloric_schedules where id = id1), 'enabled by default';
  id2 := public.taloric_sched_save(null, '평일 퀴즈', '단어 5개 퀴즈', 'weekdays', 21, null, null, '', '{}', false, null, null, null);
  assert (select tz from public.taloric_schedules where id = id2) = 'Asia/Seoul', 'default tz';
  id3 := public.taloric_sched_save(null, '크리스마스', '이벤트 정리', 'once', null, null, now() + interval '3 days', 'Asia/Seoul', '{}', false, null, null, null);
  begin perform public.taloric_sched_save(null, '넷째', 'x', 'daily', 8, null, null, 'Asia/Seoul', '{}', false, null, null, null); assert false, '4th must fail';
  exception when sqlstate 'P0001' then assert sqlerrm = 'taloric_sched_limit', sqlerrm; end;
  -- 검사
  begin perform public.taloric_sched_save(id1, '', 'x', 'daily', 8, null, null, 'Asia/Seoul', '{}', false, null, null, null); assert false, 'empty name';
  exception when sqlstate 'P0001' then assert sqlerrm = 'taloric_bad_name', sqlerrm; end;
  begin perform public.taloric_sched_save(id1, 'n', repeat('가', 1001), 'daily', 8, null, null, 'Asia/Seoul', '{}', false, null, null, null); assert false, 'long prompt';
  exception when sqlstate 'P0001' then assert sqlerrm = 'taloric_bad_prompt', sqlerrm; end;
  begin perform public.taloric_sched_save(id1, 'n', 'p', 'hourly', 8, null, null, 'Asia/Seoul', '{}', false, null, null, null); assert false, 'bad kind';
  exception when sqlstate 'P0001' then assert sqlerrm = 'taloric_bad_when', sqlerrm; end;
  begin perform public.taloric_sched_save(id1, 'n', 'p', 'daily', 24, null, null, 'Asia/Seoul', '{}', false, null, null, null); assert false, 'bad hour';
  exception when sqlstate 'P0001' then assert sqlerrm = 'taloric_bad_when', sqlerrm; end;
  begin perform public.taloric_sched_save(id1, 'n', 'p', 'weekly', 8, null, null, 'Asia/Seoul', '{}', false, null, null, null); assert false, 'weekly needs dow';
  exception when sqlstate 'P0001' then assert sqlerrm = 'taloric_bad_when', sqlerrm; end;
  begin perform public.taloric_sched_save(id1, 'n', 'p', 'once', null, null, now() - interval '1 hour', 'Asia/Seoul', '{}', false, null, null, null); assert false, 'once in the past';
  exception when sqlstate 'P0001' then assert sqlerrm = 'taloric_bad_when', sqlerrm; end;
  begin perform public.taloric_sched_save(id1, 'n', 'p', 'daily', 8, null, null, 'Not/AZone', '{}', false, null, null, null); assert false, 'bad tz';
  exception when sqlstate 'P0001' then assert sqlerrm = 'taloric_bad_tz', sqlerrm; end;
  begin perform public.taloric_sched_save(id1, 'n', 'p', 'daily', 8, null, null, 'Asia/Seoul', array['ftp://x.example.com/a'], false, null, null, null); assert false, 'bad url';
  exception when sqlstate 'P0001' then assert sqlerrm = 'taloric_bad_url', sqlerrm; end;
  begin perform public.taloric_sched_save(id1, 'n', 'p', 'daily', 8, null, null, 'Asia/Seoul', array['https://a.example.com/1', 'https://a.example.com/2', 'https://a.example.com/3'], false, null, null, null); assert false, '3 urls';
  exception when sqlstate 'P0001' then assert sqlerrm = 'taloric_bad_url', sqlerrm; end;
  begin perform public.taloric_sched_save(id1, 'n', 'p', 'daily', 8, null, null, 'Asia/Seoul', '{}', false, 'evil skill', null, null); assert false, 'bad skill ref';
  exception when sqlstate 'P0001' then assert sqlerrm = 'taloric_bad_skill', sqlerrm; end;
  begin perform public.taloric_sched_save(id1, 'n', 'p', 'daily', 8, null, null, 'Asia/Seoul', '{}', false, null, 'data:image/svg+xml;base64,AAAA', null); assert false, 'svg avatar';
  exception when check_violation then null; end;
  perform public.taloric_sched_save(id1, '아침 요약', '바뀐 프롬프트', 'daily', 9, null, null, 'Asia/Seoul', '{}', false, 'b:sum', 'data:image/webp;base64,AAAA', '#b5e61d');
  assert (select prompt from public.taloric_schedules where id = id1) = '바뀐 프롬프트' and (select at_hour from public.taloric_schedules where id = id1) = 9, 'edit works';
  assert (select avatar from public.taloric_schedules where id = id1) like 'data:image/webp%', 'avatar saved';
  -- 로그인 없이는 못 만든다
  perform set_config('request.jwt.claim.sub', '', false);
  begin perform public.taloric_sched_save(null, 'n', 'p', 'daily', 8, null, null, 'Asia/Seoul', '{}', false, null, null, null); assert false, 'login required';
  exception when sqlstate 'P0001' then assert sqlerrm = 'taloric_login', sqlerrm; end;
end $$;

-- 3) 내 것만 읽기, 직접 쓰기 막힘, 서버 함수 막힘 (사용자 B)
do $$
declare n integer; idA uuid;
begin
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', false);
  assert (select count(*) from public.taloric_schedules) = 3, 'A sees own 3';
  select id into idA from public.taloric_schedules order by created_at limit 1;
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000b', false);
  assert (select count(*) from public.taloric_schedules) = 0, 'B sees none';
  assert (select count(*) from public.taloric_sched_runs) = 0, 'B sees no runs';
  begin perform public.taloric_sched_set_state(idA, 'pause'); assert false, 'B cannot pause A'; exception when sqlstate 'P0001' then assert sqlerrm = 'taloric_not_found', sqlerrm; end;
  begin perform public.taloric_sched_save(idA, 'hijack', 'p', 'daily', 8, null, null, 'Asia/Seoul', '{}', false, null, null, null); assert false, 'B cannot edit A'; exception when sqlstate 'P0001' then assert sqlerrm = 'taloric_not_found', sqlerrm; end;
  perform public.taloric_sched_delete(idA);
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', false);
  assert (select count(*) from public.taloric_schedules) = 3, 'B delete did nothing';
  begin insert into public.taloric_schedules (user_id, name, prompt, kind, at_hour) values (auth.uid(), 'x', 'y', 'daily', 8); assert false, 'direct insert blocked'; exception when insufficient_privilege then null; end;
  begin update public.taloric_schedules set next_run_at = now(); assert false, 'direct update blocked'; exception when insufficient_privilege then null; end;
  begin perform public.taloric_sched_claim(5); assert false, 'claim blocked'; exception when insufficient_privilege then null; end;
  begin perform public.taloric_sched_finish(gen_random_uuid(), 'ok', 'x', '[]', 'h', 0, null, null); assert false, 'finish blocked'; exception when insufficient_privilege then null; end;
  begin perform claimed_at from public.taloric_schedules; assert false, 'claimed_at hidden'; exception when insufficient_privilege then null; end;
end $$;
reset role;

-- 4) 서버: 꺼내기, 겹치지 않기, 결과 저장
do $$
declare s uuid; c record; n integer; st text; rid uuid; nx timestamptz; notif integer;
begin
  select id into s from public.taloric_schedules where name = '아침 요약';
  -- 아직 때가 아니면 안 나온다
  assert (select count(*) from public.taloric_sched_claim(10)) = 0, 'not due';
  update public.taloric_schedules set next_run_at = clock_timestamp() - interval '1 minute' where id = s;
  select * into c from public.taloric_sched_claim(10);
  assert c.schedule_id = s and c.attempt = 1 and c.urls = '{}' and c.skill_ref = 'b:sum' and c.prompt = '바뀐 프롬프트', 'claimed one';
  assert (select count(*) from public.taloric_sched_claim(10)) = 0, 'second claim sees nothing (locked by claimed_at)';
  assert (select count(*) from public.taloric_sched_runs where schedule_id = s and status = 'running') = 1, 'one running row';
  -- 성공: 결과 저장, 알림 1개, 다음 시각은 미래
  st := public.taloric_sched_finish(c.run_id, 'ok', '오늘 새 소식 3건', '[{"t":"페이지"}]', 'h1', 900, null, null);
  assert st = 'ok', st;
  assert (select count(*) from public.taloric_notifications where kind = 'schedule' and run_id = c.run_id) = 1, 'one notification';
  assert (select body from public.taloric_notifications where run_id = c.run_id) = '오늘 새 소식 3건', 'notification body';
  select next_run_at into nx from public.taloric_schedules where id = s;
  assert nx > now() and (select claimed_at is null and fail_streak = 0 from public.taloric_schedules where id = s), 'advanced';
  assert (select result from public.taloric_sched_runs where id = c.run_id) = '오늘 새 소식 3건' and (select cost_micro from public.taloric_sched_runs where id = c.run_id) = 900, 'run saved';
  assert public.taloric_sched_finish(c.run_id, 'ok', 'again', '[]', 'h1', 0, null, null) = 'done', 'finishing twice is ignored';
  -- 같은 결과는 알림 없이 same
  update public.taloric_schedules set next_run_at = clock_timestamp() - interval '1 minute' where id = s;
  select * into c from public.taloric_sched_claim(10);
  assert public.taloric_sched_finish(c.run_id, 'ok', '오늘 새 소식 3건', '[]', 'h1', 800, null, null) = 'same', 'same result';
  assert (select count(*) from public.taloric_notifications where kind = 'schedule') = 1, 'no new notification for same';
  -- 다른 결과면 다시 알림
  update public.taloric_schedules set next_run_at = clock_timestamp() - interval '1 minute' where id = s;
  select * into c from public.taloric_sched_claim(10);
  assert public.taloric_sched_finish(c.run_id, 'ok', '이번엔 달라요', '[]', 'h2', 700, null, null) = 'ok', 'different result';
  assert (select count(*) from public.taloric_notifications where kind = 'schedule') = 2, 'new notification';
end $$;

-- 5) 실패: 재시도(알림·연속 실패에 안 센다), 최종 실패 첫 번째만 알림, 3번 연속이면 쉬기
do $$
declare s uuid; c record; st text; i integer;
begin
  select id into s from public.taloric_schedules where name = '평일 퀴즈';
  update public.taloric_schedules set next_run_at = clock_timestamp() - interval '1 minute' where id = s;
  select * into c from public.taloric_sched_claim(10);
  assert public.taloric_sched_finish(c.run_id, 'failed', null, '[]', null, 0, 'timeout', 60) = 'retry', 'retry';
  assert (select fail_streak from public.taloric_schedules where id = s) = 0, 'retry does not count';
  assert (select next_run_at > now() + interval '50 minutes' and next_run_at < now() + interval '70 minutes' from public.taloric_schedules where id = s), 'retry in an hour';
  assert (select count(*) from public.taloric_notifications where kind = 'schedule_fail') = 0, 'no notice on retry';
  update public.taloric_schedules set next_run_at = clock_timestamp() - interval '1 minute' where id = s;
  select * into c from public.taloric_sched_claim(10);
  assert c.attempt = 2, 'second attempt of same slot: ' || c.attempt;
  assert public.taloric_sched_finish(c.run_id, 'failed', null, '[]', null, 0, 'timeout', 60) = 'retry', 'retry again';
  update public.taloric_schedules set next_run_at = clock_timestamp() - interval '1 minute' where id = s;
  select * into c from public.taloric_sched_claim(10);
  assert c.attempt = 3, 'third attempt';
  assert public.taloric_sched_finish(c.run_id, 'failed', null, '[]', null, 0, 'timeout', 60) = 'failed', 'third attempt is final';
  assert (select fail_streak from public.taloric_schedules where id = s) = 1, 'streak 1';
  assert (select count(*) from public.taloric_notifications where kind = 'schedule_fail') = 1, 'first failure notice';
  -- 두 번째, 세 번째 실패(재시도 없이 바로 최종)
  update public.taloric_schedules set next_run_at = clock_timestamp() - interval '1 minute' where id = s;
  select * into c from public.taloric_sched_claim(10);
  assert public.taloric_sched_finish(c.run_id, 'failed', null, '[]', null, 0, 'http-500', null) = 'failed', 'second failure';
  assert (select count(*) from public.taloric_notifications where kind = 'schedule_fail') = 1, 'no extra notice on second';
  assert (select enabled from public.taloric_schedules where id = s), 'still enabled after two';
  update public.taloric_schedules set next_run_at = clock_timestamp() - interval '1 minute' where id = s;
  select * into c from public.taloric_sched_claim(10);
  assert public.taloric_sched_finish(c.run_id, 'failed', null, '[]', null, 0, 'http-500', null) = 'failed', 'third failure';
  assert not (select enabled from public.taloric_schedules where id = s) and (select paused_reason from public.taloric_schedules where id = s) = 'failed', 'paused after three';
  assert (select count(*) from public.taloric_notifications where kind = 'schedule_fail') = 2, 'pause notice';
  assert (select count(*) from public.taloric_sched_claim(10)) = 0, 'paused is never claimed';
  -- 다시 켜기(로그인한 본인): 연속 실패가 0으로, 다음 시각은 미래
  set role authenticated;
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', false);
  perform public.taloric_sched_set_state(s, 'resume');
  reset role;
  assert (select enabled and fail_streak = 0 and paused_reason is null and next_run_at > now() from public.taloric_schedules where id = s), 'resumed';
end $$;

-- 6) 6시간 넘게 밀리면 건너뛰기(따라잡지 않음), 지금 실행, 한 번만은 끝나면 쉬기
do $$
declare s uuid; o uuid; c record; nx timestamptz;
begin
  select id into s from public.taloric_schedules where name = '평일 퀴즈';
  update public.taloric_schedules set next_run_at = now() - interval '7 hours' where id = s;
  assert (select count(*) from public.taloric_sched_claim(10)) = 0, 'late one is skipped, not returned';
  assert (select count(*) from public.taloric_sched_runs where schedule_id = s and status = 'skipped' and error = 'late') = 1, 'skipped row';
  select next_run_at into nx from public.taloric_schedules where id = s;
  assert nx > now(), 'moved forward, no catch-up';
  -- 지금 실행
  set role authenticated;
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', false);
  perform public.taloric_sched_set_state(s, 'run_now');
  reset role;
  select * into c from public.taloric_sched_claim(10);
  assert c.schedule_id = s, 'run_now claimed';
  perform public.taloric_sched_finish(c.run_id, 'skipped', null, '[]', null, 0, 'budget', null);
  assert (select status from public.taloric_sched_runs where id = c.run_id) = 'skipped' and (select next_run_at > now() from public.taloric_schedules where id = s), 'skipped by budget advances';
  assert (select fail_streak from public.taloric_schedules where id = s) = 0, 'skip is not a failure';
  -- 한 번만
  select id into o from public.taloric_schedules where kind = 'once';
  update public.taloric_schedules set next_run_at = clock_timestamp() - interval '1 minute', once_at = clock_timestamp() - interval '1 minute' where id = o;
  select * into c from public.taloric_sched_claim(10);
  assert c.schedule_id = o, 'once claimed';
  perform public.taloric_sched_finish(c.run_id, 'ok', '끝', '[]', 'x', 100, null, null);
  assert (select not enabled and paused_reason = 'done' and next_run_at is null from public.taloric_schedules where id = o), 'once done';
  set role authenticated;
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', false);
  begin perform public.taloric_sched_set_state(o, 'resume'); assert false, 'past once cannot resume'; exception when sqlstate 'P0001' then assert sqlerrm = 'taloric_once_past', sqlerrm; end;
  reset role;
end $$;

-- 7) 안 읽은 결과 14개면 쉬기, 읽으면 다시 켤 수 있다
do $$
declare s uuid; i integer;
begin
  select id into s from public.taloric_schedules where name = '아침 요약';
  for i in 1..14 loop
    insert into public.taloric_notifications (user_id, watch_id, kind, title) values ('00000000-0000-0000-0000-00000000000a', null, 'schedule', 'n' || i);
  end loop;
  update public.taloric_schedules set next_run_at = clock_timestamp() - interval '1 minute', enabled = true, paused_reason = null where id = s;
  assert (select count(*) from public.taloric_sched_claim(10)) = 0, 'unread pile pauses';
  assert (select paused_reason from public.taloric_schedules where id = s) = 'unread' and not (select enabled from public.taloric_schedules where id = s), 'paused for unread';
  set role authenticated;
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', false);
  begin perform public.taloric_sched_set_state(s, 'resume'); assert false, 'resume blocked while unread'; exception when sqlstate 'P0001' then assert sqlerrm = 'taloric_unread', sqlerrm; end;
  perform public.taloric_mark_read(null);
  perform public.taloric_sched_set_state(s, 'resume');
  reset role;
  assert (select enabled from public.taloric_schedules where id = s), 'resumed after reading';
end $$;

-- 8) 정리: 예약마다 30개까지, 30일 지난 기록 삭제, 미리보기 줄(예약 없음)도 지워진다. 예약을 지우면 기록과 알림도 같이 지워진다.
do $$
declare s uuid; i integer; ids uuid[];
begin
  select id into s from public.taloric_schedules where name = '아침 요약';
  for i in 1..40 loop
    insert into public.taloric_sched_runs (schedule_id, user_id, slot, status, finished_at) values (s, '00000000-0000-0000-0000-00000000000a', now() + make_interval(days => i), 'ok', now());
  end loop;
  insert into public.taloric_sched_runs (schedule_id, user_id, slot, status, created_at) values (null, '00000000-0000-0000-0000-00000000000a', now(), 'preview', now() - interval '31 days');
  perform public.taloric_cleanup();
  assert (select count(*) from public.taloric_sched_runs where schedule_id = s) = 30, 'kept 30 per schedule';
  assert (select count(*) from public.taloric_sched_runs where status = 'preview') = 0, 'old preview deleted';
  assert (select max(slot) from public.taloric_sched_runs where schedule_id = s) > now() + interval '39 days', 'newest kept';
  ids := array(select id from public.taloric_sched_runs where schedule_id = s);
  insert into public.taloric_notifications (user_id, watch_id, kind, title, run_id) values ('00000000-0000-0000-0000-00000000000a', null, 'schedule', 'cascade me', ids[1]);
  assert (select count(*) from public.taloric_notifications where run_id = any (ids)) > 0, 'there are notifications to cascade';
  set role authenticated;
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', false);
  perform public.taloric_sched_delete(s);
  reset role;
  assert (select count(*) from public.taloric_sched_runs where schedule_id = s) = 0, 'runs cascade';
  assert (select count(*) from public.taloric_notifications where run_id = any (ids)) = 0, 'notifications cascade';
end $$;

select 'schedules ok' as result;
