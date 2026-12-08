import { describe, expect, it } from "vitest";

import {
  LOCK_MARGIN_MS,
  ROUND_MS,
  canLockIn,
  closesBefore,
  countRealPoints,
  fillSamples,
  isTooCalm,
  lockTime,
  openRoundStart,
  roundOutcome,
  roundPhase,
  sampleIndex,
  sigma5,
} from "@/lib/rounds";

const start = Date.UTC(2026, 11, 4, 17, 0, 0);

describe("lock window", () => {
  it("closes 60 seconds before the round starts", () => {
    expect(lockTime(start)).toBe(start - 60_000);
    expect(canLockIn(start, start - 60_001)).toBe(true);
    expect(canLockIn(start, start - 60_000)).toBe(false);
    expect(canLockIn(start, start - 1)).toBe(false);
  });

  it("moves to the following round during the last minute", () => {
    expect(openRoundStart(start - 60_001)).toBe(start);
    expect(openRoundStart(start - 60_000)).toBe(start + ROUND_MS);
    expect(canLockIn(start + ROUND_MS, start - 30_000)).toBe(true);
  });

  it("accepts the round after the nearest one (where a page that rolled over early sends calls)", () => {
    expect(canLockIn(start + ROUND_MS, start - 120_000)).toBe(true);
  });

  it("rejects rounds two ahead and times off the 5-minute marks", () => {
    expect(canLockIn(start + 2 * ROUND_MS, start - 120_000)).toBe(false);
    expect(canLockIn(start + 1000, start - 120_000)).toBe(false);
  });

  it("rolls the page over to the following round a margin before lock-in closes", () => {
    const lock = start - 60_000;
    expect(openRoundStart(lock - LOCK_MARGIN_MS.guest - 1, LOCK_MARGIN_MS.guest)).toBe(start);
    expect(openRoundStart(lock - LOCK_MARGIN_MS.guest, LOCK_MARGIN_MS.guest)).toBe(start + ROUND_MS);
    // A wallet call needs longer, so its page moves on earlier.
    expect(openRoundStart(lock - 30_000, LOCK_MARGIN_MS.wallet)).toBe(start + ROUND_MS);
    expect(openRoundStart(lock - 30_000, LOCK_MARGIN_MS.guest)).toBe(start);
    // Whatever the page picks, the server accepts it.
    expect(canLockIn(openRoundStart(lock - 30_000, LOCK_MARGIN_MS.wallet), lock - 29_000)).toBe(true);
  });

  it("goes open, locked, live, done", () => {
    expect(roundPhase(start, start - 60_001)).toBe("open");
    expect(roundPhase(start, start - 60_000)).toBe("locked");
    expect(roundPhase(start, start)).toBe("live");
    expect(roundPhase(start, start + ROUND_MS)).toBe("done");
  });
});

describe("sigma5", () => {
  it("is the standard deviation of 1-minute % returns times sqrt(5)", () => {
    // Returns: +1%, -1%, +1%, -1% -> mean 0, sample standard deviation sqrt(4/3).
    const closes = [100, 101, 99.99, 100.9899, 99.980001];
    expect(sigma5(closes)).toBeCloseTo(Math.sqrt(4 / 3) * Math.sqrt(5), 6);
  });

  it("is zero for a flat price and unknown without enough candles", () => {
    expect(sigma5([5, 5, 5, 5])).toBe(0);
    expect(sigma5([5, 6])).toBeNull();
    expect(sigma5([])).toBeNull();
  });

  it("uses only the last 60 candles that closed before the start", () => {
    const candles = Array.from({ length: 70 }, (_, i) => ({ t: start - (70 - i) * 60_000, close: i }));
    candles.push({ t: start, close: 999 });
    const closes = closesBefore(candles, start);
    expect(closes).toHaveLength(61);
    expect(closes.at(-1)).toBe(69);
    expect(closes[0]).toBe(9);
  });
});

describe("calm gate", () => {
  it("blocks a token whose sigma5 is below 0.2%", () => {
    expect(isTooCalm(0.199)).toBe(true);
    expect(isTooCalm(0)).toBe(true);
    expect(isTooCalm(0.2)).toBe(false);
    expect(isTooCalm(1.4)).toBe(false);
  });

  it("does not block when volatility is unknown", () => {
    expect(isTooCalm(null)).toBe(false);
  });
});

describe("sampling", () => {
  it("has one sample per 10 seconds, 0 at the start and 30 at the end", () => {
    expect(sampleIndex(-1)).toBeNull();
    expect(sampleIndex(0)).toBe(0);
    expect(sampleIndex(9_999)).toBe(0);
    expect(sampleIndex(60_000)).toBe(6);
    expect(sampleIndex(ROUND_MS)).toBe(30);
    expect(sampleIndex(ROUND_MS + 10_001)).toBeNull();
  });

  it("fills gaps on a straight line between samples and minute closes", () => {
    const filled = fillSamples(
      [{ index: 0, price: 100 }, { index: 3, price: 103 }],
      [{ ms: 60_000, price: 109 }, { ms: 300_000, price: 133 }],
    );
    expect(filled).toHaveLength(31);
    expect(filled?.[1]).toEqual({ index: 1, price: 101, real: false });
    expect(filled?.[3]).toEqual({ index: 3, price: 103, real: true });
    expect(filled?.[5]).toEqual({ index: 5, price: 107, real: false });
    expect(filled?.[6]).toEqual({ index: 6, price: 109, real: false });
    expect(filled?.[18]).toEqual({ index: 18, price: 121, real: false });
  });

  it("keeps a recorded sample over a candle close and holds flat past the last known price", () => {
    const filled = fillSamples([{ index: 6, price: 50 }], [{ ms: 60_000, price: 70 }]);
    expect(filled?.[6]).toEqual({ index: 6, price: 50, real: true });
    expect(filled?.[0]?.price).toBe(50);
    expect(filled?.[30]?.price).toBe(50);
    expect(fillSamples([], [])).toBeNull();
  });

  it("voids a round with fewer than 20 real samples of its 30 points", () => {
    // Index 0 is the baseline, not one of the 30 points.
    expect(countRealPoints([0, 1, 2, 2, 30])).toBe(3);
    expect(roundOutcome(19)).toBe("void");
    expect(roundOutcome(20)).toBe("done");
  });
});

import { smoothStale } from "@/lib/rounds";

describe("smoothStale", () => {
  it("turns a repeated price into a ramp toward the next new value", () => {
    expect(smoothStale([10, 10, 10, 13])).toEqual([10, 11, 12, 13]);
  });
  it("leaves changing prices alone", () => {
    expect(smoothStale([1, 2, 3, 2])).toEqual([1, 2, 3, 2]);
  });
  it("keeps a run that reaches the end flat", () => {
    expect(smoothStale([5, 6, 6, 6])).toEqual([5, 6, 6, 6]);
  });
});
