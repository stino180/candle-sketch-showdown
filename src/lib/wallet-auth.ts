// Pure rules for "sign in with a Solana wallet": the message a wallet signs, and base58.
// The server checks the signature in wallet-auth.server.ts; tests in src/test/wallet-auth.test.ts.

/** How long a signed sign-in message stays usable. */
export const SIGN_IN_TTL_MS = 5 * 60 * 1000;

/**
 * The text a wallet signs. `session` ties it to this browser's guest cookie, so a copied
 * signature can't sign in anyone else; `issued` makes it expire.
 */
export function signInMessage(address: string, session: string, issued: string): string {
  return [
    "Chartist: sign in with your wallet.",
    "This saves your player name to your wallet. It is free and sends no transaction.",
    "",
    `Wallet: ${address}`,
    `Session: ${session}`,
    `Issued: ${issued}`,
  ].join("\n");
}

const ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";

/** Decodes base58 (Solana addresses); null for anything that isn't valid base58. */
export function base58Decode(text: string): Uint8Array | null {
  if (!text) return null;
  const bytes: number[] = [0];
  for (const char of text) {
    const value = ALPHABET.indexOf(char);
    if (value < 0) return null;
    let carry = value;
    for (let i = 0; i < bytes.length; i++) {
      carry += (bytes[i] ?? 0) * 58;
      bytes[i] = carry & 0xff;
      carry >>= 8;
    }
    while (carry > 0) {
      bytes.push(carry & 0xff);
      carry >>= 8;
    }
  }
  for (const char of text) {
    if (char !== "1") break;
    bytes.push(0);
  }
  return Uint8Array.from(bytes.reverse());
}

/** A Solana address: base58 that decodes to a 32-byte ed25519 public key. */
export function isSolanaAddress(text: string): boolean {
  const key = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(text) ? base58Decode(text) : null;
  return key?.length === 32;
}
