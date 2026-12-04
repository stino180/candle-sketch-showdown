import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";

import { HISTORY_MS, ROUND_MS } from "@/lib/rounds";
import {
  STROKE_POINTS,
  drawSegment,
  pointFraction,
  pointIndexAt,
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
  /** Present while the player may draw. */
  onStroke?: (stroke: Stroke) => void;
  /** The locked-in 30 points, once locked. */
  locked: number[] | null;
  /** Real prices since the round started, by milliseconds into the round. */
  real: RealPoint[];
  live: boolean;
};

const PAD = { left: 46, right: 10, top: 18, bottom: 28 };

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
}: Props) {
  const boxRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const lastPoint = useRef<StrokePoint | null>(null);
  const tip = useTweenedTip(real);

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
  const plotW = Math.max(0, width - PAD.left - PAD.right);
  const plotH = height - PAD.top - PAD.bottom;
  const plotRight = PAD.left + plotW;
  // Time is not to scale: the 5-minute drawing area gets a big share so a finger can draw in it.
  const nowX = PAD.left + plotW * (narrow ? 0.4 : 0.56);
  const drawW = plotRight - nowX;

  const y = (pct: number) => {
    const clamped = Math.min(yMax, Math.max(-yMax, pct));
    return PAD.top + ((yMax - clamped) / (2 * yMax)) * plotH;
  };
  const xHistory = (t: number) =>
    PAD.left + ((t - (anchor - HISTORY_MS)) / HISTORY_MS) * (nowX - PAD.left);
  const xPoint = (index: number) => nowX + pointFraction(index) * drawW;
  const xReal = (ms: number) => nowX + (Math.min(ROUND_MS, Math.max(0, ms)) / ROUND_MS) * drawW;

  const historyPath = history
    .map((p, i) => `${i === 0 ? "M" : "L"}${xHistory(p.t).toFixed(1)},${y(p.pct).toFixed(1)}`)
    .join(" ");

  // The player's line: the locked points, or what has been drawn so far.
  let playerValues: number[] = locked ?? [];
  if (!locked) {
    const snapped = snapStroke(stroke);
    if (snapped) {
      let lastKnown = -1;
      stroke.forEach((v, i) => {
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

  const pointFromEvent = (event: ReactPointerEvent<SVGRectElement>): StrokePoint => {
    const svg = event.currentTarget.ownerSVGElement?.getBoundingClientRect();
    if (!svg) return { index: 0, value: 0 };
    const px = event.clientX - svg.left;
    const py = Math.min(PAD.top + plotH, Math.max(PAD.top, event.clientY - svg.top));
    return {
      index: pointIndexAt((px - nowX) / drawW),
      value: yMax - ((py - PAD.top) / plotH) * 2 * yMax,
    };
  };

  const onDown = (event: ReactPointerEvent<SVGRectElement>) => {
    if (!onStroke) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    const point = pointFromEvent(event);
    lastPoint.current = point;
    onStroke(drawSegment(stroke, null, point));
  };
  const onMove = (event: ReactPointerEvent<SVGRectElement>) => {
    if (!onStroke || !lastPoint.current) return;
    const point = pointFromEvent(event);
    onStroke(drawSegment(stroke, lastPoint.current, point));
    lastPoint.current = point;
  };
  const onUp = () => {
    lastPoint.current = null;
  };

  const digits = yMax < 2 ? 2 : 1;
  const gridValues = [yMax, yMax / 2, 0, -yMax / 2, -yMax];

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
                className="fill-muted-foreground text-[10px] tabular"
              >
                {value > 0 ? "+" : ""}
                {value.toFixed(digits)}%
              </text>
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
              fill="none"
              className="stroke-foreground"
              strokeWidth={2}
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

          {/* pointer surface */}
          <rect
            data-testid="draw-area"
            x={nowX}
            y={PAD.top}
            width={drawW}
            height={plotH}
            fill="transparent"
            className={onStroke ? "cursor-crosshair" : undefined}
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
