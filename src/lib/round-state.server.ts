import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { findToken, loadPrice } from "./cg.server";
import { isRoundStart, ROUND_MS } from "./rounds";

export type RoundState = { prices: { ms: number; price: number }[] };

// Samples only trusted CoinGecko prices. Browser-supplied prices are never accepted.
export async function observeRound(slug: string, roundStart: number): Promise<RoundState> {
  const now = Date.now();
  if (!isRoundStart(roundStart) || roundStart > now + ROUND_MS || roundStart < now - ROUND_MS * 2) return { prices: [] };
  const token = await findToken(slug);
  if (!token) return { prices: [] };
  const { data: round } = await supabaseAdmin.from("rounds").select("id, p0")
    .eq("token_address", token.address).eq("starts_at", new Date(roundStart).toISOString()).maybeSingle();
  if (!round) return { prices: [] };
  const elapsed = now - roundStart;
  if (elapsed >= 0 && elapsed <= ROUND_MS + 10_000) {
    const latest = await loadPrice(slug);
    if (latest.price !== null) {
      if (round.p0 === null) {
        await supabaseAdmin.from("rounds").update({ p0: latest.price, status: "live" }).eq("id", round.id).is("p0", null);
      }
      const index = Math.min(30, Math.floor(elapsed / 10_000));
      if (index >= 0) {
        await supabaseAdmin.from("round_prices").upsert({
          round_id: round.id, point_index: Math.max(0, index - 1), t_index: index, price: latest.price,
          sampled_at: new Date(now).toISOString(),
        }, { onConflict: "round_id,t_index", ignoreDuplicates: true });
      }
      if (elapsed >= ROUND_MS) {
        await supabaseAdmin.from("rounds").update({ status: "done", end_price: latest.price }).eq("id", round.id);
      }
    }
  }
  const { data: rows } = await supabaseAdmin.from("round_prices").select("t_index, price").eq("round_id", round.id).order("t_index");
  return { prices: (rows ?? []).map((row) => ({ ms: row.t_index * 10_000, price: Number(row.price) })) };
}
