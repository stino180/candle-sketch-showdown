import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { guestId, setGuestId } from "./guest.server";
import { isSolanaAddress } from "./wallet-auth";
import { sessionTag, verifySignIn } from "./wallet-auth.server";
import { ensurePlayer, linkWallet, loadLeaderboard, renamePlayer } from "./players.server";

export const getMe = createServerFn({ method: "POST" }).handler(async () => ensurePlayer(guestId()));

export const getLeaderboard = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({ period: z.enum(["today", "all"]) }).parse(d))
  .handler(async ({ data }) => {
    const id = guestId();
    await ensurePlayer(id);
    return loadLeaderboard(data.period, id);
  });

export const renameMe = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({ name: z.string().max(100) }).parse(d))
  .handler(async ({ data }) => renamePlayer(guestId(), data.name));

/** The session tag a wallet signs into its sign-in message (see signInMessage). */
export const getSignInSession = createServerFn({ method: "POST" }).handler(async () => ({
  session: await sessionTag(guestId()),
}));

export const signInWithWallet = createServerFn({ method: "POST" })
  .inputValidator((d) =>
    z
      .object({
        address: z.string().refine(isSolanaAddress),
        issued: z.string().max(40),
        signature: z.string().max(200),
      })
      .parse(d),
  )
  .handler(async ({ data }) => {
    const guest = guestId();
    const ok = await verifySignIn({ ...data, guestId: guest, now: Date.now() });
    if (!ok) return { ok: false as const, error: "invalid" as const };
    const { result, playerId } = await linkWallet(guest, data.address);
    if (playerId !== guest) setGuestId(playerId);
    return result;
  });
