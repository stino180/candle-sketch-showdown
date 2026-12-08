import { useSuspenseQuery } from "@tanstack/react-query";
import { Link, createFileRoute, useRouter, type ErrorComponentProps } from "@tanstack/react-router";
import { ArrowRight } from "lucide-react";

import { Button } from "@/components/ui/button";
import { CgAttribution } from "@/components/cg-attribution";
import { DataNotice } from "@/components/site-header";
import { TokenLogo } from "@/components/token-logo";
import { useNow } from "@/hooks/use-now";
import { boardQuery } from "@/lib/queries";
import { formatCountdown, LOCK_MARGIN_MS, lockTime, openRoundStart } from "@/lib/rounds";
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
      <h1 className="text-2xl font-bold">The board didn't load</h1>
      <Button
        className="mt-4 rounded-md bg-primary px-5 py-2 font-bold text-primary-foreground"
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
  // Count down to the last moment a guest can still join the next round.
  const countdown =
    now === null
      ? "–:––"
      : formatCountdown(lockTime(openRoundStart(now, LOCK_MARGIN_MS.guest)) - LOCK_MARGIN_MS.guest - now);

  return (
    <main className="mx-auto max-w-4xl px-4 pb-20 pt-10 sm:pt-14">
      <section className="mb-8 max-w-2xl">
        <h1 className="text-4xl font-bold leading-[1.05] tracking-tight sm:text-6xl">Draw the next five minutes.</h1>
        <p className="mt-4 text-base text-muted-foreground sm:text-lg">
          Pick a token, sketch where its price is heading, and lock it in. Then watch the real price chase your
          line.
        </p>
        <p className="mt-4 text-sm text-muted-foreground">
          Calls for the next round close in <span className="figure font-semibold text-foreground">{countdown}</span>.
          A new round starts every 5 minutes.
        </p>
      </section>

      <DataNotice error={board.error} />

      <div className="mt-4 overflow-hidden rounded-lg border border-border bg-card shadow-pop">
        <div
          aria-hidden="true"
          className="hidden grid-cols-[minmax(0,1fr)_9rem_6rem_7rem] gap-4 border-b border-border bg-surface px-5 py-2 text-xs font-medium text-muted-foreground sm:grid"
        >
          <span>Token</span>
          <span className="text-right">Price</span>
          <span className="text-right">1h</span>
          <span />
        </div>
        <ul className="divide-y divide-border">
          {board.tokens.map((token) => (
            <li key={token.slug}>
              <TokenRow token={token} />
            </li>
          ))}
        </ul>
      </div>
      <CgAttribution className="mt-2" />
    </main>
  );
}

function TokenRow({ token }: { token: BoardToken }) {
  const up = (token.change1h ?? 0) >= 0;
  return (
    <article
      className={cn(
        "group relative grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 px-5 py-4 transition-colors hover:bg-surface sm:grid-cols-[minmax(0,1fr)_9rem_6rem_7rem]",
        token.tooCalm && "text-muted-foreground",
      )}
    >
      <div className="flex min-w-0 items-center gap-3">
        <TokenLogo logo={token.logo} symbol={token.symbol} {...(token.tooCalm ? { className: "grayscale" } : {})} />
        <div className="min-w-0">
          <h2 className="flex flex-wrap items-baseline gap-x-2 text-lg font-semibold leading-tight">
            <Link
              to="/play/$token"
              params={{ token: token.slug }}
              className="outline-hidden after:absolute after:inset-0 focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-ring"
            >
              {token.symbol}
            </Link>
            {token.longTail && <span className="text-xs font-semibold text-player">Long tail of the day</span>}
          </h2>
          <p className="truncate text-sm text-muted-foreground">{token.name}</p>
        </div>
      </div>

      <p className="figure text-right text-base font-medium sm:text-lg">{formatPrice(token.price)}</p>

      <p
        className={cn(
          "figure col-start-2 text-right text-sm sm:col-start-auto",
          token.change1h === null ? "text-muted-foreground" : up ? "text-up" : "text-down",
        )}
      >
        {formatPct(token.change1h)}
        <span className="sr-only"> in the last hour</span>
      </p>

      <p className="col-span-2 text-right text-sm sm:col-span-1">
        {token.tooCalm ? (
          <span className="text-muted-foreground">Too calm to call</span>
        ) : (
          <span className="inline-flex items-center gap-1 font-semibold text-primary group-hover:underline">
            Call it <ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
          </span>
        )}
      </p>
    </article>
  );
}
