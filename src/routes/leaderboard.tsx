import { createFileRoute } from "@tanstack/react-router";

import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn } from "@/lib/utils";

type Row = { name: string; rounds: number; score: number };

// Sample players until scoring is built.
const TODAY: Row[] = [
  { name: "wickwizard", rounds: 14, score: 9120 },
  { name: "candle_goblin", rounds: 11, score: 8745 },
  { name: "lineslinger", rounds: 19, score: 8310 },
  { name: "bonkbrain", rounds: 8, score: 7690 },
  { name: "greencandle.sol", rounds: 12, score: 7105 },
  { name: "squiggle_szn", rounds: 6, score: 6480 },
  { name: "tapewormtrader", rounds: 9, score: 5925 },
  { name: "ngmi_nancy", rounds: 4, score: 4210 },
];

const ALL_TIME: Row[] = [
  { name: "lineslinger", rounds: 412, score: 284_300 },
  { name: "wickwizard", rounds: 388, score: 271_950 },
  { name: "oracle_of_orca", rounds: 356, score: 240_120 },
  { name: "candle_goblin", rounds: 301, score: 213_640 },
  { name: "jupjitsu", rounds: 277, score: 198_005 },
  { name: "bonkbrain", rounds: 260, score: 176_480 },
  { name: "squiggle_szn", rounds: 198, score: 151_230 },
  { name: "tapewormtrader", rounds: 174, score: 120_915 },
];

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
        Sample players for now. Real scores show up here once scoring is live.
      </p>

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
          <Board rows={TODAY} />
        </TabsContent>
        <TabsContent value="all">
          <Board rows={ALL_TIME} />
        </TabsContent>
      </Tabs>
    </main>
  );
}

function Board({ rows }: { rows: Row[] }) {
  return (
    <ol className="mt-4 space-y-2">
      {rows.map((row, i) => (
        <li
          key={row.name}
          className={cn(
            "grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 rounded-2xl border-2 border-border bg-card px-4 py-3",
            i === 0 && "border-primary",
          )}
        >
          <span
            className={cn(
              "flex size-9 shrink-0 items-center justify-center rounded-full bg-muted font-display text-lg font-extrabold tabular",
              i === 0 && "bg-primary text-primary-foreground",
            )}
          >
            {i + 1}
          </span>
          <div className="min-w-0">
            <p className="truncate font-bold">{row.name}</p>
            <p className="text-xs text-muted-foreground">{row.rounds} rounds</p>
          </div>
          <p className="shrink-0 font-display text-xl font-extrabold tabular">
            {row.score.toLocaleString("en-US")}
          </p>
        </li>
      ))}
    </ol>
  );
}
