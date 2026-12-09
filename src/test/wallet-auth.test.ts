import { describe, expect, it } from "vitest";
import { base58Decode, isSolanaAddress, signInMessage } from "@/lib/wallet-auth";
import { sessionTag, verifySignIn } from "@/lib/wallet-auth.server";

const ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
function base58Encode(bytes: Uint8Array): string {
  let n = BigInt(`0x${[...bytes].map((b) => b.toString(16).padStart(2, "0")).join("") || "0"}`);
  let out = "";
  while (n > 0n) {
    out = ALPHABET[Number(n % 58n)] + out;
    n /= 58n;
  }
  for (const b of bytes) {
    if (b !== 0) break;
    out = `1${out}`;
  }
  return out;
}

async function wallet() {
  const pair = (await crypto.subtle.generateKey({ name: "Ed25519" }, true, ["sign", "verify"])) as CryptoKeyPair;
  const raw = new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey));
  return { address: base58Encode(raw), privateKey: pair.privateKey };
}

async function sign(privateKey: CryptoKey, text: string) {
  const sig = new Uint8Array(await crypto.subtle.sign({ name: "Ed25519" }, privateKey, new TextEncoder().encode(text)));
  return btoa(String.fromCharCode(...sig));
}

describe("base58", () => {
  it("round-trips a public key and rejects junk", () => {
    const bytes = Uint8Array.from({ length: 32 }, (_, i) => (i * 37) % 256);
    expect(base58Decode(base58Encode(bytes))).toEqual(bytes);
    expect(base58Decode("0OIl")).toBeNull();
    expect(isSolanaAddress("MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr")).toBe(true);
    expect(isSolanaAddress("not-an-address")).toBe(false);
  });
});

describe("verifySignIn", () => {
  const guestId = "8c7a2f5e-1b3d-4c6e-9f00-123456789abc";
  const now = Date.parse("2026-12-09T03:00:00Z");
  const issued = "2026-12-09T02:59:00.000Z";

  it("accepts a fresh signature from the wallet, for this session", async () => {
    const w = await wallet();
    const signature = await sign(w.privateKey, signInMessage(w.address, await sessionTag(guestId), issued));
    expect(await verifySignIn({ address: w.address, issued, signature, guestId, now })).toBe(true);
  });

  it("rejects another session, another wallet, or an old message", async () => {
    const w = await wallet();
    const other = await wallet();
    const signature = await sign(w.privateKey, signInMessage(w.address, await sessionTag(guestId), issued));
    expect(await verifySignIn({ address: w.address, issued, signature, guestId: "someone-else", now })).toBe(false);
    expect(await verifySignIn({ address: other.address, issued, signature, guestId, now })).toBe(false);
    expect(await verifySignIn({ address: w.address, issued, signature, guestId, now: now + 10 * 60_000 })).toBe(false);
  });
});
