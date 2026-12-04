// A drawn prediction is 30 evenly spaced points: one every 10 seconds of the 5-minute round.
export const STROKE_POINTS = 30;
export const STEP_SECONDS = 10;

/** Value at each of the 30 points, or null where nothing has been drawn yet. */
export type Stroke = (number | null)[];
export type StrokePoint = { index: number; value: number };

export function emptyStroke(): Stroke {
  return Array.from({ length: STROKE_POINTS }, () => null);
}

/** How far across the round (0 to 1) point `index` sits; the last point is the round's end. */
export function pointFraction(index: number): number {
  return (index + 1) / STROKE_POINTS;
}

/** Nearest point to a position `fraction` (0 to 1) across the drawing area. */
export function pointIndexAt(fraction: number): number {
  const index = Math.round(fraction * STROKE_POINTS) - 1;
  return Math.min(STROKE_POINTS - 1, Math.max(0, index));
}

/** Writes a pointer move onto the stroke, filling every point passed between `from` and `to`. */
export function drawSegment(stroke: Stroke, from: StrokePoint | null, to: StrokePoint): Stroke {
  const next = stroke.slice();
  if (!from || from.index === to.index) {
    next[to.index] = to.value;
    return next;
  }
  const step = from.index < to.index ? 1 : -1;
  const span = to.index - from.index;
  for (let i = from.index; i !== to.index + step; i += step) {
    const ratio = (i - from.index) / span;
    next[i] = from.value + (to.value - from.value) * ratio;
  }
  return next;
}

export function hasInk(stroke: Stroke): boolean {
  return stroke.some((v) => v !== null);
}

/**
 * Snaps a stroke to all 30 points. Gaps are joined with straight lines, the start is joined to
 * 0% at the "now" line, and the end holds the last drawn value. Null when nothing was drawn.
 */
export function snapStroke(stroke: Stroke): number[] | null {
  const known: StrokePoint[] = [];
  stroke.forEach((value, index) => {
    if (value !== null) known.push({ index, value });
  });
  const last = known.at(-1);
  if (!last) return null;

  const anchors: StrokePoint[] = [{ index: -1, value: 0 }, ...known];
  const out: number[] = [];
  let a = 0;
  for (let i = 0; i < STROKE_POINTS; i++) {
    if (i >= last.index) {
      out.push(last.value);
      continue;
    }
    while ((anchors[a + 1]?.index ?? Infinity) <= i) a++;
    const left = anchors[a] ?? { index: -1, value: 0 };
    const right = anchors[a + 1] ?? left;
    const span = right.index - left.index;
    const ratio = span === 0 ? 0 : (i - left.index) / span;
    out.push(left.value + (right.value - left.value) * ratio);
  }
  return out;
}
