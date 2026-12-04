import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { guestId } from "./guest.server";
import { ensurePlayer, loadLeaderboard, renamePlayer } from "./players.server";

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
