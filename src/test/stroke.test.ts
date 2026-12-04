import { describe, expect, it } from "vitest";

import {
  STEP_SECONDS,
  STROKE_POINTS,
  drawSegment,
  emptyStroke,
  pointFraction,
  pointIndexAt,
  snapStroke,
} from "@/lib/stroke";
import { ROUND_MS, formatCountdown, nextRoundStart, roundPhase } from "@/lib/rounds";

describe("drawn stroke", () => {
  it("snaps to 30 evenly spaced points, one per 10 seconds of the 5-minute round", () => {
    expect(STROKE_POINTS * STEP_SECONDS * 1000).toBe(ROUND_MS);
    const stroke = drawSegment(emptyStroke(), { index: 3, value: 1 }, { index: 20, value: -2 });
    const snapped = snapStroke(stroke);
    expect(snapped).toHaveLength(30);
    const gaps = Array.from({ length: 29 }, (_, i) => pointFraction(i + 1) - pointFraction(i));
    for (const gap of gaps) expect(gap).toBeCloseTo(1 / 30);
    expect(pointFraction(29)).toBe(1);
  });

  it("fills every point a fast pointer move skips over", () => {
    const stroke = drawSegment(emptyStroke(), { index: 0, value: 0 }, { index: 10, value: 5 });
    expect(stroke[5]).toBeCloseTo(2.5);
    expect(stroke.slice(0, 11).every((v) => v !== null)).toBe(true);
    expect(stroke[11]).toBeNull();
  });

  it("starts from 0% at the now line and holds the last drawn value to the end", () => {
    const stroke = emptyStroke();
    stroke[9] = 2;
    const snapped = snapStroke(stroke);
    if (!snapped) throw new Error("Expected a snapped stroke");
    expect(snapped[4]).toBeCloseTo(1);
    expect(snapped[9]).toBe(2);
    expect(snapped[29]).toBe(2);
  });

  it("gives nothing to lock in when nothing was drawn", () => {
    expect(snapStroke(emptyStroke())).toBeNull();
  });

  it("maps a position across the drawing area to the nearest point", () => {
    expect(pointIndexAt(0)).toBe(0);
    expect(pointIndexAt(0.5)).toBe(14);
    expect(pointIndexAt(1)).toBe(29);
  });
});

describe("rounds", () => {
  it("start every 5 minutes on the clock", () => {
    const base = Date.UTC(2026, 11, 3, 20, 40, 0);
    expect(nextRoundStart(base + 1)).toBe(base + ROUND_MS);
    expect(nextRoundStart(base)).toBe(base + ROUND_MS);
    expect(nextRoundStart(base - 1)).toBe(base);
  });

  it("wait, then run for 5 minutes, then finish", () => {
    const start = Date.UTC(2026, 11, 3, 20, 45, 0);
    expect(roundPhase(start, start - 1)).toBe("waiting");
    expect(roundPhase(start, start)).toBe("live");
    expect(roundPhase(start, start + ROUND_MS - 1)).toBe("live");
    expect(roundPhase(start, start + ROUND_MS)).toBe("done");
  });

  it("shows the countdown as minutes and seconds", () => {
    expect(formatCountdown(299_500)).toBe("5:00");
    expect(formatCountdown(61_000)).toBe("1:01");
    expect(formatCountdown(-5)).toBe("0:00");
  });
});
