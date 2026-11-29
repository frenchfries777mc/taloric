-- Taloric 감시 크론 설정. 마이그레이션이 아니라서 자동으로 실행되지 않는다.
-- 순서: (1) 마이그레이션 적용  (2) 함수 배포와 비밀값 넣기  (3) 이 파일을 SQL Editor에서 실행
-- 아래 <...> 두 군데를 채운 뒤 실행한다. 비밀값은 DB 금고(Vault)에 넣고 SQL 파일에는 남기지 않는다.

-- 1) 크론이 함수를 부를 때 쓰는 비밀 (함수의 TALORIC_CRON_SECRET 과 같은 값)
select vault.create_secret('<TALORIC_CRON_SECRET 과 같은 긴 아무 글자>', 'taloric_cron_secret');

-- 2) 5분마다 확인
select cron.schedule(
  'taloric-watch-tick',
  '*/5 * * * *',
  $$
  select net.http_post(
    url := 'https://kebsbuvuutilitwlvxzv.supabase.co/functions/v1/taloric-watch',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-taloric-cron', (select decrypted_secret from vault.decrypted_secrets where name = 'taloric_cron_secret')
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 120000
  );
  $$
);

-- 3) 하루 한 번 정리 (오래된 알림, 사용량, 페이지) + 크론 기록 청소 (자동으로 안 지워져서 계속 쌓인다)
select cron.schedule('taloric-watch-cleanup', '17 18 * * *', $$
  select public.taloric_cleanup();
  delete from cron.job_run_details where end_time < now() - interval '3 days';
$$);

-- 끄고 싶을 때:  select cron.unschedule('taloric-watch-tick');
