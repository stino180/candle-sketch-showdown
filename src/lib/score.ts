// Scoring rules. i = 1..30, one point per 10 seconds; all lines are % change from p0.
import { SAMPLE_COUNT } from "./rounds";

export const MAX_BONUS = 25;
export const MAX_MULTIPLIER = 3;
export const MAX_SCORE = (100 + MAX_BONUS) * MAX_MULTIPLIER;

export type ScoreInput = {
  /** Only a round that closed as "done" is scored; void rounds give no score. */
  status: string;
  /** The round's 31 prices: index 0 is p0, index 30 the price at the end. */
  prices: number[];
  /** The player's 30 points, % change from p0. */
  points: number[];
  /** The token's expected 5-minute move in %. */
  sigma5: number | null;
  /** SOL's expected 5-minute move in % for the same round. */
  solSigma5: number | null;
  isSol: boolean;
};

export type ScoreBreakdown = {
  score: number;
  /** 0..100: how much of a flat line's error the player removed. */
  accuracy: number;
  /** 0..25 for calling the end point. */
  bonus: number;
  /** Difficulty multiplier, 1..3. */
  multiplier: number;
  /** Weighted average distance from the real line, in % points. */
  playerError: number;
  /** The same for a flat line at 0%. */
  flatError: number;
};

/** Early points count less: 0.25 at the first point, 1 at the last. */
export function weight(i: number): number {
  return 0.25 + (0.75 * (i - 1)) / (SAMPLE_COUNT - 1);
}

/** m = clamp(sigma5_token / sigma5_SOL, 1, 3); SOL's own m is 1, and so is an unknown one. */
export function difficulty(sigma: number, solSigma: number | null, isSol: boolean): number {
  if (isSol || solSigma === null || !(solSigma > 0)) return 1;
  return Math.min(MAX_MULTIPLIER, Math.max(1, sigma / solSigma));
}

/** Null when the round cannot be scored: void or unfinished, or prices or volatility missing. */
export function scoreEntry(input: ScoreInput): ScoreBreakdown | null {
  if (input.status !== "done") return null;
  const { prices, points, sigma5: sigma } = input;
  const p0 = prices[0];
  if (prices.length !== SAMPLE_COUNT + 1 || points.length !== SAMPLE_COUNT) return null;
  if (p0 === undefined || !(p0 > 0) || sigma === null || !(sigma > 0)) return null;
  if (![...prices, ...points].every(Number.isFinite)) return null;

  let weights = 0;
  let player = 0;
  let flat = 0;
  let dEnd = 0;
  let uEnd = 0;
  for (let i = 1; i <= SAMPLE_COUNT; i++) {
    const u = 100 * ((prices[i] ?? p0) / p0 - 1);
    const d = points[i - 1] ?? 0;
    const w = weight(i);
    weights += w;
    player += w * Math.abs(d - u);
    flat += w * Math.abs(u);
    dEnd = d;
    uEnd = u;
  }
  const playerError = player / weights;
  const flatError = flat / weights;
  // The floor keeps a round where the price barely moved from handing out big scores.
  const reference = Math.max(flatError, 0.5 * sigma);
  // Skill is the share of a flat line's error the player removed, so a flat line is always 0.
  // Whenever the floor is not in play this equals 1 - playerError / reference.
  const skill = Math.min(1, Math.max(0, (flatError - playerError) / reference));
  const accuracy = 100 * skill;
  const calledEnd = Math.sign(dEnd) === Math.sign(uEnd) && Math.abs(uEnd) >= 0.25 * sigma;
  // The bonus scales with accuracy up to 50%, so guessing a direction with an otherwise flat line earns nothing.
  const bonusGate = Math.min(1, accuracy / 50);
  const bonus = calledEnd ? MAX_BONUS * Math.max(0, 1 - Math.abs(dEnd - uEnd) / sigma) * bonusGate : 0;
  const multiplier = difficulty(sigma, input.solSigma5, input.isSol);
  return { score: Math.round((accuracy + bonus) * multiplier), accuracy, bonus, multiplier, playerError, flatError };
}
