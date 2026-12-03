import { cn } from "@/lib/utils";

export function TokenLogo({
  logo,
  symbol,
  className,
}: {
  logo: string | null;
  symbol: string;
  className?: string;
}) {
  const base = cn("size-12 shrink-0 rounded-full border-2 border-border bg-muted", className);
  if (logo) {
    return <img src={logo} alt="" width={48} height={48} loading="lazy" className={cn(base, "object-cover")} />;
  }
  return (
    <span
      aria-hidden="true"
      className={cn(base, "flex items-center justify-center font-display text-lg font-extrabold text-primary")}
    >
      {symbol.slice(0, 1)}
    </span>
  );
}
