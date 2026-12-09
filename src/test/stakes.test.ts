import { describe, expect, it } from "vitest";
import { splitPot, STAKE_LAMPORTS as S } from "@/lib/stakes";

const s = (id: string, score: number | null) => ({ entryId: id, wallet: `w${id}`, lamports: S, score });

describe("splitPot", () => {
  it("splits the pot by score among players who scored above zero", () => {
    const out = splitPot([s("a", 30), s("b", 10), s("c", 0)], "done");
    expect(out.map((p) => [p.entryId, p.lamports, p.kind])).toEqual([
      ["a", 112_500_000, "win"],
      ["b", 37_500_000, "win"],
    ]);
  });
  it("pays out exactly the pot, the remainder to the best score", () => {
    const out = splitPot([s("a", 1), s("b", 1), s("c", 1)], "done");
    expect(out.reduce((t, p) => t + p.lamports, 0)).toBe(3 * S);
    expect(out[0]?.lamports).toBe(S);
  });
  it("refunds a void round, a solo staker, or a round nobody won", () => {
    for (const out of [
      splitPot([s("a", 40), s("b", 5)], "void"),
      splitPot([s("a", 40)], "done"),
      splitPot([s("a", 0), s("b", null)], "done"),
    ]) {
      expect(out.every((p) => p.kind === "refund" && p.lamports === S)).toBe(true);
    }
  });
});
