import { useSuspenseQuery } from "@tanstack/react-query";
import { Link, createFileRoute, useRouter, type ErrorComponentProps } from "@tanstack/react-router";
import { ArrowRight, Timer } from "lucide-react";

import { Button } from "@/components/ui/button";
import { CgAttribution } from "@/components/cg-attribution";
import { DataNotice } from "@/components/site-header";
import { TokenLogo } from "@/components/token-logo";
import { useNow } from "@/hooks/use-now";
import { boardQuery } from "@/lib/queries";
import { formatCountdown, nextRoundStart } from "@/lib/rounds";
import { formatPct, formatPrice, type BoardToken } from "@/lib/tokens";
import { cn } from "@/lib/utils";

// The home route ships no og:image, so serve-time hosting can inject the
// project's social preview (explicit og:image or latest screenshot).
export const Route = createFileRoute("/")({
  loader: ({ context }) => context.queryClient.ensureQueryData(boardQuery),
  head: () => ({
    meta: [
      { title: "Call It — draw where the price goes next" },
      {
        name: "description",
        content:
          "Pick a Solana token, draw its next 5 minutes, and watch the real price race your line. New rounds every 5 minutes.",
      },
      { property: "og:title", content: "Call It — draw where the price goes next" },
      {
        property: "og:description",
        content: "Pick a Solana token, draw its next 5 minutes, and watch the real price race your line.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Index,
  errorComponent: BoardError,
  notFoundComponent: () => <p className="p-8 text-center text-muted-foreground">Nothing here.</p>,
});

function BoardError({ reset }: ErrorComponentProps) {
  const router = useRouter();
  return (
    <div className="mx-auto max-w-md px-4 py-16 text-center">
      <h1 className="text-2xl font-extrabold">The board didn't load</h1>
      <Button
        className="mt-4 rounded-full bg-primary px-5 py-2 font-bold text-primary-foreground"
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

function Index() {
  const { data: board } = useSuspenseQuery(boardQuery);
  const now = useNow();
  const countdown = now === null ? "–:––" : formatCountdown(nextRoundStart(now) - now);

  return (
    <main className="mx-auto max-w-5xl px-4 pb-16 pt-8">
      <section className="mb-8">
        <p className="mb-3 inline-flex items-center gap-2 rounded-full border border-border bg-surface px-3 py-1 text-xs font-bold uppercase tracking-wider text-primary">
          <Timer className="size-3.5" aria-hidden="true" />
          Next round in <span className="tabular">{countdown}</span>
        </p>
        <h1 className="text-5xl font-extrabold leading-[0.95] sm:text-7xl">
          Draw the next <span className="text-primary">5 minutes.</span>
        </h1>
        <p className="mt-4 max-w-xl text-base text-muted-foreground sm:text-lg">
          Pick a token, sketch where its price is heading, and lock it in. Then watch the real
          price chase your line.
        </p>
      </section>

      <DataNotice error={board.error} />

      <ul className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {board.tokens.map((token) => (
          <li key={token.slug}>
            <TokenCard token={token} countdown={countdown} />
          </li>
        ))}
      </ul>
    </main>
  );
}

function TokenCard({ token, countdown }: { token: BoardToken; countdown: string }) {
  const up = (token.change1h ?? 0) >= 0;
  return (
    <article
      className={cn(
        "group relative flex h-full flex-col gap-4 rounded-3xl border-2 border-border bg-card p-5 shadow-pop transition-transform hover:-translate-y-1",
        token.longTail && "border-player/70",
        token.tooCalm && "opacity-50 grayscale hover:translate-y-0",
      )}
    >
      <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3">
        <TokenLogo logo={token.logo} symbol={token.symbol} />
        <div className="min-w-0">
          <h2 className="truncate text-2xl font-extrabold leading-none">
            <Link
              to="/play/$token"
              params={{ token: token.slug }}
              className="outline-hidden after:absolute after:inset-0 after:rounded-3xl focus-visible:after:ring-3 focus-visible:after:ring-ring"
            >
              {token.symbol}
            </Link>
          </h2>
          <p className="mt-1 truncate text-sm text-muted-foreground">{token.name}</p>
        </div>
        {token.longTail && (
          <span className="shrink-0 rounded-full bg-player px-2.5 py-1 text-[10px] font-extrabold uppercase leading-tight tracking-wide text-primary-foreground">
            Long tail
            <br />
            of the day
          </span>
        )}
      </div>

      <div>
        <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1">
          <p className="font-display text-3xl font-extrabold tabular">
            {formatPrice(token.price)}
          </p>
          <p
            className={cn(
              "shrink-0 rounded-full px-2 py-0.5 text-sm font-bold tabular",
              token.change1h === null
                ? "bg-muted text-muted-foreground"
                : up
                  ? "bg-up/15 text-up"
                  : "bg-down/15 text-down",
            )}
          >
            {formatPct(token.change1h)} <span className="font-medium opacity-80">1h</span>
          </p>
        </div>
        <CgAttribution className="mt-1" />
      </div>

      <div className="mt-auto flex items-center justify-between gap-3 border-t border-border pt-4">
        {token.tooCalm ? (
          <p className="text-sm font-bold text-muted-foreground">Too calm to call right now</p>
        ) : (
          <>
            <p className="text-sm text-muted-foreground">
              Next round in <span className="font-bold text-foreground tabular">{countdown}</span>
            </p>
            <span className="inline-flex items-center gap-1 rounded-full bg-primary px-3 py-1.5 text-sm font-extrabold text-primary-foreground">
              Call it <ArrowRight className="size-4" aria-hidden="true" />
            </span>
          </>
        )}
      </div>
    </article>
  );
}
