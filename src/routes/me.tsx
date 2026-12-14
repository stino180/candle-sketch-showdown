import { useQuery } from "@tanstack/react-query";
import { Link, createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { ExternalLink, ShieldCheck } from "lucide-react";

import { NameCard } from "@/components/name-card";
import { explorerTxUrl } from "@/lib/commit";
import { serverNow } from "@/lib/clock";
import { formatSol } from "@/lib/stakes";
import { getMyRounds } from "@/lib/entries.functions";
import type { MyRound } from "@/lib/entries.server";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/me")({
  head: () => ({
    meta: [
      { title: "My works — Chartist" },
      { name: "description", content: "Your calls on Chartist: upcoming, live and finished rounds with scores." },
    ],
  }),
  component: MyRounds,
});

function MyRounds() {
  const fetchRounds = useServerFn(getMyRounds);
  const { data: rounds, isPending } = useQuery({
    queryKey: ["my-rounds"],
    queryFn: () => fetchRounds(),
    refetchInterval: 15_000,
  });

  const open = (rounds ?? []).filter((r) => r.status !== "done" && r.status !== "void");
  const past = (rounds ?? []).filter((r) => r.status === "done" || r.status === "void");
  const scored = past.filter((r) => r.score !== null);
  const total = scored.reduce((sum, r) => sum + (r.score ?? 0), 0);

  return (
    <main className="mx-auto max-w-4xl px-4 pb-20 pt-10">
      <h1 className="text-4xl">My works</h1>
      <p className="mt-2 text-muted-foreground">
        Every call you've made, newest first.
        {scored.length > 0 && (
          <>
            {" "}
            <span className="figure font-semibold text-foreground">{Math.round(total)}</span> points across{" "}
            <span className="figure font-semibold text-foreground">{scored.length}</span> scored{" "}
            {scored.length === 1 ? "round" : "rounds"}.
          </>
        )}
      </p>
      <NameCard />

      {isPending ? (
        <p className="mt-8 text-muted-foreground">Loading your rounds…</p>
      ) : !rounds?.length ? (
        <div className="mt-8 rounded-lg border border-border bg-card p-6 shadow-pop">
          <p className="font-semibold">No calls yet.</p>
          <p className="mt-1 text-muted-foreground">
            Pick a token on the{" "}
            <Link to="/" className="font-semibold text-primary underline">
              round board
            </Link>
            , draw the next five minutes and lock it in. It shows up here.
          </p>
        </div>
      ) : (
        <>
          {open.length > 0 && <RoundList title="Upcoming and live" rounds={open} />}
          {past.length > 0 && <RoundList title="Finished" rounds={past} />}
        </>
      )}
    </main>
  );
}

function RoundList({ title, rounds }: { title: string; rounds: MyRound[] }) {
  return (
    <section className="mt-10">
      <h2 className="text-xl">{title}</h2>
      <ul className="mt-3 divide-y divide-border overflow-hidden rounded-lg border border-border bg-card shadow-pop">
        {rounds.map((r) => (
          <li key={`${r.symbol}-${r.roundStart}`} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-4 px-5 py-4 sm:grid-cols-[10rem_minmax(0,1fr)_8rem]">
            <div>
              <p className="text-lg font-semibold">
                {r.slug ? (
                  <Link to="/play/$token" params={{ token: r.slug }} className="hover:underline">
                    {r.symbol}
                  </Link>
                ) : (
                  r.symbol
                )}
              </p>
              <p className="figure text-sm text-muted-foreground">{formatRoundTime(r.roundStart)}</p>
              {r.commit && (
                <a
                  href={explorerTxUrl(r.commit.signature)}
                  target="_blank"
                  rel="noreferrer"
                  className="mt-1 inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline"
                >
                  <ShieldCheck className="size-3.5" aria-hidden="true" />
                  {r.commit.verified ? "Onchain proof" : "Commit sent"}
                  <ExternalLink className="size-3" aria-hidden="true" />
                </a>
              )}
              {r.stake && (
                <p className="figure mt-1 text-xs text-muted-foreground">
                  Staked {formatSol(r.stake.lamports)}
                  {r.stake.kind === "win" && r.stake.payout !== null && (
                    <span className="font-semibold text-foreground"> · won {formatSol(r.stake.payout)}</span>
                  )}
                  {r.stake.kind === "refund" && " · refunded"}
                  {r.stake.kind === "lost" && " · lost"}
                  {r.stake.kind === null && (r.status === "done" || r.status === "void") && " · paying out…"}
                </p>
              )}
            </div>
            <MiniChart points={r.points} real={r.real} className="col-span-2 row-start-2 h-16 w-full sm:col-span-1 sm:row-start-auto" />
            <p className="col-start-2 row-start-1 text-right sm:col-start-auto sm:row-start-auto">
              <Outcome round={r} />
            </p>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Outcome({ round }: { round: MyRound }) {
  if (round.status === "void") return <span className="text-sm text-muted-foreground">Void, not scored</span>;
  if (round.status === "done" && round.score !== null)
    return (
      <span className="figure text-2xl font-medium">
        {Math.round(round.score)}
        <span className="ml-1 font-sans text-xs text-muted-foreground">pts</span>
      </span>
    );
  if (round.roundStart > serverNow()) return <span className="text-sm text-muted-foreground">Starts soon</span>;
  return <span className="text-sm font-semibold text-real">Live now</span>;
}

/** The player's line (red pencil) against the real price (blue ink), both in % from the round start. */
function MiniChart({ points, real, className }: { points: number[]; real: (number | null)[] | null; className?: string }) {
  const values = [...points, ...(real ?? []).filter((v): v is number => v !== null), 0];
  const max = Math.max(0.1, ...values.map(Math.abs)) * 1.15;
  const w = 300;
  const h = 64;
  const x = (i: number) => ((i + 1) / points.length) * w;
  const y = (v: number) => h / 2 - (v / max) * (h / 2);
  const path = (vals: (number | null)[]) => {
    let d = `M0 ${y(0)}`;
    vals.forEach((v, i) => {
      if (v !== null) d += ` L${x(i).toFixed(1)} ${y(v).toFixed(1)}`;
    });
    return d;
  };
  return (
    <svg viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" className={cn("overflow-visible", className)} aria-hidden="true">
      <line x1={0} x2={w} y1={y(0)} y2={y(0)} className="stroke-border" strokeWidth={1} vectorEffect="non-scaling-stroke" />
      {real && <path d={path(real)} fill="none" className="stroke-real" strokeWidth={2} vectorEffect="non-scaling-stroke" />}
      <path d={path(points)} fill="none" className="stroke-player" strokeWidth={2.5} strokeLinecap="round" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

function formatRoundTime(ms: number): string {
  const d = new Date(ms);
  const today = new Date();
  const time = d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  return d.toDateString() === today.toDateString() ? `Today ${time}` : `${d.toLocaleDateString([], { month: "short", day: "numeric" })} ${time}`;
}
