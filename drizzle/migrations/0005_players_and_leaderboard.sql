CREATE TABLE public.players (
  id uuid PRIMARY KEY,
  display_name text NOT NULL CHECK (display_name ~ '^[A-Za-z0-9 ]{3,20}$'),
  name_changed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT ALL ON public.players TO service_role;
ALTER TABLE public.players ENABLE ROW LEVEL SECURITY;
CREATE UNIQUE INDEX players_display_name_key ON public.players (lower(display_name));
CREATE INDEX IF NOT EXISTS entries_player_id_idx ON public.entries (player_id);

CREATE OR REPLACE FUNCTION public.ensure_player(_id uuid)
RETURNS public.players
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  p public.players;
  adj text[] := ARRAY['Teal','Neon','Lucky','Sly','Bold','Zesty','Cosmic','Rowdy','Mint','Fuzzy','Turbo','Sunny','Salty','Jolly','Spicy','Mellow','Electric','Golden','Giddy','Breezy','Plucky','Dizzy','Snappy','Velvet'];
  ani text[] := ARRAY['Gecko','Otter','Falcon','Badger','Lynx','Panda','Moose','Heron','Shark','Koala','Viper','Raven','Yak','Bison','Lemur','Mantis','Walrus','Ferret','Toucan','Gopher','Marmot','Puffin','Iguana','Wombat'];
  n int;
BEGIN
  SELECT * INTO p FROM public.players WHERE id = _id;
  IF FOUND THEN RETURN p; END IF;
  FOR i IN 1..30 LOOP
    n := CASE WHEN i <= 10 THEN 10 + floor(random() * 90)::int ELSE 100 + floor(random() * 9900)::int END;
    BEGIN
      INSERT INTO public.players (id, display_name)
      VALUES (_id, adj[1 + floor(random() * array_length(adj, 1))::int] || ' ' || ani[1 + floor(random() * array_length(ani, 1))::int] || ' ' || n)
      ON CONFLICT (id) DO NOTHING
      RETURNING * INTO p;
      IF NOT FOUND THEN SELECT * INTO p FROM public.players WHERE id = _id; END IF;
      RETURN p;
    EXCEPTION WHEN unique_violation THEN
      NULL;
    END;
  END LOOP;
  RAISE EXCEPTION 'could not name player';
END $$;
REVOKE EXECUTE ON FUNCTION public.ensure_player(uuid) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ensure_player(uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.leaderboard(_since timestamptz, _player uuid)
RETURNS TABLE (rank bigint, display_name text, rounds bigint, total numeric, average numeric, best numeric, is_me boolean)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH totals AS (
    SELECT e.player_id, count(*) AS rounds, sum(e.score) AS total, avg(e.score) AS average, max(e.score) AS best
    FROM public.entries e
    JOIN public.rounds r ON r.id = e.round_id
    WHERE r.status = 'done' AND e.score IS NOT NULL AND (_since IS NULL OR r.starts_at >= _since)
    GROUP BY e.player_id
  ), ranked AS (
    SELECT t.*,
      rank() OVER (ORDER BY t.total DESC) AS rnk,
      row_number() OVER (ORDER BY t.total DESC, t.rounds ASC, t.player_id) AS pos
    FROM totals t
  )
  SELECT k.rnk, coalesce(p.display_name, 'Guest'), k.rounds, k.total, round(k.average, 1), k.best, k.player_id = _player
  FROM ranked k
  LEFT JOIN public.players p ON p.id = k.player_id
  WHERE k.pos <= 50 OR k.player_id = _player
  ORDER BY k.pos
$$;
REVOKE EXECUTE ON FUNCTION public.leaderboard(timestamptz, uuid) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.leaderboard(timestamptz, uuid) TO service_role;

SELECT public.ensure_player(player_id) FROM (SELECT DISTINCT player_id FROM public.entries) s;