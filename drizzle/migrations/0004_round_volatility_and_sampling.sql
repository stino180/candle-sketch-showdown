ALTER TABLE public.rounds ADD COLUMN sol_sigma5 numeric, ADD COLUMN real_samples integer;
COMMENT ON COLUMN public.rounds.sol_sigma5 IS 'SOL sigma5 for the same start time, for the difficulty multiplier';
COMMENT ON COLUMN public.rounds.real_samples IS 'How many of the 30 points (t_index 1-30) were real samples; set when the round ends';
ALTER TABLE public.round_prices ADD COLUMN is_real boolean NOT NULL DEFAULT true;
COMMENT ON COLUMN public.round_prices.is_real IS 'false when the point was filled in by interpolation after the round ended';
ALTER TABLE public.rounds DROP CONSTRAINT rounds_status_valid;
ALTER TABLE public.rounds ADD CONSTRAINT rounds_status_valid CHECK (status IN ('upcoming','live','scoring','done','void'));
CREATE INDEX rounds_status_starts_at_idx ON public.rounds (status, starts_at);