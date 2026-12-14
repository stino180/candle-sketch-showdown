// Round bookkeeping shared by viewers, lock-in and the every-minute job.
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { boardTokens, loadBoard, loadChart, loadPrice, SAMPLE_CACHE_MS, tokenPools } from "./cg.server";
import {
  ROUND_MS,
  SAMPLE_COUNT,
  SAMPLE_MS,
  smoothStale,
  closesBefore,
  countRealPoints,
  currentRoundStart,
  fillSamples,
  isTooCalm,
  lockTime,
  roundOutcome,
  sampleIndex,
  sigma5,
} from "./rounds";
import { settlePendingCommits } from "./commit.server";
import { scoreEntry } from "./score";
import { SOL_MINT, type BoardResult } from "./tokens";

const OPEN_STATUSES = ["upcoming", "live"];

async function volatilityAt(slug: string, roundStart: number): Promise<number | null> {
  const chart = await loadChart(slug);
  return sigma5(closesBefore(chart.candles, roundStart));
}

/**
 * Makes sure the round running now exists for every board token and has its volatility stored.
 * Returns each token's latest sigma5 by mint address (null while it cannot be measured).
 */
export async function currentVolatility(now: number): Promise<Record<string, number | null>> {
  const start = currentRoundStart(now);
  const startsAt = new Date(start).toISOString();
  const tokens = await boardTokens();
  const addresses = tokens.map((t) => t.address);
  const read = () =>
    supabaseAdmin
      .from("rounds")
      .select("id, token_address, sigma5, sol_sigma5")
      .eq("starts_at", startsAt)
      .in("token_address", addresses);

  let { data: rows } = await read();
  const have = new Set((rows ?? []).map((r) => r.token_address));
  const missing = tokens.filter((t) => !have.has(t.address));
  if (missing.length > 0) {
    const pools = await tokenPools(tokens);
    const fresh = missing.flatMap((t) => {
      const pool = pools[t.address];
      return pool
        ? [{
            token_address: t.address,
            token_symbol: t.symbol,
            pool_address: pool,
            starts_at: startsAt,
            ends_at: new Date(start + ROUND_MS).toISOString(),
            status: "live",
          }]
        : [];
    });
    if (fresh.length > 0) {
      await supabaseAdmin.from("rounds").upsert(fresh, { onConflict: "token_address,starts_at", ignoreDuplicates: true });
      ({ data: rows } = await read());
    }
  }

  const out: Record<string, number | null> = {};
  const todo = (rows ?? []).filter((r) => r.sigma5 === null || r.sol_sigma5 === null);
  if (todo.length > 0) {
    const sol = tokens[0];
    const solSigma = sol ? await volatilityAt(sol.slug, start) : null;
    await Promise.all(
      todo.map(async (row) => {
        const token = tokens.find((t) => t.address === row.token_address);
        if (!token) return;
        const own = row.sigma5 !== null ? Number(row.sigma5) : token === sol ? solSigma : await volatilityAt(token.slug, start);
        out[row.token_address] = own;
        if (own === null && solSigma === null) return;
        await supabaseAdmin
          .from("rounds")
          .update({ ...(own === null ? {} : { sigma5: own }), ...(solSigma === null ? {} : { sol_sigma5: solSigma }) })
          .eq("id", row.id);
      }),
    );
  }
  for (const row of rows ?? []) {
    if (!(row.token_address in out)) out[row.token_address] = row.sigma5 === null ? null : Number(row.sigma5);
  }
  return out;
}

/** The board, with tokens that are too calm for their next round marked. */
export async function loadBoardWithGate(): Promise<BoardResult> {
  const board = await loadBoard();
  try {
    const volatility = await currentVolatility(Date.now());
    return {
      ...board,
      tokens: board.tokens.map((t) => ({ ...t, tooCalm: isTooCalm(volatility[t.address] ?? null) })),
    };
  } catch (error) {
    console.error(error);
    return board;
  }
}

/** p0 is the price stored at t_index 0, whoever wrote it. */
async function syncP0(roundId: string): Promise<void> {
  const { data } = await supabaseAdmin
    .from("round_prices").select("price").eq("round_id", roundId).eq("t_index", 0).maybeSingle();
  if (data) await supabaseAdmin.from("rounds").update({ p0: data.price }).eq("id", roundId).is("p0", null);
}

type OpenRound = { id: string; p0: number | null; status: string };

/** Records the sample for this moment if nobody has yet. Only trusted CoinGecko prices. */
export async function sampleRound(round: OpenRound, slug: string, roundStart: number, now: number): Promise<boolean> {
  const index = sampleIndex(now - roundStart);
  if (index === null) return false;
  const latest = await loadPrice(slug, SAMPLE_CACHE_MS);
  if (latest.price === null) return false;
  await supabaseAdmin.from("round_prices").upsert(
    {
      round_id: round.id, point_index: Math.max(0, index - 1), t_index: index, price: latest.price,
      sampled_at: new Date(now).toISOString(), is_real: true,
    },
    { onConflict: "round_id,t_index", ignoreDuplicates: true },
  );
  if (index === 0 && round.p0 === null) await syncP0(round.id);
  if (round.status === "upcoming") {
    await supabaseAdmin.from("rounds").update({ status: "live" }).eq("id", round.id).eq("status", "upcoming");
  }
  return true;
}

/** Saves a score on every entry of a round that closed as done. Void rounds never get here. */
async function scoreRound(roundId: string, slug: string, roundStart: number, prices: number[]): Promise<void> {
  const [{ data: row }, { data: entries }] = await Promise.all([
    supabaseAdmin.from("rounds").select("token_address, sigma5, sol_sigma5").eq("id", roundId).maybeSingle(),
    supabaseAdmin.from("entries").select("id, points").eq("round_id", roundId),
  ]);
  if (!row || !entries || entries.length === 0) return;
  let sigma = row.sigma5 === null ? null : Number(row.sigma5);
  if (sigma === null) {
    // The round was created without its volatility: the hour before it is still on the chart.
    sigma = await volatilityAt(slug, roundStart);
    if (sigma !== null) await supabaseAdmin.from("rounds").update({ sigma5: sigma }).eq("id", roundId).is("sigma5", null);
  }
  await Promise.all(
    entries.map(async (entry) => {
      const points = entry.points;
      if (!Array.isArray(points) || !points.every((v): v is number => typeof v === "number")) return;
      const result = scoreEntry({
        status: "done",
        prices,
        points,
        sigma5: sigma,
        solSigma5: row.sol_sigma5 === null ? null : Number(row.sol_sigma5),
        isSol: row.token_address === SOL_MINT,
      });
      if (result) await supabaseAdmin.from("entries").update({ score: result.score }).eq("id", entry.id);
    }),
  );
}

/** After the end: fill the gaps, count the real samples, and close the round as done or void. */
export async function finalizeRound(round: OpenRound, slug: string, roundStart: number): Promise<"done" | "void"> {
  const { data: rows } = await supabaseAdmin
    .from("round_prices").select("t_index, price, is_real").eq("round_id", round.id);
  const real = (rows ?? []).filter((r) => r.is_real).map((r) => ({ index: r.t_index, price: Number(r.price) }));
  const stored = new Set((rows ?? []).map((r) => r.t_index));
  const chart = await loadChart(slug);
  const closes = chart.candles.map((c) => ({ ms: c.t + 60_000 - roundStart, price: c.close }));
  const filled = fillSamples(real, closes);
  const gaps = (filled ?? []).filter((p) => !p.real && !stored.has(p.index));
  if (gaps.length > 0) {
    await supabaseAdmin.from("round_prices").upsert(
      gaps.map((p) => ({
        round_id: round.id, point_index: Math.max(0, p.index - 1), t_index: p.index, price: p.price,
        sampled_at: new Date(roundStart + p.index * SAMPLE_MS).toISOString(), is_real: false,
      })),
      { onConflict: "round_id,t_index", ignoreDuplicates: true },
    );
  }
  const realPoints = countRealPoints(real.map((r) => r.index));
  const status = roundOutcome(realPoints);
  // Settle commits (and with them stakes) even for a void round, so its stakes get refunded.
  await settlePendingCommits(round.id, lockTime(roundStart));
  // Scores are saved before the round closes, so a failure here is retried by the next caller.
  if (status === "done" && filled) {
    const priceAt = new Map(filled.map((p) => [p.index, p.price]));
    for (const r of rows ?? []) priceAt.set(r.t_index, Number(r.price));
    const series = [...priceAt.entries()].sort((a, b) => a[0] - b[0]).map(([, price]) => price);
    await scoreRound(round.id, slug, roundStart, smoothStale(series));
  }
  const end = filled?.[SAMPLE_COUNT]?.price;
  await supabaseAdmin
    .from("rounds")
    .update({ status, real_samples: realPoints, ...(end === undefined ? {} : { end_price: end }) })
    .eq("id", round.id)
    .in("status", OPEN_STATUSES);
  if (round.p0 === null) await syncP0(round.id);
  return status;
}

/** The every-minute job: keeps rounds, volatility and price samples going without viewers. */
/**
 * `light` skips the volatility refresh and the stale-round sweep: the job calls this three times
 * per run and only the first needs them (Workers allow 50 outgoing requests per run).
 */
export async function tickRounds(
  now: number,
  { light = false }: { light?: boolean } = {},
): Promise<{ sampled: number; finalized: number; voided: number }> {
  if (!light) {
    await currentVolatility(now);
    // Rounds too old to recover (their candles are gone) are closed without scores.
    await supabaseAdmin
      .from("rounds").update({ status: "void", real_samples: 0 })
      .in("status", OPEN_STATUSES).lt("ends_at", new Date(now - 30 * 60_000).toISOString());
  }
  const nowIso = new Date(now).toISOString();

  const { data: rounds } = await supabaseAdmin
    .from("rounds").select("id, token_address, starts_at, p0, status")
    .in("status", OPEN_STATUSES).lte("starts_at", nowIso).order("starts_at").limit(100);
  const result = { sampled: 0, finalized: 0, voided: 0 };
  if (!rounds || rounds.length === 0) return result;

  const { data: entries } = await supabaseAdmin
    .from("entries").select("round_id").in("round_id", rounds.map((r) => r.id));
  const played = new Set((entries ?? []).map((e) => e.round_id));
  const tokens = await boardTokens();

  await Promise.all(
    rounds.map(async (row) => {
      const start = Date.parse(row.starts_at);
      const slug = tokens.find((t) => t.address === row.token_address)?.slug;
      const round = { id: row.id, p0: row.p0 === null ? null : Number(row.p0), status: row.status };
      const ended = now >= start + ROUND_MS;
      if (!played.has(row.id) || !slug) {
        // Nobody called this round: nothing to sample or score.
        if (ended) {
          await supabaseAdmin.from("rounds").update({ status: "void", real_samples: 0 }).eq("id", row.id).in("status", OPEN_STATUSES);
          result.voided++;
        }
        return;
      }
      if (await sampleRound(round, slug, start, now)) result.sampled++;
      if (ended) {
        if ((await finalizeRound(round, slug, start)) === "void") result.voided++;
        else result.finalized++;
      }
    }),
  );
  return result;
}
