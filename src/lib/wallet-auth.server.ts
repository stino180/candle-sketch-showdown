// Checks a wallet's sign-in signature (ed25519, via WebCrypto, which Cloudflare Workers support).
import { base58Decode, SIGN_IN_TTL_MS, signInMessage } from "./wallet-auth";

/** A short, non-reversible tag for a guest capability; the capability itself never leaves the server. */
export async function sessionTag(guestId: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`callit-session:${guestId}`));
  return [...new Uint8Array(digest).slice(0, 8)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export async function verifySignIn(input: {
  address: string;
  issued: string;
  signature: string; // base64
  guestId: string;
  now: number;
}): Promise<boolean> {
  const issuedAt = Date.parse(input.issued);
  if (!Number.isFinite(issuedAt) || input.now - issuedAt > SIGN_IN_TTL_MS || issuedAt - input.now > 60_000) return false;
  const publicKey = base58Decode(input.address);
  if (publicKey?.length !== 32) return false;
  let signature: Uint8Array;
  try {
    signature = Uint8Array.from(atob(input.signature), (c) => c.charCodeAt(0));
  } catch {
    return false;
  }
  if (signature.length !== 64) return false;
  const message = new TextEncoder().encode(signInMessage(input.address, await sessionTag(input.guestId), input.issued));
  try {
    const key = await crypto.subtle.importKey("raw", new Uint8Array(publicKey), { name: "Ed25519" }, false, ["verify"]);
    return await crypto.subtle.verify({ name: "Ed25519" }, key, new Uint8Array(signature), message);
  } catch {
    return false;
  }
}
