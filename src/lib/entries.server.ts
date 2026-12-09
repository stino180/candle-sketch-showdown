import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { findPool, findToken, loadPrice } from "./cg.server";
import { currentVolatility } from "./round-engine.server";
import { ROUND_MS, SAMPLE_COUNT, canLockIn, isTooCalm, isRoundStart, lockTime } from "./rounds";
import { scoreEntry, type ScoreBreakdown } from "./score";
import { SOL_MINT } from "./tokens";
import { STROKE_POINTS } from "./stroke";
import { canonicalPoints, commitHash, commitMessage, memoText } from "./commit";
import { stakePaid, verifyCommit } from "./commit.server";
import { STAKE_LAMPORTS } from "./stakes";

export type CommitInfo = { wallet: string; signature: string; verified: boolean };
export type ActiveEntry = { roundStart: number; points: number[]; basePrice: number | null; anchorAt: number; commit: CommitInfo | null };
export type LockInResult =
  | { ok: true; entry: ActiveEntry }
  | { ok: false; error: "locked" | "too_calm" | "already_entered" | "unknown_token" | "failed" | "commit_invalid" };

function readPoints(value: unknown): number[] | null {
  if (!Array.isArray(value) || value.length !== STROKE_POINTS) return null;
  return value.every((v) => typeof v === "number" && Number.isFinite(v)) ? (value as number[]) : null;
}

export async function saveEntry(input: {
  slug: string;
  playerId: string;
  roundStart: number;
  points: number[];
  /** A wallet player's devnet commit: who signed, the secret salt, and the transaction. */
  commit?: { wallet: string; salt: string; signature: string } | undefined;
  /** The commit transaction also sends STAKE_LAMPORTS devnet SOL to the treasury. */
  stake?: boolean | undefined;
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

  // The call is judged by when it arrived (checked above), not by how long the price lookup took.
  const price = await loadPrice(input.slug);
  const anchorAt = Date.now();
  const points = canonicalPoints(input.points);
  const hash = input.commit
    ? await commitHash({ slug: input.slug, roundStart: input.roundStart, wallet: input.commit.wallet, points, salt: input.commit.salt })
    : null;
  const { data: saved, error } = await supabaseAdmin
    .from("entries")
    .insert({
      round_id: round.id,
      player_id: input.playerId,
      points,
      base_price: price.price,
      anchor_at: new Date(anchorAt).toISOString(),
      ...(input.commit && hash
        ? { wallet: input.commit.wallet, salt: input.commit.salt, commit_sig: input.commit.signature, commit_hash: hash, verified: false }
        : {}),
      ...(input.commit && input.stake ? { stake_lamports: STAKE_LAMPORTS } : {}),
    })
    .select("id")
    .single();
  if (error || !saved) {
    if (error?.code === "23505") return { ok: false, error: "already_entered" };
    console.error(error);
    return { ok: false, error: "failed" };
  }

  let commit: CommitInfo | null = null;
  if (input.commit && hash) {
    // The entry is saved in time; now check the onchain commit. A transaction devnet hasn't shown
    // yet stays pending and is settled again before scoring. A wrong one removes the entry.
    const check = await verifyCommit(input.commit.signature, {
      wallet: input.commit.wallet,
      memo: memoText(hash),
      deadline: lockTime(input.roundStart),
    });
    if (check !== "verified" && check !== "pending") {
      await supabaseAdmin.from("entries").delete().eq("id", saved.id);
      return { ok: false, error: "commit_invalid" };
    }
    if (check === "verified") {
      const staked = input.stake ? await stakePaid(input.commit.signature, input.commit.wallet) : false;
      await supabaseAdmin.from("entries").update({ verified: true, ...(input.stake ? { stake_ok: staked } : {}) }).eq("id", saved.id);
    }
    commit = { wallet: input.commit.wallet, signature: input.commit.signature, verified: check === "verified" };
  }
  return { ok: true, entry: { roundStart: input.roundStart, points, basePrice: price.price, anchorAt, commit } };
}

export type ProofResult =
  | { ok: true; commit: CommitInfo }
  | { ok: false; error: "locked" | "no_entry" | "already_committed" | "commit_invalid" | "failed" };

/**
 * Adds an onchain commit to a call that was locked in as a guest, as long as the round hasn't
 * locked yet. The points can't change: the commit hashes the call already saved. A commit that
 * doesn't check out is removed again; the call itself stays.
 */
export async function addProof(input: {
  playerId: string;
  slug: string;
  roundStart: number;
  commit: { wallet: string; salt: string; signature: string };
}): Promise<ProofResult> {
  if (!isRoundStart(input.roundStart) || Date.now() >= lockTime(input.roundStart)) return { ok: false, error: "locked" };
  const token = await findToken(input.slug);
  if (!token) return { ok: false, error: "no_entry" };
  const { data: round } = await supabaseAdmin
    .from("rounds")
    .select("id")
    .eq("token_address", token.address)
    .eq("starts_at", new Date(input.roundStart).toISOString())
    .maybeSingle();
  if (!round) return { ok: false, error: "no_entry" };
  const { data: entry } = await supabaseAdmin
    .from("entries")
    .select("id, points, commit_sig")
    .eq("round_id", round.id)
    .eq("player_id", input.playerId)
    .maybeSingle();
  const points = entry ? readPoints(entry.points) : null;
  if (!entry || !points) return { ok: false, error: "no_entry" };
  if (entry.commit_sig) return { ok: false, error: "already_committed" };

  const hash = await commitHash({ slug: input.slug, roundStart: input.roundStart, wallet: input.commit.wallet, points, salt: input.commit.salt });
  const { data: claimed, error } = await supabaseAdmin
    .from("entries")
    .update({ wallet: input.commit.wallet, salt: input.commit.salt, commit_sig: input.commit.signature, commit_hash: hash, verified: false })
    .eq("id", entry.id)
    .is("commit_sig", null)
    .select("id")
    .maybeSingle();
  if (error || !claimed) {
    if (error) console.error(error);
    return { ok: false, error: error ? "failed" : "already_committed" };
  }
  const check = await verifyCommit(input.commit.signature, { wallet: input.commit.wallet, memo: memoText(hash), deadline: lockTime(input.roundStart) });
  if (check !== "verified" && check !== "pending") {
    await supabaseAdmin
      .from("entries")
      .update({ wallet: null, salt: null, commit_sig: null, commit_hash: null, verified: null })
      .eq("id", entry.id);
    return { ok: false, error: "commit_invalid" };
  }
  if (check === "verified") await supabaseAdmin.from("entries").update({ verified: true }).eq("id", entry.id);
  return { ok: true, commit: { wallet: input.commit.wallet, signature: input.commit.signature, verified: check === "verified" } };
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
    .select("round_id, points, base_price, anchor_at, created_at, wallet, commit_sig, verified")
    .eq("player_id", playerId)
    .in(
      "round_id",
      rounds.map((r) => r.id),
    );
  for (const round of rounds) {
    const entry = entries?.find((e) => e.round_id === round.id);
    const points = entry ? readPoints(entry.points) : null;
    if (points && entry)
      return {
        roundStart: Date.parse(round.starts_at),
        points,
        basePrice: entry.base_price === null ? null : Number(entry.base_price),
        anchorAt: Date.parse(entry.anchor_at ?? entry.created_at),
        commit: entry.wallet && entry.commit_sig ? { wallet: entry.wallet, signature: entry.commit_sig, verified: entry.verified === true } : null,
      };
  }
  return null;
}

/** After the round, everything needed to check the commit by hand. */
export type RevealedCommit = CommitInfo & { hash: string; salt: string; message: string };
export type EntryResult = { status: string | null; result: ScoreBreakdown | null; commit?: RevealedCommit | null };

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
    supabaseAdmin.from("entries").select("points, score, wallet, salt, commit_sig, commit_hash, verified").eq("round_id", round.id).eq("player_id", playerId).maybeSingle(),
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
  // The salt is revealed only now that the round is over.
  const commit: RevealedCommit | null =
    entry.wallet && entry.salt && entry.commit_sig && entry.commit_hash
      ? {
          wallet: entry.wallet,
          signature: entry.commit_sig,
          verified: entry.verified === true,
          hash: entry.commit_hash,
          salt: entry.salt,
          message: commitMessage({ slug, roundStart, wallet: entry.wallet, points, salt: entry.salt }),
        }
      : null;
  return { status: round.status, result: breakdown ? { ...breakdown, score: Number(entry.score) } : null, commit };
}

/** One of the player's calls, for the My rounds page. */
export type MyRound = {
  symbol: string;
  slug: string | null;
  roundStart: number;
  /** upcoming / live, or done / void once settled. */
  status: string;
  points: number[];
  /** The real line in % from p0, one value per point (null until the round has prices). */
  real: (number | null)[] | null;
  score: number | null;
  commit: { signature: string; verified: boolean } | null;
  /** Devnet stake: what was staked (once the transfer checked out) and what came back. */
  stake: { lamports: number; payout: number | null; kind: string | null } | null;
};

export async function listMyRounds(playerId: string): Promise<MyRound[]> {
  const { data: entries, error } = await supabaseAdmin
    .from("entries")
    .select("points, score, commit_sig, verified, stake_ok, stake_lamports, payout_lamports, payout_kind, rounds!inner(id, token_symbol, token_address, starts_at, status)")
    .eq("player_id", playerId)
    .order("created_at", { ascending: false })
    .limit(50);
  if (error) {
    console.error(error);
    return [];
  }
  const rows = (entries ?? []).map((e) => ({ ...e, round: Array.isArray(e.rounds) ? e.rounds[0] : e.rounds }));
  const roundIds = rows.map((r) => r.round?.id).filter((id): id is string => typeof id === "string");

  // Every recorded price for those rounds, to draw the real line next to the player's.
  const prices = new Map<string, Map<number, number>>();
  if (roundIds.length) {
    const { data: samples } = await supabaseAdmin
      .from("round_prices")
      .select("round_id, t_index, price")
      .in("round_id", roundIds);
    for (const s of samples ?? []) {
      const byIndex = prices.get(s.round_id) ?? new Map<number, number>();
      byIndex.set(s.t_index, Number(s.price));
      prices.set(s.round_id, byIndex);
    }
  }

  const { boardTokens } = await import("./cg.server");
  const tokens = await boardTokens().catch(() => []);
  return rows.flatMap((row) => {
    const round = row.round;
    const points = readPoints(row.points);
    if (!round || !points) return [];
    const byIndex = prices.get(round.id);
    const p0 = byIndex?.get(0);
    const real = p0
      ? Array.from({ length: SAMPLE_COUNT }, (_, i) => {
          const p = byIndex?.get(i + 1);
          return p === undefined ? null : 100 * (p / p0 - 1);
        })
      : null;
    return [
      {
        symbol: round.token_symbol,
        slug: tokens.find((t) => t.address === round.token_address)?.slug ?? null,
        roundStart: Date.parse(round.starts_at),
        status: round.status,
        points,
        real,
        score: row.score === null ? null : Number(row.score),
        commit: row.commit_sig ? { signature: row.commit_sig, verified: row.verified === true } : null,
        stake:
          row.stake_ok && row.stake_lamports
            ? {
                lamports: Number(row.stake_lamports),
                payout: row.payout_lamports === null ? null : Number(row.payout_lamports),
                kind: row.payout_kind,
              }
            : null,
      },
    ];
  });
}
