// Pays each finished round's devnet pot out of the treasury, once. Run by the every-minute job.
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { rpcIsDevnet, serverRpcUrl } from "./rpc.server";
import { ed25519Signer, parseSecretKey } from "./solana-sign.server";
import { signedTransaction, transferMessage } from "./solana-tx";
import { splitPot, TREASURY_ADDRESS, type Payout } from "./stakes";

async function rpc<T>(method: string, params: unknown[]): Promise<T> {
  const res = await fetch(serverRpcUrl(), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    signal: AbortSignal.timeout(10_000),
  });
  const body = (await res.json()) as { result?: T; error?: { message?: string } };
  if (body.error || body.result === undefined) throw new RpcRejected(body.error?.message ?? `HTTP ${res.status}`);
  return body.result;
}

/** Devnet answered and refused: nothing was sent, so the payout can be tried again. */
class RpcRejected extends Error {}

/** Sends one transaction paying every wallet its total. Returns the signature. */
async function sendPayouts(payouts: Payout[]): Promise<string> {
  // Never send from the treasury anywhere but devnet.
  if (!(await rpcIsDevnet())) throw new RpcRejected("SOLANA_RPC_URL is not a devnet RPC");
  const secret = parseSecretKey(process.env["TREASURY_SECRET_KEY"] ?? "");
  if (!secret) throw new RpcRejected("TREASURY_SECRET_KEY is not set");
  const byWallet = new Map<string, number>();
  for (const p of payouts) byWallet.set(p.wallet, (byWallet.get(p.wallet) ?? 0) + p.lamports);
  const transfers = [...byWallet].filter(([, l]) => l > 0).map(([to, lamports]) => ({ to, lamports }));
  const { value } = await rpc<{ value: { blockhash: string } }>("getLatestBlockhash", [{ commitment: "confirmed" }]);
  const message = transferMessage(TREASURY_ADDRESS, transfers, value.blockhash);
  const sign = await ed25519Signer(secret);
  const tx = signedTransaction(await sign(message), message);
  const base64 = btoa(String.fromCharCode(...tx));
  return rpc<string>("sendTransaction", [base64, { encoding: "base64", preflightCommitment: "confirmed" }]);
}

/**
 * Finds finished rounds with paid stakes and no payout yet, and pays them. A round's payout row
 * is claimed before sending, so two callers never pay the same round twice. If devnet refuses the
 * transaction the claim is released for a later retry; if the outcome is unknown it stays put.
 */
export async function settlePayouts(limit = 5): Promise<number> {
  // Stakes whose commit was still unconfirmed when their round closed: check once more.
  const { data: unsettled } = await supabaseAdmin
    .from("entries")
    .select("round_id, rounds!inner(status, starts_at)")
    .not("stake_lamports", "is", null)
    .is("stake_ok", null)
    .in("rounds.status", ["done", "void"])
    .limit(5);
  const { settlePendingCommits } = await import("./commit.server");
  const { lockTime } = await import("./rounds");
  for (const e of unsettled ?? []) {
    const round = e.rounds as unknown as { starts_at: string };
    await settlePendingCommits(e.round_id, lockTime(Date.parse(round.starts_at))).catch((error) => console.error(error));
  }

  const { data: staked } = await supabaseAdmin
    .from("entries")
    .select("round_id, rounds!inner(status)")
    .eq("stake_ok", true)
    .is("payout_kind", null)
    .in("rounds.status", ["done", "void"])
    .limit(200);
  const roundIds = [...new Set((staked ?? []).map((e) => e.round_id))].slice(0, limit);
  let paid = 0;
  for (const roundId of roundIds) {
    const { error: claimError } = await supabaseAdmin.from("round_payouts").insert({ round_id: roundId, status: "sending" });
    if (claimError) continue; // Another caller has it, or it was already paid.
    const [{ data: round }, { data: entries }] = await Promise.all([
      supabaseAdmin.from("rounds").select("status").eq("id", roundId).maybeSingle(),
      supabaseAdmin.from("entries").select("id, wallet, stake_lamports, score").eq("round_id", roundId).eq("stake_ok", true),
    ]);
    if (!round || (round.status !== "done" && round.status !== "void") || !entries) {
      await supabaseAdmin.from("round_payouts").delete().eq("round_id", roundId);
      continue;
    }
    const payouts = splitPot(
      entries
        .filter((e) => e.wallet && e.stake_lamports)
        .map((e) => ({ entryId: e.id, wallet: e.wallet!, lamports: Number(e.stake_lamports), score: e.score === null ? null : Number(e.score) })),
      round.status,
    );
    try {
      const signature = await sendPayouts(payouts);
      await supabaseAdmin.from("round_payouts").update({ status: "sent", signature, updated_at: new Date().toISOString() }).eq("round_id", roundId);
      const winners = new Map(payouts.map((p) => [p.entryId, p]));
      await Promise.all(
        entries.map((e) => {
          const p = winners.get(e.id);
          return supabaseAdmin
            .from("entries")
            .update({ payout_lamports: p?.lamports ?? 0, payout_kind: p?.kind ?? "lost" })
            .eq("id", e.id);
        }),
      );
      paid++;
    } catch (error) {
      console.error(error);
      if (error instanceof RpcRejected) await supabaseAdmin.from("round_payouts").delete().eq("round_id", roundId);
      else
        await supabaseAdmin
          .from("round_payouts")
          .update({ status: "unknown", error: String(error).slice(0, 300), updated_at: new Date().toISOString() })
          .eq("round_id", roundId);
    }
  }
  return paid;
}
