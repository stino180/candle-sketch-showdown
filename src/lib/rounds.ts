// Rounds are 5 minutes long and start on every 5-minute mark of the clock.
export const ROUND_MS = 5 * 60 * 1000;
export const HISTORY_MS = 60 * 60 * 1000;
/** Lock-in closes this long before a round starts. */
export const LOCK_LEAD_MS = 60 * 1000;
/** One price point every 10 seconds: index 0 at the start, index 30 at the end. */
export const SAMPLE_MS = 10 * 1000;
export const SAMPLE_COUNT = 30;
/** A round with fewer real samples than this (of 30) is void. */
/**
 * A round needs this many real samples (of 31) to be scored. The every-minute job samples three
 * times per run (about 15 per round); viewers on the page add the rest. Gaps are filled from
 * candles and smoothed (smoothStale).
 */
export const MIN_REAL_SAMPLES = 12;
/** A token whose expected 5-minute move is below this many % is too calm to call. */
export const CALM_SIGMA5 = 0.2;

/** Start time of the next round that has not begun yet. */
export function nextRoundStart(now: number): number {
  return (Math.floor(now / ROUND_MS) + 1) * ROUND_MS;
}

/** Start time of the round that is running now. */
export function currentRoundStart(now: number): number {
  return Math.floor(now / ROUND_MS) * ROUND_MS;
}

export function isRoundStart(time: number): boolean {
  return Number.isInteger(time) && time % ROUND_MS === 0;
}

/** The moment lock-in closes for a round. */
export function lockTime(roundStart: number): number {
  return roundStart - LOCK_LEAD_MS;
}

/**
 * How long before lock-in closes the page already moves on to the following round, so nobody is
 * offered a window they cannot make: a guest's call travels in a few seconds, a wallet call also
 * waits for the player to approve and for devnet to confirm.
 */
export const LOCK_MARGIN_MS = { guest: 20 * 1000, wallet: 45 * 1000 } as const;

/** Start time of the nearest round that still accepts calls, closing `marginMs` early. */
export function openRoundStart(now: number, marginMs = 0): number {
  const next = nextRoundStart(now);
  return now < lockTime(next) - marginMs ? next : next + ROUND_MS;
}

/**
 * A call is accepted for the nearest round whose lock has not closed, or the one after it (where a
 * page that rolled over early by its margin sends it). Both are still in the future.
 */
export function canLockIn(roundStart: number, now: number): boolean {
  if (!isRoundStart(roundStart)) return false;
  const open = openRoundStart(now);
  return roundStart === open || roundStart === open + ROUND_MS;
}

export type RoundPhase = "open" | "locked" | "live" | "done";

export function roundPhase(roundStart: number, now: number): RoundPhase {
  if (now < lockTime(roundStart)) return "open";
  if (now < roundStart) return "locked";
  if (now < roundStart + ROUND_MS) return "live";
  return "done";
}

export function formatCountdown(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${s.toString().padStart(2, "0")}`;
}

/**
 * The closes of the last 60 one-minute candles that finished before the start, plus the
 * close before them as the baseline for the first return.
 */
export function closesBefore(candles: { t: number; close: number }[], roundStart: number): number[] {
  return candles
    .filter((c) => c.t + 60_000 <= roundStart)
    .sort((a, b) => a.t - b.t)
    .slice(-61)
    .map((c) => c.close);
}

/**
 * Expected 5-minute move in %: the standard deviation of the 1-minute % returns between
 * consecutive closes, times sqrt(5). Null when there are too few candles to tell.
 */
export function sigma5(closes: number[]): number | null {
  const returns: number[] = [];
  for (let i = 1; i < closes.length; i++) {
    const prev = closes[i - 1];
    const cur = closes[i];
    if (prev === undefined || cur === undefined || !(prev > 0) || !Number.isFinite(cur)) continue;
    returns.push((cur / prev - 1) * 100);
  }
  if (returns.length < 2) return null;
  const mean = returns.reduce((sum, r) => sum + r, 0) / returns.length;
  const variance = returns.reduce((sum, r) => sum + (r - mean) ** 2, 0) / (returns.length - 1);
  return Math.sqrt(variance) * Math.sqrt(5);
}

/** Unknown volatility never blocks a round; only a measured calm token does. */
export function isTooCalm(sigma: number | null): boolean {
  return sigma !== null && sigma < CALM_SIGMA5;
}

/** Which sample a moment belongs to, or null outside the round (10 s of grace after the end). */
export function sampleIndex(elapsedMs: number): number | null {
  if (elapsedMs < 0 || elapsedMs > ROUND_MS + SAMPLE_MS) return null;
  return Math.min(SAMPLE_COUNT, Math.floor(elapsedMs / SAMPLE_MS));
}

export type Sample = { index: number; price: number };
export type FilledSample = Sample & { real: boolean };

/**
 * All 31 points of a finished round. Recorded samples are kept; each gap is a straight line
 * between the nearest known prices around it, where known prices are the recorded samples and
 * the 1-minute candle closes (given by milliseconds into the round). Null with nothing to go on.
 */
export function fillSamples(real: Sample[], closes: { ms: number; price: number }[]): FilledSample[] | null {
  const known = new Map<number, number>();
  for (const c of closes) {
    if (c.ms >= 0 && c.ms <= ROUND_MS && c.ms % SAMPLE_MS === 0) known.set(c.ms / SAMPLE_MS, c.price);
  }
  const recorded = new Set<number>();
  for (const s of real) {
    if (!Number.isInteger(s.index) || s.index < 0 || s.index > SAMPLE_COUNT) continue;
    known.set(s.index, s.price);
    recorded.add(s.index);
  }
  if (known.size === 0) return null;
  const anchors = [...known.entries()].sort((a, b) => a[0] - b[0]);
  const out: FilledSample[] = [];
  for (let index = 0; index <= SAMPLE_COUNT; index++) {
    const exact = known.get(index);
    if (exact !== undefined) {
      out.push({ index, price: exact, real: recorded.has(index) });
      continue;
    }
    const before = anchors.filter(([i]) => i < index).at(-1);
    const after = anchors.find(([i]) => i > index);
    let price: number;
    if (before && after) {
      price = before[1] + ((after[1] - before[1]) * (index - before[0])) / (after[0] - before[0]);
    } else {
      const only = before ?? after;
      if (!only) return null;
      price = only[1];
    }
    out.push({ index, price, real: false });
  }
  return out;
}

/**
 * CoinGecko refreshes a pool's price every 10 s on paid plans but only every 60 s on Demo, so
 * 10-second samples can repeat one price several times and then jump: a staircase, not a market.
 * Within each run of repeats the price is only known to have changed somewhere before the next
 * new value, so the run is drawn as a straight line from its first sample to that next value.
 * A run that reaches the end of the round stays flat (nothing after it to aim for).
 */
export function smoothStale(prices: number[]): number[] {
  const out = [...prices];
  let start = 0;
  while (start < prices.length) {
    let end = start;
    while (end + 1 < prices.length && prices[end + 1] === prices[start]) end++;
    const next = end + 1;
    if (end > start && next < prices.length) {
      for (let i = start + 1; i <= end; i++) {
        const from = prices[start] as number;
        const to = prices[next] as number;
        out[i] = from + ((to - from) * (i - start)) / (next - start);
      }
    }
    start = next;
  }
  return out;
}

/** Counts the real samples among the 30 player points (index 0 is the baseline, not a point). */
export function countRealPoints(indexes: number[]): number {
  return new Set(indexes.filter((i) => Number.isInteger(i) && i >= 1 && i <= SAMPLE_COUNT)).size;
}

export function roundOutcome(realPoints: number): "done" | "void" {
  return realPoints >= MIN_REAL_SAMPLES ? "done" : "void";
}
