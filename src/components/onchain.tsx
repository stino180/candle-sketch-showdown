import { ExternalLink, ShieldCheck, Wallet } from "lucide-react";
import { useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import { explorerTxUrl } from "@/lib/commit";
import type { CommitInfo, RevealedCommit } from "@/lib/entries.server";

export type WalletState = { name: string; address: string } | null;

export const shortAddress = (a: string) => `${a.slice(0, 4)}…${a.slice(-4)}`;

const LOW_BALANCE = 0.001;

/** Connect a wallet to commit calls on Solana devnet; playing as a guest stays one tap away. */
export function WalletPanel({
  wallet,
  onChange,
  disabled,
}: {
  wallet: WalletState;
  onChange: (wallet: WalletState) => void;
  disabled?: boolean;
}) {
  const [installed, setInstalled] = useState<string[] | null>(null);
  const [balance, setBalance] = useState<number | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);

  useEffect(() => {
    import("@/lib/solana-wallet").then((m) => setInstalled(m.installedWallets()));
  }, []);

  useEffect(() => {
    if (!wallet) return setBalance(null);
    let live = true;
    import("@/lib/solana-wallet")
      .then((m) => m.devnetBalance(wallet.address))
      .then((b) => live && setBalance(b))
      .catch(() => live && setBalance(null));
    return () => {
      live = false;
    };
  }, [wallet]);

  const connect = async (name: "Phantom" | "Solflare") => {
    setNote(null);
    setBusy(`Connecting ${name}…`);
    try {
      const m = await import("@/lib/solana-wallet");
      onChange({ name, address: await m.connectWallet(name) });
    } catch {
      setNote("Connection was cancelled.");
    } finally {
      setBusy(null);
    }
  };

  const airdrop = async () => {
    if (!wallet) return;
    setNote(null);
    setBusy("Requesting devnet SOL…");
    try {
      const m = await import("@/lib/solana-wallet");
      await m.requestDevnetSol(wallet.address);
      setBalance(await m.devnetBalance(wallet.address));
    } catch {
      setNote("The devnet faucet is busy. Use faucet.solana.com with your address instead.");
    } finally {
      setBusy(null);
    }
  };

  if (!wallet) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border-2 border-dashed border-border px-4 py-3">
        <p className="text-sm text-muted-foreground">
          <span className="font-bold text-foreground">Playing as guest.</span> Connect a wallet to prove your call on
          Solana devnet before the round starts.
        </p>
        <div className="flex flex-wrap gap-2">
          {installed === null ? null : installed.length === 0 ? (
            <a
              className="text-sm font-bold text-primary underline underline-offset-4"
              href="https://phantom.com/download"
              target="_blank"
              rel="noreferrer"
            >
              Get Phantom
            </a>
          ) : (
            installed.map((name) => (
              <Button
                key={name}
                variant="outline"
                className="rounded-full border-2 font-bold"
                disabled={disabled || busy !== null}
                onClick={() => connect(name as "Phantom" | "Solflare")}
              >
                <Wallet aria-hidden="true" /> {name}
              </Button>
            ))
          )}
        </div>
        {(busy || note) && <p className="w-full text-xs text-muted-foreground">{busy ?? note}</p>}
      </div>
    );
  }

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border-2 border-border px-4 py-3">
      <div className="text-sm">
        <p className="font-bold">
          {wallet.name} · <span className="tabular">{shortAddress(wallet.address)}</span>
        </p>
        <p className="text-xs text-muted-foreground">
          Devnet balance: {balance === null ? "…" : `${balance.toFixed(3)} SOL`} · Locking in sends one devnet
          transaction (free test SOL)
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        {balance !== null && balance < LOW_BALANCE && (
          <Button className="rounded-full font-bold" disabled={busy !== null} onClick={airdrop}>
            Get devnet SOL
          </Button>
        )}
        <Button
          variant="ghost"
          className="rounded-full font-bold"
          disabled={disabled || busy !== null}
          onClick={async () => {
            const m = await import("@/lib/solana-wallet");
            await m.disconnectWallet();
            onChange(null);
          }}
        >
          Play as guest
        </Button>
      </div>
      {(busy || note) && <p className="w-full text-xs text-muted-foreground">{busy ?? note}</p>}
    </div>
  );
}

/** Shown once a call is in: whether its onchain commit has been checked yet. */
export function CommitBadge({ commit }: { commit: CommitInfo }) {
  return (
    <a
      href={explorerTxUrl(commit.signature)}
      target="_blank"
      rel="noreferrer"
      className="inline-flex items-center gap-1.5 text-xs font-bold text-primary underline-offset-4 hover:underline"
    >
      <ShieldCheck className="size-3.5" aria-hidden="true" />
      {commit.verified ? "Committed on Solana devnet" : "Commit sent, confirming…"}
      <ExternalLink className="size-3" aria-hidden="true" />
    </a>
  );
}

/** After the round: the revealed salt and message, so anyone can check the onchain commit. */
export function CommitProof({ commit }: { commit: RevealedCommit }) {
  return (
    <details className="mt-3 rounded-xl border-2 border-border px-3 py-2 text-sm">
      <summary className="flex cursor-pointer items-center gap-2 font-bold">
        <ShieldCheck className={commit.verified ? "size-4 text-primary" : "size-4 text-muted-foreground"} aria-hidden="true" />
        {commit.verified ? "Verified onchain: called before lock-in" : "Onchain commit not verified"}
      </summary>
      <div className="mt-2 space-y-2 text-xs text-muted-foreground">
        <p>
          Before the round locked, {shortAddress(commit.wallet)} sent a devnet transaction whose memo is{" "}
          <code className="break-all text-foreground">callit:v1:{commit.hash}</code>. That hash is SHA-256 of the
          message below, which holds this call&apos;s points and a secret salt revealed only now.
        </p>
        <pre className="max-h-32 overflow-auto whitespace-pre-wrap break-all rounded-lg bg-surface p-2 text-[11px] text-foreground">
          {commit.message}
        </pre>
        <a
          href={explorerTxUrl(commit.signature)}
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-1 font-bold text-primary underline-offset-4 hover:underline"
        >
          View the transaction on Solana Explorer <ExternalLink className="size-3" aria-hidden="true" />
        </a>
      </div>
    </details>
  );
}
