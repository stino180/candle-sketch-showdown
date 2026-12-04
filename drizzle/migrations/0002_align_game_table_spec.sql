ALTER TABLE public.rounds ADD COLUMN pool_address text, ADD COLUMN p0 numeric, ADD COLUMN sigma5 numeric;
UPDATE public.rounds r SET pool_address = (SELECT c.payload -> r.token_address ->> 'pool' FROM public.cg_cache c WHERE c.payload -> r.token_address ->> 'pool' IS NOT NULL ORDER BY c.fetched_at DESC LIMIT 1), p0 = start_price;
ALTER TABLE public.rounds ALTER COLUMN pool_address SET NOT NULL;
UPDATE public.rounds SET status = CASE status WHEN 'scheduled' THEN 'upcoming' WHEN 'finished' THEN 'done' ELSE status END;
ALTER TABLE public.rounds ALTER COLUMN status SET DEFAULT 'upcoming';
ALTER TABLE public.rounds ADD CONSTRAINT rounds_status_valid CHECK (status IN ('upcoming','live','scoring','done'));
CREATE INDEX rounds_token_symbol_starts_at_idx ON public.rounds (token_symbol, starts_at);
COMMENT ON COLUMN public.rounds.start_price IS 'DEPRECATED: replaced by p0; synchronized for existing clients.';

ALTER TABLE public.round_prices ADD COLUMN t_index integer, ADD COLUMN sampled_at timestamptz;
UPDATE public.round_prices SET t_index = point_index + 1, sampled_at = recorded_at;
ALTER TABLE public.round_prices ALTER COLUMN t_index SET NOT NULL, ALTER COLUMN sampled_at SET NOT NULL;
ALTER TABLE public.round_prices ADD CONSTRAINT round_prices_t_index_valid CHECK (t_index BETWEEN 0 AND 30);
ALTER TABLE public.round_prices ADD CONSTRAINT round_prices_round_t_index_key UNIQUE (round_id, t_index);
COMMENT ON COLUMN public.round_prices.point_index IS 'DEPRECATED: replaced by t_index; legacy indices 0..29 correspond to t_index 1..30.';
COMMENT ON COLUMN public.round_prices.recorded_at IS 'DEPRECATED: replaced by sampled_at; synchronized for existing clients.';

ALTER TABLE public.entries ADD COLUMN wallet text, ADD COLUMN commit_hash text, ADD COLUMN commit_sig text, ADD COLUMN salt text, ADD COLUMN verified boolean DEFAULT false, ADD COLUMN score numeric;
CREATE INDEX entries_round_id_idx ON public.entries (round_id);
CREATE INDEX entries_wallet_idx ON public.entries (wallet);
ALTER TABLE public.entries ADD CONSTRAINT entries_thirty_points CHECK (jsonb_typeof(points) = 'array' AND jsonb_array_length(points) = 30) NOT VALID;
ALTER TABLE public.entries VALIDATE CONSTRAINT entries_thirty_points;

ALTER TABLE public.daily_token ADD COLUMN date date, ADD COLUMN token_symbol text, ADD COLUMN pool_address text, ADD COLUMN reason text;
UPDATE public.daily_token d SET date = day, token_symbol = symbol, pool_address = (SELECT c.payload -> d.token_address ->> 'pool' FROM public.cg_cache c WHERE c.payload -> d.token_address ->> 'pool' IS NOT NULL ORDER BY c.fetched_at DESC LIMIT 1);
ALTER TABLE public.daily_token ALTER COLUMN date SET NOT NULL, ALTER COLUMN token_symbol SET NOT NULL, ALTER COLUMN pool_address SET NOT NULL;
ALTER TABLE public.daily_token ADD CONSTRAINT daily_token_date_key UNIQUE (date);
COMMENT ON COLUMN public.daily_token.day IS 'DEPRECATED: use date; original primary key retained for compatibility.';
COMMENT ON COLUMN public.daily_token.symbol IS 'DEPRECATED: replaced by token_symbol; synchronized for existing clients.';

CREATE FUNCTION public.sync_game_spec_fields() RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF TG_TABLE_NAME = 'rounds' THEN
    IF NEW.pool_address IS NULL THEN
      SELECT c.payload -> NEW.token_address ->> 'pool' INTO NEW.pool_address FROM public.cg_cache c WHERE c.payload -> NEW.token_address ->> 'pool' IS NOT NULL ORDER BY c.fetched_at DESC LIMIT 1;
    END IF;
    IF NEW.status = 'scheduled' THEN NEW.status := 'upcoming'; ELSIF NEW.status = 'finished' THEN NEW.status := 'done'; END IF;
    IF TG_OP = 'INSERT' THEN
      NEW.p0 := COALESCE(NEW.p0, NEW.start_price); NEW.start_price := NEW.p0;
    ELSIF NEW.p0 IS DISTINCT FROM OLD.p0 THEN NEW.start_price := NEW.p0;
    ELSIF NEW.start_price IS DISTINCT FROM OLD.start_price THEN NEW.p0 := NEW.start_price;
    END IF;
    IF NEW.ends_at <> NEW.starts_at + interval '5 minutes' THEN RAISE EXCEPTION 'Rounds must last five minutes' USING ERRCODE = '23514'; END IF;
  ELSIF TG_TABLE_NAME = 'round_prices' THEN
    IF TG_OP = 'INSERT' THEN
      NEW.t_index := COALESCE(NEW.t_index, NEW.point_index + 1);
      NEW.point_index := COALESCE(NEW.point_index, GREATEST(0, NEW.t_index - 1));
      NEW.sampled_at := COALESCE(NEW.sampled_at, NEW.recorded_at);
      NEW.recorded_at := NEW.sampled_at;
    ELSE
      IF NEW.t_index IS DISTINCT FROM OLD.t_index THEN NEW.point_index := GREATEST(0, NEW.t_index - 1);
      ELSIF NEW.point_index IS DISTINCT FROM OLD.point_index THEN NEW.t_index := NEW.point_index + 1; END IF;
      IF NEW.sampled_at IS DISTINCT FROM OLD.sampled_at THEN NEW.recorded_at := NEW.sampled_at;
      ELSIF NEW.recorded_at IS DISTINCT FROM OLD.recorded_at THEN NEW.sampled_at := NEW.recorded_at; END IF;
    END IF;
  ELSIF TG_TABLE_NAME = 'daily_token' THEN
    IF TG_OP = 'INSERT' THEN
      NEW.date := COALESCE(NEW.date, NEW.day); NEW.day := NEW.date;
      NEW.token_symbol := COALESCE(NEW.token_symbol, NEW.symbol); NEW.symbol := NEW.token_symbol;
      NEW.name := COALESCE(NEW.name, NEW.token_symbol);
    ELSE
      IF NEW.date IS DISTINCT FROM OLD.date THEN NEW.day := NEW.date;
      ELSIF NEW.day IS DISTINCT FROM OLD.day THEN NEW.date := NEW.day; END IF;
      IF NEW.token_symbol IS DISTINCT FROM OLD.token_symbol THEN NEW.symbol := NEW.token_symbol;
      ELSIF NEW.symbol IS DISTINCT FROM OLD.symbol THEN NEW.token_symbol := NEW.symbol; END IF;
    END IF;
    IF NEW.pool_address IS NULL THEN
      SELECT c.payload -> NEW.token_address ->> 'pool' INTO NEW.pool_address FROM public.cg_cache c WHERE c.payload -> NEW.token_address ->> 'pool' IS NOT NULL ORDER BY c.fetched_at DESC LIMIT 1;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.sync_game_spec_fields() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER rounds_sync_spec BEFORE INSERT OR UPDATE ON public.rounds FOR EACH ROW EXECUTE FUNCTION public.sync_game_spec_fields();
CREATE TRIGGER prices_sync_spec BEFORE INSERT OR UPDATE ON public.round_prices FOR EACH ROW EXECUTE FUNCTION public.sync_game_spec_fields();
CREATE TRIGGER daily_sync_spec BEFORE INSERT OR UPDATE ON public.daily_token FOR EACH ROW EXECUTE FUNCTION public.sync_game_spec_fields();

CREATE FUNCTION public.validate_entry_points() RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF jsonb_typeof(NEW.points) <> 'array' OR jsonb_array_length(NEW.points) <> 30 THEN RAISE EXCEPTION 'Entries require 30 points' USING ERRCODE = '23514'; END IF;
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(NEW.points) p WHERE jsonb_typeof(p) <> 'number') THEN RAISE EXCEPTION 'Entry points must be numbers' USING ERRCODE = '23514'; END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.validate_entry_points() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER entries_validate_points BEFORE INSERT OR UPDATE OF points ON public.entries FOR EACH ROW EXECUTE FUNCTION public.validate_entry_points();
GRANT SELECT ON public.rounds, public.round_prices, public.daily_token TO anon, authenticated;
GRANT ALL ON public.rounds, public.round_prices, public.entries, public.daily_token TO service_role;
REVOKE ALL ON public.entries FROM anon, authenticated;