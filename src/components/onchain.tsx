import { ExternalLink, ShieldCheck, Wallet } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useState } from "react";

import { useWalletSignIn } from "@/components/name-card";
import { getMe } from "@/lib/players.functions";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { bumpBalance, setWallet, useBalanceVersion, useWallet } from "@/lib/wallet-store";
import { explorerTxUrl } from "@/lib/commit";
import type { CommitInfo, RevealedCommit } from "@/lib/entries.server";

export type { WalletState } from "@/lib/wallet-store";

export const shortAddress = (a: string) => `${a.slice(0, 4)}…${a.slice(-4)}`;

const LOW_BALANCE = 0.001;

function useDevnetBalance(address: string | null): number | null {
  const version = useBalanceVersion();
  const [balance, setBalance] = useState<number | null>(null);
  useEffect(() => {
    if (!address) return setBalance(null);
    let live = true;
    import("@/lib/solana-wallet")
      .then((m) => m.devnetBalance(address))
      .then((b) => live && setBalance(b))
      .catch(() => live && setBalance(null));
    return () => {
      live = false;
    };
  }, [address, version]);
  return balance;
}

async function connect(name: "Phantom" | "Solflare"): Promise<string | null> {
  const m = await import("@/lib/solana-wallet");
  // Wallet extensions inject themselves after the page loads, so look for them on click.
  if (!m.installedWallets().includes(name)) {
    window.open(m.INSTALL_URL[name], "_blank", "noopener");
    return `${name} isn't installed in this browser. Install it, refresh, then connect.`;
  }
  try {
    setWallet({ name, address: await m.connectWallet(name) });
    return null;
  } catch {
    return "Connection was cancelled.";
  }
}

/** Header control: connect Phantom or Solflare, then show the address, devnet balance and actions. */
export function HeaderWallet() {
  const wallet = useWallet();
  const balance = useDevnetBalance(wallet?.address ?? null);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const fetchMe = useServerFn(getMe);
  const { data: me } = useQuery({ queryKey: ["me"], queryFn: () => fetchMe(), staleTime: Infinity });
  const signIn = useWalletSignIn();
  const linked = me?.wallet != null && me.wallet === wallet?.address;

  if (!wallet) {
    return (
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="sm" className="font-medium text-muted-foreground hover:text-foreground">
            <Wallet aria-hidden="true" /> Connect wallet
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-64">
          <DropdownMenuLabel className="font-normal text-muted-foreground">
            Commit your calls on Solana devnet. Free test SOL, no real money.
          </DropdownMenuLabel>
          <DropdownMenuSeparator />
          {(["Phantom", "Solflare"] as const).map((name) => (
            <DropdownMenuItem key={name} onSelect={async () => setNote(await connect(name))}>
              <Wallet aria-hidden="true" /> {name}
            </DropdownMenuItem>
          ))}
          {note && <p className="px-2 py-1.5 text-xs text-muted-foreground">{note}</p>}
        </DropdownMenuContent>
      </DropdownMenu>
    );
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size="sm" className="figure">
          {shortAddress(wallet.address)}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64">
        <DropdownMenuLabel className="font-normal">
          <span className="block font-medium">{wallet.name}</span>
          <span className="figure block text-xs text-muted-foreground">
            Devnet balance: {balance === null ? "…" : `${balance.toFixed(3)} SOL`}
          </span>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        {linked ? (
          <DropdownMenuItem asChild>
            <Link to="/me">
              Playing as <span className="truncate font-semibold">{me?.name}</span>
              <span className="ml-auto text-xs text-muted-foreground">Change</span>
            </Link>
          </DropdownMenuItem>
        ) : (
          <DropdownMenuItem
            disabled={signIn.isPending}
            onSelect={(e) => {
              e.preventDefault();
              signIn.mutate(wallet.address);
            }}
          >
            {signIn.isPending ? "Check your wallet…" : "Sign in to save your name"}
          </DropdownMenuItem>
        )}
        {signIn.data && !signIn.data.ok && (
          <p className="px-2 py-1.5 text-xs text-muted-foreground">
            {signIn.data.error === "cancelled" ? "Signature cancelled." : "That sign-in didn't check out. Try again."}
          </p>
        )}
        <DropdownMenuItem
          disabled={busy}
          onSelect={async (e) => {
            e.preventDefault();
            setBusy(true);
            setNote(null);
            try {
              const m = await import("@/lib/solana-wallet");
              await m.requestDevnetSol(wallet.address);
              bumpBalance();
            } catch {
              setNote("The devnet faucet is busy. Use faucet.solana.com with your address instead.");
            } finally {
              setBusy(false);
            }
          }}
        >
          {busy ? "Requesting devnet SOL…" : "Get devnet SOL"}
        </DropdownMenuItem>
        <DropdownMenuItem
          onSelect={async () => {
            const m = await import("@/lib/solana-wallet");
            await m.disconnectWallet();
            setWallet(null);
          }}
        >
          Disconnect
        </DropdownMenuItem>
        {note && <p className="px-2 py-1.5 text-xs text-muted-foreground">{note}</p>}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** One line above Lock in: who is calling, and a nudge when devnet SOL is needed. */
export function WalletNote() {
  const wallet = useWallet();
  const balance = useDevnetBalance(wallet?.address ?? null);
  if (!wallet) {
    return (
      <p className="text-sm text-muted-foreground">
        <span className="font-semibold text-foreground">Playing as guest.</span> Connect a wallet (top right) to prove
        your call on Solana devnet before the round starts.
      </p>
    );
  }
  return (
    <p className="text-sm text-muted-foreground">
      Calling as <span className="figure font-semibold text-foreground">{shortAddress(wallet.address)}</span>. Locking
      in sends one devnet transaction.
      {balance !== null && balance < LOW_BALANCE && (
        <span className="font-semibold text-player"> You need devnet SOL first: use Get devnet SOL in the wallet menu.</span>
      )}
    </p>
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
    <details className="mt-3 rounded-xl border border-border px-3 py-2 text-sm">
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
