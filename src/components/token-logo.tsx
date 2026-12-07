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
  const base = cn("size-10 shrink-0 rounded-full border border-border bg-muted", className);
  if (logo) {
    return <img src={logo} alt="" width={40} height={40} loading="lazy" className={cn(base, "object-cover")} />;
  }
  return (
    <span
      aria-hidden="true"
      className={cn(base, "flex items-center justify-center text-base font-semibold text-primary")}
    >
      {symbol.slice(0, 1)}
    </span>
  );
}
