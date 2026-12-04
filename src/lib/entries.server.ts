import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { findPool, findToken, loadPrice } from "./cg.server";
import { currentVolatility } from "./round-engine.server";
import { ROUND_MS, SAMPLE_COUNT, canLockIn, isTooCalm, isRoundStart, lockTime } from "./rounds";
import { scoreEntry, type ScoreBreakdown } from "./score";
import { SOL_MINT } from "./tokens";
import { STROKE_POINTS } from "./stroke";

export type ActiveEntry = { roundStart: number; points: number[]; basePrice: number | null; anchorAt: number };
export type LockInResult =
  | { ok: true; entry: ActiveEntry }
  | { ok: false; error: "locked" | "too_calm" | "already_entered" | "unknown_token" | "failed" };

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
  // A call is only accepted for the nearest round, up to 60 seconds before it starts.
  if (!canLockIn(input.roundStart, now)) return { ok: false, error: "locked" };
  const token = await findToken(input.slug);
  if (!token) return { ok: false, error: "unknown_token" };
  // A token that barely moves gets no round.
  const volatility = await currentVolatility(now);
  if (isTooCalm(volatility[token.address] ?? null)) return { ok: false, error: "too_calm" };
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
  if (anchorAt >= lockTime(input.roundStart)) return { ok: false, error: "locked" };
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

// base_price is the price when the player locked in, kept for display only: points are % change from the round's p0.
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

export type EntryResult = { status: string | null; result: ScoreBreakdown | null };

/** The player's saved score for a finished round, with the breakdown behind it. */
export async function findEntryResult(slug: string, playerId: string, roundStart: number): Promise<EntryResult> {
  const none: EntryResult = { status: null, result: null };
  if (!isRoundStart(roundStart)) return none;
  const token = await findToken(slug);
  if (!token) return none;
  const { data: round } = await supabaseAdmin
    .from("rounds")
    .select("id, status, sigma5, sol_sigma5")
    .eq("token_address", token.address)
    .eq("starts_at", new Date(roundStart).toISOString())
    .maybeSingle();
  if (!round) return none;
  if (round.status !== "done") return { status: round.status, result: null };
  const [{ data: entry }, { data: rows }] = await Promise.all([
    supabaseAdmin.from("entries").select("points, score").eq("round_id", round.id).eq("player_id", playerId).maybeSingle(),
    supabaseAdmin.from("round_prices").select("t_index, price").eq("round_id", round.id).order("t_index"),
  ]);
  const points = entry ? readPoints(entry.points) : null;
  if (!entry || entry.score === null || !points) return { status: round.status, result: null };
  const prices = (rows ?? []).filter((r) => r.t_index >= 0 && r.t_index <= SAMPLE_COUNT).map((r) => Number(r.price));
  const breakdown = scoreEntry({
    status: round.status,
    prices,
    points,
    sigma5: round.sigma5 === null ? null : Number(round.sigma5),
    solSigma5: round.sol_sigma5 === null ? null : Number(round.sol_sigma5),
    isSol: token.address === SOL_MINT,
  });
  // The saved score is the one that counts; the breakdown explains it.
  return { status: round.status, result: breakdown ? { ...breakdown, score: Number(entry.score) } : null };
}
