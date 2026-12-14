import { useQuery, useSuspenseQuery } from "@tanstack/react-query";
import { Link, createFileRoute, useRouter, type ErrorComponentProps } from "@tanstack/react-router";
import { ArrowRight } from "lucide-react";

import { Button } from "@/components/ui/button";
import { CgAttribution } from "@/components/cg-attribution";
import { DataNotice } from "@/components/site-header";
import { TokenLogo } from "@/components/token-logo";
import { useNow } from "@/hooks/use-now";
import { boardQuery, chartQuery } from "@/lib/queries";
import { formatCountdown, LOCK_MARGIN_MS, lockTime, openRoundStart } from "@/lib/rounds";
import { formatPct, formatPrice, type BoardToken } from "@/lib/tokens";
import { cn } from "@/lib/utils";

// The home route ships no og:image, so serve-time hosting can inject the
// project's social preview (explicit og:image or latest screenshot).
export const Route = createFileRoute("/")({
  loader: ({ context }) => context.queryClient.ensureQueryData(boardQuery),
  head: () => ({
    meta: [
      { title: "Chartist — draw where the price goes next" },
      {
        name: "description",
        content:
          "Pick a Solana token, draw its next 5 minutes, and watch the real price race your line. New rounds every 5 minutes.",
      },
      { property: "og:title", content: "Chartist — draw where the price goes next" },
      {
        property: "og:description",
        content:
          "Pick a Solana token, draw its next 5 minutes, and watch the real price race your line.",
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
      <h1 className="text-2xl">The board didn't load</h1>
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
      : formatCountdown(
          lockTime(openRoundStart(now, LOCK_MARGIN_MS.guest)) - LOCK_MARGIN_MS.guest - now,
        );

  return (
    <main className="mx-auto max-w-5xl px-4 pb-24 pt-12 sm:pt-20">
      <section className="mb-14 grid gap-6 sm:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)] sm:items-end">
        <h1 className="text-5xl leading-[0.95] sm:text-7xl">
          Draw the next <em>five minutes.</em>
        </h1>
        <div className="text-sm leading-relaxed text-muted-foreground sm:pb-2">
          <p>
            Pick a token, draw where its price goes next, and lock it in. Then the market paints the
            real line over yours.
          </p>
          <p className="mt-3">
            Calls for the next round close in{" "}
            <span className="figure text-foreground">{countdown}</span>. A new round opens every 5
            minutes.
          </p>
        </div>
      </section>

      <DataNotice error={board.error} />

      <h2 className="sr-only">Tokens on show</h2>
      <ul className="grid gap-x-12 gap-y-16 sm:grid-cols-2 lg:grid-cols-3">
        {board.tokens.map((token) => (
          <li key={token.slug}>
            <TokenRow token={token} />
          </li>
        ))}
      </ul>
      <CgAttribution className="mt-10" />
    </main>
  );
}

/** A token's last hour, drawn as the work hanging on the wall. */
function Artwork({ slug, symbol, dim }: { slug: string; symbol: string; dim: boolean }) {
  const { data } = useQuery(chartQuery(slug));
  const closes = (data?.candles ?? [])
    .map((c) => c.close)
    .filter((v) => Number.isFinite(v) && v > 0);
  const W = 300;
  const H = 170;
  let path = "";
  if (closes.length > 1) {
    const lo = Math.min(...closes);
    const hi = Math.max(...closes);
    const span = hi - lo || hi * 0.001 || 1;
    path = closes
      .map((v, i) => {
        const x = (i / (closes.length - 1)) * W;
        const y = H - 12 - ((v - lo) / span) * (H - 24);
        return `${i === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(" ");
  }
  return (
    <div className="border-[6px] border-foreground bg-card p-4 shadow-pop">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="block aspect-[300/170] w-full"
        role="img"
        aria-label={`${symbol} price over the last hour`}
      >
        {path ? (
          <path
            d={path}
            fill="none"
            className={dim ? "stroke-muted-foreground" : "stroke-foreground"}
            strokeWidth={2}
            strokeLinejoin="round"
            strokeLinecap="round"
            vectorEffect="non-scaling-stroke"
          />
        ) : (
          <line x1={0} x2={W} y1={H / 2} y2={H / 2} className="stroke-border" strokeWidth={1} />
        )}
      </svg>
    </div>
  );
}

/** A token shown like a work in a gallery: its wall label. */
function TokenRow({ token }: { token: BoardToken }) {
  const up = (token.change1h ?? 0) >= 0;
  return (
    <article className={cn("group relative", token.tooCalm && "text-muted-foreground")}>
      <Artwork slug={token.slug} symbol={token.symbol} dim={token.tooCalm} />
      <div className="wall-label mt-6 max-w-[16rem]">
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <h3 className="text-3xl leading-none">
              <Link
                to="/play/$token"
                params={{ token: token.slug }}
                className="outline-hidden after:absolute after:inset-0 focus-visible:after:outline-2 focus-visible:after:outline-offset-4 focus-visible:after:outline-ring"
              >
                {token.symbol}
              </Link>
            </h3>
            <p className="mt-1 truncate text-sm italic text-muted-foreground">{token.name}</p>
          </div>
          <TokenLogo
            logo={token.logo}
            symbol={token.symbol}
            className={cn("size-8", token.tooCalm && "grayscale")}
          />
        </div>
        <dl className="mt-4 grid grid-cols-[auto_minmax(0,1fr)] gap-x-6 gap-y-1 text-sm">
          <dt className="text-muted-foreground">Price</dt>
          <dd className="figure text-right">{formatPrice(token.price)}</dd>
          <dt className="text-muted-foreground">Last hour</dt>
          <dd
            className={cn(
              "figure text-right",
              token.change1h === null ? "text-muted-foreground" : up ? "text-up" : "text-down",
            )}
          >
            {formatPct(token.change1h)}
          </dd>
        </dl>
        {token.longTail && <p className="mt-3 text-xs italic text-player">Long tail of the day</p>}
        <p className="mt-4 text-sm">
          {token.tooCalm ? (
            <span className="text-muted-foreground">Too calm to call right now</span>
          ) : (
            <span className="inline-flex items-center gap-1.5 underline decoration-1 underline-offset-4 group-hover:decoration-player group-hover:text-player">
              Draw your call{" "}
              <ArrowRight
                className="size-4 transition-transform group-hover:translate-x-0.5"
                aria-hidden="true"
              />
            </span>
          )}
        </p>
      </div>
    </article>
  );
}
