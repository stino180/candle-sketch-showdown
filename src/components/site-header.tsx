import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";

import { HeaderWallet } from "@/components/onchain";
import { getMe } from "@/lib/players.functions";

const linkClass =
  "px-3 py-1.5 text-sm font-medium text-muted-foreground underline-offset-[0.45em] transition-colors hover:text-foreground data-[status=active]:text-foreground data-[status=active]:underline data-[status=active]:decoration-player data-[status=active]:decoration-2";

export function SiteHeader() {
  // Runs in the browser on any page, so a first-time guest gets their name straight away.
  const fetchMe = useServerFn(getMe);
  const { data: me } = useQuery({ queryKey: ["me"], queryFn: () => fetchMe(), staleTime: Infinity });
  return (
    <header className="sticky top-0 z-30 border-b border-border bg-background">
      <div className="mx-auto flex h-14 max-w-5xl items-center justify-between gap-3 px-4">
        <Link to="/" className="flex items-center gap-2">
          <img src="/favicon.svg" alt="" width={28} height={28} className="size-7" />
          <span className="hidden text-lg font-semibold tracking-tight sm:inline">Call It</span>
        </Link>
        <nav className="flex min-w-0 items-center gap-0.5 overflow-x-auto sm:gap-1" aria-label="Main">
          <Link to="/" activeOptions={{ exact: true }} className={linkClass}>
            Rounds
          </Link>
          <Link to="/me" className={linkClass}>
            My rounds
          </Link>
          <Link to="/leaderboard" className={linkClass}>
            Leaderboard
          </Link>
        </nav>
        <div className="flex shrink-0 items-center gap-2">
          {me && (
            <span className="hidden max-w-40 truncate text-xs font-medium text-muted-foreground lg:inline-block">
              {me.name}
            </span>
          )}
          <HeaderWallet />
        </div>
      </div>
    </header>
  );
}

export function DataNotice({ error }: { error: "missing_key" | "unavailable" | null }) {
  if (!error) return null;
  return (
    <div role="status" className="rounded-md border border-border bg-card px-4 py-3 text-sm text-muted-foreground">
      {error === "missing_key"
        ? "Live prices aren't connected yet. Add the CoinGecko key to see prices and charts."
        : "Prices are taking a break. We'll keep trying every few seconds."}
    </div>
  );
}
