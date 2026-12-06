import { describe, expect, it } from "vitest";

import {
  canonicalPoints,
  checkCommitTx,
  commitHash,
  commitMessage,
  memoText,
  newSalt,
  SALT_RE,
  type ParsedCommitTx,
} from "@/lib/commit";

const wallet = "7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU";
const points = Array.from({ length: 30 }, (_, i) => (i + 1) * 0.0333333);
const base = { slug: "sol", roundStart: 1_765_000_200_000, wallet, points, salt: "0".repeat(32) };

describe("commit hashing", () => {
  it("rounds points to 4 decimals", () => {
    expect(canonicalPoints([0.123456, -0.99996, 2])).toEqual([0.1235, -1, 2]);
  });

  it("hashes the same call the same way, before or after rounding", async () => {
    const a = await commitHash(base);
    const b = await commitHash({ ...base, points: canonicalPoints(points) });
    expect(a).toBe(b);
    expect(a).toMatch(/^[0-9a-f]{64}$/);
  });

  it("changes the hash when any part of the call changes", async () => {
    const h = await commitHash(base);
    const moved = [...points];
    moved[29] = moved[29]! + 0.001;
    expect(await commitHash({ ...base, points: moved })).not.toBe(h);
    expect(await commitHash({ ...base, salt: "1".repeat(32) })).not.toBe(h);
    expect(await commitHash({ ...base, roundStart: base.roundStart + 300_000 })).not.toBe(h);
    expect(await commitHash({ ...base, slug: "bonk" })).not.toBe(h);
  });

  it("puts every field in the message anyone can re-hash", () => {
    const msg = commitMessage(base);
    expect(msg.startsWith(`callit|v1|sol|${base.roundStart}|${wallet}|`)).toBe(true);
    expect(msg.endsWith(`|${base.salt}`)).toBe(true);
  });

  it("makes fresh 128-bit salts", () => {
    const a = newSalt();
    expect(a).toMatch(SALT_RE);
    expect(newSalt()).not.toBe(a);
  });
});

describe("checkCommitTx", () => {
  const memo = memoText("ab".repeat(32));
  const deadline = 1_765_000_140_000; // lock time
  const good: ParsedCommitTx = { err: null, blockTime: deadline / 1000 - 5, signers: [wallet], memos: [memo] };
  const expected = { wallet, memo, deadline };

  it("accepts a confirmed transaction signed by the wallet with the right memo before lock time", () => {
    expect(checkCommitTx(good, expected)).toBe("verified");
  });
  it("waits while devnet hasn't shown the transaction yet", () => {
    expect(checkCommitTx(null, expected)).toBe("pending");
  });
  it("rejects a failed transaction", () => {
    expect(checkCommitTx({ ...good, err: { InstructionError: [0, "x"] } }, expected)).toBe("failed_tx");
  });
  it("rejects someone else's transaction", () => {
    expect(checkCommitTx({ ...good, signers: ["11111111111111111111111111111111"] }, expected)).toBe("wrong_signer");
  });
  it("rejects a memo for a different call", () => {
    expect(checkCommitTx({ ...good, memos: [memoText("cd".repeat(32))] }, expected)).toBe("wrong_memo");
  });
  it("rejects a commit that landed at or after lock time", () => {
    expect(checkCommitTx({ ...good, blockTime: deadline / 1000 }, expected)).toBe("too_late");
    expect(checkCommitTx({ ...good, blockTime: deadline / 1000 + 30 }, expected)).toBe("too_late");
  });
});
