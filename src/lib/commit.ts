// Commit-reveal for Chartist (memo prefix stays "callit:v1" so older commits still verify), shared by the browser and the server.
//
// Before a round locks, a wallet player sends one Solana devnet transaction whose Memo is
// "callit:v1:<hash>", where hash = sha256(commitMessage(...)). The salt stays secret until the
// round ends, so nobody can read the prediction from the chain early. Afterwards anyone can
// recompute the hash from the revealed points and salt and check it against the onchain memo,
// whose block time proves the call was made before the round's lock time.

export const MEMO_PROGRAM_ID = "MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr";
export const DEVNET_RPC = "https://api.devnet.solana.com";
export const MEMO_PREFIX = "callit:v1:";

/** Points rounded to 4 decimals, so the browser and the server hash the same numbers. */
export function canonicalPoints(points: number[]): number[] {
  return points.map((p) => Math.round(p * 1e4) / 1e4);
}

export function commitMessage(input: {
  slug: string;
  roundStart: number;
  wallet: string;
  points: number[];
  salt: string;
}): string {
  const points = canonicalPoints(input.points)
    .map((p) => p.toFixed(4))
    .join(",");
  return ["callit", "v1", input.slug, String(input.roundStart), input.wallet, points, input.salt].join("|");
}

export async function sha256Hex(text: string): Promise<string> {
  const digest = await globalThis.crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export async function commitHash(input: Parameters<typeof commitMessage>[0]): Promise<string> {
  return sha256Hex(commitMessage(input));
}

export function memoText(hash: string): string {
  return `${MEMO_PREFIX}${hash}`;
}

export function newSalt(): string {
  const bytes = new Uint8Array(16);
  globalThis.crypto.getRandomValues(bytes);
  return [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export const SALT_RE = /^[0-9a-f]{32}$/;
export const WALLET_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
export const SIGNATURE_RE = /^[1-9A-HJ-NP-Za-km-z]{64,90}$/;

export function explorerTxUrl(signature: string): string {
  return `https://explorer.solana.com/tx/${signature}?cluster=devnet`;
}

/** What a parsed devnet transaction must show for a commit to count. Pure, so it is tested. */
export type ParsedCommitTx = {
  err: unknown;
  blockTime: number | null;
  signers: string[];
  memos: string[];
  /** System-program SOL transfers in the transaction (for devnet stakes). */
  transfers?: { source: string; destination: string; lamports: number }[];
};

/** Lamports `wallet` sent to `treasury` in this transaction. */
export function stakeIn(tx: ParsedCommitTx | null, wallet: string, treasury: string): number {
  if (!tx || tx.err) return 0;
  return (tx.transfers ?? [])
    .filter((t) => t.source === wallet && t.destination === treasury)
    .reduce((sum, t) => sum + t.lamports, 0);
}

export type CommitCheck = "verified" | "pending" | "failed_tx" | "wrong_signer" | "wrong_memo" | "too_late";

export function checkCommitTx(tx: ParsedCommitTx | null, expected: { wallet: string; memo: string; deadline: number }): CommitCheck {
  if (!tx) return "pending";
  if (tx.err) return "failed_tx";
  if (!tx.signers.includes(expected.wallet)) return "wrong_signer";
  if (!tx.memos.includes(expected.memo)) return "wrong_memo";
  if (tx.blockTime === null) return "pending";
  // Block times are whole seconds; the commit must land before lock-in closes.
  if (tx.blockTime * 1000 >= expected.deadline) return "too_late";
  return "verified";
}
