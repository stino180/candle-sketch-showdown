// Server-only CoinGecko access. The API key never leaves this module.
import type { Json } from "@/integrations/supabase/types";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import {
  FIXED_TOKENS,
  type BoardResult,
  type BoardToken,
  type Candle,
  type ChartResult,
  type PriceResult,
  type TokenDef,
} from "./tokens";

const CACHE_MS = 30_000;
const NETWORK = "solana";

// A CoinGecko key is either a paid key or a free demo key; each has its own host and header.
const HOSTS = [
  { base: "https://pro-api.coingecko.com/api/v3", header: "x-cg-pro-api-key" },
  { base: "https://api.coingecko.com/api/v3", header: "x-cg-demo-api-key" },
] as const;

class MissingKeyError extends Error {}

async function cgFetch(path: string): Promise<unknown> {
  const key = process.env["COINGECKO_API_KEY"];
  if (!key) throw new MissingKeyError("COINGECKO_API_KEY is not set");
  let status = 0;
  for (const host of HOSTS) {
    const res = await fetch(`${host.base}${path}`, {
      headers: { [host.header]: key, accept: "application/json" },
    });
    if (res.ok) return res.json();
    status = res.status;
    await res.body?.cancel();
    // A key sent to the wrong host is rejected with 400/401/403: try the other host.
    if (![400, 401, 403].includes(status)) break;
  }
  throw new Error(`CoinGecko request failed (${status}) for ${path}`);
}

type Cached<T> = { value: T; fetchedAt: number };

/** Reuses a stored CoinGecko answer for 30 seconds; the store is the cg_cache table. */
/** How long a cached answer may stand in after CoinGecko fails. */
const STALE_MAX_MS = 10 * 60_000;

async function cached<T>(key: string, load: () => Promise<T>, maxAgeMs = CACHE_MS): Promise<Cached<T>> {
  const { data: row } = await supabaseAdmin
    .from("cg_cache")
    .select("payload, fetched_at")
    .eq("cache_key", key)
    .maybeSingle();
  const stored = row
    ? { value: row.payload as unknown as T, fetchedAt: Date.parse(row.fetched_at) }
    : null;
  if (stored && Date.now() - stored.fetchedAt < maxAgeMs) return stored;
  try {
    const value = await load();
    const fetchedAt = Date.now();
    await supabaseAdmin.from("cg_cache").upsert({
      cache_key: key,
      payload: value as unknown as NonNullable<Json>,
      fetched_at: new Date(fetchedAt).toISOString(),
    });
    return { value, fetchedAt };
  } catch (error) {
    // CoinGecko is down or rate limited: a recent older answer beats none, but never one so old
    // that it no longer describes the market (a stale price would misplace the chart and scores).
    if (stored && !(error instanceof MissingKeyError) && Date.now() - stored.fetchedAt < STALE_MAX_MS) return stored;
    throw error;
  }
}

function errorCode(error: unknown): "missing_key" | "unavailable" {
  if (error instanceof MissingKeyError) return "missing_key";
  console.error(error);
  return "unavailable";
}

function asRecord(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === "object" ? (value as Record<string, unknown>) : {};
}

function asNumber(value: unknown): number | null {
  const n = typeof value === "string" ? Number(value) : value;
  return typeof n === "number" && Number.isFinite(n) ? n : null;
}

async function longTailToken(): Promise<TokenDef | null> {
  const today = new Date().toISOString().slice(0, 10);
  const { data } = await supabaseAdmin
    .from("daily_token")
    .select("token_address, token_symbol, name")
    .lte("date", today)
    .order("date", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (!data) return null;
  return {
    slug: data.token_symbol.toLowerCase(),
    symbol: data.token_symbol,
    name: data.name,
    address: data.token_address,
    longTail: true,
  };
}

/** The six tokens on the board. Only these can be asked for, so the proxy cannot be misused. */
export async function boardTokens(): Promise<TokenDef[]> {
  const daily = await longTailToken();
  if (!daily || FIXED_TOKENS.some((t) => t.slug === daily.slug)) return FIXED_TOKENS;
  return [...FIXED_TOKENS, daily];
}

export async function findToken(slug: string): Promise<TokenDef | null> {
  const tokens = await boardTokens();
  return tokens.find((t) => t.slug === slug) ?? null;
}

/** Resolve the trusted pool through the same cached metadata used by the chart. */
export async function findPool(slug: string): Promise<string | null> {
  try {
    const tokens = await boardTokens();
    const token = tokens.find((t) => t.slug === slug);
    if (!token) return null;
    return (await tokenInfo(tokens)).value[token.address]?.pool ?? null;
  } catch (error) {
    errorCode(error);
    return null;
  }
}

/** The trusted pool of each token by mint address; empty when CoinGecko cannot be reached. */
export async function tokenPools(tokens: TokenDef[]): Promise<Record<string, string | null>> {
  try {
    const info = (await tokenInfo(tokens)).value;
    return Object.fromEntries(tokens.map((t) => [t.address, info[t.address]?.pool ?? null]));
  } catch (error) {
    errorCode(error);
    return {};
  }
}

type TokenInfo = { logo: string | null; price: number | null; change1h: number | null; pool: string | null };

async function tokenInfo(tokens: TokenDef[]): Promise<Cached<Record<string, TokenInfo>>> {
  const addresses = tokens.map((t) => t.address).join(",");
  return cached(`tokens-v2:${addresses}`, async () => {
    const json = asRecord(
      await cgFetch(`/onchain/networks/${NETWORK}/tokens/multi/${addresses}?include=top_pools`),
    );
    const pools = new Map<string, Record<string, unknown>>();
    for (const item of Array.isArray(json["included"]) ? json["included"] : []) {
      const pool = asRecord(item);
      if (typeof pool["id"] === "string") pools.set(pool["id"], asRecord(pool["attributes"]));
    }
    const out: Record<string, TokenInfo> = {};
    for (const item of Array.isArray(json["data"]) ? json["data"] : []) {
      const token = asRecord(item);
      const attrs = asRecord(token["attributes"]);
      const address = attrs["address"];
      if (typeof address !== "string") continue;
      const topPools = asRecord(asRecord(token["relationships"])["top_pools"])["data"];
      const poolId = asRecord(Array.isArray(topPools) ? topPools[0] : null)["id"];
      const pool = typeof poolId === "string" ? pools.get(poolId) : undefined;
      const image = attrs["image_url"];
      out[address] = {
        logo: typeof image === "string" && image.startsWith("https://") ? image : null,
        price: asNumber(attrs["price_usd"]),
        change1h: asNumber(asRecord(pool?.["price_change_percentage"])["h1"]),
        pool: typeof pool?.["address"] === "string" ? pool["address"] : null,
      };
    }
    // SOL is a quote token in many unrelated meme pools. Use a deep SOL/USDC pool instead.
    const sol = out[FIXED_TOKENS[0]?.address ?? ""];
    if (sol) {
      const json = asRecord(await cgFetch(`/onchain/networks/solana/pools/Czfq3xZZDmsdGdUyrNLtRhGc47cXcZtLG4crryfu44zE`));
      const attrs = asRecord(asRecord(json["data"])["attributes"]);
      sol.pool = "Czfq3xZZDmsdGdUyrNLtRhGc47cXcZtLG4crryfu44zE";
      sol.change1h = asNumber(asRecord(attrs["price_change_percentage"])["h1"]);
      sol.price = asNumber(attrs["base_token_price_usd"]) ?? sol.price;
    }
    return out;
  });
}

export async function loadBoard(): Promise<BoardResult> {
  const tokens = await boardTokens();
  const blank = (t: TokenDef): BoardToken => ({ ...t, logo: null, price: null, change1h: null, tooCalm: false });
  try {
    const info = (await tokenInfo(tokens)).value;
    return {
      tokens: tokens.map((t) => {
        const i = info[t.address];
        return i ? { ...t, logo: i.logo, price: i.price, change1h: i.change1h, tooCalm: false } : blank(t);
      }),
      error: null,
    };
  } catch (error) {
    return { tokens: tokens.map(blank), error: errorCode(error) };
  }
}

export async function loadChart(slug: string): Promise<ChartResult> {
  try {
    const tokens = await boardTokens();
    const token = tokens.find((t) => t.slug === slug);
    if (!token) return { candles: [], error: "unavailable" };
    const pool = (await tokenInfo(tokens)).value[token.address]?.pool;
    if (!pool) return { candles: [], error: "unavailable" };
    const { value } = await cached(`ohlcv-v2:${token.address}`, async () => {
      const json = asRecord(
        await cgFetch(
          `/onchain/networks/${NETWORK}/pools/${pool}/ohlcv/minute?aggregate=1&limit=70&currency=usd&token=${token.address}`,
        ),
      );
      const list = asRecord(asRecord(json["data"])["attributes"])["ohlcv_list"];
      const candles: Candle[] = [];
      for (const row of Array.isArray(list) ? list : []) {
        if (!Array.isArray(row)) continue;
        const t = asNumber(row[0]);
        const open = asNumber(row[1]);
        const close = asNumber(row[4]);
        if (t !== null && open !== null && close !== null) candles.push({ t: t * 1000, open, close });
      }
      return candles.sort((a, b) => a.t - b.t);
    });
    return { candles: value, error: null };
  } catch (error) {
    return { candles: [], error: errorCode(error) };
  }
}

/** Round sampling asks for a fresher answer than page views do (every 10 s vs 30 s). */
export const SAMPLE_CACHE_MS = 5_000;

export async function loadPrice(slug: string, maxAgeMs = CACHE_MS): Promise<PriceResult> {
  try {
    const token = await findToken(slug);
    if (!token) return { price: null, fetchedAt: null, error: "unavailable" };
    // Price from the same trusted pool the chart uses, so the live price, the chart and round
    // scoring agree. (CoinGecko's general token price for SOL is skewed by meme pools quoted in SOL.)
    const pool = await findPool(slug);
    const { value, fetchedAt } = await cached(`price-v2:${token.address}`, async () => {
      if (pool) {
        const json = asRecord(await cgFetch(`/onchain/networks/${NETWORK}/pools/${pool}`));
        const data = asRecord(json["data"]);
        const attrs = asRecord(data["attributes"]);
        const baseId = asRecord(asRecord(asRecord(data["relationships"])["base_token"])["data"])["id"];
        const isBase = typeof baseId === "string" && baseId.endsWith(token.address);
        const price = asNumber(attrs[isBase ? "base_token_price_usd" : "quote_token_price_usd"]);
        if (price !== null) return price;
      }
      const json = asRecord(
        await cgFetch(`/onchain/simple/networks/${NETWORK}/token_price/${token.address}`),
      );
      const prices = asRecord(asRecord(asRecord(json["data"])["attributes"])["token_prices"]);
      const price = asNumber(prices[token.address]);
      if (price === null) throw new Error(`No price returned for ${token.symbol}`);
      return price;
    }, maxAgeMs);
    return { price: value, fetchedAt, error: null };
  } catch (error) {
    return { price: null, fetchedAt: null, error: errorCode(error) };
  }
}
