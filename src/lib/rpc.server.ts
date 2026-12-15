// The devnet RPC the server uses. Solana's public devnet RPC turns away many cloud servers, so a
// keyed RPC (for example Helius' free devnet URL) can be set as the SOLANA_RPC_URL secret.
import { DEVNET_RPC } from "./commit";

export function serverRpcUrl(): string {
  return process.env["SOLANA_RPC_URL"]?.trim() || DEVNET_RPC;
}

/** Devnet's genesis hash: an RPC that reports anything else is not devnet. */
export const DEVNET_GENESIS = "EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG";

let checked: Promise<boolean> | null = null;

/** Whether the server's RPC really is devnet (checked once per worker). Payouts refuse otherwise. */
export function rpcIsDevnet(): Promise<boolean> {
  checked ??= (async () => {
    try {
      const res = await fetch(serverRpcUrl(), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getGenesisHash", params: [] }),
        signal: AbortSignal.timeout(8000),
      });
      const body = (await res.json()) as { result?: string };
      return body.result === DEVNET_GENESIS;
    } catch {
      checked = null; // a network blip: ask again next time
      return false;
    }
  })();
  return checked;
}
