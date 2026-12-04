import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { findPool, findToken, loadPrice } from "./cg.server";
import { ROUND_MS, isRoundStart } from "./rounds";
import { STROKE_POINTS } from "./stroke";

export type ActiveEntry = { roundStart: number; points: number[]; basePrice: number | null; anchorAt: number };
export type LockInResult =
  | { ok: true; entry: ActiveEntry }
  | { ok: false; error: "round_started" | "already_entered" | "unknown_token" | "failed" };

function readPoints(value: unknown): number[] | null {
  if (!Array.isArray(value) || value.length !== STROKE_POINTS) return null;
  return value.every((v) => typeof v === "number" && Number.isFinite(v)) ? (value as number[]) : null;
}

export async function saveEntry(input: {
  slug: string;
  playerId: string;
  roundStart: number;
  points: number[];
}): Promise<LockInResult> {
  const now = Date.now();
  // A prediction is only accepted for the next round, before it starts.
  if (!isRoundStart(input.roundStart) || input.roundStart <= now || input.roundStart > now + ROUND_MS) {
    return { ok: false, error: "round_started" };
  }
  const token = await findToken(input.slug);
  if (!token) return { ok: false, error: "unknown_token" };
  const pool = await findPool(input.slug);
  if (!pool) return { ok: false, error: "failed" };

  const startsAt = new Date(input.roundStart).toISOString();
  const { data: round, error: roundError } = await supabaseAdmin
    .from("rounds")
    .upsert(
      {
        token_address: token.address,
        token_symbol: token.symbol,
        pool_address: pool,
        starts_at: startsAt,
        ends_at: new Date(input.roundStart + ROUND_MS).toISOString(),
      },
      { onConflict: "token_address,starts_at" },
    )
    .select("id")
    .single();
  if (roundError || !round) {
    console.error(roundError);
    return { ok: false, error: "failed" };
  }

  const price = await loadPrice(input.slug);
  const anchorAt = Date.now();
  if (anchorAt >= input.roundStart) return { ok: false, error: "round_started" };
  const { error } = await supabaseAdmin
    .from("entries")
    .insert({ round_id: round.id, player_id: input.playerId, points: input.points, base_price: price.price, anchor_at: new Date(anchorAt).toISOString() });
  if (error) {
    if (error.code === "23505") return { ok: false, error: "already_entered" };
    console.error(error);
    return { ok: false, error: "failed" };
  }
  return { ok: true, entry: { roundStart: input.roundStart, points: input.points, basePrice: price.price, anchorAt } };
}

/** The player's entry for a round of this token that has not finished yet, if any. */
export async function findActiveEntry(slug: string, playerId: string): Promise<ActiveEntry | null> {
  const token = await findToken(slug);
  if (!token) return null;
  const { data: rounds } = await supabaseAdmin
    .from("rounds")
    .select("id, starts_at")
    .eq("token_address", token.address)
    .gt("ends_at", new Date().toISOString())
    .order("starts_at", { ascending: true });
  if (!rounds || rounds.length === 0) return null;
  const { data: entries } = await supabaseAdmin
    .from("entries")
    .select("round_id, points, base_price, anchor_at, created_at")
    .eq("player_id", playerId)
    .in(
      "round_id",
      rounds.map((r) => r.id),
    );
  for (const round of rounds) {
    const entry = entries?.find((e) => e.round_id === round.id);
    const points = entry ? readPoints(entry.points) : null;
    if (points && entry) return { roundStart: Date.parse(round.starts_at), points, basePrice: entry.base_price === null ? null : Number(entry.base_price), anchorAt: Date.parse(entry.anchor_at ?? entry.created_at) };
  }
  return null;
}
