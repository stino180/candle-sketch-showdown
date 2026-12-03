import { useMutation, useQuery, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import {
  Link,
  createFileRoute,
  notFound,
  useRouter,
  type ErrorComponentProps,
} from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { ArrowLeft, Check, Eraser, Lock } from "lucide-react";
import { useEffect, useState } from "react";

import { CgAttribution } from "@/components/cg-attribution";
import { DrawChart, type HistoryPoint, type RealPoint } from "@/components/draw-chart";
import { DataNotice } from "@/components/site-header";
import { TokenLogo } from "@/components/token-logo";
import { Button } from "@/components/ui/button";
import { useNow } from "@/hooks/use-now";
import { usePlayerId } from "@/hooks/use-player-id";
import { getActiveEntry, lockIn } from "@/lib/entries.functions";
import { boardQuery, chartQuery, priceQuery } from "@/lib/queries";
import { HISTORY_MS, ROUND_MS, formatCountdown, nextRoundStart, roundPhase } from "@/lib/rounds";
import { emptyStroke, hasInk, snapStroke, type Stroke } from "@/lib/stroke";
import { formatPct, formatPrice } from "@/lib/tokens";
import { cn } from "@/lib/utils";

const MINUTE = 60_000;

export const Route = createFileRoute("/play/$token")({
  loader: async ({ context, params }) => {
    const board = await context.queryClient.ensureQueryData(boardQuery);
    const token = board.tokens.find((t) => t.slug === params.token);
    if (!token) throw notFound();
    await Promise.all([
      context.queryClient.ensureQueryData(chartQuery(token.slug)),
      context.queryClient.ensureQueryData(priceQuery(token.slug)),
    ]);
    return { symbol: token.symbol, name: token.name };
  },
  head: ({ loaderData }) => {
    const title = loaderData ? `Call ${loaderData.symbol} — Call It` : "Play — Call It";
    const description = loaderData
      ? `Draw where ${loaderData.name} (${loaderData.symbol}) goes in the next 5 minutes and watch the real price race your line.`
      : "Draw where the price goes in the next 5 minutes.";
    return {
      meta: [
        { title },
        { name: "description", content: description },
        { property: "og:title", content: title },
        { property: "og:description", content: description },
        { property: "og:type", content: "website" },
        { name: "twitter:card", content: "summary_large_image" },
        ...(loaderData ? [] : [{ name: "robots", content: "noindex" }]),
      ],
    };
  },
  component: Play,
  errorComponent: PlayError,
  notFoundComponent: PlayNotFound,
});

function PlayNotFound() {
  const { token } = Route.useParams();
  return (
    <div className="mx-auto max-w-md px-4 py-16 text-center">
      <h1 className="text-3xl font-extrabold">No rounds for “{token}”</h1>
      <p className="mt-2 text-muted-foreground">That token isn't on today's board.</p>
      <Button asChild className="mt-6 rounded-full font-bold">
        <Link to="/">Back to the board</Link>
      </Button>
    </div>
  );
}

function PlayError({ reset }: ErrorComponentProps) {
  const router = useRouter();
  return (
    <div className="mx-auto max-w-md px-4 py-16 text-center">
      <h1 className="text-3xl font-extrabold">This round didn't load</h1>
      <Button
        className="mt-6 rounded-full font-bold"
        onClick={() => {
          router.invalidate();
          reset();
        }}
      >
        Try again
      </Button>
    </div>
  );
}

const LOCK_ERRORS = {
  round_started: "That round already started. Lock in again for the next one.",
  already_entered: "You already locked in a call for this round.",
  unknown_token: "This token isn't on today's board any more.",
  failed: "That didn't save. Try again.",
} as const;

type Tick = { t: number; price: number };

function Play() {
  const { token: slug } = Route.useParams();
  const { data: board } = useSuspenseQuery(boardQuery);
  const { data: chart } = useSuspenseQuery(chartQuery(slug));
  const { data: price } = useSuspenseQuery(priceQuery(slug));
  const token = board.tokens.find((t) => t.slug === slug);

  const now = useNow();
  const playerId = usePlayerId();
  const queryClient = useQueryClient();
  const fetchEntry = useServerFn(getActiveEntry);
  const saveEntry = useServerFn(lockIn);

  const [stroke, setStroke] = useState<Stroke>(emptyStroke);
  const [lockError, setLockError] = useState<string | null>(null);
  const [ticks, setTicks] = useState<Tick[]>([]);

  const entryKey = ["entry", slug, playerId];
  const { data: entry = null } = useQuery({
    queryKey: entryKey,
    queryFn: () => fetchEntry({ data: { slug, playerId: playerId! } }),
    enabled: playerId !== null,
    staleTime: Infinity,
  });

  const lock = useMutation({
    mutationFn: (input: { roundStart: number; points: number[] }) =>
      saveEntry({ data: { slug, playerId: playerId!, ...input } }),
    onSuccess: (result) => {
      if (result.ok) {
        queryClient.setQueryData(entryKey, result.entry);
        setStroke(emptyStroke());
        setLockError(null);
      } else {
        setLockError(LOCK_ERRORS[result.error]);
      }
    },
    onError: () => setLockError(LOCK_ERRORS.failed),
  });

  // Collect each new live price that lands inside the player's round.
  const roundStart = entry?.roundStart ?? null;
  useEffect(() => setTicks([]), [roundStart]);
  const livePrice = price.price;
  const liveAt = price.fetchedAt;
  useEffect(() => {
    if (roundStart === null || livePrice === null || liveAt === null) return;
    if (liveAt < roundStart || liveAt > roundStart + ROUND_MS) return;
    setTicks((prev) =>
      prev.some((p) => p.t === liveAt) ? prev : [...prev, { t: liveAt, price: livePrice }],
    );
  }, [roundStart, livePrice, liveAt]);

  if (!token) return <PlayNotFound />;

  const candles = chart.candles;
  const lastCandle = candles.at(-1);
  const clock = now ?? liveAt ?? (lastCandle ? lastCandle.t + MINUTE : 0);
  const phase = entry ? roundPhase(entry.roundStart, clock) : "draw";
  const started = entry !== null && phase !== "waiting";
  const latestPrice = livePrice ?? lastCandle?.close ?? null;

  // Before the round the chart is measured from the latest price; once it starts, from the
  // price at the start of the round, so the player's line and the real line share a zero.
  const anchor = started ? entry.roundStart : clock;
  let base = latestPrice;
  if (started) {
    base =
      candles.find((c) => c.t === entry.roundStart)?.open ??
      ticks[0]?.price ??
      candles.filter((c) => c.t < entry.roundStart).at(-1)?.close ??
      latestPrice;
  }
  const pct = (value: number) => (base ? (value / base - 1) * 100 : 0);

  const history: HistoryPoint[] = [];
  const real: RealPoint[] = [];
  if (base) {
    for (const c of candles) {
      const t = c.t + MINUTE;
      if (t <= anchor && t >= anchor - HISTORY_MS) history.push({ t, pct: pct(c.close) });
    }
    history.push({ t: anchor, pct: 0 });
    if (started) {
      const until = Math.min(clock, entry.roundStart + ROUND_MS);
      for (const c of candles) {
        const t = c.t + MINUTE;
        if (c.t >= entry.roundStart && t <= until) {
          real.push({ ms: t - entry.roundStart, pct: pct(c.close) });
        }
      }
      for (const tick of ticks) real.push({ ms: tick.t - entry.roundStart, pct: pct(tick.price) });
      real.sort((a, b) => a.ms - b.ms);
    }
  }

  const drawn = entry?.points ?? stroke.filter((v): v is number => v !== null);
  const peak = (values: number[]) => values.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
  const yMax = Math.max(
    0.5,
    peak(history.map((p) => p.pct)) * 1.25,
    peak(real.map((p) => p.pct)) * 1.2,
    peak(drawn),
  );

  const target = entry?.roundStart ?? (now === null ? null : nextRoundStart(now));
  const untilStart = target === null || now === null ? null : target - now;
  const untilEnd = target === null || now === null ? null : target + ROUND_MS - now;
  const show = (ms: number | null) => (ms === null ? "–:––" : formatCountdown(ms));
  const up = (token.change1h ?? 0) >= 0;
  const snapped = snapStroke(stroke);

  return (
    <main className="mx-auto max-w-5xl px-4 pb-16 pt-5">
      <Link
        to="/"
        className="inline-flex items-center gap-1 text-sm font-semibold text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="size-4" aria-hidden="true" /> All rounds
      </Link>

      <header className="mt-4 grid grid-cols-[auto_minmax(0,1fr)] items-center gap-3 sm:flex sm:justify-between">
        <div className="col-span-2 flex min-w-0 items-center gap-3">
          <TokenLogo logo={token.logo} symbol={token.symbol} />
          <div className="min-w-0">
            <h1 className="truncate text-3xl font-extrabold leading-none sm:text-4xl">
              Call {token.symbol}
            </h1>
            <p className="mt-1 truncate text-sm text-muted-foreground">
              {token.name}
              {token.longTail && " · Long tail of the day"}
            </p>
          </div>
        </div>
        <div className="col-span-2 sm:text-right">
          <p className="flex items-baseline gap-2 sm:justify-end">
            <span className="font-display text-3xl font-extrabold tabular">
              {formatPrice(latestPrice)}
            </span>
            <span
              className={cn(
                "text-sm font-bold tabular",
                token.change1h === null ? "text-muted-foreground" : up ? "text-up" : "text-down",
              )}
            >
              {formatPct(token.change1h)} 1h
            </span>
          </p>
          <CgAttribution className="mt-0.5" />
        </div>
      </header>

      <div className="mt-4">
        <DataNotice error={chart.error ?? price.error} />
      </div>

      <section
        aria-live="polite"
        className="mt-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 rounded-2xl border-2 border-border bg-surface px-4 py-3"
      >
        {phase === "draw" && (
          <>
            <p className="font-bold">Draw the next round</p>
            <p className="text-sm text-muted-foreground">
              Starts in <span className="font-bold text-foreground tabular">{show(untilStart)}</span>
            </p>
          </>
        )}
        {phase === "waiting" && (
          <>
            <p className="flex items-center gap-2 font-bold">
              <Check className="size-4 text-primary" aria-hidden="true" />
              Waiting for round to start
            </p>
            <p className="font-display text-2xl font-extrabold text-primary tabular">
              {show(untilStart)}
            </p>
          </>
        )}
        {phase === "live" && (
          <>
            <p className="flex items-center gap-2 font-bold">
              <span className="size-2.5 rounded-full bg-real animate-live" aria-hidden="true" />
              Round is live
            </p>
            <p className="font-display text-2xl font-extrabold text-real tabular">
              {show(untilEnd)} <span className="text-sm font-bold text-muted-foreground">left</span>
            </p>
          </>
        )}
        {phase === "done" && (
          <>
            <p className="font-bold">Round over</p>
            <Button
              className="rounded-full font-bold"
              onClick={() => queryClient.setQueryData(entryKey, null)}
            >
              Play next round
            </Button>
          </>
        )}
      </section>

      <section className="mt-3 rounded-3xl border-2 border-border bg-card p-2 shadow-pop sm:p-4">
        <DrawChart
          tokenSymbol={token.symbol}
          history={history}
          anchor={anchor}
          yMax={yMax}
          stroke={stroke}
          {...(entry ? {} : { onStroke: setStroke })}
          locked={entry?.points ?? null}
          real={real}
          live={phase === "live"}
        />
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-2 pb-1 pt-2">
          <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
            <li className="flex items-center gap-1.5">
              <span className="h-0.5 w-4 rounded bg-foreground" /> Last 60 min
            </li>
            <li className="flex items-center gap-1.5">
              <span className="h-1 w-4 rounded bg-player" /> Your call
            </li>
            <li className="flex items-center gap-1.5">
              <span className="h-1 w-4 rounded bg-real" /> Real price
            </li>
          </ul>
          <CgAttribution />
        </div>
      </section>

      {!entry && (
        <div className="mt-4 grid grid-cols-[auto_minmax(0,1fr)] gap-3">
          <Button
            variant="outline"
            size="lg"
            className="h-14 rounded-full border-2 px-6 text-base font-bold"
            disabled={!hasInk(stroke) || lock.isPending}
            onClick={() => {
              setStroke(emptyStroke());
              setLockError(null);
            }}
          >
            <Eraser aria-hidden="true" /> Clear
          </Button>
          <Button
            size="lg"
            className="h-14 rounded-full text-lg font-extrabold shadow-pop"
            disabled={!snapped || !playerId || now === null || lock.isPending}
            onClick={() => {
              if (!snapped) return;
              lock.mutate({ roundStart: nextRoundStart(Date.now()), points: snapped });
            }}
          >
            <Lock aria-hidden="true" /> {lock.isPending ? "Locking…" : "Lock in"}
          </Button>
        </div>
      )}
      {lockError && !entry && (
        <p role="alert" className="mt-3 text-sm font-semibold text-destructive">
          {lockError}
        </p>
      )}
      {!entry && (
        <p className="mt-3 text-sm text-muted-foreground">
          Drag across the green area right of the “now” line. Your line snaps to 30 points, one
          every 10 seconds.
        </p>
      )}
    </main>
  );
}
