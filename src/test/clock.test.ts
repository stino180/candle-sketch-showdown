import { describe, expect, it } from "vitest";
import { clockOffset, serverNow, setClockOffset } from "@/lib/clock";

describe("clock", () => {
  it("estimates a slow device clock from one round trip", () => {
    // Device sent at 1000, got the answer at 1200; server said 91_100 at the midpoint: 90 s slow.
    expect(clockOffset(91_100, 1000, 1200)).toBe(90_000);
  });
  it("corrects now by the offset and ignores nonsense", () => {
    setClockOffset(90_000);
    const t = Date.now();
    expect(serverNow() - t).toBeGreaterThanOrEqual(89_990);
    setClockOffset(Number.NaN);
    expect(serverNow() - Date.now()).toBeGreaterThanOrEqual(89_990);
    setClockOffset(0);
  });
});
