import { describe, expect, it } from "vitest";

import { MAX_SCORE, scoreEntry, weight, type ScoreInput } from "@/lib/score";

const P0 = 100;
/** Prices for a real line given in % from p0. */
const pricesFor = (u: number[]) => [P0, ...u.map((v) => P0 * (1 + v / 100))];
const ramp = Array.from({ length: 30 }, (_, i) => ((i + 1) / 30) * 1.5);
const flatLine = Array.from({ length: 30 }, () => 0);

function input(u: number[], points: number[], extra: Partial<ScoreInput> = {}): ScoreInput {
  return { status: "done", prices: pricesFor(u), points, sigma5: 1, solSigma5: 1, isSol: false, ...extra };
}
/** The real line as the player would have to draw it to be perfect. */
const perfect = (u: number[]) => pricesFor(u).slice(1).map((p) => 100 * (p / P0 - 1));

describe("weights", () => {
  it("run from 0.25 at the first point to 1 at the last", () => {
    expect(weight(1)).toBe(0.25);
    expect(weight(30)).toBe(1);
  });
});

describe("scoreEntry", () => {
  it("scores a flat line 0, whatever the price did", () => {
    expect(scoreEntry(input(ramp, flatLine))?.score).toBe(0);
    expect(scoreEntry(input(ramp.map((v) => -v), flatLine, { solSigma5: 0.2 }))?.score).toBe(0);
    // Also when the price barely moved and the calm floor sets the reference.
    const calm = Array.from({ length: 30 }, (_, i) => (i % 2 === 0 ? 0.02 : -0.02));
    expect(scoreEntry(input(calm, flatLine, { sigma5: 2 }))?.score).toBe(0);
    expect(scoreEntry(input(flatLine, flatLine))?.score).toBe(0);
  });

  it("scores a perfect line (100 + 25) * m", () => {
    expect(scoreEntry(input(ramp, perfect(ramp), { isSol: true }))?.score).toBe(125);
    expect(scoreEntry(input(ramp, perfect(ramp), { solSigma5: 0.5 }))).toMatchObject({ score: 250, multiplier: 2 });
    expect(scoreEntry(input(ramp, perfect(ramp), { solSigma5: 0.4 }))?.score).toBe(Math.round(125 * 2.5));
  });

  it("keeps m between 1 and 3, so the maximum is 375", () => {
    expect(scoreEntry(input(ramp, perfect(ramp), { solSigma5: 0.01 }))?.score).toBe(375);
    expect(MAX_SCORE).toBe(375);
    expect(scoreEntry(input(ramp, perfect(ramp), { solSigma5: 5 }))?.multiplier).toBe(1);
    // SOL's own m is 1.
    expect(scoreEntry(input(ramp, perfect(ramp), { isSol: true, solSigma5: 0.01 }))?.multiplier).toBe(1);
  });

  it("scores a line in the opposite direction 0", () => {
    expect(scoreEntry(input(ramp, ramp.map((v) => -v)))).toMatchObject({ score: 0, accuracy: 0, bonus: 0 });
  });

  it("scores early-only accuracy less than late-only accuracy", () => {
    const up = Array.from({ length: 30 }, () => 1);
    const early = scoreEntry(input(up, up.map((v, i) => (i < 15 ? v : 0))));
    const late = scoreEntry(input(up, up.map((v, i) => (i < 15 ? 0 : v))));
    expect(early && late && early.accuracy < late.accuracy).toBe(true);
    expect(early && late && early.score < late.score).toBe(true);
  });

  it("stops tiny wiggles from scoring big when the price barely moved", () => {
    const calm = Array.from({ length: 30 }, (_, i) => (i % 2 === 0 ? 0.02 : -0.02));
    const result = scoreEntry(input(calm, perfect(calm), { sigma5: 2, solSigma5: 0.5 }));
    // Perfect, but the move was 2% of the 1% floor: 2 accuracy points, no bonus, times m = 3.
    expect(result?.bonus).toBe(0);
    expect(result?.accuracy).toBeCloseTo(2, 6);
    expect(result?.score).toBe(6);
  });

  it("gives the end bonus only for the right direction and a real move", () => {
    // A real prediction (the true line) with only its end point changed.
    const end = (d30: number) => [...perfect(ramp).slice(0, 29), d30];
    // Reality ends at +1.5% with sigma5 = 1: 0.5 away keeps half the bonus.
    expect(scoreEntry(input(ramp, end(1)))?.bonus).toBeCloseTo(12.5, 6);
    expect(scoreEntry(input(ramp, end(-1)))?.bonus).toBe(0);
    // An end move under a quarter of sigma5 earns nothing.
    expect(scoreEntry(input(ramp.map((v) => v / 10), end(0.15)))?.bonus).toBe(0);
    // A flat line with only a guessed end point earns (almost) no bonus.
    expect(scoreEntry(input(ramp, [...flatLine.slice(0, 29), 1]))!.bonus).toBeLessThan(2); // was 12.5 before the gate
  });

  it("produces no score for a void round", () => {
    expect(scoreEntry(input(ramp, perfect(ramp), { status: "void" }))).toBeNull();
    expect(scoreEntry(input(ramp, perfect(ramp), { status: "live" }))).toBeNull();
  });

  it("produces no score without full prices or volatility", () => {
    expect(scoreEntry(input(ramp, perfect(ramp), { sigma5: null }))).toBeNull();
    expect(scoreEntry({ ...input(ramp, perfect(ramp)), prices: pricesFor(ramp).slice(0, 20) })).toBeNull();
  });
});
