import { describe, expect, it } from "vitest";

import {
  STEP_SECONDS,
  HANDLE_INDEXES,
  STROKE_POINTS,
  UNDO_LIMIT,
  dragHandle,
  drawRange,
  niceStep,
  zoomRange,
  drawSegment,
  emptyStroke,
  gridLines,
  handleSeconds,
  monotoneCubic,
  pointFraction,
  pointIndexAt,
  redraw,
  remember,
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

describe("partial redraw", () => {
  const line = Array.from({ length: STROKE_POINTS }, (_, i) => i / 10);

  it("replaces only the points the new stroke covers", () => {
    const drawn = drawSegment(emptyStroke(), { index: 10, value: -1 }, { index: 14, value: -2 });
    const next = redraw(line, drawn);
    expect(next.slice(0, 10)).toEqual(line.slice(0, 10));
    expect(next.slice(15)).toEqual(line.slice(15));
    expect(next[10]).toBe(-1);
    expect(next[12]).toBeCloseTo(-1.5);
    expect(next[14]).toBe(-2);
  });

  it("keeps the rest of the line when drawn right to left or with a single tap", () => {
    const backwards = redraw(line, drawSegment(emptyStroke(), { index: 20, value: 5 }, { index: 18, value: 5 }));
    expect(backwards.filter((v, i) => v !== line[i])).toHaveLength(3);
    const tap = redraw(line, drawSegment(emptyStroke(), null, { index: 29, value: 9 }));
    expect(tap.slice(0, 29)).toEqual(line.slice(0, 29));
    expect(tap[29]).toBe(9);
  });

  it("still snaps to 30 points after a partial redraw", () => {
    const next = snapStroke(redraw(line, drawSegment(emptyStroke(), null, { index: 3, value: 7 })));
    expect(next).toHaveLength(STROKE_POINTS);
    expect(next?.[3]).toBe(7);
    expect(next?.[4]).toBe(line[4]);
  });
});

describe("drag handles", () => {
  const flat = Array.from({ length: STROKE_POINTS }, () => 1);

  it("sit at 50, 100, 150, 200, 250 and 300 seconds", () => {
    expect(HANDLE_INDEXES.map((_, h) => handleSeconds(h))).toEqual([50, 100, 150, 200, 250, 300]);
  });

  it("move their own point exactly and leave the neighboring handles and beyond untouched", () => {
    const next = dragHandle(flat, 2, 4);
    expect(next).toHaveLength(STROKE_POINTS);
    expect(next[14]).toBeCloseTo(4);
    expect(next.slice(0, 10)).toEqual(flat.slice(0, 10));
    expect(next.slice(19)).toEqual(flat.slice(19));
  });

  it("interpolate smoothly between neighbors without overshoot", () => {
    const next = dragHandle(flat, 2, 4);
    for (let i = 9; i < 14; i++) {
      expect(next[i + 1] ?? 0).toBeGreaterThanOrEqual(next[i] ?? 0);
    }
    for (let i = 14; i < 19; i++) {
      expect(next[i + 1] ?? 0).toBeLessThanOrEqual(next[i] ?? 0);
    }
    for (const v of next) {
      expect(v).toBeGreaterThanOrEqual(1 - 1e-9);
      expect(v).toBeLessThanOrEqual(4 + 1e-9);
    }
    // smooth, not a straight ramp: the curve flattens as it reaches the peak
    expect((next[14] ?? 0) - (next[13] ?? 0)).toBeLessThan((next[12] ?? 0) - (next[11] ?? 0));
  });

  it("never overshoots on a zigzag of handles", () => {
    let line = Array.from({ length: STROKE_POINTS }, () => 0);
    [3, -3, 3, -3, 3, -3].forEach((value, h) => {
      line = dragHandle(line, h, value);
    });
    const knots = [-1, ...HANDLE_INDEXES];
    for (let k = 0; k < knots.length - 1; k++) {
      const a = knots[k] ?? 0;
      const b = knots[k + 1] ?? 0;
      const ya = a < 0 ? 0 : (line[a] ?? 0);
      const yb = line[b] ?? 0;
      for (let i = Math.max(0, a); i <= b; i++) {
        expect(line[i]).toBeGreaterThanOrEqual(Math.min(ya, yb) - 1e-9);
        expect(line[i]).toBeLessThanOrEqual(Math.max(ya, yb) + 1e-9);
      }
    }
  });

  it("join the first handle to 0% at the now line and the last handle only moves the tail", () => {
    const first = dragHandle(flat, 0, 2);
    expect(first[4]).toBeCloseTo(2);
    expect(first[0] ?? 0).toBeGreaterThan(0);
    expect(first[0] ?? 0).toBeLessThan(2);
    const last = dragHandle(flat, 5, -2);
    expect(last[29]).toBeCloseTo(-2);
    expect(last.slice(0, 25)).toEqual(flat.slice(0, 25));
  });

  it("monotone cubic passes through every knot", () => {
    const curve = monotoneCubic([0, 1, 3, 4], [0, 2, 2, -1]);
    expect(curve(0)).toBe(0);
    expect(curve(1)).toBeCloseTo(2);
    expect(curve(2)).toBeCloseTo(2);
    expect(curve(4)).toBe(-1);
  });
});

describe("undo history", () => {
  it("keeps at least 20 steps and drops the oldest beyond the limit", () => {
    expect(UNDO_LIMIT).toBeGreaterThanOrEqual(20);
    let past: (number | null)[][] = [];
    for (let i = 0; i < UNDO_LIMIT + 5; i++) past = remember(past, [i]);
    expect(past).toHaveLength(UNDO_LIMIT);
    expect(past[0]).toEqual([5]);
    expect(past.at(-1)).toEqual([UNDO_LIMIT + 4]);
  });
});

describe("zoom to the real line", () => {
  it("fits the move with headroom on round gridlines", () => {
    for (const peak of [0.004, 0.02, 0.041, 0.13, 0.6, -0.27]) {
      const range = zoomRange(peak);
      expect(range).toBeGreaterThanOrEqual(Math.abs(peak) * 1.2 - 1e-9);
      expect(range).toBeLessThan(Math.max(Math.abs(peak) * 1.2, 0.03) * 2);
      expect(niceStep(range / 3)).toBeCloseTo(range / 3);
    }
  });

  it("never zooms into pure noise", () => {
    expect(zoomRange(0)).toBeGreaterThanOrEqual(0.03);
  });
});

describe("drawing area scale", () => {
  it("is about 3 x sigma5 on round gridlines", () => {
    expect(drawRange(0.23)).toBeCloseTo(0.75);
    expect(drawRange(1)).toBe(3);
    expect(drawRange(0.52)).toBeCloseTo(1.5);
    for (const sigma of [0.2, 0.37, 0.9, 1.7, 4.4]) {
      const ratio = drawRange(sigma) / sigma;
      expect(ratio).toBeGreaterThan(2.4);
      expect(ratio).toBeLessThan(3.6);
    }
  });

  it("falls back to +/-1.5% when volatility is unknown", () => {
    expect(drawRange(null)).toBe(1.5);
  });

  it("puts three gridlines on each side of 0%", () => {
    expect(gridLines(0.75).values).toEqual([-0.75, -0.5, -0.25, 0, 0.25, 0.5, 0.75]);
    expect(gridLines(3).values).toEqual([-3, -2, -1, 0, 1, 2, 3]);
  });
});

describe("rounds", () => {
  it("start every 5 minutes on the clock", () => {
    const base = Date.UTC(2026, 11, 3, 20, 40, 0);
    expect(nextRoundStart(base + 1)).toBe(base + ROUND_MS);
    expect(nextRoundStart(base)).toBe(base + ROUND_MS);
    expect(nextRoundStart(base - 1)).toBe(base);
  });

  it("lock, then run for 5 minutes, then finish", () => {
    const start = Date.UTC(2026, 11, 3, 20, 45, 0);
    expect(roundPhase(start, start - 1)).toBe("locked");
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

import { formatAxisPct, formatAxisPrice } from "@/lib/stroke";

describe("axis labels", () => {
  it("shows only the decimals the step needs", () => {
    expect(formatAxisPct(0.25, 0.25)).toBe("+0.25%");
    expect(formatAxisPct(-0.5, 0.25)).toBe("-0.50%");
    expect(formatAxisPct(0.2, 0.1)).toBe("+0.2%");
    expect(formatAxisPct(0, 0.1)).toBe("0%");
  });
  it("gives prices enough decimals to tell neighbours apart", () => {
    expect(formatAxisPrice(59.5786, 0.06)).toBe("$59.58");
    expect(formatAxisPrice(64250.4, 64)).toBe("$64,250");
    expect(formatAxisPrice(0.0001234, 0.0000006)).toBe("$0.0001234");
  });
});

import { addVertex, moveVertex, normalizeVertices, removeVertex } from "@/lib/stroke";

describe("vertices", () => {
  const flat = Array.from({ length: 30 }, () => 0);
  const six = [4, 9, 14, 19, 24, 29];

  it("adds a vertex and bends only the span between its neighbors", () => {
    const out = addVertex(flat, six, 11, 2);
    expect(out?.vertices).toEqual([4, 9, 11, 14, 19, 24, 29]);
    expect(out?.line[11]).toBe(2);
    expect(out?.line.slice(0, 10).every((v) => v === 0)).toBe(true);
    expect(out?.line.slice(14).every((v) => v === 0)).toBe(true);
  });

  it("refuses a 13th vertex and a duplicate", () => {
    const twelve = [0, 2, 4, 6, 8, 10, 12, 14, 16, 18, 20, 29];
    expect(addVertex(flat, twelve, 25, 1)).toBeNull();
    expect(addVertex(flat, six, 9, 1)).toBeNull();
  });

  it("slides a vertex in time but never past a neighbor", () => {
    const out = moveVertex(flat, six, 1, 20, 1);
    expect(out.vertices).toEqual([4, 13, 14, 19, 24, 29]);
    expect(out.line[13]).toBe(1);
  });

  it("keeps the last vertex at the round's end", () => {
    const out = moveVertex(flat, six, 5, 10, -1);
    expect(out.vertices.at(-1)).toBe(29);
    expect(out.line[29]).toBe(-1);
  });

  it("removes a vertex but keeps at least two and always the end", () => {
    const bent = addVertex(flat, six, 11, 2);
    const out = bent && removeVertex(bent.line, bent.vertices, 2);
    expect(out?.vertices).toEqual(six);
    expect(out?.line[11]).toBeCloseTo(0);
    expect(removeVertex(flat, [10, 29], 0)).toBeNull();
    expect(removeVertex(flat, six, 5)).toBeNull();
  });

  it("normalizes vertex lists", () => {
    expect(normalizeVertices([9, 4, 4, 40])).toEqual([4, 9, 29]);
    expect(normalizeVertices([])).toEqual(six);
  });
});
