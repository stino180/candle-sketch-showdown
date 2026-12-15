import {
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";

import { HISTORY_MS, ROUND_MS } from "@/lib/rounds";
import {
  DEFAULT_VERTICES,
  STROKE_POINTS,
  addVertex,
  drawSegment,
  emptyStroke,
  formatAxisPct,
  formatAxisPrice,
  gridLines,
  indexSeconds,
  moveVertex,
  removeVertex,
  pointFraction,
  pointIndexAt,
  redraw,
  snapStroke,
  type Stroke,
  type StrokePoint,
} from "@/lib/stroke";

export type HistoryPoint = { t: number; pct: number };
export type RealPoint = { ms: number; pct: number };

type Props = {
  tokenSymbol: string;
  /** Past prices as % change, by time. */
  history: HistoryPoint[];
  /** Time at the "now" line. */
  anchor: number;
  /** The chart shows -yMax% to +yMax%. */
  yMax: number;
  stroke: Stroke;
  /** Present while the player may edit. Called once per finished edit with the new line. */
  onStroke?: (stroke: Stroke) => void;
  /** The locked-in 30 points, once locked. */
  locked: number[] | null;
  /** Real prices since the round started, by milliseconds into the round. */
  real: RealPoint[];
  live: boolean;
  /** The price at 0%; when known, the right edge labels each grid line with its price. */
  basePrice?: number | null;
};

const PAD = { left: 46, right: 10, top: 18, bottom: 28 };
/** Room for price labels on the right edge. */
const PRICE_GUTTER = 62;
/** A handle answers within this distance of its centre: a 44 px target for fingers. */
const TOUCH_REACH = 22;
const MOUSE_REACH = 13;

/** What the pointer is doing between press and release. */
type Down = { px: number; py: number; time: number };
type Gesture =
  | { kind: "draw"; base: Stroke; patch: Stroke; last: StrokePoint; down: Down; moved: boolean; full: number[] | null }
  | { kind: "handle"; k: number; base: number[]; vertices: number[]; down: Down; moved: boolean; result: { line: number[]; vertices: number[] } | null };

/** Movement under this many pixels still counts as a tap. */
const TAP_SLOP = 6;
const TAP_MS = 350;
const LONG_PRESS_MS = 550;

/** Slides the end of the real price line to each new price instead of jumping. */
function useTweenedTip(real: RealPoint[]): RealPoint | null {
  const [tip, setTip] = useState<RealPoint | null>(null);
  const shown = useRef<RealPoint | null>(null);
  const last = real.at(-1);
  const lastMs = last?.ms;
  const lastPct = last?.pct;
  useEffect(() => {
    if (lastMs === undefined || lastPct === undefined) {
      shown.current = null;
      setTip(null);
      return;
    }
    const from = shown.current ?? { ms: 0, pct: 0 };
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const begin = performance.now();
    let raf = 0;
    const step = (time: number) => {
      const k = still ? 1 : Math.min(1, (time - begin) / 800);
      const eased = 1 - (1 - k) ** 3;
      const current = {
        ms: from.ms + (lastMs - from.ms) * eased,
        pct: from.pct + (lastPct - from.pct) * eased,
      };
      shown.current = current;
      setTip(current);
      if (k < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [lastMs, lastPct]);
  return tip;
}

export function DrawChart({
  tokenSymbol,
  history,
  anchor,
  yMax,
  stroke,
  onStroke,
  locked,
  real,
  live,
  basePrice = null,
}: Props) {
  const boxRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const gesture = useRef<Gesture | null>(null);
  // The line while an edit is in progress; the parent gets it when the pointer lifts.
  const [working, setWorking] = useState<Stroke | null>(null);
  const workingRef = useRef<Stroke | null>(null);
  // Where the line's vertices sit (point indexes, the last always at the round's end).
  const [vertices, setVertices] = useState<number[]>(() => [...DEFAULT_VERTICES]);
  const [workingVertices, setWorkingVertices] = useState<number[] | null>(null);
  const longPress = useRef<number | null>(null);
  const lastTap = useRef<{ index: number; time: number } | null>(null);
  const clipId = useId();
  const tip = useTweenedTip(real);
  const editable = onStroke !== undefined;

  useEffect(() => {
    if (editable) return;
    gesture.current = null;
    workingRef.current = null;
    setWorking(null);
  }, [editable]);

  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setWidth(Math.round(entry.contentRect.width));
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const narrow = width < 640;
  const height = narrow ? 340 : 420;
  // The price gutter widens for long labels (BONK's $0.000001793) so they aren't cut off.
  const { step: gridStep, values: gridValues } = gridLines(yMax);
  const priceStep = basePrice ? (basePrice * gridStep) / 100 : 0;
  const longestPrice = basePrice
    ? Math.max(...gridValues.map((v) => formatAxisPrice(basePrice * (1 + v / 100), priceStep).length))
    : 0;
  const padRight = basePrice ? Math.max(PRICE_GUTTER, Math.ceil(10 + longestPrice * 6.2)) : PAD.right;
  const plotW = Math.max(0, width - PAD.left - padRight);
  const plotH = height - PAD.top - PAD.bottom;
  const plotRight = PAD.left + plotW;
  // Time is not to scale: the 5-minute drawing area gets a big share so a finger can draw in it.
  const nowX = PAD.left + plotW * (narrow ? 0.4 : 0.56);
  const drawW = plotRight - nowX;

  const y = (pct: number) => {
    const clamped = Math.min(yMax, Math.max(-yMax, pct));
    return PAD.top + ((yMax - clamped) / (2 * yMax)) * plotH;
  };
  // History and real prices are not clamped: what leaves the range is clipped at the edge.
  const yFree = (pct: number) => PAD.top + ((yMax - pct) / (2 * yMax)) * plotH;
  const xHistory = (t: number) =>
    PAD.left + ((t - (anchor - HISTORY_MS)) / HISTORY_MS) * (nowX - PAD.left);
  const xPoint = (index: number) => nowX + pointFraction(index) * drawW;
  const xReal = (ms: number) => nowX + (Math.min(ROUND_MS, Math.max(0, ms)) / ROUND_MS) * drawW;

  const historyPath = history
    .map((p, i) => `${i === 0 ? "M" : "L"}${xHistory(p.t).toFixed(1)},${yFree(p.pct).toFixed(1)}`)
    .join(" ");

  // The player's line: the locked points, or what has been drawn so far.
  const shown = working ?? stroke;
  let playerValues: number[] = locked ?? [];
  if (!locked) {
    const snapped = snapStroke(shown);
    if (snapped) {
      let lastKnown = -1;
      shown.forEach((v, i) => {
        if (v !== null) lastKnown = i;
      });
      playerValues = snapped.slice(0, lastKnown + 1);
    }
  }
  const playerPath =
    playerValues.length > 0
      ? `M${nowX.toFixed(1)},${y(0).toFixed(1)} ` +
        playerValues.map((v, i) => `L${xPoint(i).toFixed(1)},${y(v).toFixed(1)}`).join(" ")
      : "";

  const realShown = tip ? [...real.slice(0, -1), tip] : [];
  const realPath =
    realShown.length > 0
      ? `M${nowX.toFixed(1)},${y(0).toFixed(1)} ` +
        realShown.map((p) => `L${xReal(p.ms).toFixed(1)},${y(p.pct).toFixed(1)}`).join(" ")
      : "";

  // Vertices appear once a whole line exists; a cleared line starts over with the defaults.
  const line = !locked && editable && playerValues.length === STROKE_POINTS ? playerValues : null;
  const hasLine = line !== null;
  useEffect(() => {
    if (!hasLine) setVertices([...DEFAULT_VERTICES]);
  }, [hasLine]);
  const shownVertices = workingVertices ?? vertices;
  const handles = line
    ? shownVertices.map((index, k) => ({ k, index, value: line[index] ?? 0 }))
    : [];

  const valueAt = (py: number) => {
    const inside = Math.min(PAD.top + plotH, Math.max(PAD.top, py));
    return yMax - ((inside - PAD.top) / plotH) * 2 * yMax;
  };
  const positionOf = (event: ReactPointerEvent<SVGRectElement>) => {
    const svg = event.currentTarget.ownerSVGElement?.getBoundingClientRect();
    return svg ? { px: event.clientX - svg.left, py: event.clientY - svg.top } : null;
  };
  const show = (next: Stroke | null) => {
    workingRef.current = next;
    setWorking(next);
  };
  const stopLongPress = () => {
    if (longPress.current !== null) window.clearTimeout(longPress.current);
    longPress.current = null;
  };
  const commit = (next: { line: number[]; vertices: number[] } | null) => {
    if (!next || !onStroke) return;
    setVertices(next.vertices);
    onStroke(next.line);
  };
  const deleteVertex = (k: number) => {
    if (!line) return;
    commit(removeVertex(line, vertices, k));
  };

  const onDown = (event: ReactPointerEvent<SVGRectElement>) => {
    const at = positionOf(event);
    if (!onStroke || !at || gesture.current) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);

    const reach = event.pointerType === "mouse" ? MOUSE_REACH : TOUCH_REACH;
    const down = { ...at, time: event.timeStamp };
    let grabbed: number | null = null;
    let nearest = reach;
    for (const h of handles) {
      const distance = Math.hypot(at.px - xPoint(h.index), at.py - y(h.value));
      if (distance <= nearest) {
        nearest = distance;
        grabbed = h.k;
      }
    }
    if (line && grabbed !== null) {
      const index = vertices[grabbed] ?? -1;
      // A second tap on the same vertex deletes it.
      const previous = lastTap.current;
      lastTap.current = null;
      if (previous && previous.index === index && down.time - previous.time < TAP_MS) {
        gesture.current = null;
        deleteVertex(grabbed);
        return;
      }
      gesture.current = { kind: "handle", k: grabbed, base: line, vertices, down, moved: false, result: null };
      show(line);
      // Holding still on a vertex deletes it too (the touch way).
      const k = grabbed;
      longPress.current = window.setTimeout(() => {
        const current = gesture.current;
        longPress.current = null;
        if (current?.kind !== "handle" || current.moved) return;
        gesture.current = null;
        show(null);
        setWorkingVertices(null);
        deleteVertex(k);
      }, LONG_PRESS_MS);
      return;
    }
    const point = { index: pointIndexAt((at.px - nowX) / drawW), value: valueAt(at.py) };
    const patch = drawSegment(emptyStroke(), null, point);
    gesture.current = { kind: "draw", base: stroke, patch, last: point, down, moved: false, full: line };
    show(redraw(stroke, patch));
  };
  const onMove = (event: ReactPointerEvent<SVGRectElement>) => {
    const current = gesture.current;
    const at = positionOf(event);
    if (!onStroke || !current || !at) return;
    if (Math.hypot(at.px - current.down.px, at.py - current.down.py) > TAP_SLOP) current.moved = true;
    if (current.kind === "handle") {
      if (!current.moved) return;
      stopLongPress();
      const index = pointIndexAt((at.px - nowX) / drawW);
      const next = moveVertex(current.base, current.vertices, current.k, index, valueAt(at.py));
      current.result = next;
      setWorkingVertices(next.vertices);
      show(next.line);
      return;
    }
    const point = { index: pointIndexAt((at.px - nowX) / drawW), value: valueAt(at.py) };
    current.patch = drawSegment(current.patch, current.last, point);
    current.last = point;
    show(redraw(current.base, current.patch));
  };
  const onUp = (event: ReactPointerEvent<SVGRectElement>) => {
    const current = gesture.current;
    stopLongPress();
    gesture.current = null;
    if (!current || !onStroke) {
      show(null);
      setWorkingVertices(null);
      return;
    }
    if (current.kind === "handle") {
      show(null);
      setWorkingVertices(null);
      if (current.moved && current.result) commit(current.result);
      else if (!current.moved) lastTap.current = { index: current.vertices[current.k] ?? -1, time: event.timeStamp };
      return;
    }
    // A quick tap on a finished line adds a vertex there instead of drawing a dot.
    const tapped = !current.moved && event.timeStamp - current.down.time < TAP_MS;
    if (tapped && current.full) {
      show(null);
      commit(addVertex(current.full, vertices, current.last.index, current.last.value));
      return;
    }
    const done = workingRef.current ? snapStroke(workingRef.current) : null;
    show(null);
    if (done) onStroke(done);
  };

  const onHandleKey = (event: ReactKeyboardEvent<SVGCircleElement>, k: number, index: number, value: number) => {
    if (!line || !onStroke) return;
    if (event.key === "Delete" || event.key === "Backspace") {
      event.preventDefault();
      deleteVertex(k);
      return;
    }
    const up = event.key === "ArrowUp" ? 1 : event.key === "ArrowDown" ? -1 : 0;
    const across = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
    if (up === 0 && across === 0) return;
    event.preventDefault();
    const moved = Math.min(yMax, Math.max(-yMax, value + (up * gridStep) / 5));
    commit(moveVertex(line, vertices, k, index + across, moved));
  };

  return (
    <div ref={boxRef} className="w-full select-none" style={{ height }}>
      {width > 0 && (
        <svg
          width={width}
          height={height}
          role="img"
          aria-label={`${tokenSymbol} price over the last 60 minutes, with a 5-minute area to draw your prediction`}
          className="block touch-none"
        >
          {/* drawing area */}
          <rect
            x={nowX}
            y={PAD.top}
            width={drawW}
            height={plotH}
            rx={10}
            className="fill-primary/6"
          />
          {Array.from({ length: STROKE_POINTS }, (_, i) => (
            <line
              key={i}
              x1={xPoint(i)}
              x2={xPoint(i)}
              y1={PAD.top + plotH - (i % 6 === 5 ? 10 : 5)}
              y2={PAD.top + plotH}
              className="stroke-muted-foreground/50"
              strokeWidth={1}
            />
          ))}

          <defs>
            <clipPath id={clipId}>
              <rect x={PAD.left} y={PAD.top} width={plotW} height={plotH} />
            </clipPath>
          </defs>

          {/* grid */}
          {gridValues.map((value) => (
            <g key={value}>
              <line
                x1={PAD.left}
                x2={plotRight}
                y1={y(value)}
                y2={y(value)}
                className={value === 0 ? "stroke-muted-foreground/60" : "stroke-border/70"}
                strokeWidth={1}
                strokeDasharray={value === 0 ? undefined : "3 5"}
              />
              <text
                x={PAD.left - 6}
                y={y(value) + 4}
                textAnchor="end"
                className="fill-muted-foreground text-[10px] figure"
              >
                {formatAxisPct(value, gridStep)}
              </text>
              {basePrice ? (
                <text
                  x={plotRight + 6}
                  y={y(value) + 4}
                  textAnchor="start"
                  className={value === 0 ? "fill-foreground text-[10px] figure" : "fill-muted-foreground text-[10px] figure"}
                >
                  {formatAxisPrice(basePrice * (1 + value / 100), priceStep)}
                </text>
              ) : null}
            </g>
          ))}

          {/* time labels */}
          <text x={PAD.left} y={height - 8} className="fill-muted-foreground text-[10px]">
            -60m
          </text>
          <text
            x={(PAD.left + nowX) / 2}
            y={height - 8}
            textAnchor="middle"
            className="fill-muted-foreground text-[10px]"
          >
            -30m
          </text>
          <text x={plotRight} y={height - 8} textAnchor="end" className="fill-muted-foreground text-[10px]">
            +5m
          </text>

          {/* history */}
          {historyPath && (
            <path
              d={historyPath}
              clipPath={`url(#${clipId})`}
              fill="none"
              className="stroke-muted-foreground"
              strokeWidth={1.5}
              strokeLinejoin="round"
              strokeLinecap="round"
            />
          )}

          {/* now line */}
          <line
            x1={nowX}
            x2={nowX}
            y1={PAD.top - 6}
            y2={PAD.top + plotH}
            className="stroke-primary"
            strokeWidth={2}
            strokeDasharray="6 5"
          />
          <text
            x={nowX}
            y={height - 8}
            textAnchor="middle"
            className="fill-primary text-[10px] font-bold uppercase"
          >
            now
          </text>

          {onStroke && !playerPath && (
            <text
              x={nowX + drawW / 2}
              y={PAD.top + plotH / 2 - 14}
              textAnchor="middle"
              className="fill-primary text-sm font-bold"
            >
              Draw here
            </text>
          )}

          {playerPath && (
            <path
              data-testid="player-line"
              d={playerPath}
              fill="none"
              className="stroke-player"
              strokeWidth={4}
              strokeLinejoin="round"
              strokeLinecap="round"
            />
          )}

          {realPath && (
            <path
              data-testid="real-line"
              d={realPath}
              fill="none"
              className="stroke-real"
              strokeWidth={3}
              strokeLinejoin="round"
              strokeLinecap="round"
            />
          )}
          {tip && (
            <circle
              cx={xReal(tip.ms)}
              cy={y(tip.pct)}
              r={5}
              className={live ? "fill-real animate-live" : "fill-real"}
            />
          )}

          {handles.map((h) => (
            <circle
              key={h.k}
              data-testid={`handle-${indexSeconds(h.index)}`}
              role="slider"
              tabIndex={0}
              aria-label={`Your call at ${indexSeconds(h.index)} seconds. Arrows move it; Delete removes it.`}
              aria-orientation="vertical"
              aria-valuemin={-yMax}
              aria-valuemax={yMax}
              aria-valuenow={Number(h.value.toFixed(3))}
              aria-valuetext={`${h.value >= 0 ? "+" : ""}${h.value.toFixed(2)}%`}
              cx={xPoint(h.index)}
              cy={y(h.value)}
              r={narrow ? 8 : 7}
              className="fill-background stroke-player outline-hidden focus-visible:stroke-foreground"
              strokeWidth={3}
              onKeyDown={(event) => onHandleKey(event, h.k, h.index, h.value)}
            />
          ))}

          {/* pointer surface */}
          <rect
            data-testid="draw-area"
            x={nowX}
            y={PAD.top}
            width={drawW}
            height={plotH}
            fill="transparent"
            {...(onStroke ? { className: "cursor-crosshair" } : {})}
            onPointerDown={onDown}
            onPointerMove={onMove}
            onPointerUp={onUp}
            onPointerCancel={onUp}
          />
        </svg>
      )}
    </div>
  );
}
