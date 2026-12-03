CREATE TABLE public.rounds (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  token_address text NOT NULL,
  token_symbol text NOT NULL,
  starts_at timestamptz NOT NULL,
  ends_at timestamptz NOT NULL,
  start_price numeric,
  end_price numeric,
  status text NOT NULL DEFAULT 'scheduled',
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (token_address, starts_at)
);
CREATE INDEX rounds_ends_at_idx ON public.rounds (ends_at);
GRANT SELECT ON public.rounds TO anon, authenticated;
GRANT ALL ON public.rounds TO service_role;
ALTER TABLE public.rounds ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Anyone can read rounds" ON public.rounds FOR SELECT TO anon, authenticated USING (true);

CREATE TABLE public.round_prices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  round_id uuid NOT NULL REFERENCES public.rounds(id) ON DELETE CASCADE,
  point_index smallint NOT NULL CHECK (point_index BETWEEN 0 AND 29),
  price numeric NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (round_id, point_index)
);
GRANT SELECT ON public.round_prices TO anon, authenticated;
GRANT ALL ON public.round_prices TO service_role;
ALTER TABLE public.round_prices ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Anyone can read round prices" ON public.round_prices FOR SELECT TO anon, authenticated USING (true);

CREATE TABLE public.entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  round_id uuid NOT NULL REFERENCES public.rounds(id) ON DELETE CASCADE,
  player_id uuid NOT NULL,
  points jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (round_id, player_id)
);
CREATE INDEX entries_player_id_idx ON public.entries (player_id);
GRANT ALL ON public.entries TO service_role;
ALTER TABLE public.entries ENABLE ROW LEVEL SECURITY;

CREATE TABLE public.daily_token (
  day date PRIMARY KEY,
  token_address text NOT NULL,
  symbol text NOT NULL,
  name text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT ON public.daily_token TO anon, authenticated;
GRANT ALL ON public.daily_token TO service_role;
ALTER TABLE public.daily_token ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Anyone can read the daily token" ON public.daily_token FOR SELECT TO anon, authenticated USING (true);

CREATE TABLE public.cg_cache (
  cache_key text PRIMARY KEY,
  payload jsonb NOT NULL,
  fetched_at timestamptz NOT NULL DEFAULT now()
);
GRANT ALL ON public.cg_cache TO service_role;
ALTER TABLE public.cg_cache ENABLE ROW LEVEL SECURITY;

INSERT INTO public.daily_token (day, token_address, symbol, name) VALUES
  ('2026-12-03', '7GCihgDB8fe6KNjn2MYtkzZcRjQy3t9GHdC8uHYmW2hr', 'POPCAT', 'Popcat');