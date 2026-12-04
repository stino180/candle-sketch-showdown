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
  const { data: round } = await supabaseAdmin.from("rounds").select("id, start_price")
    .eq("token_address", token.address).eq("starts_at", new Date(roundStart).toISOString()).maybeSingle();
  if (!round) return { prices: [] };
  const elapsed = now - roundStart;
  if (elapsed >= 0 && elapsed <= ROUND_MS + 10_000) {
    const latest = await loadPrice(slug);
    if (latest.price !== null) {
      if (round.start_price === null) {
        await supabaseAdmin.from("rounds").update({ start_price: latest.price, status: "live" }).eq("id", round.id).is("start_price", null);
      }
      const index = Math.min(29, Math.floor(elapsed / 10_000) - 1);
      if (index >= 0) {
        await supabaseAdmin.from("round_prices").upsert({
          round_id: round.id, point_index: index, price: latest.price,
          recorded_at: new Date(roundStart + (index + 1) * 10_000).toISOString(),
        }, { onConflict: "round_id,point_index", ignoreDuplicates: true });
      }
      if (elapsed >= ROUND_MS) {
        await supabaseAdmin.from("rounds").update({ status: "finished", end_price: latest.price }).eq("id", round.id);
      }
    }
  }
  const { data: rows } = await supabaseAdmin.from("round_prices").select("point_index, price").eq("round_id", round.id).order("point_index");
  return { prices: (rows ?? []).map((row) => ({ ms: (row.point_index + 1) * 10_000, price: Number(row.price) })) };
}
