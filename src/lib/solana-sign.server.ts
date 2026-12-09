// Signs with a Solana keypair through WebCrypto Ed25519 (works in Cloudflare Workers and Node).
import { base58Decode } from "./wallet-auth";

// PKCS#8 wrapper for a raw 32-byte Ed25519 seed.
const PKCS8_PREFIX = [0x30, 0x2e, 0x02, 0x01, 0x00, 0x30, 0x05, 0x06, 0x03, 0x2b, 0x65, 0x70, 0x04, 0x22, 0x04, 0x20];

/** Reads a Solana secret key: a JSON array of 64 numbers (solana-keygen) or base58 (Phantom export). */
export function parseSecretKey(text: string): Uint8Array | null {
  const trimmed = text.trim();
  if (trimmed.startsWith("[")) {
    try {
      const list = JSON.parse(trimmed) as unknown;
      if (Array.isArray(list) && list.length === 64 && list.every((n) => Number.isInteger(n) && n >= 0 && n < 256)) {
        return Uint8Array.from(list as number[]);
      }
    } catch {
      return null;
    }
    return null;
  }
  const bytes = base58Decode(trimmed);
  return bytes?.length === 64 ? bytes : null;
}

export async function ed25519Signer(secretKey: Uint8Array): Promise<(message: Uint8Array) => Promise<Uint8Array>> {
  const pkcs8 = Uint8Array.from([...PKCS8_PREFIX, ...secretKey.slice(0, 32)]);
  const key = await crypto.subtle.importKey("pkcs8", pkcs8, { name: "Ed25519" }, false, ["sign"]);
  return async (message) => new Uint8Array(await crypto.subtle.sign({ name: "Ed25519" }, key, new Uint8Array(message)));
}
