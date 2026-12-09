-- Call It: full database schema for a fresh Supabase project.
-- Rebuilt from src/integrations/supabase/types.ts and the server code when moving off Lovable Cloud.
-- Paste into the Supabase SQL editor and run once. Safe to re-run (everything is "if not exists" / "or replace").
--
-- Every table has row level security on and no policies: the browser never talks to the database.
-- All reads and writes go through server functions using the service role key, which bypasses RLS.

create extension if not exists pgcrypto;

-- CoinGecko answers, cached for 30 seconds (see src/lib/cg.server.ts).
create table if not exists public.cg_cache (
  cache_key text primary key,
  payload jsonb not null,
  fetched_at timestamptz not null default now()
);

-- The "long tail of the day" token. Older column names are kept nullable for compatibility.
create table if not exists public.daily_token (
  date date primary key,
  day date,
  token_address text not null,
  token_symbol text not null,
  symbol text,
  name text not null default '',
  pool_address text not null,
  reason text,
  created_at timestamptz not null default now()
);

create table if not exists public.rounds (
  id uuid primary key default gen_random_uuid(),
  token_symbol text not null,
  token_address text not null,
  pool_address text not null,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  p0 numeric,
  start_price numeric,
  end_price numeric,
  sigma5 numeric,
  sol_sigma5 numeric,
  real_samples integer,
  status text not null default 'upcoming',
  created_at timestamptz not null default now(),
  unique (token_address, starts_at)
);
create index if not exists rounds_token_symbol_starts_at on public.rounds (token_symbol, starts_at);
create index if not exists rounds_status_ends_at on public.rounds (status, ends_at);

create table if not exists public.round_prices (
  id uuid primary key default gen_random_uuid(),
  round_id uuid not null references public.rounds (id) on delete cascade,
  t_index integer not null check (t_index between 0 and 30),
  point_index integer,
  price numeric not null,
  is_real boolean not null default true,
  sampled_at timestamptz not null,
  recorded_at timestamptz not null default now(),
  unique (round_id, t_index)
);

create table if not exists public.players (
  id text primary key,
  display_name text not null unique,
  name_changed_at timestamptz,
  created_at timestamptz not null default now()
);
-- A wallet signs in once (src/lib/wallet-auth.ts); its player then follows it to any device.
alter table public.players add column if not exists wallet text unique;

create table if not exists public.entries (
  id uuid primary key default gen_random_uuid(),
  round_id uuid not null references public.rounds (id) on delete cascade,
  player_id text not null,
  points jsonb not null,
  base_price numeric,
  anchor_at timestamptz,
  score numeric,
  wallet text,
  commit_hash text,
  commit_sig text,
  salt text,
  verified boolean default false,
  created_at timestamptz not null default now(),
  unique (round_id, player_id)
);
create index if not exists entries_round_id on public.entries (round_id);
create index if not exists entries_player_id on public.entries (player_id);
create index if not exists entries_wallet on public.entries (wallet);

alter table public.cg_cache enable row level security;
alter table public.daily_token enable row level security;
alter table public.rounds enable row level security;
alter table public.round_prices enable row level security;
alter table public.players enable row level security;
alter table public.entries enable row level security;

-- A guest's player row, created with a name like "Teal Gecko 42" the first time.
create or replace function public.ensure_player(_id text)
returns public.players
language plpgsql
security definer
set search_path = public
as $$
declare
  adjectives text[] := array['Teal','Amber','Swift','Lucky','Bold','Quiet','Neon','Golden','Rapid','Cosmic','Sly','Brave','Misty','Solar','Lunar','Crimson'];
  animals text[] := array['Gecko','Falcon','Otter','Lynx','Mantis','Heron','Badger','Raven','Koala','Panda','Viper','Bison','Marten','Puffin','Ibex','Orca'];
  candidate text;
  row public.players;
begin
  select * into row from public.players where id = _id;
  if found then
    return row;
  end if;
  loop
    candidate := adjectives[1 + floor(random() * array_length(adjectives, 1))::int]
      || ' ' || animals[1 + floor(random() * array_length(animals, 1))::int]
      || ' ' || (10 + floor(random() * 90))::int;
    begin
      insert into public.players (id, display_name) values (_id, candidate) returning * into row;
      return row;
    exception when unique_violation then
      -- Either the name is taken (try another) or another request created this player first.
      select * into row from public.players where id = _id;
      if found then
        return row;
      end if;
    end;
  end loop;
end;
$$;

-- Top 50 by total score since _since (void rounds excluded), plus the caller's own row if lower.
create or replace function public.leaderboard(_player text, _since timestamptz)
returns table (rank bigint, display_name text, rounds bigint, total numeric, average numeric, best numeric, is_me boolean)
language sql
stable
security definer
set search_path = public
as $$
  with totals as (
    select e.player_id,
           count(*) as rounds,
           sum(e.score) as total,
           round(avg(e.score), 1) as average,
           max(e.score) as best
    from public.entries e
    join public.rounds r on r.id = e.round_id
    where e.score is not null
      and r.status = 'done'
      and r.starts_at >= _since
    group by e.player_id
  ),
  ranked as (
    select rank() over (order by t.total desc, t.best desc) as rank,
           p.display_name,
           t.rounds, t.total, t.average, t.best,
           t.player_id = _player as is_me
    from totals t
    join public.players p on p.id = t.player_id
  )
  select rank, display_name, rounds, total, average, best, is_me
  from ranked
  where rank <= 50 or is_me
  order by rank;
$$;

revoke all on function public.ensure_player(text) from public, anon, authenticated;
revoke all on function public.leaderboard(text, timestamptz) from public, anon, authenticated;
grant execute on function public.ensure_player(text) to service_role;
grant execute on function public.leaderboard(text, timestamptz) to service_role;

-- Newer Supabase projects don't grant API roles access to tables made in the SQL editor.
-- The server uses the service role, so grant it everything in public (now and for future tables).
grant usage on schema public to service_role;
grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;
grant all on all functions in schema public to service_role;
alter default privileges in schema public grant all on tables to service_role;
alter default privileges in schema public grant all on sequences to service_role;
alter default privileges in schema public grant all on functions to service_role;

-- Devnet stakes (src/lib/stakes.ts): a wallet call can carry 0.05 devnet SOL to the game's
-- treasury in its commit transaction; pots are paid out once per round (src/lib/payout.server.ts).
alter table public.entries add column if not exists stake_lamports bigint;
alter table public.entries add column if not exists stake_ok boolean;
alter table public.entries add column if not exists payout_lamports bigint;
alter table public.entries add column if not exists payout_kind text;

create table if not exists public.round_payouts (
  round_id uuid primary key references public.rounds (id) on delete cascade,
  status text not null,            -- sending | sent | unknown
  signature text,
  error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.round_payouts enable row level security;
grant all on public.round_payouts to service_role;
