-- attend.test.sql 을 돌리기 위한 가짜 허브 표(실제 DB 의 ff_coins, ff_coin_log 와 같은 모양과 제약).
create table if not exists public.ff_coins (user_id uuid primary key references auth.users(id) on delete cascade, coins integer not null default 0 check (coins >= 0), earned integer not null default 0, last_day date, streak integer not null default 0, updated_at timestamptz not null default now());
create table if not exists public.ff_coin_log (id bigint generated always as identity primary key, user_id uuid not null references auth.users(id) on delete cascade, delta integer not null, reason text not null check (reason = any (array['daily','streak','exchange','admin','code','gift_in','gift_out','quest','avatar','bet_out','bet_in','bet_refund','emote_buy','emote_sale'])), game text, created_at timestamptz not null default now(), other_id uuid references auth.users(id) on delete set null);
alter table public.ff_coins enable row level security;
alter table public.ff_coin_log enable row level security;
