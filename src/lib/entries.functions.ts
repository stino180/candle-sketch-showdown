import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { SALT_RE, SIGNATURE_RE, WALLET_RE } from "./commit";

import { guestId } from "./guest.server";
import { addProof, findActiveEntry, findEntryResult, listMyRounds, saveEntry } from "./entries.server";

const slug = z.string().regex(/^[a-z0-9]{1,24}$/);

const commitInput = z.object({
  wallet: z.string().regex(WALLET_RE),
  salt: z.string().regex(SALT_RE),
  signature: z.string().regex(SIGNATURE_RE),
});

const lockInInput = z.object({
  slug,
  roundStart: z.number().int(),
  // 30 points, each a % change from the price at the "now" line.
  points: z.array(z.number().finite().gte(-100).lte(1000)).length(30),
  // Optional devnet commit for wallet players (see src/lib/commit.ts).
  commit: z
    .object({
      wallet: z.string().regex(WALLET_RE),
      salt: z.string().regex(SALT_RE),
      signature: z.string().regex(SIGNATURE_RE),
    })
    .optional(),
  // Devnet stake carried by the commit transaction; only with a commit.
  stake: z.boolean().optional(),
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

export const getMyRounds = createServerFn({ method: "POST" }).handler(async () => listMyRounds(guestId()));

/** Adds an onchain commit to a call locked in as a guest, before its round locks. */
export const proveEntry = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({ slug, roundStart: z.number().int(), commit: commitInput }).parse(d))
  .handler(async ({ data }) => addProof({ ...data, playerId: guestId() }));
