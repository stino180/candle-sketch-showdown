import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { observeRound } from "./round-state.server";

export const getRoundState = createServerFn({ method: "POST" })
  .inputValidator((value) => z.object({ slug: z.string().regex(/^[a-z0-9]{1,24}$/), roundStart: z.number().int() }).parse(value))
  .handler(async ({ data }) => observeRound(data.slug, data.roundStart));
