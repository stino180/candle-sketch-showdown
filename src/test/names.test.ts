import { describe, expect, it } from "vitest";

import { cleanName, utcDayStart } from "@/lib/names";

describe("cleanName", () => {
  it("accepts 3 to 20 characters", () => {
    expect(cleanName("abc")).toBe("abc");
    expect(cleanName("a".repeat(20))).toBe("a".repeat(20));
    expect(cleanName("ab")).toBeNull();
    expect(cleanName("a".repeat(21))).toBeNull();
  });

  it("allows only letters, numbers and spaces", () => {
    expect(cleanName("Teal Gecko 42")).toBe("Teal Gecko 42");
    expect(cleanName("teal_gecko")).toBeNull();
    expect(cleanName("gecko.sol")).toBeNull();
    expect(cleanName("gecko!")).toBeNull();
    expect(cleanName("géckо")).toBeNull();
  });

  it("does not count padding spaces towards the length", () => {
    expect(cleanName("  ab  ")).toBeNull();
    expect(cleanName("   ")).toBeNull();
    expect(cleanName("  Wick   Wizard ")).toBe("Wick Wizard");
  });
});

describe("utcDayStart", () => {
  it("is midnight UTC of the same UTC day", () => {
    expect(utcDayStart(Date.parse("2026-12-04T20:39:00Z"))).toBe(Date.parse("2026-12-04T00:00:00Z"));
    expect(utcDayStart(Date.parse("2026-12-04T23:59:59.999Z"))).toBe(Date.parse("2026-12-04T00:00:00Z"));
    expect(utcDayStart(Date.parse("2026-12-05T00:00:00Z"))).toBe(Date.parse("2026-12-05T00:00:00Z"));
  });
});
