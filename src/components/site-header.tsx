import { Link } from "@tanstack/react-router";

const linkClass =
  "rounded-full px-3 py-1.5 text-sm font-semibold text-muted-foreground transition-colors hover:text-foreground data-[status=active]:bg-secondary data-[status=active]:text-foreground";

export function SiteHeader() {
  return (
    <header className="sticky top-0 z-30 border-b border-border/60 bg-background/85 backdrop-blur-md">
      <div className="mx-auto flex h-14 max-w-5xl items-center justify-between gap-3 px-4">
        <Link to="/" className="flex items-center gap-2">
          <img src="/favicon.svg" alt="" width={28} height={28} className="size-7" />
          <span className="font-display text-xl font-extrabold tracking-tight">
            Call <span className="text-primary">It</span>
          </span>
        </Link>
        <nav className="flex items-center gap-1" aria-label="Main">
          <Link to="/" activeOptions={{ exact: true }} className={linkClass}>
            Rounds
          </Link>
          <Link to="/leaderboard" className={linkClass}>
            Leaderboard
          </Link>
        </nav>
      </div>
    </header>
  );
}

export function DataNotice({ error }: { error: "missing_key" | "unavailable" | null }) {
  if (!error) return null;
  return (
    <div role="status" className="rounded-2xl border border-border bg-surface px-4 py-3 text-sm text-muted-foreground">
      {error === "missing_key"
        ? "Live prices aren't connected yet. Add the CoinGecko key to see prices and charts."
        : "Prices are taking a break. We'll keep trying every few seconds."}
    </div>
  );
}
