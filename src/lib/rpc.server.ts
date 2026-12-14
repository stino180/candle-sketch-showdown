// The devnet RPC the server uses. Solana's public devnet RPC turns away many cloud servers, so a
// keyed RPC (for example Helius' free devnet URL) can be set as the SOLANA_RPC_URL secret.
import { DEVNET_RPC } from "./commit";

export function serverRpcUrl(): string {
  return process.env["SOLANA_RPC_URL"]?.trim() || DEVNET_RPC;
}
