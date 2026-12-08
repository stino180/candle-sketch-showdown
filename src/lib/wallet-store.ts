import { useSyncExternalStore } from "react";

// The connected wallet, shared by the header button and the play page. Browser-only state:
// nothing here reaches the server until a call is committed onchain.

export type WalletState = { name: "Phantom" | "Solflare"; address: string } | null;

let current: WalletState = null;
const listeners = new Set<() => void>();

export function setWallet(next: WalletState): void {
  current = next;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useWallet(): WalletState {
  return useSyncExternalStore(
    subscribe,
    () => current,
    () => null,
  );
}

// Lets the play page refresh the header's balance after it spends devnet SOL.
let balanceVersion = 0;
const balanceListeners = new Set<() => void>();

export function bumpBalance(): void {
  balanceVersion += 1;
  for (const listener of balanceListeners) listener();
}

export function useBalanceVersion(): number {
  return useSyncExternalStore(
    (l) => {
      balanceListeners.add(l);
      return () => balanceListeners.delete(l);
    },
    () => balanceVersion,
    () => 0,
  );
}
