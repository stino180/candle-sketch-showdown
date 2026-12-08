import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type Row = Record<string, unknown>;
const mocks = vi.hoisted(() => ({
  upsert: vi.fn(async (..._args: unknown[]) => ({ error: null })),
  update: vi.fn(),
  insert: vi.fn(async () => ({ error: null })),
  findToken: vi.fn(), findPool: vi.fn(), loadPrice: vi.fn(), loadChart: vi.fn(), boardTokens: vi.fn(),
  round: { id: "round-id", p0: null as number | null, status: "upcoming", token_address: "mint", sigma5: 1 as number | null, sol_sigma5: 1 as number | null },
  prices: [] as Row[],
  entries: [] as Row[],
}));

vi.mock("@/lib/cg.server", () => ({
  findToken: mocks.findToken, findPool: mocks.findPool, loadPrice: mocks.loadPrice, loadChart: mocks.loadChart,
  boardTokens: mocks.boardTokens, tokenPools: async () => ({ mint: "pool" }), loadBoard: vi.fn(), SAMPLE_CACHE_MS: 5_000,
}));
vi.mock("@/integrations/supabase/client.server", () => ({
  supabaseAdmin: {
    from: (table: string) => {
      const list = () => ({ data: table === "rounds" ? [mocks.round] : table === "entries" ? mocks.entries : mocks.prices, error: null });
      const chain: Row = {
        select: () => chain, eq: () => chain, is: () => chain, in: () => chain, lt: () => chain, lte: () => chain, not: () => chain,
        delete: () => chain,
        order: () => chain, limit: () => chain,
        maybeSingle: async () => ({ data: table === "rounds" ? mocks.round : (mocks.prices[0] ?? null) }),
        single: async () => ({ data: mocks.round, error: null }),
        then: (resolve: (value: unknown) => unknown) => resolve(list()),
        upsert: (value: unknown, options: unknown) => { void mocks.upsert(table, value, options); return chain; },
        // insert(...).select("id").single() returns the new row's id.
        insert: (...args: unknown[]) => {
          void (mocks.insert as (...a: unknown[]) => unknown)(...args);
          return { select: () => ({ single: async () => ({ data: { id: "entry-id" }, error: null }) }) };
        },
        update: (value: unknown) => { mocks.update(table, value); return chain; },
      };
      return chain;
    },
  },
}));

import { saveEntry } from "@/lib/entries.server";
import { observeRound } from "@/lib/round-state.server";

const start = Date.UTC(2026, 11, 4, 8, 0);
const points = Array.from({ length: 30 }, () => 0);

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(Date, "now").mockReturnValue(start);
  Object.assign(mocks.round, { p0: null, status: "upcoming", sigma5: 1, sol_sigma5: 1 });
  mocks.prices = [];
  mocks.entries = [];
  mocks.findToken.mockResolvedValue({ address: "mint", symbol: "SOL", slug: "sol" });
  mocks.boardTokens.mockResolvedValue([{ address: "mint", symbol: "SOL", slug: "sol" }]);
  mocks.findPool.mockResolvedValue("pool");
  mocks.loadPrice.mockResolvedValue({ price: 100 });
  mocks.loadChart.mockResolvedValue({ candles: [], error: null });
});
afterEach(() => vi.restoreAllMocks());

describe("round price samples", () => {
  it("records index 0 at the start as a real sample and takes p0 from it", async () => {
    mocks.prices = [{ t_index: 0, price: 100, is_real: true }];
    const state = await observeRound("sol", start);
    expect(mocks.upsert).toHaveBeenCalledWith(
      "round_prices",
      { round_id: "round-id", point_index: 0, t_index: 0, price: 100, sampled_at: new Date(start).toISOString(), is_real: true },
      { onConflict: "round_id,t_index", ignoreDuplicates: true },
    );
    expect(mocks.update).toHaveBeenCalledWith("rounds", { p0: 100 });
    expect(mocks.update).toHaveBeenCalledWith("rounds", { status: "live" });
    expect(state.prices).toEqual([{ ms: 0, price: 100 }]);
  });

  it("does not take p0 from a price sampled later in the round", async () => {
    vi.spyOn(Date, "now").mockReturnValue(start + 120_000);
    await observeRound("sol", start);
    expect(mocks.upsert).toHaveBeenCalledWith("round_prices", expect.objectContaining({ t_index: 12 }), expect.anything());
    expect(mocks.update).not.toHaveBeenCalledWith("rounds", expect.objectContaining({ p0: expect.anything() }));
  });

  it("voids a finished round with fewer than 20 real samples and fills the gaps", async () => {
    vi.spyOn(Date, "now").mockReturnValue(start + 300_000);
    mocks.prices = [{ t_index: 0, price: 100, is_real: true }, { t_index: 30, price: 130, is_real: true }];
    await observeRound("sol", start);
    expect(mocks.update).toHaveBeenCalledWith("rounds", { status: "void", real_samples: 1, end_price: 130 });
    const fill = mocks.upsert.mock.calls.find((call) => Array.isArray((call as unknown[])[1])) as unknown[] | undefined;
    const rows = fill?.[1] as Row[];
    expect(rows).toHaveLength(29);
    expect(rows[14]).toMatchObject({ t_index: 15, price: 115, is_real: false });
  });

  it("closes a finished round as done with 20 real samples", async () => {
    vi.spyOn(Date, "now").mockReturnValue(start + 300_000);
    mocks.prices = Array.from({ length: 21 }, (_, i) => ({ t_index: i, price: 100 + i, is_real: true }));
    await observeRound("sol", start);
    expect(mocks.update).toHaveBeenCalledWith("rounds", expect.objectContaining({ status: "done", real_samples: 20 }));
  });

  it("saves a score on each entry when the round closes as done", async () => {
    vi.spyOn(Date, "now").mockReturnValue(start + 300_000);
    mocks.prices = Array.from({ length: 21 }, (_, i) => ({ t_index: i, price: 100 + i, is_real: true }));
    // The real line climbs 1% per point to +20% and stays there: this entry draws it exactly.
    const exact = Array.from({ length: 30 }, (_, i) => 100 * ((100 + Math.min(i + 1, 20)) / 100 - 1));
    mocks.entries = [{ id: "exact", points: exact }, { id: "flat", points }];
    await observeRound("sol", start);
    const scores = mocks.update.mock.calls.filter((call) => call[0] === "entries").map((call) => call[1]);
    expect(scores).toEqual([{ score: 125 }, { score: 0 }]);
  });

  it("saves no score when the round is void", async () => {
    vi.spyOn(Date, "now").mockReturnValue(start + 300_000);
    mocks.prices = [{ t_index: 0, price: 100, is_real: true }, { t_index: 30, price: 130, is_real: true }];
    mocks.entries = [{ id: "exact", points }];
    await observeRound("sol", start);
    expect(mocks.update.mock.calls.some((call) => call[0] === "entries")).toBe(false);
  });

  it("does not write price samples before the round starts", async () => {
    vi.spyOn(Date, "now").mockReturnValue(start - 1);
    await observeRound("sol", start);
    expect(mocks.upsert).not.toHaveBeenCalled();
    expect(mocks.update).not.toHaveBeenCalled();
  });
});

describe("lock-in on the server", () => {
  const entry = { slug: "sol", playerId: "player", roundStart: start, points };

  it("accepts a call more than 60 seconds before the start", async () => {
    vi.spyOn(Date, "now").mockReturnValue(start - 60_001);
    expect((await saveEntry(entry)).ok).toBe(true);
    expect(mocks.insert).toHaveBeenCalled();
  });

  it("rejects a call inside the last 60 seconds", async () => {
    vi.spyOn(Date, "now").mockReturnValue(start - 60_000);
    expect(await saveEntry(entry)).toEqual({ ok: false, error: "locked" });
    expect(mocks.insert).not.toHaveBeenCalled();
  });

  it("rejects a call when the token's latest sigma5 is below 0.2%", async () => {
    vi.spyOn(Date, "now").mockReturnValue(start - 120_000);
    mocks.round.sigma5 = 0.1;
    expect(await saveEntry(entry)).toEqual({ ok: false, error: "too_calm" });
    expect(mocks.insert).not.toHaveBeenCalled();
  });
});
