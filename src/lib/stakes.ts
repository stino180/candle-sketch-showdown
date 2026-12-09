// Devnet stakes: pure rules for who gets what from a round's pot. No real money: devnet SOL only.
// Tested in src/test/stakes.test.ts; payouts are sent by src/lib/payout.server.ts.

export const LAMPORTS_PER_SOL = 1_000_000_000;
/** One stake per call: 0.05 devnet SOL. */
export const STAKE_LAMPORTS = 50_000_000;
/** The game's devnet wallet. Stakes go here; the server pays pots out of it. */
export const TREASURY_ADDRESS = "GQ39fG17AMv8vVpTkWmKFURbWF5TGw67ckzyKcRP31AM";

export type Staker = { entryId: string; wallet: string; lamports: number; score: number | null };
export type Payout = { entryId: string; wallet: string; lamports: number; kind: "win" | "refund" };

/**
 * Splits a round's pot among its stakers in proportion to score (scores above zero only).
 * Everyone gets their stake back when the round is void, when nobody scored above zero, or
 * when only one player staked (there's no one to win from). Lamports are whole numbers, so
 * the remainder of the split goes to the best score.
 */
export function splitPot(stakers: Staker[], status: "done" | "void"): Payout[] {
  if (stakers.length === 0) return [];
  const winners = stakers.filter((s) => (s.score ?? 0) > 0);
  if (status === "void" || stakers.length < 2 || winners.length === 0) {
    return stakers.map((s) => ({ entryId: s.entryId, wallet: s.wallet, lamports: s.lamports, kind: "refund" }));
  }
  const pot = stakers.reduce((sum, s) => sum + s.lamports, 0);
  const total = winners.reduce((sum, s) => sum + (s.score ?? 0), 0);
  const payouts = winners.map((s) => ({
    entryId: s.entryId,
    wallet: s.wallet,
    lamports: Math.floor((pot * (s.score ?? 0)) / total),
    kind: "win" as const,
  }));
  const paid = payouts.reduce((sum, p) => sum + p.lamports, 0);
  const best = winners.reduce((a, b) => ((b.score ?? 0) > (a.score ?? 0) ? b : a));
  const top = payouts.find((p) => p.entryId === best.entryId);
  if (top) top.lamports += pot - paid;
  return payouts;
}

export const formatSol = (lamports: number) => `${(lamports / LAMPORTS_PER_SOL).toFixed(3).replace(/\.?0+$/, "")} SOL`;
