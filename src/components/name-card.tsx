import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState, type FormEvent } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NAME_MAX, NAME_MIN, cleanName } from "@/lib/names";
import { getMe, getSignInSession, renameMe, signInWithWallet } from "@/lib/players.functions";
import type { Me } from "@/lib/players.server";
import { cn } from "@/lib/utils";
import { signInMessage } from "@/lib/wallet-auth";
import { useWallet } from "@/lib/wallet-store";

const RENAME_ERRORS = {
  invalid: `Use ${NAME_MIN}-${NAME_MAX} letters, numbers and spaces.`,
  taken: "That name is taken. Try another.",
  used: "You've already changed your name once. Sign in with a wallet to change it again.",
  failed: "That didn't save. Try again.",
} as const;

const shortAddress = (a: string) => `${a.slice(0, 4)}…${a.slice(-4)}`;

/**
 * Signs the sign-in message with the connected wallet and links it to this player. On success the
 * browser may switch to the wallet's existing player, so every player-scoped query is refreshed.
 */
export function useWalletSignIn() {
  const queryClient = useQueryClient();
  const getSession = useServerFn(getSignInSession);
  const submit = useServerFn(signInWithWallet);
  return useMutation({
    mutationFn: async (address: string) => {
      const { session } = await getSession();
      const issued = new Date().toISOString();
      const m = await import("@/lib/solana-wallet");
      let signature: string;
      try {
        signature = await m.signText(signInMessage(address, session, issued));
      } catch {
        return { ok: false as const, error: "cancelled" as const };
      }
      return submit({ data: { address, issued, signature } });
    },
    onSuccess: (result) => {
      if (!result.ok) return;
      queryClient.setQueryData<Me>(["me"], result.me);
      void queryClient.invalidateQueries({ queryKey: ["leaderboard"] });
      void queryClient.invalidateQueries({ queryKey: ["my-rounds"] });
      void queryClient.invalidateQueries({ queryKey: ["entry"] });
    },
  });
}

export function NameCard() {
  const queryClient = useQueryClient();
  const fetchMe = useServerFn(getMe);
  const rename = useServerFn(renameMe);
  const { data: me } = useQuery({
    queryKey: ["me"],
    queryFn: () => fetchMe(),
    staleTime: Infinity,
  });
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | null>(null);
  const wallet = useWallet();
  const signIn = useWalletSignIn();
  const linked = me?.wallet != null && me.wallet === wallet?.address;

  const save = useMutation({
    mutationFn: (name: string) => rename({ data: { name } }),
    onSuccess: (result) => {
      if (!result.ok) {
        setError(RENAME_ERRORS[result.error]);
        return;
      }
      queryClient.setQueryData<Me>(["me"], result.me);
      void queryClient.invalidateQueries({ queryKey: ["leaderboard"] });
      setEditing(false);
      setError(null);
    },
    onError: () => setError(RENAME_ERRORS.failed),
  });

  function submit(event: FormEvent) {
    event.preventDefault();
    const name = cleanName(draft);
    if (!name) {
      setError(RENAME_ERRORS.invalid);
      return;
    }
    save.mutate(name);
  }

  return (
    <section
      aria-label="Your name"
      className="mt-5 rounded-lg border border-border bg-card px-4 py-3"
    >
      {!editing ? (
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
          <div className="min-w-0">
            <p className="text-xs text-muted-foreground">
              {me?.wallet ? (
                <>
                  Signed in as <span className="figure">{shortAddress(me.wallet)}</span>, playing as
                </>
              ) : (
                "You're playing as"
              )}
            </p>
            <p className="truncate text-xl font-medium" data-testid="my-name">
              {me ? me.name : "…"}
            </p>
          </div>
          {me?.canRename && (
            <Button
              variant="secondary"
              className="shrink-0 rounded-md font-medium"
              onClick={() => {
                setDraft(me.name);
                setError(null);
                setEditing(true);
              }}
            >
              Change name
            </Button>
          )}
        </div>
      ) : (
        <form onSubmit={submit} noValidate>
          <label htmlFor="display-name" className="text-xs text-muted-foreground">
            New name
          </label>
          <div className="mt-1 grid grid-cols-[minmax(0,1fr)_auto_auto] gap-2">
            <Input
              id="display-name"
              autoFocus
              value={draft}
              maxLength={NAME_MAX}
              autoComplete="off"
              aria-invalid={error !== null}
              aria-describedby="display-name-help"
              onChange={(event) => {
                setDraft(event.target.value);
                setError(null);
              }}
              className="h-11 rounded-md px-4"
            />
            <Button type="submit" disabled={save.isPending} className="h-11 rounded-md font-medium">
              Save
            </Button>
            <Button
              type="button"
              variant="ghost"
              className="h-11 rounded-md"
              onClick={() => setEditing(false)}
            >
              Cancel
            </Button>
          </div>
          <p
            id="display-name-help"
            role={error ? "alert" : undefined}
            className={cn("mt-2 text-xs", error ? "text-destructive" : "text-muted-foreground")}
          >
            {error ??
              `${me?.wallet ? "Change it any time." : "Guests can change their name once; sign in with a wallet to change it any time."} ${NAME_MIN}-${NAME_MAX} letters, numbers and spaces.`}
          </p>
        </form>
      )}
      {wallet && !linked && (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3 text-sm">
          <p className="text-muted-foreground">
            Save your name and rounds to{" "}
            <span className="figure text-foreground">{shortAddress(wallet.address)}</span>, so they
            follow you to any device. One free signature, no transaction.
          </p>
          <Button
            variant="outline"
            size="sm"
            disabled={signIn.isPending}
            onClick={() => signIn.mutate(wallet.address)}
            className="font-bold"
          >
            {signIn.isPending ? "Check your wallet…" : "Sign in with wallet"}
          </Button>
          {signIn.data && !signIn.data.ok && (
            <p role="alert" className="w-full text-xs text-destructive">
              {signIn.data.error === "cancelled"
                ? "You cancelled the signature, so nothing changed."
                : "That sign-in didn't check out. Try again."}
            </p>
          )}
        </div>
      )}
    </section>
  );
}
