import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { serverRpcUrl } from "./rpc.server";
import { MEMO_PROGRAM_ID, checkCommitTx, memoText, stakeIn, type CommitCheck, type ParsedCommitTx } from "./commit";
import { STAKE_LAMPORTS, TREASURY_ADDRESS } from "./stakes";

type RpcInstruction = { programId?: string; program?: string; parsed?: unknown };
type RpcTx = {
  blockTime: number | null;
  meta: { err: unknown } | null;
  transaction: {
    message: {
      accountKeys: Array<{ pubkey: string; signer: boolean }>;
      instructions: RpcInstruction[];
    };
  };
};

/** Reads a devnet transaction and keeps only what a commit check needs. Null while it isn't visible yet. */
export async function loadCommitTx(signature: string): Promise<ParsedCommitTx | null> {
  const res = await fetch(serverRpcUrl(), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "getTransaction",
      params: [signature, { encoding: "jsonParsed", commitment: "confirmed", maxSupportedTransactionVersion: 0 }],
    }),
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) return null;
  const body = (await res.json()) as { result: RpcTx | null };
  const tx = body.result;
  if (!tx) return null;
  return {
    err: tx.meta?.err ?? null,
    blockTime: tx.blockTime,
    signers: tx.transaction.message.accountKeys.filter((k) => k.signer).map((k) => k.pubkey),
    memos: tx.transaction.message.instructions
      .filter((i) => i.programId === MEMO_PROGRAM_ID && typeof i.parsed === "string")
      .map((i) => i.parsed as string),
    transfers: tx.transaction.message.instructions
      .filter((i) => i.program === "system")
      .map((i) => i.parsed as { type?: string; info?: { source?: string; destination?: string; lamports?: number } })
      .filter((p) => p?.type === "transfer" && p.info?.source && p.info.destination)
      .map((p) => ({ source: p.info!.source!, destination: p.info!.destination!, lamports: Number(p.info!.lamports ?? 0) })),
  };
}

/** Whether the commit transaction also carried the full stake to the treasury. */
export async function stakePaid(signature: string, wallet: string): Promise<boolean> {
  try {
    return stakeIn(await loadCommitTx(signature), wallet, TREASURY_ADDRESS) >= STAKE_LAMPORTS;
  } catch {
    return false;
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Checks a commit, waiting a little for devnet to show a just-sent transaction. */
export async function verifyCommit(
  signature: string,
  expected: { wallet: string; memo: string; deadline: number },
  { attempts = 6, delayMs = 1500 } = {},
): Promise<CommitCheck> {
  let result: CommitCheck = "pending";
  for (let i = 0; i < attempts; i++) {
    try {
      result = checkCommitTx(await loadCommitTx(signature), expected);
    } catch {
      result = "pending";
    }
    if (result !== "pending") return result;
    if (i < attempts - 1) await sleep(delayMs);
  }
  return result;
}

/** Before scoring: settle wallet entries whose commit was still pending at lock-in. Idempotent. */
export async function settlePendingCommits(roundId: string, deadline: number): Promise<void> {
  const { data: pending } = await supabaseAdmin
    .from("entries")
    .select("id, wallet, commit_hash, commit_sig, stake_lamports")
    .eq("round_id", roundId)
    .eq("verified", false)
    .not("commit_sig", "is", null);
  await Promise.all(
    (pending ?? []).map(async (e) => {
      if (!e.wallet || !e.commit_hash || !e.commit_sig) return;
      const check = await verifyCommit(
        e.commit_sig,
        { wallet: e.wallet, memo: memoText(e.commit_hash), deadline },
        { attempts: 2, delayMs: 1000 },
      );
      if (check === "pending") return;
      if (check !== "verified") {
        // The commit is definitely bad (wrong memo, signer, too late): its stake can't count.
        if (e.stake_lamports) await supabaseAdmin.from("entries").update({ stake_ok: false }).eq("id", e.id);
        return;
      }
      const staked = e.stake_lamports ? await stakePaid(e.commit_sig, e.wallet) : false;
      await supabaseAdmin.from("entries").update({ verified: true, ...(e.stake_lamports ? { stake_ok: staked } : {}) }).eq("id", e.id);
    }),
  );
}
