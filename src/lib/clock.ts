// The browser's idea of "now", corrected to the server's clock. Rounds open and lock on the
// server's time, and a device clock that runs a minute slow would otherwise aim calls at rounds
// that have already locked. Pure apart from the module-level offset; tested in src/test/clock.test.ts.

let offsetMs = 0;

/** Server time minus device time, estimated from one round trip (assumes a symmetric trip). */
export function clockOffset(serverTime: number, sentAt: number, receivedAt: number): number {
  return serverTime - (sentAt + receivedAt) / 2;
}

export function setClockOffset(ms: number): void {
  // Ignore nonsense (a stalled request); a device can't be more than a day off and still browse.
  if (Number.isFinite(ms) && Math.abs(ms) < 86_400_000) offsetMs = ms;
}

/** Now, by the server's clock. Use this for anything about rounds. */
export function serverNow(): number {
  return Date.now() + offsetMs;
}
