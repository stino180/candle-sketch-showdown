// Rounds are 5 minutes long and start on every 5-minute mark of the clock.
export const ROUND_MS = 5 * 60 * 1000;
export const HISTORY_MS = 60 * 60 * 1000;

/** Start time of the next round that has not begun yet. */
export function nextRoundStart(now: number): number {
  return (Math.floor(now / ROUND_MS) + 1) * ROUND_MS;
}

export function isRoundStart(time: number): boolean {
  return Number.isInteger(time) && time % ROUND_MS === 0;
}

export type RoundPhase = "waiting" | "live" | "done";

export function roundPhase(roundStart: number, now: number): RoundPhase {
  if (now < roundStart) return "waiting";
  if (now < roundStart + ROUND_MS) return "live";
  return "done";
}

export function formatCountdown(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${s.toString().padStart(2, "0")}`;
}
