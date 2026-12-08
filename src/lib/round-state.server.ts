import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { findToken } from "./cg.server";
import { finalizeRound, sampleRound } from "./round-engine.server";
import { isRoundStart, ROUND_MS, SAMPLE_MS, smoothStale } from "./rounds";

export type RoundState = {
  /** The round's shared baseline: the price at its start (t_index 0). */
  p0: number | null;
  status: string | null;
  prices: { ms: number; price: number }[];
};

const EMPTY: RoundState = { p0: null, status: null, prices: [] };

// Samples only trusted CoinGecko prices. Browser-supplied prices are never accepted.
export async function observeRound(slug: string, roundStart: number): Promise<RoundState> {
  const now = Date.now();
  if (!isRoundStart(roundStart) || roundStart > now + ROUND_MS * 2 || roundStart < now - ROUND_MS * 2) return EMPTY;
  const token = await findToken(slug);
  if (!token) return EMPTY;
  const find = () =>
    supabaseAdmin.from("rounds").select("id, p0, status")
      .eq("token_address", token.address).eq("starts_at", new Date(roundStart).toISOString()).maybeSingle();
  const { data: row } = await find();
  if (!row) return EMPTY;
  let round = { id: row.id, p0: row.p0 === null ? null : Number(row.p0), status: row.status };
  if (now >= roundStart && (round.status === "upcoming" || round.status === "live")) {
    await sampleRound(round, slug, roundStart, now);
    if (now >= roundStart + ROUND_MS) await finalizeRound(round, slug, roundStart);
    const { data: after } = await find();
    if (after) round = { id: after.id, p0: after.p0 === null ? null : Number(after.p0), status: after.status };
  }
  const { data: rows } = await supabaseAdmin.from("round_prices").select("t_index, price").eq("round_id", round.id).order("t_index");
  return {
    p0: round.p0,
    status: round.status,
    prices: (() => {
      const list = rows ?? [];
      const smooth = smoothStale(list.map((r) => Number(r.price)));
      return list.map((r, i) => ({ ms: r.t_index * SAMPLE_MS, price: smooth[i] ?? Number(r.price) }));
    })(),
  };
}
