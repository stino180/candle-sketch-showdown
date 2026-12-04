import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { guestId } from "./guest.server";
import { findActiveEntry, findEntryResult, saveEntry } from "./entries.server";

const slug = z.string().regex(/^[a-z0-9]{1,24}$/);

const lockInInput = z.object({
  slug,
  roundStart: z.number().int(),
  // 30 points, each a % change from the price at the "now" line.
  points: z.array(z.number().finite().gte(-100).lte(1000)).length(30),
});

export const lockIn = createServerFn({ method: "POST" })
  .inputValidator((d) => lockInInput.parse(d))
  .handler(async ({ data }) => saveEntry({ ...data, playerId: guestId() }));

export const getActiveEntry = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({ slug }).parse(d))
  .handler(async ({ data }) => findActiveEntry(data.slug, guestId()));

export const getEntryResult = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({ slug, roundStart: z.number().int() }).parse(d))
  .handler(async ({ data }) => findEntryResult(data.slug, guestId(), data.roundStart));
