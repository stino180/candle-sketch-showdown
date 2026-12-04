export type TokenDef = {
  slug: string;
  symbol: string;
  name: string;
  address: string;
  longTail: boolean;
};

/** SOL: the yardstick for every other token's difficulty. */
export const SOL_MINT = "So11111111111111111111111111111111111111112";

// The five tokens that are on the board every day (Solana mint addresses).
export const FIXED_TOKENS: TokenDef[] = [
  {
    slug: "sol",
    symbol: "SOL",
    name: "Solana",
    address: SOL_MINT,
    longTail: false,
  },
  {
    slug: "jup",
    symbol: "JUP",
    name: "Jupiter",
    address: "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN",
    longTail: false,
  },
  {
    slug: "bonk",
    symbol: "BONK",
    name: "Bonk",
    address: "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263",
    longTail: false,
  },
  {
    slug: "wif",
    symbol: "WIF",
    name: "dogwifhat",
    address: "EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm",
    longTail: false,
  },
  {
    slug: "pump",
    symbol: "PUMP",
    name: "Pump.fun",
    address: "pumpCmXqMfrsAkQ5r49WcJnRayYRqmXz6ae8H7H9Dfn",
    longTail: false,
  },
];

export type BoardToken = TokenDef & {
  logo: string | null;
  price: number | null;
  change1h: number | null;
  /** True when the token's expected 5-minute move is too small for its next round. */
  tooCalm: boolean;
};

export type BoardResult = {
  tokens: BoardToken[];
  error: "missing_key" | "unavailable" | null;
};

export type Candle = { t: number; open: number; close: number };

export type ChartResult = {
  candles: Candle[];
  error: "missing_key" | "unavailable" | null;
};

export type PriceResult = {
  price: number | null;
  fetchedAt: number | null;
  error: "missing_key" | "unavailable" | null;
};

export function formatPrice(price: number | null): string {
  if (price === null) return "—";
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: price >= 1 ? 2 : 0,
    maximumFractionDigits: price >= 1 ? 2 : 12,
    ...(price >= 1 ? {} : { maximumSignificantDigits: 4 }),
  }).format(price);
}

export function formatPct(pct: number | null, digits = 2): string {
  if (pct === null) return "—";
  const sign = pct > 0 ? "+" : "";
  return `${sign}${pct.toFixed(digits)}%`;
}
