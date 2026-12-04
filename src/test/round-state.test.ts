import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  upsert: vi.fn(), update: vi.fn(),
  findToken: vi.fn(), loadPrice: vi.fn(),
  round: { id: "round-id", p0: null as number | null },
}));

vi.mock("@/lib/cg.server", () => ({ findToken: mocks.findToken, loadPrice: mocks.loadPrice }));
vi.mock("@/integrations/supabase/client.server", () => ({
  supabaseAdmin: {
    from: (table: string) => {
      const chain = {
        select: () => chain, eq: () => chain, is: () => chain,
        maybeSingle: async () => ({ data: mocks.round }),
        order: async () => ({ data: [{ t_index: 0, price: 100 }, { t_index: 30, price: 105 }] }),
        upsert: mocks.upsert,
        update: (value: unknown) => { mocks.update(table, value); return chain; },
      };
      return chain;
    },
  },
}));

import { observeRound } from "@/lib/round-state.server";

const start = Date.UTC(2026, 11, 4, 8, 0);

describe("specified round price fields", () => {
  afterEach(() => vi.restoreAllMocks());
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(Date, "now").mockReturnValue(start);
    mocks.round.p0 = null;
    mocks.findToken.mockResolvedValue({ address: "mint", symbol: "SOL" });
    mocks.loadPrice.mockResolvedValue({ price: 100 });
  });

  it("records index 0 at the start with a server-provided price and sample timestamp", async () => {
    await observeRound("sol", start);
    expect(mocks.upsert).toHaveBeenCalledWith({ round_id: "round-id", point_index: 0, t_index: 0, price: 100, sampled_at: new Date(start).toISOString() }, { onConflict: "round_id,t_index", ignoreDuplicates: true });
    expect(mocks.update).toHaveBeenCalledWith("rounds", { p0: 100, status: "live" });
  });

  it("records index 30 after five minutes and marks the round done without scoring", async () => {
    vi.spyOn(Date, "now").mockReturnValue(start + 300_000);
    await observeRound("sol", start);
    expect(mocks.upsert).toHaveBeenCalledWith(expect.objectContaining({ t_index: 30 }), expect.anything());
    expect(mocks.update).toHaveBeenCalledWith("rounds", { status: "done", end_price: 100 });
  });

  it("returns index 0 and 30 at zero and 300 seconds", async () => {
    expect(await observeRound("sol", start)).toEqual({ prices: [{ ms: 0, price: 100 }, { ms: 300_000, price: 105 }] });
  });

  it("does not write price samples before lock-in closes", async () => {
    vi.spyOn(Date, "now").mockReturnValue(start - 1);
    await observeRound("sol", start);
    expect(mocks.upsert).not.toHaveBeenCalled();
    expect(mocks.update).not.toHaveBeenCalled();
  });
});