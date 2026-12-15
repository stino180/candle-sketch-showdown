import { useMutation, useQuery, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import {
  Link,
  createFileRoute,
  notFound,
  useRouter,
  type ErrorComponentProps,
} from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { ArrowLeft, Check, Eraser, Lock, ShieldCheck, Undo2 } from "lucide-react";
import { useCallback, useEffect, useState } from "react";

import { CgAttribution } from "@/components/cg-attribution";
import { CommitBadge, CommitProof, WalletNote } from "@/components/onchain";
import { bumpBalance, useWallet } from "@/lib/wallet-store";
import { DrawChart, type HistoryPoint, type RealPoint } from "@/components/draw-chart";
import { DataNotice } from "@/components/site-header";
import { TokenLogo } from "@/components/token-logo";
import { Button } from "@/components/ui/button";
import { useNow } from "@/hooks/use-now";
import { getRoundState } from "@/lib/round-state.functions";
import { canonicalPoints, commitHash, memoText, newSalt } from "@/lib/commit";
import { serverNow } from "@/lib/clock";
import { formatSol, STAKE_LAMPORTS, TREASURY_ADDRESS } from "@/lib/stakes";
import { getActiveEntry, getEntryResult, lockIn, proveEntry } from "@/lib/entries.functions";
import type { ActiveEntry } from "@/lib/entries.server";
import { boardQuery, chartQuery, priceQuery } from "@/lib/queries";
import {
  HISTORY_MS,
  ROUND_MS,
  closesBefore,
  formatCountdown,
  LOCK_MARGIN_MS,
  lockTime,
  openRoundStart,
  roundPhase,
  sigma5,
} from "@/lib/rounds";
import type { ScoreBreakdown } from "@/lib/score";
import { drawRange, emptyStroke, zoomRange, hasInk, remember, snapStroke, type Stroke } from "@/lib/stroke";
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
    const title = loaderData ? `Draw ${loaderData.symbol} — Chartist` : "Play — Chartist";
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
      <h1 className="text-3xl">No rounds for “{token}”</h1>
      <p className="mt-2 text-muted-foreground">That token isn't on today's board.</p>
      <Button asChild className="mt-6 rounded-md font-medium">
        <Link to="/">Back to the board</Link>
      </Button>
    </div>
  );
}

function PlayError({ reset }: ErrorComponentProps) {
  const router = useRouter();
  return (
    <div className="mx-auto max-w-md px-4 py-16 text-center">
      <h1 className="text-3xl">This round didn't load</h1>
      <Button
        className="mt-6 rounded-md font-medium"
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

const PROOF_ERRORS = {
  locked: "This round has locked, so it can't take a proof any more. Your call still counts.",
  no_entry: "We couldn't find that call. Refresh and try again.",
  already_committed: "This call already has an onchain proof.",
  commit_invalid: "The onchain commit didn't check out, so no proof was added. Your call still counts.",
  wallet_cancelled: "You cancelled the transaction in your wallet, so no proof was added.",
  wallet_failed: "The devnet transaction didn't go through. Make sure you have devnet SOL, then try again.",
  failed: "That didn't save. Try again.",
} as const;

const LOCK_ERRORS = {
  locked: "Lock-in just closed for that round. Lock in again for the next one.",
  too_calm: "Too calm to call right now.",
  already_entered: "You already locked in a call for this round.",
  unknown_token: "This token isn't on today's board any more.",
  failed: "That didn't save. Try again.",
  commit_invalid: "Your onchain commit didn't check out, so the call wasn't saved. Try again.",
  wallet_cancelled: "You cancelled the transaction in your wallet, so nothing was locked in.",
  wallet_failed: "The devnet transaction didn't go through. Make sure you have devnet SOL, then try again.",
} as const;

const off = (value: number) => `${value.toFixed(2)}%`;

/** How the call did against drawing nothing at all, in plain words. */
function vsFlat(result: ScoreBreakdown): string {
  const gap = `On average your line was ${off(result.playerError)} away from the real price; a flat line would have been ${off(result.flatError)} away.`;
  // Compare as shown (2 decimals), so "beat" never sits next to two equal numbers.
  if (off(result.playerError) !== off(result.flatError) && result.playerError < result.flatError) {
    return `You beat a flat line. ${gap}`;
  }
  if (result.playerError < result.flatError) return `About as good as a flat line, so this call scores next to nothing. ${gap}`;
  return `A flat line would have done at least as well, so this call scores 0. ${gap}`;
}

function ScoreCard({ result }: { result: ScoreBreakdown }) {
  const parts = [
    { label: "Accuracy", value: `${Math.round(result.accuracy)}%` },
    { label: "Endpoint bonus", value: `+${Math.round(result.bonus)}` },
    { label: "Difficulty", value: `×${result.multiplier.toFixed(2)}` },
  ];
  return (
    <div className="grid gap-3 sm:grid-cols-[auto_minmax(0,1fr)] sm:items-center sm:gap-6">
      <p>
        <span className="block text-xs text-muted-foreground">Your score</span>
        <span className=" text-5xl font-medium leading-none text-primary figure">{result.score}</span>
        <span className="ml-1 text-sm font-medium text-muted-foreground">/ 375</span>
      </p>
      <div className="min-w-0">
        <dl className="grid grid-cols-3 gap-2">
          {parts.map((part) => (
            <div key={part.label} className="rounded-xl border border-border bg-card px-3 py-2">
              <dt className="text-xs text-muted-foreground">{part.label}</dt>
              <dd className=" text-xl font-medium figure">{part.value}</dd>
            </div>
          ))}
        </dl>
        <p className="mt-2 text-sm text-muted-foreground">
          <span className="font-medium text-foreground">vs flat line:</span> {vsFlat(result)}
        </p>
      </div>
    </div>
  );
}

function Play() {
  const { token: slug } = Route.useParams();
  const { data: board } = useSuspenseQuery(boardQuery);
  const { data: chart } = useSuspenseQuery(chartQuery(slug));
  const { data: price } = useSuspenseQuery(priceQuery(slug));
  const token = board.tokens.find((t) => t.slug === slug);

  const now = useNow();
  const queryClient = useQueryClient();
  const fetchEntry = useServerFn(getActiveEntry);
  const saveEntry = useServerFn(lockIn);
  const addProof = useServerFn(proveEntry);

  // The line being drawn, and the lines before each edit for Undo.
  const [draft, setDraft] = useState<{ stroke: Stroke; past: Stroke[] }>(() => ({
    stroke: emptyStroke(),
    past: [],
  }));
  const stroke = draft.stroke;
  const editStroke = useCallback(
    (next: Stroke) => setDraft((d) => ({ stroke: next, past: remember(d.past, d.stroke) })),
    [],
  );
  const undo = useCallback(
    () =>
      setDraft((d) => {
        const previous = d.past.at(-1);
        return previous ? { stroke: previous, past: d.past.slice(0, -1) } : d;
      }),
    [],
  );
  const [lockError, setLockError] = useState<string | null>(null);
  // Wallet players can put 0.05 devnet SOL on their call (src/lib/stakes.ts).
  const [stake, setStake] = useState(false);
  // After a round, zoom in on the real line by default so a quiet market still shows its shape.
  const [zoomed, setZoomed] = useState(true);
  const wallet = useWallet();
  const [commitStep, setCommitStep] = useState<string | null>(null);
  const observe = useServerFn(getRoundState);

  const entryKey = ["entry", slug];
  const { data: entry = null } = useQuery({
    queryKey: entryKey,
    queryFn: () => fetchEntry({ data: { slug } }),
    staleTime: Infinity,
  });

  // A call locked in as a guest can still be committed onchain after connecting, until the round locks.
  const prove = useMutation({
    mutationFn: async (current: { roundStart: number; points: number[] }) => {
      if (!wallet) return { ok: false as const, error: "wallet_failed" as const };
      const salt = newSalt();
      const hash = await commitHash({ slug, roundStart: current.roundStart, wallet: wallet.address, points: current.points, salt });
      const solana = await import("@/lib/solana-wallet");
      let signature: string;
      try {
        setCommitStep("Approve the transaction in your wallet…");
        signature = await solana.sendMemo(wallet.address, memoText(hash));
        bumpBalance();
      } catch (e) {
        const cancelled = e instanceof Error && /reject|cancel|denied/i.test(e.message);
        return { ok: false as const, error: cancelled ? ("wallet_cancelled" as const) : ("wallet_failed" as const) };
      } finally {
        setCommitStep(null);
      }
      setCommitStep("Checking your commit on devnet…");
      try {
        return await addProof({ data: { slug, roundStart: current.roundStart, commit: { wallet: wallet.address, salt, signature } } });
      } finally {
        setCommitStep(null);
      }
    },
    onSuccess: (result) => {
      if (result.ok) {
        queryClient.setQueryData<ActiveEntry | null>(entryKey, (old) => (old ? { ...old, commit: result.commit } : old));
        setLockError(null);
      } else {
        setLockError(PROOF_ERRORS[result.error]);
      }
    },
    onError: () => setLockError(PROOF_ERRORS.failed),
  });

  const lock = useMutation({
    mutationFn: async (input: { roundStart: number; points: number[] }) => {
      if (!wallet) return saveEntry({ data: { slug, ...input } });
      // Wallet players commit a hash of the call on Solana devnet first; the salt stays secret until the round ends.
      const points = canonicalPoints(input.points);
      const salt = newSalt();
      const hash = await commitHash({ slug, roundStart: input.roundStart, wallet: wallet.address, points, salt });
      const solana = await import("@/lib/solana-wallet");
      let signature: string;
      try {
        setCommitStep("Approve the transaction in your wallet…");
        signature = await solana.sendMemo(
          wallet.address,
          memoText(hash),
          stake ? { to: TREASURY_ADDRESS, lamports: STAKE_LAMPORTS } : undefined,
        );
        bumpBalance();
      } catch (e) {
        const cancelled = e instanceof Error && /reject|cancel|denied/i.test(e.message);
        return { ok: false as const, error: cancelled ? ("wallet_cancelled" as const) : ("wallet_failed" as const) };
      } finally {
        setCommitStep(null);
      }
      setCommitStep("Checking your commit on devnet…");
      try {
        return await saveEntry({ data: { slug, ...input, points, commit: { wallet: wallet.address, salt, signature }, stake } });
      } finally {
        setCommitStep(null);
      }
    },
    onSuccess: (result) => {
      if (result.ok) {
        queryClient.setQueryData(entryKey, result.entry);
        setDraft({ stroke: emptyStroke(), past: [] });
        setLockError(null);
      } else {
        setLockError(LOCK_ERRORS[result.error]);
      }
    },
    onError: () => setLockError(LOCK_ERRORS.failed),
  });

  const roundStart = entry?.roundStart ?? null;
  const { data: roundState } = useQuery({
    queryKey: ["round-state", slug, roundStart],
    queryFn: () => roundStart === null ? Promise.resolve({ p0: null, status: null, prices: [] }) : observe({ data: { slug, roundStart } }),
    enabled: roundStart !== null,
    refetchInterval: 10_000,
  });
  const roundStatus = roundState?.status ?? null;
  const fetchResult = useServerFn(getEntryResult);
  const { data: outcome } = useQuery({
    queryKey: ["entry-result", slug, roundStart, roundStatus],
    queryFn: () => roundStart === null ? Promise.resolve({ status: null, result: null }) : fetchResult({ data: { slug, roundStart } }),
    enabled: roundStart !== null && roundStatus === "done",
    staleTime: Infinity,
  });
  const livePrice = price.price;
  const liveAt = price.fetchedAt;

  // Ctrl/Cmd+Z steps back while the line can still be edited.
  const canEdit = entry === null && !lock.isPending;
  useEffect(() => {
    if (!canEdit) return;
    const onKey = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.shiftKey || event.altKey) return;
      if (event.key.toLowerCase() !== "z") return;
      event.preventDefault();
      undo();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [canEdit, undo]);

  if (!token) return <PlayNotFound />;

  const candles = chart.candles;
  const lastCandle = candles.at(-1);
  const clock = now ?? liveAt ?? (lastCandle ? lastCandle.t + MINUTE : 0);
  const phase = entry ? roundPhase(entry.roundStart, clock) : "draw";
  const started = entry !== null && (phase === "live" || phase === "done");
  const latestPrice = livePrice ?? lastCandle?.close ?? null;

  // Before the round the chart is measured from the latest price; once it starts, from p0,
  // the round's price at its start, so every player's line and the real line share a zero.
  const anchor = started ? entry.roundStart : clock;
  const base = started ? (roundState?.p0 ?? latestPrice) : latestPrice;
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
      // Only the round's own samples: they are what scoring uses, and mixing in candle closes
      // (a second price source) made the line jump where the two disagreed.
      for (const point of roundState?.prices ?? []) real.push({ ms: point.ms, pct: pct(point.price) });
      real.sort((a, b) => a.ms - b.ms);
    }
  }

  const drawn = entry?.points ?? stroke.filter((v): v is number => v !== null);
  const peak = (values: number[]) => values.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
  // The scale follows the token's volatility (about 3 x sigma5); it only grows past that to
  // keep the last hour, a locked call and the real price on screen (a clipped history line
  // reads as broken, with gaps where it leaves the chart).
  const yMax = Math.max(
    drawRange(sigma5(closesBefore(candles, anchor))),
    peak(history.map((p) => p.pct)) * 1.1,
    peak(real.map((p) => p.pct)) * 1.2,
    entry ? peak(drawn) : 0,
  );
  // A finished round can zoom to fit just the real line (the call may run off the edge).
  const realPeak = peak(real.map((p) => p.pct));
  const zoomMax = phase === "done" && real.length > 1 ? zoomRange(realPeak) : null;
  const canZoom = zoomMax !== null && zoomMax < yMax * 0.75;
  const shownMax = canZoom && zoomed ? zoomMax : yMax;
  const callOffScreen = canZoom && zoomed && peak(drawn) > zoomMax;

  const margin = wallet ? LOCK_MARGIN_MS.wallet : LOCK_MARGIN_MS.guest;
  const target = entry?.roundStart ?? (now === null ? null : openRoundStart(now, margin));
  const untilStart = target === null || now === null ? null : target - now;
  // Count down to when this page stops offering the round (lock time minus the margin).
  const untilLock = target === null || now === null ? null : (entry ? lockTime(target) : lockTime(target) - margin) - now;
  const tooCalm = token.tooCalm && !entry;
  const isVoid = roundState?.status === "void";
  const untilEnd = target === null || now === null ? null : target + ROUND_MS - now;
  const show = (ms: number | null) => (ms === null ? "–:––" : formatCountdown(ms));
  const up = (token.change1h ?? 0) >= 0;
  const snapped = snapStroke(stroke);

  return (
    <main className="mx-auto max-w-5xl px-4 pb-16 pt-5">
      <Link
        to="/"
        className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="size-4" aria-hidden="true" /> All tokens
      </Link>

      <header className="mt-4 grid grid-cols-[auto_minmax(0,1fr)] items-center gap-3 sm:flex sm:justify-between">
        <div className="col-span-2 flex min-w-0 items-center gap-3">
          <TokenLogo logo={token.logo} symbol={token.symbol} />
          <div className="min-w-0">
            <h1 className="truncate text-4xl leading-none sm:text-5xl">
              {token.symbol}
            </h1>
            <p className="mt-1 truncate text-sm italic text-muted-foreground">
              {token.name}
              {token.longTail && " · Long tail of the day"}
            </p>
          </div>
        </div>
        <div className="col-span-2 sm:text-right">
          <p className="flex items-baseline gap-2 sm:justify-end">
            <span className="figure text-3xl">
              {formatPrice(latestPrice)}
            </span>
            <span
              className={cn(
                "figure text-sm",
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
        className="wall-label mt-8 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 pb-1"
      >
        {phase === "draw" && (
          <>
            <p className="font-medium">{tooCalm ? "Too calm to call right now" : "Draw the next round"}</p>
            <p className="text-sm text-muted-foreground">
              {tooCalm ? (
                "This token is barely moving. Check back next round."
              ) : (
                <>
                  Locks in <span className="font-medium text-foreground figure">{show(untilLock)}</span>
                </>
              )}
            </p>
          </>
        )}
        {phase === "open" && entry && (
          <>
            <div>
              <p className="flex items-center gap-2 font-medium">
                <Check className="size-4 text-primary" aria-hidden="true" />
                Your call is in
              </p>
              {entry.basePrice !== null && (
                <p className="text-xs text-muted-foreground">
                  Price when you locked in: {formatPrice(entry.basePrice)}
                </p>
              )}
              {entry.commit && <CommitBadge commit={entry.commit} />}
              {!entry.commit && wallet && untilLock !== null && untilLock > 15_000 && (
                <Button
                  variant="outline"
                  size="sm"
                  className="mt-2 font-medium"
                  disabled={prove.isPending}
                  onClick={() => prove.mutate({ roundStart: entry.roundStart, points: entry.points })}
                >
                  <ShieldCheck aria-hidden="true" /> {prove.isPending ? "Adding proof…" : "Add onchain proof"}
                </Button>
              )}
            </div>
            <p className=" text-2xl font-medium text-primary figure">
              <span className="text-sm font-medium text-muted-foreground">Locks in</span> {show(untilLock)}
            </p>
          </>
        )}
        {phase === "locked" && (
          <p className="flex items-center gap-2 font-medium">
            <Lock className="size-4 text-primary" aria-hidden="true" />
            Locked — round starts in{" "}
            <span className=" text-2xl font-medium text-primary figure">
              {show(untilStart)}
            </span>
          </p>
        )}
        {phase === "live" && (
          <>
            <p className="flex items-center gap-2 font-medium">
              <span className="size-2.5 rounded-full bg-real animate-live" aria-hidden="true" />
              Round is live
            </p>
            <p className=" text-2xl font-medium text-real figure">
              {show(untilEnd)} <span className="text-sm font-medium text-muted-foreground">left</span>
            </p>
          </>
        )}
        {phase === "done" && (
          <>
            <p className="font-medium">
              {isVoid ? "Round void — not enough price data" : "Round over"}
            </p>
            <Button
              className="rounded-md font-medium"
              onClick={() => queryClient.setQueryData(entryKey, null)}
            >
              Play next round
            </Button>
          </>
        )}
      </section>

      {phase === "done" && !isVoid && (
        <section aria-live="polite" aria-label="Your score" className="mt-3 rounded-lg border border-primary bg-surface px-4 py-4">
          {outcome?.result ? (
            <>
              <ScoreCard result={outcome.result} />
              {outcome.commit && <CommitProof commit={outcome.commit} />}
            </>
          ) : (
            <p className="font-medium text-muted-foreground">Scoring your call…</p>
          )}
        </section>
      )}

      <section className="mt-6 border border-foreground bg-card p-3 shadow-pop sm:p-6">
        <DrawChart
          tokenSymbol={token.symbol}
          history={history}
          anchor={anchor}
          yMax={shownMax}
          stroke={stroke}
          {...(entry || tooCalm || lock.isPending ? {} : { onStroke: editStroke })}
          locked={entry?.points ?? null}
          real={real}
          live={phase === "live"}
          basePrice={base}
        />
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-2 pb-1 pt-2">
          <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
            <li className="flex items-center gap-1.5">
              <span className="h-0.5 w-4 rounded bg-muted-foreground" /> Last 60 min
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
        {canZoom && (
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-t border-border px-2 pt-2 text-xs text-muted-foreground">
            <p>
              {zoomed
                ? `Zoomed in: the real price moved at most ${realPeak.toFixed(3)}% this round.${callOffScreen ? " Your call runs past the edge." : ""}`
                : "A quiet round: the real line barely moved at this scale."}
            </p>
            <button
              type="button"
              onClick={() => setZoomed((z) => !z)}
              className="font-medium text-foreground underline underline-offset-4 hover:text-player"
            >
              {zoomed ? "Show full scale" : "Zoom to the real line"}
            </button>
          </div>
        )}
      </section>

      {!entry && !tooCalm && (
        <div className="mt-4">
          <WalletNote />
        </div>
      )}
      {!entry && (
        <div className="mt-4 grid grid-cols-[auto_auto_minmax(0,1fr)] gap-2 sm:gap-3">
          {wallet && (
            <label className="col-span-full flex cursor-pointer items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={stake}
                onChange={(e) => setStake(e.target.checked)}
                className="size-4 accent-[var(--player)]"
              />
              <span>
                Stake <span className="figure font-semibold">{formatSol(STAKE_LAMPORTS)}</span> (devnet) on this call.{" "}
                <span className="text-muted-foreground">
                  Stakers split the round's pot by score; refunded if you're the only one or the round is void.
                </span>
              </span>
            </label>
          )}
          <Button
            variant="outline"
            size="lg"
            className="h-14 rounded-md border px-4 text-base font-medium sm:px-6"
            disabled={draft.past.length === 0 || lock.isPending}
            title="Undo (Ctrl/Cmd+Z)"
            onClick={undo}
          >
            <Undo2 aria-hidden="true" /> Undo
          </Button>
          <Button
            variant="outline"
            size="lg"
            className="h-14 rounded-md border px-4 text-base font-medium sm:px-6"
            disabled={!hasInk(stroke) || lock.isPending}
            onClick={() => {
              editStroke(emptyStroke());
              setLockError(null);
            }}
          >
            <Eraser aria-hidden="true" /> Clear
          </Button>
          <Button
            size="lg"
            className="h-14 text-base font-medium"
            disabled={!snapped || !latestPrice || now === null || tooCalm || lock.isPending}
            onClick={() => {
              if (!snapped) return;
              lock.mutate({ roundStart: openRoundStart(serverNow(), margin), points: snapped });
            }}
          >
            <Lock aria-hidden="true" /> {lock.isPending ? "Locking…" : wallet ? (stake ? "Stake & lock in" : "Lock in onchain") : "Lock in"}
          </Button>
        </div>
      )}
      {phase === "draw" && !entry && snapped && (
        <p className="mt-2 px-2 text-xs text-muted-foreground">
          Tap the line to add a point, drag a point to move it, double-tap or hold to remove it (2 to 12 points).
        </p>
      )}
      {commitStep && (
        <p role="status" className="mt-3 text-sm font-semibold text-muted-foreground">
          {commitStep}
        </p>
      )}
      {lockError && (
        <p role="alert" className="mt-3 text-sm font-semibold text-destructive">
          {lockError}
        </p>
      )}
    </main>
  );
}
