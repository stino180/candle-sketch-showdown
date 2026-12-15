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

/** Replaces only the points the new stroke covers; every other point of the line stays. */
export function redraw(line: Stroke, drawn: Stroke): Stroke {
  return line.map((value, index) => drawn[index] ?? value);
}

/** The six drag handles sit at 50 s, 100 s, ... 300 s into the round. */
export const HANDLE_INDEXES = [4, 9, 14, 19, 24, 29] as const;

export function handleSeconds(handle: number): number {
  return ((HANDLE_INDEXES[handle] ?? 0) + 1) * STEP_SECONDS;
}

/**
 * A smooth curve through the knots that never overshoots them (Fritsch–Carlson monotone cubic):
 * between two knots the curve stays between their two values. `xs` must be increasing.
 */
export function monotoneCubic(xs: number[], ys: number[]): (x: number) => number {
  const n = Math.min(xs.length, ys.length);
  const at = (list: number[], i: number) => list[i] ?? 0;
  if (n === 0) return () => 0;
  if (n === 1) return () => at(ys, 0);

  const widths: number[] = [];
  const slopes: number[] = [];
  for (let k = 0; k < n - 1; k++) {
    const h = at(xs, k + 1) - at(xs, k);
    widths.push(h);
    slopes.push((at(ys, k + 1) - at(ys, k)) / h);
  }
  const tangents: number[] = [at(slopes, 0)];
  for (let k = 1; k < n - 1; k++) {
    const before = at(slopes, k - 1);
    const after = at(slopes, k);
    if (before * after <= 0) {
      // A peak, a dip or a flat stretch: level tangent, so the curve cannot overshoot.
      tangents.push(0);
      continue;
    }
    const w1 = 2 * at(widths, k) + at(widths, k - 1);
    const w2 = at(widths, k) + 2 * at(widths, k - 1);
    tangents.push((w1 + w2) / (w1 / before + w2 / after));
  }
  tangents.push(at(slopes, n - 2));

  return (x: number) => {
    if (x <= at(xs, 0)) return at(ys, 0);
    if (x >= at(xs, n - 1)) return at(ys, n - 1);
    let k = 0;
    while (k < n - 2 && x > at(xs, k + 1)) k++;
    const h = at(widths, k);
    const t = (x - at(xs, k)) / h;
    const t2 = t * t;
    const t3 = t2 * t;
    return (
      (2 * t3 - 3 * t2 + 1) * at(ys, k) +
      (t3 - 2 * t2 + t) * h * at(tangents, k) +
      (-2 * t3 + 3 * t2) * at(ys, k + 1) +
      (t3 - t2) * h * at(tangents, k + 1)
    );
  };
}

/**
 * Moves handle `handle` (0 to 5) to `value`. Only the points between its two neighboring
 * handles change (the "now" line at 0% is the first handle's left neighbor); they follow a
 * monotone cubic through the handles. The neighbors and everything beyond them stay put.
 */
export function dragHandle(line: number[], handle: number, value: number): number[] {
  const index = HANDLE_INDEXES[handle];
  if (index === undefined) return line.slice();
  const xs = [-1, ...HANDLE_INDEXES];
  const ys = [0, ...HANDLE_INDEXES.map((i) => line[i] ?? 0)];
  ys[handle + 1] = value;
  const curve = monotoneCubic(xs, ys);
  const from = xs[handle] ?? -1;
  const to = xs[handle + 2] ?? STROKE_POINTS;
  return line.map((old, i) => (i > from && i < to ? curve(i) : old));
}

/** The player can shape a line with 2 to 12 vertices; the last one always sits at the round's end. */
export const MIN_VERTICES = 2;
export const MAX_VERTICES = 12;
export const DEFAULT_VERTICES: readonly number[] = HANDLE_INDEXES;
const END_INDEX = STROKE_POINTS - 1;

export type Shaped = { line: number[]; vertices: number[] };

/**
 * Redraws the points strictly between indexes `from` and `to` as a monotone cubic through
 * every vertex (and 0% at the "now" line). Points outside that span stay as they are.
 */
export function reshape(line: number[], vertices: number[], from: number, to: number): number[] {
  const xs = [-1, ...vertices];
  const ys = [0, ...vertices.map((i) => line[i] ?? 0)];
  const curve = monotoneCubic(xs, ys);
  return line.map((old, i) => (i > from && i < to ? curve(i) : old));
}

/** Clean, sorted vertex indexes ending at the round's end; falls back to the defaults. */
export function normalizeVertices(vertices: readonly number[]): number[] {
  const list = [...new Set(vertices.filter((i) => Number.isInteger(i) && i >= 0 && i < END_INDEX))]
    .sort((a, b) => a - b)
    .slice(0, MAX_VERTICES - 1);
  list.push(END_INDEX);
  return list.length >= MIN_VERTICES ? list : [...DEFAULT_VERTICES];
}

/**
 * Moves vertex `k` to (`index`, `value`). It can slide in time only between its neighbors (the
 * last vertex stays at the round's end); the line between those neighbors follows the curve.
 */
export function moveVertex(line: number[], vertices: number[], k: number, index: number, value: number): Shaped {
  const old = vertices[k];
  if (old === undefined) return { line: line.slice(), vertices: vertices.slice() };
  const prev = vertices[k - 1] ?? -1;
  const next = vertices[k + 1] ?? STROKE_POINTS;
  const at = old === END_INDEX ? END_INDEX : Math.min(next - 1, Math.max(prev + 1, Math.round(index)));
  const nextVertices = vertices.slice();
  nextVertices[k] = at;
  const placed = line.slice();
  placed[at] = value;
  return { line: reshape(placed, nextVertices, prev, next), vertices: nextVertices };
}

/** Adds a vertex at (`index`, `value`); null when one is already there or the limit is reached. */
export function addVertex(line: number[], vertices: number[], index: number, value: number): Shaped | null {
  const at = Math.round(index);
  if (vertices.length >= MAX_VERTICES || vertices.includes(at) || at < 0 || at >= END_INDEX) return null;
  const nextVertices = [...vertices, at].sort((a, b) => a - b);
  const k = nextVertices.indexOf(at);
  const placed = line.slice();
  placed[at] = value;
  const prev = nextVertices[k - 1] ?? -1;
  const next = nextVertices[k + 1] ?? STROKE_POINTS;
  return { line: reshape(placed, nextVertices, prev, next), vertices: nextVertices };
}

/** Removes vertex `k`; null for the end vertex or when only the minimum is left. */
export function removeVertex(line: number[], vertices: number[], k: number): Shaped | null {
  const at = vertices[k];
  if (at === undefined || at === END_INDEX || vertices.length <= MIN_VERTICES) return null;
  const nextVertices = vertices.filter((_, i) => i !== k);
  const prev = vertices[k - 1] ?? -1;
  const next = vertices[k + 1] ?? STROKE_POINTS;
  return { line: reshape(line, nextVertices, prev, next), vertices: nextVertices };
}

/** Seconds into the round of the point at `index`. */
export function indexSeconds(index: number): number {
  return (index + 1) * STEP_SECONDS;
}

/** How many edits Undo can step back through. */
export const UNDO_LIMIT = 50;

/** Adds a line to the undo history, dropping the oldest once the limit is reached. */
export function remember(past: Stroke[], stroke: Stroke): Stroke[] {
  return [...past, stroke].slice(-UNDO_LIMIT);
}

const NICE_STEPS = [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10];

/** The closest round number (1, 1.5, 2, 2.5, 3, 4, 5, 6, 8 times a power of ten). */
export function niceStep(value: number): number {
  if (!(value > 0) || !Number.isFinite(value)) return 0.5;
  const power = 10 ** Math.floor(Math.log10(value));
  const scaled = value / power;
  let best = 1;
  for (const step of NICE_STEPS) {
    if (Math.abs(step - scaled) < Math.abs(best - scaled)) best = step;
  }
  return Number((best * power).toPrecision(6));
}

/**
 * The drawing area shows -range% to +range%: about 3 x sigma5 (the token's expected 5-minute
 * move), rounded so the three gridlines on each side land on round numbers. Unknown
 * volatility gets +/-1.5%.
 */
export function drawRange(sigma: number | null): number {
  return 3 * niceStep(sigma ?? 0.5);
}

/**
 * A tighter range that fits a finished round's real line (its largest move is `peak` %),
 * so a quiet 5 minutes still shows a shape instead of a flat line. Three round gridlines
 * a side, with at least 20% headroom; never under 0.03% so noise isn't blown up.
 */
export function zoomRange(peak: number): number {
  const need = Math.max(Math.abs(peak) * 1.2, 0.03);
  let step = niceStep(need / 3);
  while (3 * step < need) step = niceStep(step * 1.3);
  return Number((3 * step).toPrecision(6));
}

/** Gridline values for a chart showing -yMax% to +yMax%: three on each side of 0%. */
/** Decimals that show a step exactly: 0.25 -> 2, 0.5 -> 1, 2 -> 0. */
export function stepDecimals(step: number): number {
  for (let d = 0; d <= 8; d++) {
    if (Math.abs(step * 10 ** d - Math.round(step * 10 ** d)) < 1e-6) return d;
  }
  return 8;
}

/** A grid label on the % axis: "+0.25%", "0%", "-0.5%". */
export function formatAxisPct(value: number, step: number): string {
  if (Math.abs(value) < 1e-9) return "0%";
  return `${value > 0 ? "+" : ""}${value.toFixed(stepDecimals(step))}%`;
}

/** A grid label on the price axis, with just enough decimals that neighbours differ. */
export function formatAxisPrice(price: number, priceStep: number): string {
  const decimals = priceStep > 0 ? Math.min(10, Math.max(0, Math.ceil(-Math.log10(priceStep)))) : 2;
  const fixed = price.toFixed(decimals);
  const [whole = "0", frac] = fixed.split(".");
  const grouped = Number(whole).toLocaleString("en-US");
  return `$${frac ? `${grouped}.${frac}` : grouped}`;
}

export function gridLines(yMax: number): { step: number; values: number[] } {
  const step = niceStep(yMax / 3);
  const values: number[] = [];
  for (let k = -5; k <= 5; k++) {
    const value = Number((k * step).toPrecision(6));
    if (Math.abs(value) <= yMax * 1.0001) values.push(value);
  }
  return { step, values };
}
