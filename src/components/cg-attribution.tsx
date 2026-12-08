import { cn } from "@/lib/utils";

export function CgAttribution({ className }: { className?: string }) {
  return (
    <p className={cn("text-xs text-muted-foreground", className)}>
      Data by{" "}
      <a
        href="https://www.coingecko.com/en/api"
        target="_blank"
        rel="noreferrer"
        className="relative z-10 underline underline-offset-2 hover:text-foreground"
      >
        CoinGecko API
      </a>
    </p>
  );
}
