import { useQuery } from "@tanstack/react-query";
import { Link, createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";

import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { NameCard } from "@/components/name-card";
import { getLeaderboard } from "@/lib/players.functions";
import type { BoardRow, Period } from "@/lib/players.server";
import { cn } from "@/lib/utils";

const TOP = 50;

export const Route = createFileRoute("/leaderboard")({
  validateSearch: (search: Record<string, unknown>): { tab?: "all" } =>
    search["tab"] === "all" ? { tab: "all" } : {},
  head: () => ({
    meta: [
      { title: "Leaderboard — Chartist" },
      { name: "description", content: "See who called the price best today and of all time on Chartist." },
      { property: "og:title", content: "Leaderboard — Chartist" },
      {
        property: "og:description",
        content: "See who called the price best today and of all time on Chartist.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Leaderboard,
});

function Leaderboard() {
  const { tab } = Route.useSearch();
  const navigate = Route.useNavigate();

  return (
    <main className="mx-auto max-w-2xl px-4 pb-16 pt-8">
      <h1 className="text-4xl sm:text-5xl">Leaderboard</h1>
      <p className="mt-2 text-sm text-muted-foreground">
        Ranked by total score. Rounds that were voided don't count.
      </p>

      <NameCard />

      <Tabs
        className="mt-6"
        value={tab === "all" ? "all" : "today"}
        onValueChange={(value) =>
          navigate({ to: ".", search: value === "all" ? { tab: "all" } : {}, replace: true })
        }
      >
        <TabsList className="h-11 w-full rounded-md p-1">
          <TabsTrigger value="today" className="flex-1 rounded-md py-2 font-medium">
            Today
          </TabsTrigger>
          <TabsTrigger value="all" className="flex-1 rounded-md py-2 font-medium">
            All time
          </TabsTrigger>
        </TabsList>
        <TabsContent value="today">
          <Board period="today" />
        </TabsContent>
        <TabsContent value="all">
          <Board period="all" />
        </TabsContent>
      </Tabs>
    </main>
  );
}

function Board({ period }: { period: Period }) {
  const fetchBoard = useServerFn(getLeaderboard);
  const { data: rows, isError } = useQuery({
    queryKey: ["leaderboard", period],
    queryFn: () => fetchBoard({ data: { period } }),
    staleTime: 30_000,
    refetchInterval: 30_000,
  });

  if (isError) {
    return <p className="mt-6 text-sm text-muted-foreground">The leaderboard didn't load. We'll keep trying.</p>;
  }
  if (!rows) {
    return (
      <div className="mt-4 space-y-2" aria-busy="true" aria-label="Loading leaderboard">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="h-[68px] animate-pulse rounded-lg bg-card" />
        ))}
      </div>
    );
  }

  const top = rows.slice(0, TOP);
  const mine = rows.find((row) => row.isMe);
  const below = mine && !top.includes(mine) ? mine : null;

  return (
    <>
      {period === "today" && (
        <p className="mt-3 text-xs text-muted-foreground">Today resets at 00:00 UTC.</p>
      )}
      {top.length === 0 ? (
        <p className="mt-6 rounded-lg border border-dashed border-border px-4 py-8 text-center text-sm text-muted-foreground">
          {period === "today" ? "No scored rounds yet today." : "No scored rounds yet."} Be the first on the board.
        </p>
      ) : (
        <ol className="mt-3 space-y-2">
          {top.map((row) => (
            <BoardItem key={row.name} row={row} />
          ))}
        </ol>
      )}
      {below && (
        <>
          <p className="my-2 text-center text-muted-foreground" aria-hidden="true">
            ···
          </p>
          <ol>
            <BoardItem row={below} />
          </ol>
        </>
      )}
      {!mine && (
        <p className="mt-4 text-sm text-muted-foreground">
          {period === "today" ? "You're not on today's board yet." : "You're not on the board yet."}{" "}
          <Link to="/" className="font-medium text-primary underline-offset-4 hover:underline">
            Play a round
          </Link>{" "}
          to get ranked.
        </p>
      )}
    </>
  );
}

function BoardItem({ row }: { row: BoardRow }) {
  const first = row.rank === 1;
  return (
    <li
      aria-current={row.isMe ? "true" : undefined}
      className={cn(
        "grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 rounded-lg border border-border bg-card px-4 py-3",
        first && "border-primary",
        row.isMe && "border-player bg-player/10",
      )}
    >
      <span
        className={cn(
          "flex h-9 min-w-9 shrink-0 items-center justify-center rounded-md bg-muted px-2 text-lg font-medium figure",
          first && "bg-primary text-primary-foreground",
        )}
      >
        <span className="sr-only">Rank </span>
        {row.rank}
      </span>
      <div className="min-w-0">
        <p className="flex items-center gap-2 font-medium">
          <span className="truncate">{row.name}</span>
          {row.isMe && (
            <span className="shrink-0 rounded-md bg-player px-2 py-0.5 text-[11px] font-medium uppercase tracking-wide text-background">
              You
            </span>
          )}
        </p>
        <p className="text-xs text-muted-foreground figure">
          {row.rounds} {row.rounds === 1 ? "round" : "rounds"} · avg {row.average.toLocaleString("en-US", { maximumFractionDigits: 1 })} · best{" "}
          {row.best.toLocaleString("en-US")}
        </p>
      </div>
      <p className="shrink-0 text-right text-xl font-medium figure">
        {row.total.toLocaleString("en-US")}
        <span className="block font-sans text-[11px] font-medium text-muted-foreground">total</span>
      </p>
    </li>
  );
}
