import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useState, type FormEvent } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { NAME_MAX, NAME_MIN, cleanName } from "@/lib/names";
import { getLeaderboard, getMe, renameMe } from "@/lib/players.functions";
import type { BoardRow, Me, Period } from "@/lib/players.server";
import { cn } from "@/lib/utils";

const TOP = 50;

const RENAME_ERRORS = {
  invalid: `Use ${NAME_MIN}-${NAME_MAX} letters, numbers and spaces.`,
  taken: "That name is taken. Try another.",
  used: "You've already changed your name once.",
  failed: "That didn't save. Try again.",
} as const;

export const Route = createFileRoute("/leaderboard")({
  validateSearch: (search: Record<string, unknown>): { tab?: "all" } =>
    search["tab"] === "all" ? { tab: "all" } : {},
  head: () => ({
    meta: [
      { title: "Leaderboard — Call It" },
      { name: "description", content: "See who called the price best today and of all time on Call It." },
      { property: "og:title", content: "Leaderboard — Call It" },
      {
        property: "og:description",
        content: "See who called the price best today and of all time on Call It.",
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
      <h1 className="text-4xl font-extrabold sm:text-5xl">Leaderboard</h1>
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
        <TabsList className="h-11 w-full rounded-full p-1">
          <TabsTrigger value="today" className="flex-1 rounded-full py-2 font-bold">
            Today
          </TabsTrigger>
          <TabsTrigger value="all" className="flex-1 rounded-full py-2 font-bold">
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

function NameCard() {
  const queryClient = useQueryClient();
  const fetchMe = useServerFn(getMe);
  const rename = useServerFn(renameMe);
  const { data: me } = useQuery({ queryKey: ["me"], queryFn: () => fetchMe(), staleTime: Infinity });
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | null>(null);

  const save = useMutation({
    mutationFn: (name: string) => rename({ data: { name } }),
    onSuccess: (result) => {
      if (!result.ok) {
        setError(RENAME_ERRORS[result.error]);
        return;
      }
      queryClient.setQueryData<Me>(["me"], result.me);
      void queryClient.invalidateQueries({ queryKey: ["leaderboard"] });
      setEditing(false);
      setError(null);
    },
    onError: () => setError(RENAME_ERRORS.failed),
  });

  function submit(event: FormEvent) {
    event.preventDefault();
    const name = cleanName(draft);
    if (!name) {
      setError(RENAME_ERRORS.invalid);
      return;
    }
    save.mutate(name);
  }

  return (
    <section
      aria-label="Your name"
      className="mt-5 rounded-2xl border-2 border-border bg-card px-4 py-3"
    >
      {!editing ? (
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
          <div className="min-w-0">
            <p className="text-xs text-muted-foreground">You're playing as</p>
            <p className="truncate font-display text-xl font-extrabold" data-testid="my-name">
              {me ? me.name : "…"}
            </p>
          </div>
          {me?.canRename && (
            <Button
              variant="secondary"
              className="shrink-0 rounded-full font-bold"
              onClick={() => {
                setDraft(me.name);
                setError(null);
                setEditing(true);
              }}
            >
              Change name
            </Button>
          )}
        </div>
      ) : (
        <form onSubmit={submit} noValidate>
          <label htmlFor="display-name" className="text-xs text-muted-foreground">
            New name
          </label>
          <div className="mt-1 grid grid-cols-[minmax(0,1fr)_auto_auto] gap-2">
            <Input
              id="display-name"
              autoFocus
              value={draft}
              maxLength={NAME_MAX}
              autoComplete="off"
              aria-invalid={error !== null}
              aria-describedby="display-name-help"
              onChange={(event) => {
                setDraft(event.target.value);
                setError(null);
              }}
              className="h-11 rounded-full px-4"
            />
            <Button type="submit" disabled={save.isPending} className="h-11 rounded-full font-bold">
              Save
            </Button>
            <Button
              type="button"
              variant="ghost"
              className="h-11 rounded-full"
              onClick={() => setEditing(false)}
            >
              Cancel
            </Button>
          </div>
          <p
            id="display-name-help"
            role={error ? "alert" : undefined}
            className={cn("mt-2 text-xs", error ? "text-destructive" : "text-muted-foreground")}
          >
            {error ??
              `You can only change your name once. ${NAME_MIN}-${NAME_MAX} letters, numbers and spaces.`}
          </p>
        </form>
      )}
    </section>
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
          <div key={i} className="h-[68px] animate-pulse rounded-2xl bg-card" />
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
        <p className="mt-6 rounded-2xl border-2 border-dashed border-border px-4 py-8 text-center text-sm text-muted-foreground">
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
          <Link to="/" className="font-bold text-primary underline-offset-4 hover:underline">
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
        "grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 rounded-2xl border-2 border-border bg-card px-4 py-3",
        first && "border-primary",
        row.isMe && "border-player bg-player/10",
      )}
    >
      <span
        className={cn(
          "flex h-9 min-w-9 shrink-0 items-center justify-center rounded-full bg-muted px-2 font-display text-lg font-extrabold tabular",
          first && "bg-primary text-primary-foreground",
        )}
      >
        <span className="sr-only">Rank </span>
        {row.rank}
      </span>
      <div className="min-w-0">
        <p className="flex items-center gap-2 font-bold">
          <span className="truncate">{row.name}</span>
          {row.isMe && (
            <span className="shrink-0 rounded-full bg-player px-2 py-0.5 text-[11px] font-extrabold uppercase tracking-wide text-background">
              You
            </span>
          )}
        </p>
        <p className="text-xs text-muted-foreground tabular">
          {row.rounds} {row.rounds === 1 ? "round" : "rounds"} · avg {row.average.toLocaleString("en-US", { maximumFractionDigits: 1 })} · best{" "}
          {row.best.toLocaleString("en-US")}
        </p>
      </div>
      <p className="shrink-0 text-right font-display text-xl font-extrabold tabular">
        {row.total.toLocaleString("en-US")}
        <span className="block font-sans text-[11px] font-medium text-muted-foreground">total</span>
      </p>
    </li>
  );
}
