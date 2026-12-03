import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { findActiveEntry, saveEntry } from "./entries.server";

const slug = z.string().regex(/^[a-z0-9]{1,24}$/);

const lockInInput = z.object({
  slug,
  playerId: z.string().uuid(),
  roundStart: z.number().int(),
  // 30 points, each a % change from the price at the "now" line.
  points: z.array(z.number().finite().gte(-100).lte(1000)).length(30),
});

export const lockIn = createServerFn({ method: "POST" })
  .inputValidator((d) => lockInInput.parse(d))
  .handler(async ({ data }) => saveEntry(data));

export const getActiveEntry = createServerFn({ method: "GET" })
  .inputValidator((d) => z.object({ slug, playerId: z.string().uuid() }).parse(d))
  .handler(async ({ data }) => findActiveEntry(data.slug, data.playerId));
